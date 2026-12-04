---
title: "Kubernetes Probes + .NET: Liveness, Readiness und Startup in Produktion"
summary: "Ein einziger /health-Endpoint reicht für Kubernetes nicht aus. So konfigurieren Sie Liveness-, Readiness- und Startup-Probes in .NET korrekt — mit getaggten Health Checks, Produktions-YAML, häufigen Fehlern und der Begründung hinter jedem Parameter."
date: "2026-04-22"
tags: ["dotnet", "kubernetes", "aspnetcore", "healthchecks", "devops", "production", "csharp"]
---

![Kubernetes Probes + .NET: Liveness, Readiness and Startup in Production – by Adrian Bailador Panero](kubernetes-probes.png)

Ich habe einmal zugesehen, wie ein .NET-Dienst zwanzig Minuten lang in einer Neustart-Schleife hing, während jedes andere Signal sagte, alles sei in Ordnung. Die Readiness-Probe bestand. Die Liveness-Probe bestand. Der Pod wurde trotzdem getötet.

Das Problem war, dass beide Probes auf denselben `/health`-Endpoint zeigten — einen, der die Datenbank prüfte. Die Datenbank war während einer Migration langsam. Der Pod fiel bei der Liveness durch, wurde getötet, startete neu, versuchte sich erneut mit derselben Datenbank zu verbinden, fiel wieder bei der Liveness durch. Ein völlig gesunder Prozess wurde von seinem eigenen Health Check umgebracht.

Hier ist, was ich mir gewünscht hätte, jemand hätte mir erklärt, bevor ich das deployed habe.

## Warum ein einziger `/health`-Endpoint nicht ausreicht

Der Instinkt ist verständlich. Man fügt einen `/health`-Endpoint hinzu, mappt ihn auf die Kubernetes-Probes und fühlt sich verantwortungsvoll. Aber ein einzelner Endpoint kann nicht drei grundverschiedene Fragen beantworten:

- **Ist dieser Prozess am Leben und es wert, erhalten zu werden?** (Liveness)
- **Ist dieser Prozess bereit, gerade jetzt Nutzerverkehr zu bedienen?** (Readiness)
- **Hat dieser Prozess seine Startsequenz abgeschlossen?** (Startup)

Denselben Endpoint für alle drei zu verwenden ist, als hätte man eine einzige Ampel, die gleichzeitig den Fußgängerübergang und die Autobahnauffahrt steuert. Die Signale bedeuten unterschiedliche Dinge, und die Folgen eines Fehlers sind unterschiedlich.

Die Folgen vermischter Probes:

| Was schiefgeht | Was Kubernetes tut | Was tatsächlich passiert |
|---|---|---|
| Datenbank ist langsam | Liveness schlägt fehl | Pod startet neu — verschlimmert das Problem |
| Redis ist nicht erreichbar | Liveness schlägt fehl | Pod startet neu — Redis bleibt unerreichbar |
| App startet gerade | Liveness greift zu früh | Pod wird getötet, bevor er überhaupt bereit ist |
| Pod ist überlastet | Readiness schlägt fehl | Pod erhält keinen Traffic mehr — korrektes Verhalten |

Das richtige mentale Modell: Liveness betrifft den Prozess, Readiness betrifft die Abhängigkeiten.

## Die drei Probes im Detail

### Liveness Probe

**Frage, die sie beantwortet:** Ist dieser Container lebendig genug, um weiterlaufen zu dürfen?

**Aktion bei Fehlschlag:** Kubernetes startet den Container neu.

**Was zu prüfen ist:** Nur Dinge, die darauf hindeuten, dass der Prozess selbst defekt ist — ein Deadlock, ein nicht behebbarer Panic, ein korrupter interner Zustand. Keine externen Abhängigkeiten. Ist Ihre Datenbank down, ist das kein Grund, Ihren Prozess neu zu starten. Ein Neustart repariert die Datenbank nicht.

Eine fehlschlagende Liveness-Prüfung sollte die Frage "Würde ein Neustart dieses Prozesses das Problem lösen?" mit Ja beantworten.

### Readiness Probe

**Frage, die sie beantwortet:** Sollte dieser Container gerade jetzt Traffic erhalten?

