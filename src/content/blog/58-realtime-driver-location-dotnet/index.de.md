---
title: "Echtzeit-Standortverfolgung von Fahrern in .NET: Redis GEO, State-Buffer und SignalR"
summary: "Uber verarbeitet jede Sekunde Millionen von GPS-Updates. So baut man in .NET dieselbe Echtzeit-Standortverfolgung — vom Fahrer-Update bis zur Karte des Fahrgasts — mit Redis GEO, einem mutablen State-Buffer und SignalR."
date: "2026-05-11"
tags: ["dotnet", "csharp", "redis", "signalr", "architecture", "production"]
series: "Entwurf eines Uber-ähnlichen Systems in .NET"
seriesPart: 1
---

![Real-time Driver Location Tracking in .NET – by Adrian Bailador Panero](realtime-driver-location.png)

Alle vier Sekunden sendet jeder aktive Uber-Fahrer seine GPS-Koordinaten an einen Server.

Zur Spitzenzeit sind das rund 5 Millionen Updates pro Minute — noch bevor man die Fahrgäste mitzählt, die ihrem Fahrer live auf einer Karte beim Fahren zusehen. Die Standort-Pipeline ist der Herzschlag der gesamten Plattform. Wird sie langsam, geraten Fahrer und Fahrgäste aus dem Takt. Fällt sie aus, ist die App faktisch nutzlos.

So etwas in .NET zu bauen ist eine gute Übung darin, zu erkennen, wann man *nicht* zu einer Datenbank greifen sollte. Standortdaten sind hochfrequent, kurzlebig und geospatial. Eine relationale Datenbank würde unter dieser Schreiblast zusammenbrechen. Was man braucht, ist Redis.

Dies ist der erste Artikel einer Miniserie über den Entwurf eines Uber-ähnlichen Systems in .NET. Hier bauen wir die Standortverfolgungs-Pipeline. In den nächsten zwei Artikeln behandeln wir die Zustandsmaschine der Fahrt und das vollständige Systemdesign.

## Das Problem in konkreten Zahlen

Bevor man Code schreibt, hilft es, die Zahlen greifbar zu machen:

- **5 Millionen aktive Fahrer** zur Spitzenzeit, jeder sendet alle 4 Sekunden ein GPS-Update
- **~1,25 Millionen Schreibvorgänge pro Sekunde** auf der Redis-Ebene
- **Fahrgäste**, die einen sich bewegenden Punkt auf einer Karte beobachten — Updates sollen sich sofort anfühlen (unter 1 Sekunde Latenz)
- **Fahrer-Matching** — wenn ein Fahrgast eine Fahrt anfragt, muss das System innerhalb von Millisekunden verfügbare Fahrer in einem Radius finden

Eine naive Implementierung speichert jedes Update in einer SQL-Tabelle. Nach zwei Minuten Last wird daraus eine Tabelle mit 150 Millionen Zeilen und einer Schreibwarteschlange, die bis zum Horizont reicht. Das ist nicht der Flaschenhals, den man um 23 Uhr debuggen möchte.

Die Architektur, die wir statt dessen bauen:

![Architecture – by Adrian Bailador Panero](diagram.png)
## Schritt 1: Das Standort-Update modellieren

Einfach halten. Ein Standort-Update ist eine schlanke Nachricht:

```csharp
public record LocationUpdate(
    string DriverId,
    double Latitude,
    double Longitude,
    DateTimeOffset Timestamp);
```

Der Fahrer sendet das alle vier Sekunden. Wir speichern hier keinen Verlauf — das ist ein separates Anliegen für Analytics. Was wir speichern, ist die *aktuelle Position*.

## Schritt 2: Der Location-State-Buffer

Der erste Instinkt hier ist, eine Queue zu verwenden — `Channel<T>`, einen Message-Bus, etwas, das Updates hält, bis sie verarbeitet werden können. Dieser Instinkt ist für dieses Problem falsch.

