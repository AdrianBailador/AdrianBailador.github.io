---
title: "HybridCache in .NET 9: Eine Caching-API, Stampede-Schutz inklusive"
summary: "IMemoryCache ist schnell, aber pro Server. IDistributedCache ist geteilt, aber langsam und voller Boilerplate. HybridCache in .NET 9 vereint beide in einer API — zweistufiges Caching, eingebauter Stampede-Schutz und Tag-Invalidierung. So setzt man es richtig ein."
date: "2026-06-02"
tags: ["dotnet", "csharp", "caching", "redis", "performance", "aspnetcore"]
---

![HybridCache in .NET 9: One Caching API, Stampede Protection Included – by Adrian Bailador Panero](hybrid-cache.png)

Eine Produktseite erhält 50.000 Anfragen pro Minute. Dahinter steckt eine Datenbankabfrage, die 200ms braucht. Man fügt `IMemoryCache` hinzu — eine Zeile — und die Latenz sinkt auf fast null. Deployment.

Dann wächst der Traffic, man skaliert auf drei Server hinter einem Load Balancer. Die Cache-Trefferquote bricht leise ein. Jeder Server führt seine eigene Kopie, jeder verfehlt unabhängig, und die Datenbank trägt die dreifache Last, die man eigentlich eliminiert zu haben glaubte. Also greift man zu `IDistributedCache` und Redis — und jetzt ist jeder Cache-Zugriff ein Netzwerk-Roundtrip, man schreibt Serialisierungscode von Hand, und an dem Tag, an dem ein beliebter Eintrag abläuft, verfehlen tausend gleichzeitige Anfragen in derselben Millisekunde und stürmen die Datenbank zu Boden.

Keiner der beiden Caches ist falsch. Sie lösen jeweils die eine Hälfte desselben Problems. Genau in der Lücke zwischen beiden lebt `HybridCache`.

Eingeführt in .NET 9, ist `HybridCache` eine einzige API, die auf beiden aufsetzt: eine schnelle In-Process-Schicht, gestützt von einer geteilten, verteilten Schicht, mit Stampede-Schutz und Serialisierung, die für einen erledigt werden. Dieser Artikel zeigt, wie man sie ohne Stolperfallen einsetzt.

## Die zwei Probleme, die sie löst

Vor dieser neuen API wählte man zwischen zwei Werkzeugen, jedes mit einer bekannten Schwäche.

**`IMemoryCache` ist pro Prozess.** Er ist extrem schnell — Objekte leben auf dem Heap, keine Serialisierung, kein Netzwerk. Aber jede Serverinstanz hat ihre eigene Kopie. Mit drei Instanzen hat man drei unabhängige Caches, drei unabhängige Fehlerquoten, und keine Möglichkeit, einen Eintrag über alle hinweg zu invalidieren. Er überlebt auch keinen Neustart.

**`IDistributedCache` ist geteilt, aber roh.** Redis (oder SQL Server, oder Postgres) gibt jeder Instanz die gleiche Sicht, überlebt Neustarts und skaliert horizontal. Die Kosten: jede Lesung durchquert das Netzwerk, man serialisiert und deserialisiert `byte[]` selbst, und — entscheidend — es gibt keinen Stampede-Schutz. Der klassische Boilerplate-Code sieht so aus:

```csharp
public async Task<Product?> GetProductAsync(int id, CancellationToken ct)
{
    var key = $"product:{id}";
    var cached = await _distributedCache.GetAsync(key, ct);

    if (cached is not null)
        return JsonSerializer.Deserialize<Product>(cached);

    // Cache-Miss. Das Gleiche passiert gerade jeder anderen gleichzeitigen Anfrage.
    var product = await _db.Products.FindAsync([id], ct);
    if (product is null) return null;

    var bytes = JsonSerializer.SerializeToUtf8Bytes(product);
    await _distributedCache.SetAsync(key, bytes,
        new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5) }, ct);

    return product;
}
```