**Aktion bei Fehlschlag:** Kubernetes entfernt den Pod aus den Service-Endpoints. Es wird kein Traffic mehr dorthin geroutet. Der Pod läuft weiter.

**Was zu prüfen ist:** Alles, was der Pod braucht, um eine Anfrage erfolgreich zu bedienen — Datenbankkonnektivität, abhängige Services, Cache-Verfügbarkeit. Schlägt die Readiness fehl, fließt kein Traffic mehr zu diesem Pod, bis er sich erholt.

### Startup Probe

**Frage, die sie beantwortet:** Hat dieser Container das Starten abgeschlossen?

**Aktion bei Fehlschlag:** Kubernetes tötet den Container (wie bei der Liveness).

**Was sie ersetzt:** `initialDelaySeconds` bei Liveness-/Readiness-Probes.

Die Startup-Probe läuft, bis sie erfolgreich ist, und übergibt dann die Kontrolle an Liveness und Readiness. Während die Startup-Probe läuft, sind Liveness und Readiness ausgesetzt. Das bedeutet, Ihr langsam startender Container wird nicht getötet, bevor er bereit ist — ohne gefährlich lange `initialDelaySeconds`-Werte auf allen anderen Probes setzen zu müssen.

Ein .NET-Dienst, der beim Start EF-Core-Migrationen ausführt, Caches aufwärmt und Connection-Pools aufbaut, kann 30–90 Sekunden benötigen. Die Startup-Probe handhabt das sauber.

## Health Checks in .NET einrichten

Die Grundlage ist das Taggen. Jeder Health Check erhält einen oder mehrere Tags, und jede Kubernetes-Probe wird auf einen Endpoint gemappt, der nur Checks mit passenden Tags ausführt.

### Pakete installieren

```bash
dotnet add package AspNetCore.HealthChecks.SqlServer
dotnet add package AspNetCore.HealthChecks.NpgSql
dotnet add package AspNetCore.HealthChecks.Redis
dotnet add package AspNetCore.HealthChecks.Uris
```

### Checks mit Tags registrieren

```csharp
builder.Services.AddHealthChecks()
    // Liveness: only checks the process itself
    .AddCheck<SelfHealthCheck>(
        name: "self",
        tags: ["live"])

    // Readiness + Liveness: disk space affects both
    .AddCheck<DiskSpaceHealthCheck>(
        name: "disk-space",
        tags: ["live", "ready"])

    // Readiness only: external dependencies
    .AddSqlServer(
        connectionString: builder.Configuration.GetConnectionString("DefaultConnection")!,
        name: "sql-server",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["ready"])

    .AddNpgSql(
        connectionString: builder.Configuration.GetConnectionString("Postgres")!,
        name: "postgresql",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["ready"])

    .AddRedis(
        redisConnectionString: builder.Configuration.GetConnectionString("Redis")!,
        name: "redis",
        failureStatus: HealthStatus.Degraded, // cache miss is survivable
        tags: ["ready"])

    .AddUrlGroup(
        uri: new Uri("https://api.stripe.com/v1/"),
        name: "stripe-api",
        failureStatus: HealthStatus.Degraded,
        tags: ["ready"])

    // Startup: checks that migrations have run and caches are warm
    .AddCheck<StartupHealthCheck>(
        name: "startup-complete",
        tags: ["startup"]);
```

### Der SelfHealthCheck

Der Liveness-Check für den Prozess selbst. Er sollte fast immer healthy zurückgeben — tut er es nicht, wird der Container neu gestartet.

```csharp
public class SelfHealthCheck : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        // Check for conditions that indicate the process is fundamentally broken.
        // Most of the time, this is just: I'm running, therefore I'm alive.
        var allocatedMemoryMb = GC.GetTotalMemory(forceFullCollection: false) / 1_048_576;

        if (allocatedMemoryMb > 2048)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy(
                $"Memory usage critical: {allocatedMemoryMb} MB allocated. Possible memory leak.",
                data: new Dictionary<string, object> { ["allocated_mb"] = allocatedMemoryMb }));
        }

        return Task.FromResult(HealthCheckResult.Healthy(
            data: new Dictionary<string, object> { ["allocated_mb"] = allocatedMemoryMb }));
    }
}
```