Eine Queue impliziert, dass jedes Element zählt. Bei der Standortverfolgung zählt nur die *neueste* Position pro Fahrer. Sendet ein Fahrer 10 Updates, während der Prozessor beschäftigt ist, sind 9 davon Rauschen — man braucht nur das aktuellste. Eine Queue behält alle 10 und verarbeitet sie in Reihenfolge; bis sie Update 10 erreicht, verarbeitet sie Geschichte, nicht die Gegenwart.

Das richtige Modell ist mutabler Zustand pro Fahrer. Ein `ConcurrentDictionary<string, LocationUpdate>`, bei dem jedes Schreiben einfach den vorherigen Wert überschreibt:

```csharp
public class LocationStateBuffer
{
    private readonly ConcurrentDictionary<string, LocationUpdate> _latest = new();
    private readonly ConcurrentDictionary<string, byte> _dirty = new();

    public void Update(LocationUpdate update)
    {
        _latest[update.DriverId] = update;
        _dirty[update.DriverId] = 0;
    }

    public IReadOnlyList<LocationUpdate> TakeSnapshot()
    {
        var snapshot = new List<LocationUpdate>();
        foreach (var driverId in _dirty.Keys.ToArray())
        {
            if (_dirty.TryRemove(driverId, out _) && _latest.TryGetValue(driverId, out var update))
                snapshot.Add(update);
        }
        return snapshot;
    }
}
```

Die `_dirty`-Menge verfolgt, welche Fahrer seit dem letzten Flush Updates gesendet haben. `TakeSnapshot` gibt nur diese Fahrer zurück — hat sich ein Fahrer nicht bewegt, gibt es nichts nach Redis zu schreiben. Das bedeutet, der Flush ist proportional zur Aktivität, nicht zur Gesamtzahl der Fahrer.

Die Schreibvorgänge am Endpoint sind O(1) und blockieren nie, unabhängig davon, was der Hintergrundprozessor gerade tut:

```csharp
app.MapPost("/drivers/{driverId}/location", (
    string driverId,
    LocationUpdateRequest request,
    LocationStateBuffer buffer) =>
{
    buffer.Update(new LocationUpdate(driverId, request.Latitude, request.Longitude, DateTimeOffset.UtcNow));
    return Results.Accepted();
});
```

Kein Überlauf. Keine veralteten Updates, die neuere blockieren. Natürliche Ratenbegrenzung inklusive — sendet ein Fahrer 10 Updates zwischen zwei Flushes, erfolgt nur 1 Redis-Schreibvorgang.

## Schritt 3: Redis GEO

Redis hat einen nativen geospatialen Datentyp, gestützt von Sorted Sets. Die wichtigsten Befehle:

- `GEOADD key longitude latitude member` — speichert oder aktualisiert eine Position
- `GEOSEARCH key FROMMEMBER member BYRADIUS radius unit` — findet alle Mitglieder innerhalb eines Radius
- `GEOPOS key member` — holt die aktuelle Position eines Mitglieds

In StackExchange.Redis:

```csharp
public class RedisLocationStore
{
    private readonly IDatabase _db;
    private const string DriversKey = "drivers:locations";

    public RedisLocationStore(IConnectionMultiplexer redis)
    {
        _db = redis.GetDatabase();
    }

    public async Task UpdateAsync(LocationUpdate update)
    {
        await _db.GeoAddAsync(DriversKey, new GeoEntry(
            longitude: update.Longitude,
            latitude: update.Latitude,
            member: update.DriverId));
    }

    public async Task<IEnumerable<NearbyDriver>> FindNearbyAsync(
        double latitude,
        double longitude,
        double radiusKm)
    {
        var results = await _db.GeoSearchAsync(
            DriversKey,
            longitude, latitude,
            new GeoSearchCircle(radiusKm, GeoUnit.Kilometers),
            options: GeoRadiusOptions.WithDistance | GeoRadiusOptions.WithCoordinates);

        return results.Select(r => new NearbyDriver(
            DriverId: r.Member.ToString(),
            DistanceKm: r.Distance ?? 0,
            Latitude: r.Position?.Latitude ?? 0,
            Longitude: r.Position?.Longitude ?? 0));
    }
}

public record NearbyDriver(string DriverId, double DistanceKm, double Latitude, double Longitude);
```

