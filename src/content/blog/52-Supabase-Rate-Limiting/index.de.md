---
title: "Wie ich das Supabase-Rate-Limiting in Produktion gelöst habe"
summary: "Direkte Supabase-Aufrufe vom Frontend aus lösten bei The Coffee Timer unter Last 429-Fehler aus. So wurde das Problem endgültig gelöst – durch Auslagern kritischer Operationen in ein .NET-Backend, Supabase-RPCs, serverseitiges Caching und einen localStorage-TTL-Cache."
date: "2026-03-28"
tags: ["supabase", "dotnet", "csharp", "backend", "performance", "architecture", "frontend"]
---

![Wie ich das Supabase-Rate-Limiting in Produktion gelöst habe – von Adrian Bailador Panero](supabase.png)

The Coffee Timer stieß in Produktion an die Rate-Limits von Supabase. Hier ist das genaue Problem, warum es aufgetreten ist, und die vierteilige Lösung, die es behoben hat.

---

## Das Problem: Das Frontend ruft Supabase direkt auf

The Coffee Timer ist eine abonnementbasierte Web-App. Die ursprüngliche Architektur war unkompliziert — das Frontend rief Supabase direkt für alles auf: Authentifizierung, Abonnementprüfung, Feature Flags und Datenabfragen. In der Entwicklung und in der frühen Produktionsphase mit einer kleinen Nutzerbasis funktionierte das einwandfrei.

Dann funktionierte es nicht mehr.

Unter echter Last machte das Frontend mehrere Supabase-Aufrufe pro Seitenaufbau. Ein angemeldeter Nutzer, der die App öffnete, löste aus:

1. Einen Aufruf, um das Nutzerprofil zu laden
2. Einen Aufruf, um den Abonnementstatus zu prüfen
3. Einen Aufruf, um gespeicherte Timer zu laden
4. Einen Aufruf, um Feature Flags abzurufen

Das sind vier Supabase-Anfragen für einen einzigen Seitenaufruf. Multiplizieren Sie das mit gleichzeitigen Nutzern, die die App neu laden, und Sie landen schnell bei HTTP 429 — Too Many Requests.

```
POST https://[project].supabase.co/rest/v1/rpc/check_subscription
→ 429 Too Many Requests
Retry-After: 60
```

Die Oberfläche hing, Abonnements erschienen als abgelaufen, und Nutzer wurden von Funktionen ausgeschlossen, für die sie bezahlt hatten. Nicht gut.

---

## Die Rate-Limits von Supabase verstehen

Die Rate-Limits von Supabase greifen auf mehreren Ebenen. Für dieses Problem sind diese am relevantesten:

- **REST-API-Anfragen pro Sekunde** — pro Projekt, über alle Clients hinweg
- **Auth-Anfragen pro Stunde** — pro IP und pro Nutzer
- **Realtime-Verbindungen** — gleichzeitige Subscriptions

Der entscheidende Punkt: Supabase ist für moderate, serverseitige Nutzung ausgelegt — nicht dafür, als direkte Datenbankverbindung von Tausenden Browser-Tabs aus zu dienen. Wenn Sie Supabase direkt vom Frontend aus aufrufen, ist der Browser jedes einzelnen Nutzers ein eigenständiger Client, der auf denselben Rate-Limit-Pool einprasselt.

Die Lösung ist architektonisch: **Der Browser sollte für nichts Kritisches direkt mit Supabase sprechen.**

---

## Lösung 1 — Kritische Operationen ins .NET-Backend verschieben

Die wirkungsvollste Änderung war, Abonnementprüfungen und Schreiboperationen aus dem Frontend herauszunehmen und hinter eine .NET-API zu legen. Der Browser ruft jetzt meine API auf, und die API ruft Supabase mit einem Service-Level-Key auf. Eine Server-zu-Server-Verbindung statt Hunderter Browser-zu-Supabase-Verbindungen.