Es funktioniert. Aber jeder Abruf deserialisiert, man wartet die Serialisierung selbst, und der „Cache-Miss"-Zweig hat keine Koordination — wenn der Eintrag unter Last abläuft, führt jeder gleichzeitige Aufrufer die Datenbankabfrage aus, serialisiert das Ergebnis und schreibt es zurück. Das ist ein **Cache-Stampede**, und es ist der Fehlermodus, der einen Dienst genau in dem Moment zum Absturz bringt, in dem er am meisten zu tun hat.

## Was HybridCache wirklich ist

`HybridCache` ist eine vereinheitlichte Abstraktion über beide Schichten:

1. **Zweistufiges Caching (L1 + L2).** L1 ist In-Process-Speicher — schnell, keine Serialisierung. L2 ist der konfigurierte `IDistributedCache` (Redis, SQL Server, Postgres). Eine Lesung prüft L1, dann L2, dann die Quelle. Ein berechneter Wert wird in beide geschrieben.
2. **Stampede-Schutz.** Für einen bestimmten Schlüssel führt nur ein gleichzeitiger Aufrufer die Factory aus. Alle anderen warten auf dieses eine Ergebnis. Die stürmende Herde wird zu einer einzigen Abfrage.
3. **Serialisierung für einen erledigt.** `string` und `byte[]` werden intern behandelt; alles andere nutzt standardmäßig `System.Text.Json`, austauschbar gegen protobuf, XML oder etwas anderes.
4. **Tag-basierte Invalidierung.** Gruppiere zusammengehörige Einträge unter Tags und invalidiere sie als Einheit.

Das wichtigste Detail vorab: **L2 ist optional.** Ohne registrierten `IDistributedCache` liefert `HybridCache` trotzdem In-Memory-Caching *und* Stampede-Schutz. Das allein macht es zu einer besseren Standardwahl als rohes `IMemoryCache` — selbst auf einem einzigen Server.

## Schritt 1: Einrichtung

Paket installieren:

```bash
dotnet add package Microsoft.Extensions.Caching.Hybrid
```

Dienst registrieren:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHybridCache();

var app = builder.Build();
```

Das ist das Minimum. Globale Standardwerte und Grenzen lassen sich bei der Registrierung konfigurieren:

```csharp
builder.Services.AddHybridCache(options =>
{
    options.MaximumPayloadBytes = 1024 * 1024; // 1 MB — größere Einträge werden nicht gecacht
    options.MaximumKeyLength = 1024;            // längere Schlüssel umgehen den Cache statt ihn zu sättigen

    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),       // Lebensdauer in L2
        LocalCacheExpiration = TimeSpan.FromMinutes(2) // Lebensdauer in L1
    };
});
```

`MaximumPayloadBytes` und `MaximumKeyLength` sind Schutzplanken, keine Empfehlungen. Ein überdimensionierter Payload wird protokolliert und *nicht gespeichert* — es wird keine Exception geworfen, er wird einfach stillschweigend nicht gecacht, ein Verhalten, das man kennen sollte, bevor man in Produktion ein „Warum wird das nicht gecacht?"-Rätsel debuggt.

## Schritt 2: Grundlegende Verwendung

Die gesamte API reduziert sich im Wesentlichen auf eine Methode: `GetOrCreateAsync`. Sie nimmt einen Schlüssel und eine Factory; ist der Schlüssel nicht gecacht, führt sie die Factory aus, speichert das Ergebnis und gibt es zurück.

```csharp
public class ProductService(HybridCache cache, AppDbContext db)
{
    public async Task<Product?> GetProductAsync(int id, CancellationToken ct = default)
    {
        return await cache.GetOrCreateAsync(
            $"product:{id}", // eindeutiger Schlüssel
            async token => await db.Products.FindAsync([id], token),
            cancellationToken: ct);
    }
}
```

Man vergleiche das mit dem `IDistributedCache`-Block von vorher. Keine manuelle Serialisierung, kein Miss-Zweig, kein `SetAsync`. Die Factory läuft nur bei einem echten Miss, und auch dann nur einmal pro Schlüssel, selbst unter gleichzeitiger Last.

Ein Hinweis zu Schlüsseln, direkt aus der Design-Guidance: baue sie mit Interpolation *inline* im Aufruf selbst (`$"product:{id}"`), verwende ein Trennzeichen, um Mehrdeutigkeit zu vermeiden (`order:42:123`, nicht `order42123`, was mit `order:421:23` kollidiert), und bringe **niemals** rohe Benutzereingaben direkt in einen Schlüssel ein. Nicht vertrauenswürdige Schlüssel sind ein Denial-of-Service-Vektor — ein Angreifer überflutet den Cache mit Müllschlüsseln und verdrängt alles, was wichtig ist.

## Schritt 3: Eintragsoptionen — Zwei Ablaufzeiten, nicht eine

Das ist die Stelle, an der Leute es falsch machen. `HybridCacheEntryOptions` hat zwei getrennte Ablaufzeiten, weil es zwei Ebenen gibt:

```csharp
var options = new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(30),         // wie lange er in L2 (verteilt) lebt
    LocalCacheExpiration = TimeSpan.FromMinutes(5) // wie lange er in L1 (diesem Server) lebt
};