`GEOSEARCH` gibt Fahrer nach Entfernung sortiert zurück und ist schnell genug, um bei jeder Fahrgastanfrage abgefragt zu werden — es läuft in O(N+log(M)), wobei N die Größe der Ergebnismenge ist, nicht die Gesamtzahl der Fahrer.

Ein wichtiger Hinweis: Redis GEO speichert Positionen als komprimierte Floats, daher gibt es einen kleinen Präzisionsverlust (~0,6 mm Fehler). Für die Navigation ist das irrelevant. Entscheidend ist, dass eine `GEOSEARCH`, die die 10 nächstgelegenen Fahrer innerhalb von 5 km zurückgibt, selbst bei Millionen gespeicherter Positionen in unter einer Millisekunde abgeschlossen ist.

## Schritt 4: Der Hintergrundprozessor

Der `BackgroundService` leert den State-Buffer alle 500ms per `PeriodicTimer` nach Redis:

```csharp
public class LocationProcessorService : BackgroundService
{
    private readonly LocationStateBuffer _buffer;
    private readonly ILocationStore _store;
    private readonly IHubContext<DriverLocationHub> _hub;
    private readonly ILogger<LocationProcessorService> _logger;

    private static readonly TimeSpan FlushInterval = TimeSpan.FromMilliseconds(500);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(FlushInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var updates = _buffer.TakeSnapshot();
            if (updates.Count == 0) continue;

            foreach (var update in updates)
            {
                try
                {
                    await _store.UpdateAsync(update);

                    await _hub.Clients
                        .Group($"watching:{update.DriverId}")
                        .SendAsync("DriverMoved", new
                        {
                            update.DriverId,
                            update.Latitude,
                            update.Longitude,
                            update.Timestamp
                        }, stoppingToken);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Failed flushing location for driver {DriverId}", update.DriverId);
                }
            }
        }
    }
}
```

`PeriodicTimer` ist die idiomatische .NET-6+-Art, periodische Arbeit in einem Hosted Service auszuführen — er driftet nicht (jeder Tick wird ab dem Start des vorherigen Ticks gemessen, nicht ab dessen Ende), und Abbruch wird automatisch gehandhabt.

Jeder Flush betrifft nur Fahrer, die seit dem letzten Tick Updates gesendet haben. Hat sich kein Fahrer bewegt, gibt `TakeSnapshot` eine leere Liste zurück, und die Schleife überspringt sofort. Der Redis-Schreibvorgang und der SignalR-Push sind unabhängig voneinander — ein fehlgeschlagener Push blockiert das Redis-Update nicht, und eine einzelne verpasste UI-Benachrichtigung ist für den Fahrgast unsichtbar.

## Schritt 5: SignalR-Hub

Der Fahrgast öffnet eine WebSocket-Verbindung, wenn er eine Fahrt verfolgt. Er tritt einer Gruppe bei, die nach dem Fahrer benannt ist, den er verfolgt:

```csharp
public class DriverLocationHub : Hub
{
    public async Task WatchDriver(string driverId)
    {
        // Zuerst eine vorherige Gruppe verlassen
        var previousDriver = Context.Items["watchingDriver"] as string;
        if (previousDriver is not null)
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"watching:{previousDriver}");

        await Groups.AddToGroupAsync(Context.ConnectionId, $"watching:{driverId}");
        Context.Items["watchingDriver"] = driverId;
    }

    public async Task StopWatching()
    {
        var driverId = Context.Items["watchingDriver"] as string;
        if (driverId is not null)
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"watching:{driverId}");
    }
}
```

Auf der Client-Seite (minimales TypeScript):

```typescript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubs/driver-location")
    .withAutomaticReconnect()
    .build();

connection.on("DriverMoved", (data) => {
    updateDriverMarker(data.driverId, data.latitude, data.longitude);
});

await connection.start();
await connection.invoke("WatchDriver", driverId);
```

Das `withAutomaticReconnect()` ist entscheidend: Mobilverbindungen brechen ständig ab. Ohne es bleibt dem Fahrgast nach einem kurzen Netzwerkaussetzer eine eingefrorene Karte ohne jeden Hinweis, dass etwas nicht stimmt.