```csharp
// SubscriptionService.cs
public class SubscriptionService
{
    private readonly SupabaseClient _supabase;
    private readonly ILogger<SubscriptionService> _logger;

    public SubscriptionService(SupabaseClient supabase, ILogger<SubscriptionService> logger)
    {
        _supabase = supabase;
        _logger = logger;
    }

    public async Task<SubscriptionStatus> GetSubscriptionStatusAsync(string userId)
    {
        var response = await _supabase
            .From<Subscription>()
            .Where(s => s.UserId == userId && s.IsActive)
            .Single();

        if (response is null)
            return SubscriptionStatus.Free;

        return response.Plan switch
        {
            "pro"        => SubscriptionStatus.Pro,
            "enterprise" => SubscriptionStatus.Enterprise,
            _            => SubscriptionStatus.Free
        };
    }
}
```

Der API-Endpunkt, den das Frontend aufruft:

```csharp
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class SubscriptionController : ControllerBase
{
    private readonly SubscriptionService _subscriptionService;

    public SubscriptionController(SubscriptionService subscriptionService)
    {
        _subscriptionService = subscriptionService;
    }

    [HttpGet("status")]
    public async Task<IActionResult> GetStatus()
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (userId is null) return Unauthorized();

        var status = await _subscriptionService.GetSubscriptionStatusAsync(userId);
        return Ok(new { status = status.ToString().ToLower() });
    }
}
```

Das Frontend macht jetzt nur noch einen Aufruf an `GET /api/subscription/status`, der eine saubere Antwort liefert. Supabase sieht den Browser für Abonnementprüfungen nie wieder.

> **Eine Anmerkung zum Supabase-.NET-SDK:** Das offizielle `supabase-csharp`-SDK funktioniert, wird aber nicht so aktiv gepflegt wie der JavaScript-Client, und seine fluent Query-API hat bekannte Randfälle bei komplexen Filtern und der RPC-Deserialisierung. Für Produktions-Backends kann es sich lohnen, auf einen rohen `HttpClient` gegen den REST-Endpunkt von Supabase auszuweichen — das ist expliziter, leichter zu debuggen und nicht von SDK-seitigen Bugs betroffen. Ich nutze das SDK für einfache CRUD-Operationen, wechsle aber zu `HttpClient` für alles, was RPCs oder benutzerdefinierte Header betrifft.

---

## Lösung 2 — Supabase-RPCs für gebündelte Operationen verwenden

Selbst mit dem Backend an Ort und Stelle gab es weiterhin Fälle, in denen eine einzelne Operation über mehrere Tabellen hinweg lesen und schreiben musste. Das als separate, sequenzielle Aufrufe vom Backend aus zu erledigen, erzeugt immer noch N Anfragen an Supabase.

Die Lösung sind Supabase-RPCs — PostgreSQL-Funktionen, die als ein einziger HTTP-Aufruf verfügbar gemacht werden. Statt drei Lesevorgängen und einem Schreibvorgang übernimmt ein einziger Funktionsaufruf die gesamte Operation atomar.

```sql
-- Supabase-SQL-Editor: die Funktion anlegen
CREATE OR REPLACE FUNCTION get_user_dashboard(p_user_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    result JSON;
BEGIN
    SELECT json_build_object(
        'subscription', (
            SELECT row_to_json(s)
            FROM subscriptions s
            WHERE s.user_id = p_user_id AND s.is_active = true
            LIMIT 1
        ),
        'timers', (
            SELECT json_agg(t)
            FROM timers t
            WHERE t.user_id = p_user_id
            ORDER BY t.updated_at DESC
            LIMIT 20
        ),
        'feature_flags', (
            SELECT json_agg(f)
            FROM feature_flags f
            WHERE f.user_id = p_user_id OR f.is_global = true
        )
    ) INTO result;

    RETURN result;
END;
$$;
```

Die RPC vom .NET-Backend aus aufrufen:

```csharp
public async Task<DashboardData> GetDashboardAsync(string userId)
{
    var response = await _supabase
        .Rpc("get_user_dashboard", new { p_user_id = userId });

    if (response.ResponseMessage?.IsSuccessStatusCode != true)
    {
        _logger.LogError("RPC get_user_dashboard failed for user {UserId}", userId);
        throw new InvalidOperationException("Failed to load dashboard data.");
    }

    return JsonSerializer.Deserialize<DashboardData>(response.Content!)
        ?? throw new InvalidOperationException("Empty response from dashboard RPC.");
}
```