### Der StartupHealthCheck

Verfolgt, ob die Anwendung ihre Initialisierungssequenz abgeschlossen hat. Sie setzen ein Flag, wenn der Start abgeschlossen ist; die Probe prüft dieses Flag.

```csharp
public class StartupHealthCheck : IHealthCheck
{
    private static bool _startupComplete = false;

    // Call this from your startup logic when everything is ready
    public static void MarkStartupComplete() => _startupComplete = true;

    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (!_startupComplete)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy(
                "Application has not completed startup sequence yet."));
        }

        return Task.FromResult(HealthCheckResult.Healthy("Startup complete."));
    }
}
```

Markieren Sie es in `Program.cs` als abgeschlossen, nach Migrationen, Cache-Aufwärmung oder was auch immer Ihre Startsequenz umfasst:

```csharp
var app = builder.Build();

// Run migrations
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}

// Warm up caches, establish connection pools, etc.
await WarmUpCachesAsync(app.Services);

// Signal that startup is complete
StartupHealthCheck.MarkStartupComplete();

app.Run();
```

### Die drei Endpoints mappen

```csharp
// Liveness — is the process alive?
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("live"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,  // degraded = still alive
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

// Readiness — can it serve traffic?
app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,  // degraded can still serve
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

// Startup — has initialisation finished?
app.MapHealthChecks("/health/startup", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("startup"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable, // not ready yet
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});
```

## Kubernetes-YAML

Hier ist eine vollständige Deployment-Spezifikation mit allen drei Probes für eine typische .NET-API.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-dotnet-api
  namespace: production
spec:
  replicas: 3
  selector:
    matchLabels:
      app: my-dotnet-api
  template:
    metadata:
      labels:
        app: my-dotnet-api
    spec:
      containers:
        - name: api
          image: myregistry/my-dotnet-api:latest
          ports:
            - containerPort: 8080

          # Startup probe: runs until the app finishes initialising.
          # Liveness and readiness are suspended while this is running.
          # 30 attempts × 5s interval = up to 150 seconds to start.
          startupProbe:
            httpGet:
              path: /health/startup
              port: 8080
            initialDelaySeconds: 0   # start checking immediately
            periodSeconds: 5         # check every 5 seconds
            failureThreshold: 30     # allow up to 150 seconds to start
            successThreshold: 1
            timeoutSeconds: 3

          # Liveness probe: runs after startup succeeds.
          # Failure → container restart.
          # Only check what a restart would actually fix.
          livenessProbe:
            httpGet:
              path: /health/live
              port: 8080
            initialDelaySeconds: 0   # startup probe already handled the delay
            periodSeconds: 15        # don't hammer it — 15s is usually enough
            failureThreshold: 3      # 3 consecutive failures → restart
            successThreshold: 1
            timeoutSeconds: 5

          # Readiness probe: runs after startup succeeds.
          # Failure → pod removed from Service, no traffic routed.
          # Check all dependencies needed to serve a request.
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 8080
            initialDelaySeconds: 0
            periodSeconds: 10        # check more frequently than liveness
            failureThreshold: 3      # 3 failures → stop sending traffic
            successThreshold: 2      # 2 successes to re-add to rotation
            timeoutSeconds: 5

          resources:
            requests:
              memory: "256Mi"
              cpu: "250m"
            limits:
              memory: "512Mi"
              cpu: "500m"

          env:
            - name: ASPNETCORE_URLS
              value: "http://+:8080"
            - name: ConnectionStrings__DefaultConnection
              valueFrom:
                secretKeyRef:
                  name: my-dotnet-api-secrets
                  key: db-connection-string