return await cache.GetOrCreateAsync(
    $"product:{id}",
    async token => await db.Products.FindAsync([id], token),
    options,
    cancellationToken: ct);
```

`LocalCacheExpiration` sollte in der Regel **kürzer** sein als `Expiration`. Die Begründung: L1 ist pro Server und kann von einem anderen Server aus nicht invalidiert werden (dazu gleich mehr), daher soll sie relativ häufig von der geteilten L2-Schicht aktualisiert werden. Ein L1 von 5 Minuten über einem L2 von 30 Minuten bedeutet, dass jeder Server seiner lokalen Kopie für 5 Minuten vertraut und dann die geteilte Wahrheit erneut prüft — das begrenzt, wie veraltet eine einzelne Instanz werden kann, ohne bei jeder Anfrage die Datenbankkosten zu zahlen.

Setzt man beide zu lang, bleibt ein veralteter Wert pro Server hängen. Setzt man L1 auf null, wirft man den schnellen Pfad weg. Der Sweet Spot ist „L1 kurz genug, dass Veraltung akzeptabel ist, L2 lang genug, dass die Quelle selten getroffen wird."

## Schritt 4: Stampede-Schutz, das Kernfeature

Das ist der Grund, `HybridCache` einzusetzen, selbst wenn man nie einen verteilten Cache anfasst.

Man stelle sich vor, ein gefragter Schlüssel läuft ab, während 500 Anfragen pro Sekunde darauf treffen. Mit rohem `IMemoryCache` oder `IDistributedCache` sehen alle 500 Anfragen in diesem Fenster einen Miss, alle 500 führen die Factory aus (die Datenbankabfrage), und alle 500 schreiben das Ergebnis zurück. Die Datenbank bekommt 500 identische, teure Abfragen in einem Burst.

`HybridCache` reduziert das: Für einen bestimmten Schlüssel führt genau ein Aufrufer die Factory aus. Die anderen 499 warten auf die *gleiche* laufende Operation und erhalten deren Ergebnis. Eine Datenbankabfrage, nicht 500.

```csharp
// 500 gleichzeitige Aufrufer, gleicher Schlüssel, Eintrag ist gerade abgelaufen.
// HybridCache führt die Factory EINMAL aus. Der Rest wartet.
var product = await cache.GetOrCreateAsync(
    $"product:{id}",
    async token =>
    {
        // Dieser Rumpf läuft einmal, egal wie viele Aufrufer gleichzeitig eintrafen.
        return await db.Products.FindAsync([id], token);
    },
    cancellationToken: ct);