Ein einziger HTTP-Aufruf an Supabase ersetzt drei. Die Funktion läuft innerhalb der Datenbank ab — keine Netzwerk-Roundtrips zwischen Tabellen.

> **Sicherheitshinweis:** `SECURITY DEFINER` bedeutet, dass die Funktion mit den Rechten ihres Erstellers läuft, nicht mit denen des Aufrufers. Das ist hier angemessen, weil das Backend einen Service-Level-Key verwendet und der Aufruf nie das Frontend erreicht. Wenn Sie jedoch jemals eine RPC direkt aus dem Frontend heraus verfügbar machen, umgeht `SECURITY DEFINER` die Row Level Security — validieren Sie in diesem Fall `p_user_id` explizit innerhalb des Funktionskörpers gegen `auth.uid()`, oder wechseln Sie zu `SECURITY INVOKER` und verlassen Sie sich auf RLS-Policies.

> **Wann man RPCs nicht verwenden sollte:** RPCs sind großartig, um Lesevorgänge zu bündeln oder komplexe transaktionale Logik zu kapseln. Sie sind nicht ideal für Operationen, die sich leicht isoliert mit Unit-Tests prüfen oder debuggen lassen müssen. Setzen Sie sie gezielt ein — eine RPC für das Laden des Dashboards ist sinnvoll; eine RPC für jede einzelne Operation in Ihrer App erzeugt einen Wartungsaufwand.

---

## Lösung 3 — Serverseitiges Caching mit IMemoryCache hinzufügen

Ein clientseitiger Cache eliminiert redundante Aufrufe *pro Nutzer*. Er hilft aber nicht, wenn viele Nutzer gleichzeitig ihren ersten Ladevorgang durchführen — jede ihrer Anfragen erreicht weiterhin unabhängig Supabase vom Backend aus.

Die fehlende Schicht ist ein serverseitiger Cache mit `IMemoryCache`. Der Abonnementstatus ist für einen bestimmten Nutzer immer dieselbe Antwort, unabhängig davon, welche Anfrage sie abruft. Ihn im Backend zu cachen bedeutet, dass 50 gleichzeitige Logins nicht 50 Supabase-Aufrufe erzeugen — sie erzeugen einen, und der Rest wird aus dem Speicher bedient.

```csharp
// Program.cs
builder.Services.AddMemoryCache();
```

```csharp
// SubscriptionService.cs
public class SubscriptionService
{
    private readonly SupabaseClient _supabase;
    private readonly IMemoryCache _cache;
    private readonly ILogger<SubscriptionService> _logger;

    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(1);

    public SubscriptionService(
        SupabaseClient supabase,
        IMemoryCache cache,
        ILogger<SubscriptionService> logger)
    {
        _supabase = supabase;
        _cache = cache;
        _logger = logger;
    }

    public async Task<SubscriptionStatus> GetSubscriptionStatusAsync(string userId)
    {
        var cacheKey = $"subscription:{userId}";

        if (_cache.TryGetValue(cacheKey, out SubscriptionStatus cached))
            return cached;

        var response = await _supabase
            .From<Subscription>()
            .Where(s => s.UserId == userId && s.IsActive)
            .Single();

        var status = response?.Plan switch
        {
            "pro"        => SubscriptionStatus.Pro,
            "enterprise" => SubscriptionStatus.Enterprise,
            _            => SubscriptionStatus.Free
        };

        _cache.Set(cacheKey, status, CacheTtl);
        return status;
    }

    public void InvalidateCache(string userId)
    {
        _cache.Remove($"subscription:{userId}");
    }
}
```

Holen Sie die `userId` beim Invalidieren des Caches immer aus dem authentifizierten JWT-Claim — nie aus dem Request-Body. Würde man eine `userId` vom Client akzeptieren, könnte ein Nutzer den Cache-Eintrag eines anderen Nutzers invalidieren:

```csharp
// ✅ userId stammt aus dem JWT, nicht aus dem Request-Body
[HttpPost("checkout/complete")]
public async Task<IActionResult> CompleteCheckout([FromBody] CheckoutRequest request)
{
    var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
    if (userId is null) return Unauthorized();

    await _checkoutService.ProcessAsync(request.SessionId);
    _subscriptionService.InvalidateCache(userId);
    return Ok();
}
```

> **IMemoryCache vs. IDistributedCache:** `IMemoryCache` ist prozesslokal — wenn Sie mehrere Backend-Instanzen hinter einem Load Balancer betreiben, hat jede Instanz ihren eigenen Cache, und ein Nutzer könnte auf einem anderen Knoten auf einen veralteten Eintrag treffen. Für Deployments mit einer einzigen Instanz (wie Renders Free-/Starter-Tier) ist `IMemoryCache` völlig ausreichend. Wenn Sie horizontal skalieren, wechseln Sie zu einem `IDistributedCache`, das auf Redis aufsetzt, um den Cache-Zustand zwischen Instanzen zu teilen.

---

## Lösung 4 — Abonnementstatus mit TTL in localStorage cachen

Selbst mit serverseitigem Caching macht der Browser noch einen API-Aufruf pro Seitenaufruf und pro Nutzer. Für einen Abonnementstatus, der sich nicht oft ändert, ist das unnötig. Ein clientseitiger Cache in `localStorage` eliminiert redundante Aufrufe für Nutzer, die innerhalb der App navigieren.

```typescript
// subscriptionCache.ts
const CACHE_KEY = "subscription_status";
const TTL_MS = 60 * 1000; // 1 Minute

interface CachedSubscription {
  status: string;
  cachedAt: number;
}

export function getCachedSubscription(): string | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;

    const cached: CachedSubscription = JSON.parse(raw);
    const age = Date.now() - cached.cachedAt;

    if (age > TTL_MS) {
      localStorage.removeItem(CACHE_KEY);
      return null;
    }

    return cached.status;
  } catch {
    localStorage.removeItem(CACHE_KEY);
    return null;
  }
}

export function setCachedSubscription(status: string): void {
  const entry: CachedSubscription = {
    status,
    cachedAt: Date.now(),
  };
  localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
}

export function invalidateSubscriptionCache(): void {
  localStorage.removeItem(CACHE_KEY);
}
```

Verwendung beim Laden der App:

```typescript
// useSubscription.ts
export async function getSubscriptionStatus(): Promise<string> {
  // Gibt den zwischengespeicherten Wert zurück, wenn er noch aktuell ist
  const cached = getCachedSubscription();
  if (cached) return cached;

  // Vom Backend abrufen, nicht direkt von Supabase
  const response = await fetch("/api/subscription/status", {
    headers: { Authorization: `Bearer ${await getAuthToken()}` },
  });

  if (!response.ok) throw new Error("Failed to fetch subscription status.");

  const { status } = await response.json();
  setCachedSubscription(status);
  return status;
}
```

Invalidieren Sie den Cache immer, wenn sich das Abonnement tatsächlich ändert — beim Abschluss des Checkouts, bei einem Plan-Upgrade, beim Logout:

```typescript
// Nach einem erfolgreichen Checkout
await completeCheckout(sessionId);
invalidateSubscriptionCache(); // Erzwingt beim nächsten Laden einen frischen Abruf
```

> **Warum 1 Minute?** Der TTL ist ein Kompromiss zwischen Aktualität und Anfragevolumen. Zu kurz (< 30 s) und Sie lösen für schnell navigierende Nutzer weiterhin häufige Abrufe aus. Zu lang (> 5 min) und ein Nutzer, der gerade upgegradet hat, sieht seine neuen Funktionen ohne manuelles Neuladen nicht. Eine Minute lässt eine Abonnementänderung fast augenblicklich wirken und eliminiert gleichzeitig redundante Aufrufe im Normalbetrieb. Wenn Ihr Anwendungsfall eine schnellere Weitergabe braucht, erwägen Sie, Abonnementänderungen per WebSocket an den Client zu senden und den Cache explizit zu invalidieren — statt den TTL zu verkürzen.