```

### Die Zahlen verstehen

**`periodSeconds`** — wie oft Kubernetes prüft. Zu niedrig, und Sie erzeugen unnötige Last; zu hoch, und Sie reagieren langsam auf Fehler.

- Liveness: 15–30 Sekunden. Ein hängender Prozess braucht keine Sub-Sekunden-Erkennung.
- Readiness: 5–10 Sekunden. Traffic soll schnell umgeleitet werden, wenn sich ein Pod erholt.
- Startup: 5 Sekunden. Sie wollen wissen, sobald die App bereit ist.

**`failureThreshold`** — wie viele aufeinanderfolgende Fehlschläge, bevor gehandelt wird.

- Setzen Sie mindestens 3. Ein vorübergehender Netzwerk-Hickser oder eine kurz langsame Query sollte Ihren Pod nicht töten. `failureThreshold: 1` ist in Produktion fast immer falsch.
- Für Startup: setzen Sie `maxStartupSeconds / periodSeconds`. Wenn Ihre App bis zu 90 Sekunden zum Starten braucht: `90 / 5 = 18` Fehlschläge.

**`successThreshold`** — wie viele aufeinanderfolgende Erfolge, damit die Probe als bestanden gilt.

- Für Readiness: der Wert 2 verhindert, dass ein noch sich erholender Pod nach einem einzigen glücklichen Erfolg wieder in die Rotation aufgenommen wird. Standard ist 1.
- Für Liveness: muss 1 sein (Kubernetes erzwingt das).

**`timeoutSeconds`** — wie lange Kubernetes auf die Antwort der Probe wartet.

- Ihr Health Check muss innerhalb dieser Zeit abschließen, sonst zählt es als Fehlschlag. Stellen Sie sicher, dass Ihre Checks kürzere Timeouts haben als dieser Wert.

## Häufige Fehler

### Fehler 1: externe Abhängigkeiten in der Liveness-Probe prüfen

```yaml
# ❌ This will cause restart loops
livenessProbe:
  httpGet:
    path: /health  # checks database
    port: 8080
```

Ist die Datenbank down oder langsam, schlägt die Liveness-Probe fehl, der Pod startet neu, verbindet sich erneut mit derselben Datenbank, schlägt wieder fehl. Sie haben eine Neustart-Schleife erzeugt, die den Vorfall verschlimmert.

```yaml
# ✅ Liveness only checks the process
livenessProbe:
  httpGet:
    path: /health/live  # only checks self and disk
    port: 8080
```

### Fehler 2: `initialDelaySeconds` statt einer Startup-Probe verwenden

```yaml
# ❌ Guessing how long startup takes
livenessProbe:
  initialDelaySeconds: 60  # hope it's enough
```

Das erzeugt zwei Probleme. Dauert der Start 61 Sekunden, wird der Pod getötet. Dauert der Start normalerweise 10 Sekunden, aber Sie setzen 60, ist jeder Pod unnötig 60 Sekunden lang nicht verfügbar — das zählt bei Rolling Updates.

```yaml
# ✅ Let the startup probe determine when the app is ready
startupProbe:
  httpGet:
    path: /health/startup
    port: 8080
  periodSeconds: 5
  failureThreshold: 30  # up to 150 seconds, no guessing
```

### Fehler 3: `failureThreshold: 1` setzen

```yaml
# ❌ Any single timeout kills the pod
livenessProbe:
  failureThreshold: 1
```

Eine einzige langsame Antwort, eine kurze GC-Pause, ein kurzer Netzwerk-Hickser — all das wird zum Pod-Neustart. In einem System mit hohem Traffic entstehen daraus Kaskaden: ein Pod startet neu, mehr Traffic trifft die übrigen Pods, sie werden langsamer, starten neu, und so weiter.

```yaml
# ✅ Require consecutive failures before action
livenessProbe:
  failureThreshold: 3  # three consecutive failures required
```

### Fehler 4: Das Probe-Timeout ist länger als das Check-Timeout

```yaml
livenessProbe:
  timeoutSeconds: 10