```

Eine Feinheit: Das `CancellationToken`, das die Factory erhält, ist das *kombinierte* Token aller Aufrufer, die auf diesen Schlüssel warten. Die Factory wird nur abgebrochen, wenn **alle** wartenden Aufrufer abgebrochen haben. Ein einzelner Aufrufer, der aufgibt, bricht nicht die Arbeit ab, die die anderen 499 noch brauchen — genau das gewünschte Verhalten.

## Schritt 5: Die verteilte Schicht (L2) hinzufügen

Alles oben funktioniert in-memory ohne zusätzliche Einrichtung. Um den Cache über Server hinweg zu teilen, registriert man einen `IDistributedCache` — `HybridCache` übernimmt ihn automatisch als L2. Mit Redis:

```bash
dotnet add package Microsoft.Extensions.Caching.StackExchangeRedis
```

```csharp
builder.Services.AddStackExchangeRedisCache(options =>
{
    options.Configuration = builder.Configuration.GetConnectionString("Redis");
});

builder.Services.AddHybridCache(options =>
{
    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(30),
        LocalCacheExpiration = TimeSpan.FromMinutes(5)
    };
});
```

Keine Änderungen am `GetProductAsync`-Code. Derselbe `GetOrCreateAsync`-Aufruf liest nun L1 → L2 → Quelle und schreibt durch beide Ebenen. Das ist der eigentliche Gewinn der Abstraktion: Man entwickelt gegen In-Memory-Caching und fügt Redis später hinzu, indem man einen Dienst registriert — ohne jede Änderung an den Aufrufstellen.

## Schritt 6: Invalidierung — nach Schlüssel und nach Tag

Wenn sich die zugrunde liegenden Daten ändern, verdrängt man explizit. Nach Schlüssel:

```csharp
public async Task UpdateProductAsync(Product product, CancellationToken ct = default)
{
    db.Products.Update(product);
    await db.SaveChangesAsync(ct);

    // Entfernt aus BEIDEN, L1 (dieser Server) und L2 (geteilt).
    await cache.RemoveAsync($"product:{product.Id}", ct);
}
```

Tags erlauben es, eine *Gruppe* von Einträgen auf einmal zu invalidieren. Man hängt sie beim Cachen an und verdrängt dann nach Tag:

```csharp
public async Task<Product?> GetProductAsync(int id, int categoryId, CancellationToken ct = default)
{
    var tags = new[] { "products", $"category:{categoryId}" };

    return await cache.GetOrCreateAsync(
        $"product:{id}",
        async token => await db.Products.FindAsync([id], token),
        new HybridCacheEntryOptions { Expiration = TimeSpan.FromMinutes(30) },
        tags,
        cancellationToken: ct);
}

// Invalidiert alle Produkte einer Kategorie in einem Aufruf:
await cache.RemoveByTagAsync($"category:{categoryId}", ct);

// Oder löscht alles (das reservierte Wildcard):
await cache.RemoveByTagAsync("*", ct);
```

Hier ist das entscheidende mentale Modell, das Leute überrascht: **Tag-Invalidierung ist *logisch*, nicht physisch.** Weder `IMemoryCache` noch `IDistributedCache` verstehen Tags, also löscht `RemoveByTagAsync` keine Einträge. Es vermerkt, dass alles mit diesem Tag nun *als Miss behandelt* werden soll. Die Bytes liegen weiterhin in Redis und im Speicher, bis sie natürlich ablaufen — aber die nächste Lesung eines getaggten Schlüssels sieht einen Miss und führt die Factory erneut aus. Funktional verhält es sich wie ein Löschen; operativ wird nichts aktiv bereinigt. Man sollte nicht erwarten, dass die Redis-Speichernutzung sofort beim Aufruf sinkt.

## Schritt 7: Serialisierung

Für L2 müssen Werte serialisiert werden. `string` und `byte[]` werden intern behandelt; alles andere nutzt standardmäßig `System.Text.Json`. Für die meisten Anwendungen ist das alles, was man braucht. Will man etwas Schnelleres oder Kompakteres — etwa protobuf — registriert man einen Serializer, verkettet an `AddHybridCache`:

```csharp
// Typspezifischer Serializer
builder.Services.AddHybridCache()
    .AddSerializer<ProductDto, ProductProtobufSerializer>();