## Schritt 6: Alles verdrahten

```csharp
var builder = WebApplication.CreateBuilder(args);

// Redis
var redis = await ConnectionMultiplexer.ConnectAsync(builder.Configuration["Redis:ConnectionString"]!);
builder.Services.AddSingleton<IConnectionMultiplexer>(redis);
builder.Services.AddSingleton<ILocationStore, RedisLocationStore>();

// Location-State-Buffer — mutabler Zustand pro Fahrer, periodisch geflusht
builder.Services.AddSingleton<LocationStateBuffer>();

// SignalR — .AddStackExchangeRedis(...) hinzufügen bei horizontaler Skalierung
builder.Services.AddSignalR();

// Hintergrundprozessor
builder.Services.AddHostedService<LocationProcessorService>();

var app = builder.Build();

app.MapPost("/drivers/{driverId}/location", (
    string driverId,
    LocationUpdateRequest request,
    LocationStateBuffer buffer) =>
{
    buffer.Update(new LocationUpdate(driverId, request.Latitude, request.Longitude, DateTimeOffset.UtcNow));
    return Results.Accepted();
});

app.MapHub<DriverLocationHub>("/hubs/driver-location");

app.MapGet("/drivers/nearby", async (
    double lat, double lon, double radius,
    ILocationStore store) =>
{
    var drivers = await store.FindNearbyAsync(lat, lon, radius);
    return Results.Ok(drivers);
});

app.Run();
```

## Mit Skalierung umgehen

Die Einzelinstanz-Version oben funktioniert gut bis zu ein paar Tausend gleichzeitigen Fahrern. Wenn man horizontal skalieren muss, ändern sich zwei Dinge:

**Das SignalR-Backplane.** Standardmäßig sendet SignalR nur an Verbindungen auf derselben Serverinstanz. Mit mehreren Instanzen erreicht ein Fahrer-Update, das an Instanz A ankommt, keinen Fahrgast, der mit Instanz B verbunden ist. Die Lösung ist ein Redis-Backplane:

```csharp
builder.Services.AddSignalR()
    .AddStackExchangeRedis(builder.Configuration["Redis:ConnectionString"]!);
```

Eine Zeile, und SignalR nutzt Redis Pub/Sub, um Nachrichten über alle Instanzen zu verteilen.

**Der State-Buffer ist pro Instanz.** `LocationStateBuffer` ist im Speicher — er überlebt keine Neustarts und erstreckt sich nicht über Instanzen. Für diesen Anwendungsfall ist das in Ordnung: Fahrer senden ihre Position alle 4 Sekunden erneut, sodass sich der Buffer nach einem Neustart innerhalb von Sekunden wieder auffüllt, ohne für den Nutzer sichtbare Auswirkungen.

## Was Uber tatsächlich tut

Ubers echte Architektur ist komplexer — sie verwenden ein eigenes geospatiales Sharding-System namens H3 (hexagonale hierarchische geospatiale Indexierung), partitionieren Fahrer-Updates nach Stadt und Region und verarbeiten Standortdaten über eine Streaming-Pipeline (Apache Kafka → Flink). Ihr Dispatch-System ist ein separater Dienst mit eigenem Matching-Algorithmus.

Was wir gebaut haben, erfasst die wesentliche Form: einen schnellen Schreibpfad, der nicht auf Persistenz wartet, einen geospatialen Redis-Index, der „Wer ist in der Nähe?" in Millisekunden beantwortet, und einen WebSocket-Kanal, der die Karte des Fahrgasts live hält.

Die Unterschiede liegen in Skalierung und operativer Komplexität, nicht in der architektonischen Richtung. Die Bausteine sind dieselben.

## Häufige Fehler

### Fehler 1: Standort direkt nach SQL schreiben

```csharp
// ❌ Jedes GPS-Update trifft die Datenbank
await _dbContext.DriverLocations.AddAsync(new DriverLocation
{
    DriverId = update.DriverId,
    Latitude = update.Latitude,
    Longitude = update.Longitude,
    Timestamp = update.Timestamp
});
await _dbContext.SaveChangesAsync();
```