> **Wichtiger Vorbehalt:** Der localStorage-Cache bedeutet, dass ein Nutzer, der sein Abonnement *kündigt*, auf dem Client bis zu 1 Minute lang weiterhin Pro-Funktionen sehen kann, bis der TTL abläuft. Das ist für die meisten SaaS-Apps ein akzeptabler Kompromiss — das Backend setzt die eigentliche Zugriffskontrolle durch, und dass der UI-Zustand auf dem Client innerhalb von 60 Sekunden nachzieht, ist keine ernsthafte Sicherheitslücke. Wenn Sie jedoch eine strengere Durchsetzung benötigen (z. B. gemessenen API-Zugriff oder hochwertige Feature-Gates), verkürzen Sie den TTL oder senden Sie Abonnementänderungen per WebSocket, statt sich auf das Ablaufen des TTL zu verlassen.

---

## Das Ergebnis: vorher und nachher

**Vorher:**
- 4 direkte Supabase-REST-Aufrufe pro Seitenaufruf, von jedem Browser-Tab aus
- ~120 Supabase-Anfragen/Minute im Spitzenwert bei ~30 gleichzeitig aktiven Nutzern
- 429-Fehler traten ab ~25 gleichzeitigen Nutzern durchgängig auf
- Abonnementprüfungen schlugen in Stoßzeiten bei 8–12 % der Anfragen fehl
- Median-Zeit bis zur Interaktivität: ~1.400 ms (Warten auf sequenzielle Supabase-Aufrufe)

**Nachher:**
- 0 direkte Supabase-Aufrufe vom Browser aus
- Das Backend macht 1 RPC-Aufruf an Supabase pro Cache-Miss — die meisten Seitenaufrufe werden aus IMemoryCache bedient
- Das Supabase-Anfragevolumen sank bei vergleichbarer Nutzerlast um ~85 %
- 429-Fehler: beseitigt
- Median-Zeit bis zur Interaktivität: ~310 ms (ein einzelner Backend-Aufruf, überwiegend Cache-Treffer)

Das API-Nutzungsdiagramm im Supabase-Dashboard machte die Änderung sofort sichtbar — das Spitzenmuster bei jedem Deployment flachte am selben Tag ab, an dem die Caching-Schichten live gingen.

---

## Häufige Fehler, die man vermeiden sollte

**Supabase für Abonnement- oder Billing-Prüfungen direkt vom Frontend aus aufrufen**
Der Abonnementstatus ist zugleich kritisch und sensibel. Er sollte niemals clientseitig berechnet oder abgerufen werden. Ein Nutzer kann die Antwort eines direkten Supabase-Aufrufs abfangen und verändern. Leiten Sie ihn über Ihr Backend, wo Sie die Validierung kontrollieren.

---

**Den Cache nach Zustandsänderungen nicht invalidieren**
Wenn Sie den Abonnementstatus cachen, aber vergessen, ihn nach dem Checkout zu invalidieren, schließen Nutzer eine Zahlung ab und sehen sich trotzdem im kostenlosen Plan, bis der TTL abläuft. Rufen Sie bei jeder Aktion, die den Abonnementstatus ändert, immer `invalidateSubscriptionCache()` auf.

```typescript
// ❌ Invalidierung vergessen — Nutzer sieht nach dem Upgrade den veralteten Free-Status
await processUpgrade(userId);

// ✅ Sofort nach der Zustandsänderung invalidieren
await processUpgrade(userId);
invalidateSubscriptionCache();
```

---

**Nur im Frontend cachen, nicht im Backend**
Ein localStorage-Cache eliminiert redundante Aufrufe pro Nutzer. Er bewirkt nichts bei gleichzeitigen Erstladungen. Ohne `IMemoryCache` im Backend erzeugen 50 Nutzer, die sich gleichzeitig anmelden, weiterhin 50 Supabase-Aufrufe. Beide Schichten sind notwendig.

---