// Oder eine allgemeine Factory, die viele Typen abdeckt
builder.Services.AddHybridCache()
    .AddSerializerFactory<ProtobufSerializerFactory>();
```

Der Serializer ist nur für die verteilte Ebene relevant — L1 speichert lebende Objekte. Das führt zu der einzigen Performance-Nuance, die man verstehen sollte.

## Performance: Objekt-Wiederverwendung

Standardmäßig deserialisiert `HybridCache` für jeden Aufrufer eine frische Instanz, analog dazu, wie sich `IDistributedCache` verhielt. Das ist der sichere Standard: getrennte Instanzen können nicht versehentlich mutablen Zustand über gleichzeitige Aufrufer hinweg teilen.

Ist der gecachte Typ aber wirklich unveränderlich, ist diese Deserialisierung pro Aufruf reine Verschwendung. Man kann `HybridCache` mitteilen, dass es sicher ist, dieselbe Instanz auszuhändigen, indem man zwei Dinge tut: den Typ `sealed` markieren und `[ImmutableObject(true)]` anwenden.

```csharp
using System.ComponentModel; // ImmutableObjectAttribute lebt hier

[ImmutableObject(true)]
public sealed record ProductDto(int Id, string Name, decimal Price);
```

Jetzt kann `HybridCache` die Kopie pro Aufruf überspringen und eine Instanz wiederverwenden, was CPU und Allokationen für große, stark genutzte Objekte reduziert. Das funktioniert nur, weil man versprochen hat, dass das Objekt niemals mutiert wird — bricht man dieses Versprechen, hat man einen Bug mit geteiltem mutablen Zustand über gleichzeitige Anfragen hinweg wieder eingeführt. Nutze es für DTOs und Value Objects, nicht für irgendetwas, das nach dem Cachen mutiert wird.

Für sehr heiße Pfade gibt es außerdem eine Überladung von `GetOrCreateAsync`, die einen expliziten *State* plus eine `static`-Lambda nimmt und so die Closure-Allokation vermeidet, die eine normale Lambda erfasst:

```csharp
return await cache.GetOrCreateAsync(
    $"product:{id}",
    (id, db),                              // State, explizit übergeben
    static async (state, token) =>         // static — erfasst nichts
        await state.db.Products.FindAsync([state.id], token),
    cancellationToken: ct);