```

```csharp
// ❌ The health check has no timeout — it can block for 30+ seconds
public async Task<HealthCheckResult> CheckHealthAsync(
    HealthCheckContext context,
    CancellationToken cancellationToken = default)
{
    var response = await _httpClient.GetAsync("/ping"); // no timeout
    // ...
}
```

Dauert der Check 15 Sekunden, wertet Kubernetes das nach 10 Sekunden als Timeout-Fehlschlag — aber der Check läuft im Hintergrund weiter, verbraucht Ressourcen und hält Verbindungen offen.

```csharp
// ✅ Always add an explicit timeout inside your health check
public async Task<HealthCheckResult> CheckHealthAsync(
    HealthCheckContext context,
    CancellationToken cancellationToken = default)
{
    using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    cts.CancelAfter(TimeSpan.FromSeconds(3)); // well under the probe's timeoutSeconds

    try
    {
        var response = await _httpClient.GetAsync("/ping", cts.Token);
        return response.IsSuccessStatusCode
            ? HealthCheckResult.Healthy()
            : HealthCheckResult.Degraded($"Returned {(int)response.StatusCode}");
    }
    catch (OperationCanceledException)
    {
        return HealthCheckResult.Degraded("Timed out after 3 seconds.");
    }
}
```

### Fehler 5: `successThreshold` bei der Readiness nicht gesetzt

Erholt sich ein Pod von einem Readiness-Fehlschlag, nimmt Kubernetes ihn nach der ersten erfolgreichen Probe wieder in den Service auf. Dieser Pod könnte gerade mitten im Aufwärmen von Caches oder beim Abbauen eines Backlogs sein. `successThreshold: 2` gibt Ihnen eine zusätzliche Prüfung, bevor Traffic zurückkehrt.

```yaml
readinessProbe:
  successThreshold: 2  # two consecutive successes before re-adding to rotation
```

### Fehler 6: Health-Check-Interna ins Internet exponieren

Der `/health/ready`-Endpoint kann Datenbanknamen, Fragmente von Connection-Strings in Exception-Meldungen und interne IP-Adressen zurückgeben. Exponieren Sie ihn nicht öffentlich.

```csharp
// Route it through an internal ingress only
app.MapHealthChecks("/health/live").RequireHost("*.internal");
app.MapHealthChecks("/health/ready").RequireHost("*.internal");
app.MapHealthChecks("/health/startup").RequireHost("*.internal");
```

Oder, falls Ihr Service Mesh `RequireHost` unzuverlässig macht, nutzen Sie Network Policies auf Kubernetes-Ebene, um den Zugriff auf die Health-Endpoints von außerhalb des Clusters zu beschränken.

## Best Practices

**Eine Verantwortlichkeit pro Probe.** Liveness = Prozessgesundheit. Readiness = Traffic-Eignung. Startup = Initialisierung abgeschlossen. Mischen Sie diese Belange niemals in einem einzigen Endpoint.

**Machen Sie Liveness-Checks trivial.** Die Liveness-Probe sollte nur fehlschlagen, wenn ein Neustart tatsächlich helfen würde. Das ist eine kleine Menge: Deadlocks, nicht behebbare Panics, Memory Leaks, korrupter interner Zustand. Sind Sie unsicher, ob eine Bedingung einen Neustart auslösen sollte, sollte sie es wahrscheinlich nicht.

**Machen Sie Readiness-Checks umfassend.** Die Readiness-Probe sollte widerspiegeln, ob der Pod eine Anfrage tatsächlich End-to-End bedienen kann. Braucht eine Anfrage die Datenbank und die Datenbank ist down, sollte die Readiness fehlschlagen. Das ist das korrekte Verhalten — keinen Traffic mehr an diesen Pod senden.

**Setzen Sie für unkritische Abhängigkeiten immer `Degraded`.** Redis down → `Degraded`, nicht `Unhealthy`. Wenn die Readiness `Degraded` auf `200 OK` mappt (was sie für die meisten Services tun sollte), bleibt der Pod in der Rotation und bedient Anfragen ohne Caching. Die Alternative — den Pod aus der Rotation zu nehmen, weil Redis down ist — ist meist schlimmer.

**Cachen Sie teure Checks.** Probes laufen alle 5–15 Sekunden. Ein Health Check, der bei jedem Aufruf eine Datenbankabfrage ausführt, erzeugt messbare Last. Cachen Sie Ergebnisse für 15–30 Sekunden:

```csharp
public class CachedDatabaseHealthCheck : IHealthCheck
{
    private readonly IDbConnectionFactory _factory;
    private HealthCheckResult _cached = HealthCheckResult.Healthy();
    private DateTimeOffset _lastRun = DateTimeOffset.MinValue;
    private static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(20);