**Einen kurzen TTL als Ersatz für eine saubere Cache-Invalidierung verwenden**
Ein 5-Sekunden-TTL ist keine Caching-Strategie — es ist eine Polling-Strategie mit Zusatzschritten. Entweder Sie cachen mit einem sinnvollen TTL und invalidieren bei Änderungen, oder Sie cachen gar nicht.

```typescript
// ❌ 5-Sekunden-TTL — Sie betreiben im Grunde alle 5 Sekunden Polling gegen Supabase
const TTL_MS = 5 * 1000;

// ✅ 1-Minuten-TTL + explizite Invalidierung bei Abonnementänderung
const TTL_MS = 60 * 1000;
```

---

**Einen Service-Level-Supabase-Key im Frontend weitergeben**
Das Backend verwendet einen Service-Role-Key, der die Row Level Security umgeht. Dieser Key darf dem Browser niemals zugänglich sein. Halten Sie ihn serverseitig in Umgebungsvariablen.

```csharp
// appsettings.json (nur serverseitig)
{
  "Supabase": {
    "Url": "https://[project].supabase.co",
    "ServiceKey": "eyJ..."  // Niemals im Frontend-Code offenlegen
  }
}
```

---

## Best Practices

- **Rufen Sie Supabase niemals direkt aus dem Browser für Abonnement, Billing oder Zugriffskontrolle auf.** Diese Operationen gehören in Ihr Backend.
- **Nutzen Sie RPCs, um verwandte Lesevorgänge in einem einzigen HTTP-Aufruf zu bündeln.** Weniger Aufrufe = weniger Gelegenheiten, Rate-Limits zu erreichen.
- **Fügen Sie serverseitiges Caching mit `IMemoryCache`** für jede Datenart hinzu, die teuer abzurufen ist und sich nicht pro Anfrage ändert. Das schützt vor Lastspitzen, nicht nur vor stetigem Traffic.
- **Cachen Sie auch auf dem Client**, aber nur für nicht sensiblen UI-Zustand wie die Abonnementstufe. Setzen Sie die echte Zugriffskontrolle immer im Backend durch.
- **Invalidieren Sie bei Zustandsänderungen immer beide Caches** — den serverseitigen Cache und den localStorage-Cache — und lassen Sie den TTL nicht einfach ablaufen.
- **Leiten Sie die `userId` auf dem Server immer aus dem JWT-Claim ab**, nie aus dem Request-Body, bei sensiblen Operationen wie der Cache-Invalidierung.
- **Verwenden Sie den Supabase-Service-Role-Key nur im Backend.** Das Frontend sollte den anonymen Key verwenden, der durch RLS-Policies eingeschränkt ist.
- **Überwachen Sie die Rate-Limit-Auslastung Ihres Supabase-Projekts** im Dashboard. Richten Sie Alarme ein, bevor Sie die Limits erreichen, nicht danach.
- **Wenn Sie horizontal skalieren, wechseln Sie von `IMemoryCache` zu `IDistributedCache` auf Basis von Redis**, um veraltete Cache-Einträge zwischen Instanzen zu vermeiden.

---

## Fazit

Rate-Limiting ist kein Supabase-Problem — es ist ein Architekturproblem. Supabase ist ein gehosteter Dienst mit Nutzungsgrenzen, und ihn direkt aus jedem Browser-Tab aufzurufen, behandelt ihn wie eine lokale Datenbank. Das ist er nicht.

Die Lösung für The Coffee Timer lief auf vier Dinge hinaus: kritische Operationen ins Backend verschieben, die Anzahl der Aufrufe mit RPCs reduzieren, auf dem Server aggressiv mit `IMemoryCache` cachen, und einen clientseitigen TTL-Cache als Last-Mile-Optimierung hinzufügen. Keine dieser Änderungen ist komplex, aber zusammen haben sie 429-Fehler vollständig eliminiert, das Supabase-Anfragevolumen um ~85 % gesenkt und die Zeit bis zur Interaktivität um mehr als das Vierfache verkürzt.

Wenn Ihr Frontend Supabase direkt für etwas Wichtiges aufruft — Abonnementstatus, Zugriffskontrolle, Billing — verschieben Sie es in Ihr Backend. Cachen Sie es dann. Je früher, desto besser.