```

Es ist umständlicher, und bei den meisten Code lohnt sich der Lesbarkeitsverlust nicht. Greife nur dazu, wenn ein Profiler zeigt, dass Allokationen auf diesem Pfad relevant sind — nicht standardmäßig.

## Die Falle, über die niemand spricht

Das zweistufige Design hat eine scharfe Kante, die einen irgendwann erwischt. **Invalidierung erreicht nur den aktuellen Server und L2 — sie berührt L1 auf anderen Servern nicht.**

Ruft man `RemoveAsync` (oder `RemoveByTagAsync`) auf Instanz A auf, leert das den lokalen Speicher von A und markiert den Eintrag im geteilten verteilten Cache als veraltet. Aber Instanzen B und C halten weiterhin ihre eigenen L1-Kopien und servieren sie, bis *ihre* `LocalCacheExpiration` abläuft. Unmittelbar nach einem Update können verschiedene Server also unterschiedliche Werte zurückgeben, für ein Fenster, das durch `LocalCacheExpiration` begrenzt ist.

Das ist der eigentliche Grund, `LocalCacheExpiration` kurz zu halten. Es ist die maximale Veraltung, die ein einzelner Server nach einer Invalidierung anderswo zeigen kann. Wenn die eigene Domäne dieses Fenster wirklich nicht tolerieren kann — Preisgestaltung während eines Flash-Sale, zum Beispiel — halte flüchtige Daten aus L1 heraus (verlasse dich nur auf L2) oder invalidiere über ein Backplane, das die Verdrängung an jede Instanz weiterleitet. Für die überwältigende Mehrheit lesestarker Daten ist ein kurzes L1-Fenster ein guter Kompromiss.

Das ist eine dokumentierte, bewusste Einschränkung und kein Versehen — die offizielle Dokumentation sagt klar, dass „der In-Memory-Cache auf anderen Servern" von einer Invalidierung „nicht betroffen ist". Die L1/L2-Trennung ist so gestaltet, dass ein hinreichend leistungsfähiges L2-Backend eines Tages Invalidierungsnachrichten an den lokalen Cache jedes Knotens senden *könnte* — ein Backplane, dieselbe Idee, die SignalR nutzt, um Nachrichten über Instanzen hinweg zu verteilen. Mit .NET 9 ist diese Weiterleitung noch nicht standardmäßig eingebaut, daher ist die Regel „kurzes `LocalCacheExpiration`" heute das praktische Sicherheitsnetz. Die Form der API lässt die Tür für eine spätere transparente Invalidierung über Knoten hinweg offen.

## Häufige Fehler

### Fehler 1: Benutzereingaben direkt in den Cache-Schlüssel einfügen

```csharp
// ❌ Nicht vertrauenswürdiger Schlüssel — ein DoS-Vektor
var key = $"search:{userProvidedQuery}";
await cache.GetOrCreateAsync(key, ...);
```

Ein Angreifer sendet Tausende einzigartiger Müllanfragen, jede erzeugt einen eigenen Eintrag, flutet den Cache und verdrängt die wichtigen Einträge. Hashe oder beschränke vom Benutzer abgeleitete Schlüsselteile, und verwende als Schlüssel nur Werte, die man kontrolliert oder gegen eine bekannte Menge validiert hat.

### Fehler 2: Identische L1- und L2-Ablaufzeiten

```csharp
// ❌ Kein Grund für zwei Ebenen, wenn sie gleichzeitig ablaufen
new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(10),
    LocalCacheExpiration = TimeSpan.FromMinutes(10)
};
```

Lebt L1 so lange wie L2, vertraut jeder Server seiner lokalen Kopie für die gesamte Lebensdauer und prüft die geteilte Ebene nie erneut — die serverübergreifende Veraltung dauert also die vollen 10 Minuten. Mache `LocalCacheExpiration` deutlich kürzer als `Expiration`. Das ist der Regler, auf dem das ganze Design beruht.

### Fehler 3: Erwarten, dass RemoveByTagAsync Speicher freigibt

```csharp
// ❌ Dies aufrufen und auf den Redis-Speicher schauen, in der Erwartung, dass er sinkt
await cache.RemoveByTagAsync("products");
```

Tag-Invalidierung ist logisch. Einträge werden beim nächsten Lesen *als* Misses behandelt, aber nicht physisch bereinigt — sie laufen nach ihrem eigenen Zeitplan ab. Sie verhindert korrekt, dass veraltete Daten ausgeliefert werden; sie gewinnt keinen Speicherplatz auf der Stelle zurück.

### Fehler 4: Instanzen eines mutablen Typs wiederverwenden

```csharp
// ❌ Mutabler Typ als wiederverwendbar markiert — gleichzeitige Aufrufer teilen eine Instanz
[ImmutableObject(true)]
public sealed class CartDto
{
    public List<string> Items { get; set; } = []; // mutabel!
}
```

`[ImmutableObject(true)]` ist ein Versprechen, das man der Laufzeit gibt, nicht etwas, das sie überprüft. Wird das „unveränderliche" Objekt tatsächlich mutiert, teilen sich alle gleichzeitigen Aufrufer jetzt dieselbe Instanz und konkurrieren auf ihr. Wende es nur auf Typen an, die sich wirklich nicht ändern können — Records mit init-only-Membern, Value Objects, eingefrorene Collections.

### Fehler 5: Negative Ergebnisse die lange TTL erben lassen

```csharp
// ❌ Ein null-Ergebnis wird mit der GLEICHEN langen TTL gecacht wie ein echtes Produkt
async token => await db.Products.FindAsync([id], token); // liefert null für eine fehlende id
```

Das ist das Gegenteil von dem, was die meisten annehmen. `HybridCache` cacht, was auch immer die Factory zurückgibt — `null` eingeschlossen — mit den *gleichen* Eintragsoptionen wie ein gültiger Treffer. Für wiederholte Abfragen einer einzelnen fehlenden id ist das tatsächlich in Ordnung: die Datenbank wird nicht erneut abgefragt. Die Gefahr ist ein *Scan*. Ein Client (oder ein Angreifer), der Tausende nicht existierender ids anfragt, füllt beide Ebenen mit `null`-Einträgen, jeder für die volle 30-Minuten-TTL festgepinnt, und verdrängt dabei die Einträge, die wirklich wichtig sind, um Platz für nichts zu machen.

Der Haken ist, dass `GetOrCreateAsync` seine Optionen *bevor* die Factory läuft wählt, sodass man einem `null`-Ergebnis innerhalb desselben Aufrufs nicht nativ eine kürzere TTL geben kann. Negatives Caching muss eine bewusste Strategie sein, nicht etwas, das man blind standardmäßig akzeptiert:

- **Eingabe zuerst validieren** — die id gegen einen bekannten Bereich oder eine bekannte Menge prüfen, bevor sie überhaupt den Cache erreicht, damit Müll nie gespeichert wird.
- **Leere Ergebnisse explizit behandeln** — statt ein rohes `null` zu cachen, `RemoveAsync` für den Schlüssel ausführen, wenn man weiß, dass er fehlt, oder über `SetAsync` einen kurzlebigen Platzhalter mit eigener kurzer Ablaufzeit speichern.

Der Punkt ist, zu entscheiden, was mit „nicht gefunden" passiert — und es nicht still und heimlich die Lebensdauer erben zu lassen, die man für echte Daten gewählt hat.

## Fazit

`HybridCache` ist keine kleine Annehmlichkeit gegenüber den alten APIs — es schließt genau die Lücke, die Caching in verteilten .NET-Anwendungen fehleranfällig machte. `IMemoryCache` gab Geschwindigkeit ohne Teilung. `IDistributedCache` gab Teilung ohne Geschwindigkeit, Stampede-Schutz oder Ergonomie. `HybridCache` gibt ein schnelles L1, gestützt von einem geteilten L2, eine Abfrage pro Schlüssel unter Last statt einer Herde, Serialisierung inklusive und Tags für Gruppeninvalidierung — hinter einem einzigen `GetOrCreateAsync`-Aufruf.

Der Adoptionspfad ist ungewöhnlich sauber. Beginne mit `AddHybridCache()` und nichts weiter: Selbst ohne verteilten Cache erhält man In-Memory-Caching plus Stampede-Schutz, was bereits ein klares Upgrade gegenüber rohem `IMemoryCache` ist. Wenn man horizontal skaliert, registriert man einen Redis-`IDistributedCache`, und die Aufrufstellen ändern sich nicht. `LocalCacheExpiration` justieren, um serverweise Veraltung zu begrenzen, unveränderliche DTOs als wiederverwendbar markieren — und man hat eine Caching-Schicht, die unter der Art von Last standhält, die bei allem anderen die Nähte aufreißt.

Die Features, die früher Handarbeit waren — der Miss-Zweig, die Serialisierung, die Koordination, die eine Stampede verhindert — sind jetzt Aufgabe der Bibliothek. Das ist der ganze Punkt.

---

*Vollständiger Quellcode: [github.com/AdrianBailador/hybrid-cache-dotnet](https://github.com/AdrianBailador/hybrid-cache-dotnet)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/hybrid-cache-dotnet/issues).*