    public CachedDatabaseHealthCheck(IDbConnectionFactory factory)
    {
        _factory = factory;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (DateTimeOffset.UtcNow - _lastRun < CacheDuration)
            return _cached;

        try
        {
            await using var conn = await _factory.CreateConnectionAsync(cancellationToken);
            await conn.ExecuteAsync("SELECT 1");
            _cached = HealthCheckResult.Healthy();
        }
        catch (Exception ex)
        {
            _cached = HealthCheckResult.Unhealthy("Database unreachable.", ex);
        }

        _lastRun = DateTimeOffset.UtcNow;
        return _cached;
    }
}
```

**Loggen Sie Probe-Fehlschläge.** Kubernetes loggt Probe-Fehlschläge in den Pod-Events, aber sie treten nicht immer gut zutage. Fügen Sie strukturiertes Logging in Ihren Health Checks hinzu, damit Sie Kontext haben, wenn etwas schiefgeht:

```csharp
public async Task<HealthCheckResult> CheckHealthAsync(
    HealthCheckContext context,
    CancellationToken cancellationToken = default)
{
    try
    {
        await _connection.ExecuteAsync("SELECT 1");
        return HealthCheckResult.Healthy();
    }
    catch (Exception ex)
    {
        _logger.LogError(ex, "Database health check failed for {CheckName}", context.Registration.Name);
        return HealthCheckResult.Unhealthy("Database check failed.", ex);
    }
}
```

**Testen Sie Ihre Probes in Staging.** Töten Sie Ihre Datenbank, nehmen Sie Redis runter, füllen Sie die Festplatte. Verifizieren Sie, dass:
- die Readiness fehlschlägt und Pods keinen Traffic mehr erhalten
- die Liveness nicht fehlschlägt (und Pods daher nicht neu gestartet werden)
- der Service graceful degradiert statt abzustürzen
- Traffic automatisch zu gesunden Pods umgeleitet wird

Entdecken Sie nicht erst während eines echten Vorfalls, dass Ihre Probe-Konfiguration falsch ist.

## Alles zusammenfügen

Hier ist die vollständige `Program.cs` mit allem verdrahtet:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHealthChecks()
    .AddCheck<SelfHealthCheck>(
        name: "self",
        tags: ["live"])
    .AddCheck<DiskSpaceHealthCheck>(
        name: "disk-space",
        tags: ["live", "ready"])
    .AddSqlServer(
        connectionString: builder.Configuration.GetConnectionString("DefaultConnection")!,
        name: "sql-server",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["ready"])
    .AddRedis(
        redisConnectionString: builder.Configuration.GetConnectionString("Redis")!,
        name: "redis",
        failureStatus: HealthStatus.Degraded,
        tags: ["ready"])
    .AddCheck<StartupHealthCheck>(
        name: "startup-complete",
        tags: ["startup"]);

var app = builder.Build();

// Run startup sequence
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}

StartupHealthCheck.MarkStartupComplete();

// Map probe endpoints
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("live"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

app.MapHealthChecks("/health/startup", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("startup"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable,
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

app.Run();
```

## Fazit

Die am Anfang beschriebene Neustart-Schleife wurde durch eine einzige falsche Entscheidung verursacht: einen Endpoint für drei verschiedene Fragen zu verwenden. Die Lösung bestand aus zwanzig Zeilen Code und zehn Minuten Arbeit.

Das mentale Modell, das man mitnehmen sollte:

- **Liveness** fragt: "Ist dieser Prozess irreparabel defekt?" Nur neu starten, wenn die Antwort Ja ist.
- **Readiness** fragt: "Ist dieser Prozess gerade jetzt bereit, eine Anfrage zu bearbeiten?" Aus der Rotation nehmen, wenn die Antwort Nein ist.
- **Startup** fragt: "Hat dieser Prozess seine Initialisierung abgeschlossen?" Keine Liveness- oder Readiness-Probes senden, bis die Antwort Ja ist.

Drei Fragen. Drei Endpoints. Drei Probes. Jede erledigt genau eine Aufgabe, mit Konsequenzen, die zur Antwort passen.

Sobald das steht, wird Kubernetes zu einem echten Sicherheitsnetz — und nicht zu etwas, das Vorfälle verschlimmert, indem es gesunde Pods mitten in einem Datenbankausfall neu startet.

---

*Fragen oder ein Problem mit den Beispielen gefunden? Eröffnen Sie ein Issue auf [GitHub](https://github.com/AdrianBailador/kubernetes-probes-dotnet).*