Das funktioniert in der Entwicklung und bricht in Produktion zusammen. Standort ist ein flüchtiges Datum — man braucht nur die aktuelle Position, nicht jede Position. Braucht man Verlauf für Analytics, schreibt man asynchron in einen Zeitreihenspeicher oder einen Append-only-Stream, nicht inline im Request-Pfad.

### Fehler 2: Den HTTP-Thread auf Redis blockieren

```csharp
// ❌ Die Fahreranfrage blockiert, bis Redis den Schreibvorgang bestätigt
await _redis.GeoAddAsync(DriversKey, new GeoEntry(lon, lat, driverId));
return Results.Ok();
```

Redis ist schnell, aber Netzwerk-I/O zu jeder Fahreranfrage hinzuzufügen serialisiert den eigenen Durchsatz. Der State-Buffer entkoppelt die HTTP-Antwortzeit von der Redis-Schreibzeit — der Fahrer bekommt in Mikrosekunden ein `202`, und Redis zieht beim nächsten Flush-Tick nach.

### Fehler 3: Eine Queue verwenden, wenn man mutablen Zustand braucht

```csharp
// ❌ Der Channel reiht jedes Update ein — verarbeitet veraltete Positionen
Channel.CreateBounded<LocationUpdate>(new BoundedChannelOptions(10_000)
{
    FullMode = BoundedChannelFullMode.DropOldest
});
```

Eine Queue mit `DropOldest` verwirft unter Last unvorhersehbar und verarbeitet Zwischenpositionen, die bereits veraltet sind, bis der Consumer sie erreicht. Standortverfolgung ist ein Zustandsproblem, kein Message-Passing-Problem. Modelliere es als Zustand.

### Fehler 4: Eine SignalR-Gruppe pro Fahrt statt pro Fahrer

```csharp
// ❌ Die Gruppe nach der Fahrt benennen
await Groups.AddToGroupAsync(connectionId, $"trip:{tripId}");
```

Fahrt-IDs ändern sich bei Wiederholungen und Neuzuweisungen. Fahrer-IDs nicht. Benenne die Gruppe nach dem Fahrer, dann tritt der Fahrgast bei/verlässt sie, wenn sich die Zuweisung ändert.

### Fehler 5: Das Backplane beim Skalieren von SignalR vergessen

```csharp
// ❌ Mehrere Instanzen, kein Backplane
// Fahrer-Updates kommen an Instanz A an, der Fahrgast ist mit Instanz B verbunden
// → die Karte des Fahrgasts friert ein
builder.Services.AddSignalR(); // .AddStackExchangeRedis(...) fehlt
```

Das ist der häufigste Produktionsfehler bei SignalR-Deployments. Alles funktioniert in der Entwicklung auf einer einzigen Instanz und bricht beim Skalieren auf zwei still und heimlich zusammen.

## Fazit

Die Standortverfolgungs-Pipeline ist ein gutes Beispiel dafür, die Abstraktion zum Problem passend zu machen. GPS-Updates sind hochfrequent, kurzlebig und geospatial — also modellieren wir sie als mutablen Zustand (keine Queue), indexieren sie in Redis GEO (keine relationale Tabelle) und pushen Änderungen in Echtzeit per SignalR (kein Polling).

Nichts davon erforderte ein schweres Framework oder einen Doktortitel in verteilten Systemen. Es ist ein `ConcurrentDictionary`, ein Redis-Sorted-Set und eine WebSocket-Gruppe — Standard-.NET-Primitiven, zusammengesetzt, um ein wirklich schwieriges Skalierungsproblem zu lösen.

Im nächsten Artikel bauen wir die Zustandsmaschine der Fahrt: wie eine Fahrt von `Requested` zu `Completed` übergeht, wie man gleichzeitige Zustandsübergänge handhabt und wie man den Lebenszyklus mit EF Core persistiert.

---

*Teil 1 der Serie [Entwurf eines Uber-ähnlichen Systems in .NET](#).*

*Vollständiger Quellcode: [github.com/AdrianBailador/realtime-driver-location-dotnet](https://github.com/AdrianBailador/realtime-driver-location-dotnet)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/realtime-driver-location-dotnet/issues).*
