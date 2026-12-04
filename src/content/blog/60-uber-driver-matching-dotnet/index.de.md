---
title: "Uber-ähnliches System in .NET: Fahrer-Matching, Surge Pricing und der vollständige Anfrageablauf"
summary: "Wir haben die Standort-Pipeline und die Zustandsmaschine der Fahrt gebaut. Jetzt verbinden wir sie: den nächsten verfügbaren Fahrer finden, Surge Pricing berechnen und den vollständigen Lebenszyklus von der Fahrgastanfrage bis zur abgeschlossenen Fahrt nachvollziehen."
date: "2026-05-25"
tags: ["dotnet", "csharp", "redis", "efcore", "architecture", "production"]
series: "Entwurf eines Uber-ähnlichen Systems in .NET"
seriesPart: 3
---

![Uber-like System in .NET: Driver Matching, Surge Pricing and the Complete Request Flow – by Adrian Bailador Panero](uber-driver-matching.png)

Ein Fahrgast öffnet die App und tippt auf „Anfordern". In den nächsten zwei Sekunden muss das System herausfinden, welchem der Hunderte nahegelegenen Fahrer die Fahrt angeboten wird, einen Preis berechnen, der die aktuelle Nachfrage widerspiegelt, und das Angebot senden — alles, bevor dem Fahrgast die Geduld ausgeht.

Das meiste, was das schwierig macht, sind nicht die einzelnen Teile. Es ist, sie zu verbinden. Die Standort-Pipeline weiß nichts von Fahrten. Die Zustandsmaschine der Fahrt weiß nichts von Fahrern. Surge Pricing weiß nichts von beiden. Sie unter Last zusammenarbeiten zu lassen, ohne Races oder veraltete Daten — das ist das eigentliche technische Problem.

Dies ist Teil 3 der Serie Entwurf eines Uber-ähnlichen Systems in .NET. In [Teil 1](/blog/58-realtime-driver-location-dotnet) haben wir die Echtzeit-Standortverfolgung mit Redis GEO und SignalR gebaut. In [Teil 2](/blog/59-trip-state-machine-dotnet) haben wir den Fahrt-Lebenszyklus mit Zustandsmaschinen und EF Core modelliert. Hier bauen wir das Fahrer-Matching, Surge Pricing, und verfolgen den vollständigen Anfrageablauf von Anfang bis Ende.

## Die vollständige Architektur

Vor dem Code das Bild:

![Complete architecture – by Adrian Bailador Panero](diagram-serie3.png)

Der Anfrageablauf auf hoher Ebene:
1. Fahrgast fordert eine Fahrt an → Tarifschätzung mit angewendetem Surge
2. System fragt Redis GEO nach verfügbaren Fahrern in der Nähe ab
3. Fahrer werden bewertet und gerankt; der beste Kandidat erhält das Angebot
4. Fahrer akzeptiert → Fahrt durchläuft ihre Zustandsmaschine
5. Fahrt wird abgeschlossen → Zahlung löst aus, Fahrer wird zurück in den Pool entlassen

Jeder Schritt ist unabhängig genug, um separat getestet und deployt zu werden. Die Zustandsmaschine aus Teil 2 ist das Rückgrat — alles andere verbindet sich damit über Domain Events oder direkte Aufrufe.

## Schritt 1: Verfügbarkeitsstatus des Fahrers

Die Standort-Pipeline aus Teil 1 weiß, *wo* Fahrer sind. Das Fahrer-Matching muss wissen, *welche* Fahrer verfügbar sind. Das sind getrennte Belange, die sich Redis teilen.

```csharp
public enum DriverStatus
{
    Offline,
    Available,
    OnTrip,
    Busy
}

public class DriverAvailabilityService
{
    private readonly IDatabase _redis;
    private const string StatusKeyPrefix = "driver:status:";
    private const string AvailableSet = "drivers:available";

    public DriverAvailabilityService(IConnectionMultiplexer redis)
        => _redis = redis.GetDatabase();

    public async Task SetAvailableAsync(string driverId)
    {
        await _redis.StringSetAsync($"{StatusKeyPrefix}{driverId}", "Available");
        await _redis.SetAddAsync(AvailableSet, driverId);
    }

    public async Task SetOnTripAsync(string driverId)
    {
        await _redis.StringSetAsync($"{StatusKeyPrefix}{driverId}", "OnTrip");
        await _redis.SetRemoveAsync(AvailableSet, driverId);
    }

    public async Task SetOfflineAsync(string driverId)
    {
        await _redis.StringSetAsync($"{StatusKeyPrefix}{driverId}", "Offline");
        await _redis.SetRemoveAsync(AvailableSet, driverId);
    }

    public async Task<bool> IsAvailableAsync(string driverId)
    {
        var status = await _redis.StringGetAsync($"{StatusKeyPrefix}{driverId}");
        return status == "Available";
    }
}
```

`drivers:available` ist ein Redis-Set von Fahrer-IDs. Geht ein Fahrer online, wird seine ID hinzugefügt; akzeptiert er eine Fahrt oder geht offline, wird sie entfernt. Die Verfügbarkeitsprüfung ist O(1). Die Schnittmenge aus dem Set und dem GEO-Abfrageergebnis ist der Kern des Matchings.

## Schritt 2: Verfügbare Fahrer in der Nähe finden

Redis GEO speichert Fahrerpositionen. `GEOSEARCH` gibt Fahrer innerhalb eines Radius, nach Entfernung sortiert, zurück. Die Matching-Abfrage schneidet dieses Ergebnis mit dem Verfügbarkeits-Set:

```csharp
public class DriverMatchingService
{
    private readonly IDatabase _redis;
    private readonly DriverAvailabilityService _availability;
    private const string GeoKey = "drivers:geo";

    public DriverMatchingService(
        IConnectionMultiplexer redis,
        DriverAvailabilityService availability)
    {
        _redis = redis.GetDatabase();
        _availability = availability;
    }

    public async Task<IReadOnlyList<DriverCandidate>> FindNearbyAsync(
        double pickupLat,
        double pickupLon,
        double radiusKm,
        int maxResults = 10)
    {
        var geoResults = await _redis.GeoSearchAsync(
            GeoKey,
            new GeoSearchCircle(pickupLon, pickupLat, radiusKm, GeoUnit.Kilometers),
            order: Order.Ascending,
            count: maxResults * 3); // holt mehr als benötigt, um nicht verfügbare auszugleichen

        var candidates = new List<DriverCandidate>();

        foreach (var result in geoResults)
        {
            var driverId = result.Member.ToString();

            if (!await _availability.IsAvailableAsync(driverId))
                continue;

            candidates.Add(new DriverCandidate(
                DriverId: driverId,
                DistanceKm: result.Distance ?? double.MaxValue));

            if (candidates.Count >= maxResults)
                break;
        }

        return candidates;
    }
}

public record DriverCandidate(string DriverId, double DistanceKm);
```

`maxResults * 3` von Redis zu holen und clientseitig zu filtern vermeidet einen Roundtrip pro Fahrer für die Verfügbarkeitsprüfung. Der Trade-off: Sind die meisten nahegelegenen Fahrer nicht verfügbar (Surge-Szenario), könnte man Kandidaten am Rand des Radius verpassen. Für ein Produktionssystem würde man den Suchradius dynamisch erweitern, statt einen festen Multiplikator zu holen.

**Produktionshinweis — Rückfall-Radius:** Der `* 3`-Multiplikator ist bei Spitzennachfrage brüchig. An einem Freitagabend nach einem Konzert können 95% der nahegelegenen Fahrer `OnTrip` sein. Redis gibt 30 Ergebnisse zurück, alle nicht verfügbar, und die Methode gibt eine leere Liste zurück, obwohl freie Fahrer 6 km entfernt existieren. Die Produktionslösung ist eine erweiternde Suchschleife: Liefert die erste Abfrage weniger Kandidaten als benötigt, wird der Radius vergrößert und erneut abgefragt — bis genug Kandidaten vorliegen oder ein maximaler Radius-Schwellenwert erreicht ist.

## Schritt 3: Fahrer bewerten und ranken

Entfernung allein ist ein schwaches Signal. Ein Fahrer 500 Meter entfernt mit einer Bewertung von 3,2 ist ein schlechteres Match als ein Fahrer 800 Meter entfernt mit 4,8. Die Bewertungsfunktion gewichtet die relevanten Faktoren:

```csharp
public class DriverScoringService
{
    public IReadOnlyList<ScoredDriver> Rank(
        IReadOnlyList<DriverCandidate> candidates,
        IReadOnlyDictionary<string, DriverProfile> profiles)
    {
        return candidates
            .Where(c => profiles.ContainsKey(c.DriverId))
            .Select(c =>
            {
                var profile = profiles[c.DriverId];
                var score = CalculateScore(c.DistanceKm, profile);
                return new ScoredDriver(c.DriverId, c.DistanceKm, profile.Rating, score);
            })
            .OrderByDescending(d => d.Score)
            .ToList();
    }

    private static double CalculateScore(double distanceKm, DriverProfile profile)
    {
        // Entfernung: näher ist besser, gekappt bei 5 km; abnehmende Strafe darüber hinaus
        var distanceFactor = Math.Max(0, 1 - (distanceKm / 5.0));

        // Bewertung: normalisiert 0–1 aus der 1–5-Skala
        var ratingFactor = (profile.Rating - 1.0) / 4.0;

        // Annahmequote: Fahrer, die häufig ablehnen, werden bestraft
        var acceptanceFactor = profile.AcceptanceRate;

        // Gewichtete Summe — Gewichte nach Produktanforderungen anpassen
        return (distanceFactor * 0.5) + (ratingFactor * 0.35) + (acceptanceFactor * 0.15);
    }
}

public record ScoredDriver(string DriverId, double DistanceKm, double Rating, double Score);

public record DriverProfile(string DriverId, double Rating, double AcceptanceRate);
```

Die Gewichte sind einstellbar. In einem echten System würden sie pro Stadt und Tageszeit konfiguriert. Während der Morgenpendelzeit steigt das Gewicht der Entfernung — Fahrgäste wollen die schnellste Abholung. Spät nachts steigt das Gewicht der Bewertung — Sicherheit zählt mehr als Geschwindigkeit.

## Schritt 4: Surge Pricing

Surge Pricing ist ein Angebot/Nachfrage-Signal. Fragen viele Fahrgäste an und sind wenige Fahrer verfügbar, steigt der Preis, um mehr Fahrer anzuziehen und die Nachfrage zu senken.

Das einfachste Modell nutzt ein Verhältnis:

```csharp
public class SurgePricingService
{
    private readonly IDatabase _redis;
    private const string DemandKeyPrefix = "surge:demand:";
    private const string SupplyKeyPrefix = "surge:supply:";
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(5);

    public SurgePricingService(IConnectionMultiplexer redis)
        => _redis = redis.GetDatabase();

    public async Task RecordRequestAsync(string gridCell)
    {
        var key = $"{DemandKeyPrefix}{gridCell}";
        var pipe = _redis.CreateBatch();
        _ = pipe.StringIncrementAsync(key);
        _ = pipe.KeyExpireAsync(key, Window);
        pipe.Execute();
    }

    public async Task RecordDriverAvailableAsync(string gridCell)
    {
        var key = $"{SupplyKeyPrefix}{gridCell}";
        var pipe = _redis.CreateBatch();
        _ = pipe.StringIncrementAsync(key);
        _ = pipe.KeyExpireAsync(key, Window);
        pipe.Execute();
    }

    public async Task<decimal> GetSurgeMultiplierAsync(string gridCell)
    {
        var demandTask = _redis.StringGetAsync($"{DemandKeyPrefix}{gridCell}");
        var supplyTask = _redis.StringGetAsync($"{SupplyKeyPrefix}{gridCell}");

        await Task.WhenAll(demandTask, supplyTask);

        var demand = (double)(long)(demandTask.Result.IsNullOrEmpty ? 1 : demandTask.Result);
        var supply = (double)(long)(supplyTask.Result.IsNullOrEmpty ? 1 : supplyTask.Result);

        if (supply == 0) return 3.0m; // keine Fahrer → maximaler Surge

        var ratio = demand / supply;

        return ratio switch
        {
            <= 1.0 => 1.0m,
            <= 1.5 => 1.2m,
            <= 2.0 => 1.5m,
            <= 3.0 => 2.0m,
            <= 4.0 => 2.5m,
            _ => 3.0m  // Deckel bei 3x
        };
    }
}
```

`gridCell` ist ein H3- oder Geohash-Zellen-Identifikator — eine Zeichenkette, die ein geografisches Gebiet kodiert. Man leitet sie aus den Abholkoordinaten des Fahrgasts ab. Alle Fahrgäste und Fahrer in derselben Zelle teilen sich dieselben Nachfrage-/Angebotszähler.

Das 5-Minuten-Rolling-Window hält den Surge reaktionsschnell. Zähler laufen natürlich ab; kein Cleanup-Job nötig. Der Deckel bei 3x ist eine Geschäftsentscheidung — ungedeckelter Surge erzeugt schlechte Presse und Fahrgastabwanderung schneller, als er Fahrer anzieht.

## Schritt 5: Tarifschätzung

Vor der Bestätigung der Anfrage sieht der Fahrgast einen geschätzten Tarif. Die Schätzung nutzt den Surge-Multiplikator aus Schritt 4 und einen einfachen Pro-km/Pro-Minute-Satz:

```csharp
public class FareEstimationService
{
    private const decimal BaseRate = 1.50m;
    private const decimal PerKm = 1.20m;
    private const decimal PerMinute = 0.20m;

    public async Task<FareEstimate> EstimateAsync(
        double pickupLat, double pickupLon,
        double dropoffLat, double dropoffLon,
        string gridCell,
        SurgePricingService surge)
    {
        var distanceKm = HaversineDistance(pickupLat, pickupLon, dropoffLat, dropoffLon);
        var estimatedMinutes = distanceKm / 0.5; // grober Durchschnitt von 30 km/h
        var surgeMultiplier = await surge.GetSurgeMultiplierAsync(gridCell);

        var baseFare = BaseRate + (PerKm * (decimal)distanceKm) + (PerMinute * (decimal)estimatedMinutes);
        var totalFare = Math.Round(baseFare * surgeMultiplier, 2);

        return new FareEstimate(totalFare, surgeMultiplier, distanceKm);
    }

    private static double HaversineDistance(
        double lat1, double lon1, double lat2, double lon2)
    {
        const double R = 6371;
        var dLat = ToRad(lat2 - lat1);
        var dLon = ToRad(lon2 - lon1);
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2)
              + Math.Cos(ToRad(lat1)) * Math.Cos(ToRad(lat2))
              * Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        return R * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    }

    private static double ToRad(double deg) => deg * Math.PI / 180;
}

public record FareEstimate(decimal Total, decimal SurgeMultiplier, double DistanceKm);
```

Die Schätzung ist eine Spanne, keine Zusage. Der tatsächliche Tarif wird beim Abschluss der Fahrt basierend auf der echten Entfernung und Zeit berechnet. Wichtig zum Zeitpunkt der Anfrage ist, dass der Fahrgast versteht, dass er sich in einer Surge-Zone befindet.

## Schritt 6: Der Fahrtanfrage-Koordinator

Hier verbinden sich die Teile. Der Koordinator läuft, wenn ein Fahrgast auf „Anfordern" tippt. Es ist ein Dienst, kein Controller — er orchestriert die anderen Dienste und hat kein HTTP-Wissen:

```csharp
public class TripRequestCoordinator
{
    private readonly AppDbContext _db;
    private readonly DriverMatchingService _matching;
    private readonly DriverAvailabilityService _availability;
    private readonly SurgePricingService _surge;
    private readonly FareEstimationService _fares;
    private readonly IEventBus _events;
    private readonly ILogger<TripRequestCoordinator> _logger;

    public TripRequestCoordinator(
        AppDbContext db,
        DriverMatchingService matching,
        DriverAvailabilityService availability,
        SurgePricingService surge,
        FareEstimationService fares,
        IEventBus events,
        ILogger<TripRequestCoordinator> logger)
    {
        _db = db;
        _matching = matching;
        _availability = availability;
        _surge = surge;
        _fares = fares;
        _events = events;
        _logger = logger;
    }

    public async Task<TripRequestResult> RequestTripAsync(
        RequestTripCommand command,
        CancellationToken ct = default)
    {
        var gridCell = GeohashEncoder.Encode(command.PickupLat, command.PickupLon, precision: 5);

        // Tarif mit Surge schätzen, bevor die Fahrt erstellt wird
        var fareEstimate = await _fares.EstimateAsync(
            command.PickupLat, command.PickupLon,
            command.DropoffLat, command.DropoffLon,
            gridCell, _surge);

        // Verfügbare Fahrer finden
        var candidates = await _matching.FindNearbyAsync(
            command.PickupLat, command.PickupLon,
            radiusKm: 5);

        if (candidates.Count == 0)
        {
            _logger.LogInformation("No drivers available near {Lat},{Lon}", 
                command.PickupLat, command.PickupLon);
            return TripRequestResult.NoDriversAvailable(fareEstimate);
        }

        // Fahrt im Zustand Requested erstellen
        var trip = Trip.Create(command.RiderId);
        _db.Trips.Add(trip);
        await _db.SaveChangesAsync(ct);

        // Nachfrage für die Surge-Berechnung erfassen
        await _surge.RecordRequestAsync(gridCell);

        // Dem besten Kandidaten anbieten
        var best = candidates[0];
        await _events.PublishAsync(new DriverOfferSent(trip.Id, best.DriverId, fareEstimate), ct);

        return TripRequestResult.Offered(trip.Id, fareEstimate, best.DriverId);
    }
}

public record RequestTripCommand(
    Guid RiderId,
    double PickupLat, double PickupLon,
    double DropoffLat, double DropoffLon);

public abstract record TripRequestResult
{
    public static TripRequestResult Offered(Guid tripId, FareEstimate fare, string driverId)
        => new TripOffered(tripId, fare, driverId);

    public static TripRequestResult NoDriversAvailable(FareEstimate fare)
        => new NoDrivers(fare);
}

public record TripOffered(Guid TripId, FareEstimate FareEstimate, string DriverId) : TripRequestResult;
public record NoDrivers(FareEstimate FareEstimate) : TripRequestResult;
```

Der Koordinator ruft nicht direkt `AssignDriver` auf — er veröffentlicht ein `DriverOfferSent`-Event. Der Fahrer erhält eine Push-Benachrichtigung, tippt auf „Annehmen", und *das* löst `AssignDriver` über den `TripService` aus Teil 2 aus. Das ist wichtig: Der Fahrer könnte ablehnen, das Angebot könnte ablaufen, oder der Fahrer könnte offline gehen, bevor er antwortet. Die Fahrt bleibt bei `Requested`, bis der Fahrer aktiv annimmt.

## Schritt 7: Der Annahmeablauf des Fahrers

Tippt der Fahrer auf „Annehmen", müssen wir atomar prüfen, dass er noch verfügbar ist, und die Fahrt zuweisen:

```csharp
public class DriverAcceptanceService
{
    private readonly TripService _trips;
    private readonly DriverAvailabilityService _availability;

    public DriverAcceptanceService(TripService trips, DriverAvailabilityService availability)
    {
        _trips = trips;
        _availability = availability;
    }

    public async Task<Result> AcceptTripAsync(
        Guid tripId,
        string driverId,
        CancellationToken ct = default)
    {
        // Verfügbarkeit prüfen, bevor die Zuweisung bestätigt wird
        if (!await _availability.IsAvailableAsync(driverId))
            return Result.Fail("Driver is no longer available.");

        // AssignDriver behandelt den Nebenläufigkeitsfall: Versuchen irgendwie zwei
        // Fahrer, dieselbe Fahrt anzunehmen, erhält der zweite
        // eine DbUpdateConcurrencyException und schlägt sauber fehl.
        var result = await _trips.AssignDriverAsync(tripId, driverId, ct);

        if (result.Success)
            await _availability.SetOnTripAsync(driverId);

        return result;
    }
}
```

Der `TripService.AssignDriverAsync` aus Teil 2 nutzt optimistische Nebenläufigkeit. Selbst wenn irgendwie zwei Fahrer in derselben Millisekunde auf „Annehmen" tippen, gelingt nur ein Write. Der zweite erhält eine `DbUpdateConcurrencyException`, versucht es erneut, stellt fest, dass die Fahrt bereits `DriverAssigned` ist, und schlägt mit einer aussagekräftigen Fehlermeldung sauber fehl.

## Schritt 8: Der vollständige Anfrageablauf in der Minimal API

Den vollständigen Ablauf mit den Endpoints verdrahten:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddStackExchangeRedisCache(o =>
    o.Configuration = builder.Configuration["Redis:ConnectionString"]);
builder.Services.AddSingleton<IConnectionMultiplexer>(sp =>
    ConnectionMultiplexer.Connect(builder.Configuration["Redis:ConnectionString"]!));
builder.Services.AddDbContext<AppDbContext>(o =>
    o.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));

builder.Services.AddScoped<TripRequestCoordinator>();
builder.Services.AddScoped<TripService>();
builder.Services.AddScoped<DriverAcceptanceService>();
builder.Services.AddScoped<DriverAvailabilityService>();
builder.Services.AddScoped<DriverMatchingService>();
builder.Services.AddScoped<SurgePricingService>();
builder.Services.AddScoped<FareEstimationService>();
builder.Services.AddHostedService<TripTimeoutService>();

var app = builder.Build();

// 1. Fahrgast fordert eine Fahrt an
app.MapPost("/trips/request", async (
    RequestTripCommand command,
    TripRequestCoordinator coordinator,
    CancellationToken ct) =>
{
    var result = await coordinator.RequestTripAsync(command, ct);

    return result switch
    {
        TripOffered offered => Results.Accepted($"/trips/{offered.TripId}", offered),
        NoDrivers noDrivers => Results.Ok(new { message = "No drivers nearby", fare = noDrivers.FareEstimate }),
        _ => Results.Problem("Unexpected state")
    };
});

// 2. Fahrer nimmt die Fahrt an
app.MapPost("/trips/{tripId:guid}/accept", async (
    Guid tripId,
    AcceptTripDto dto,
    DriverAcceptanceService acceptance,
    CancellationToken ct) =>
{
    var result = await acceptance.AcceptTripAsync(tripId, dto.DriverId, ct);
    return result.Success ? Results.Ok() : Results.Conflict(new { error = result.Error });
});

// 3. Fahrer auf dem Weg zur Abholung
app.MapPost("/trips/{tripId:guid}/en-route", async (
    Guid tripId,
    AppDbContext db,
    CancellationToken ct) =>
{
    var trip = await db.Trips.FindAsync([tripId], ct);
    if (trip is null) return Results.NotFound();
    try { trip.DriverEnRoute(); await db.SaveChangesAsync(ct); return Results.Ok(); }
    catch (InvalidTripTransitionException ex) { return Results.Conflict(new { error = ex.Message }); }
});

// 4. Fahrt beginnt (Fahrer und Fahrgast beide bei der Abholung)
app.MapPost("/trips/{tripId:guid}/start", async (
    Guid tripId,
    AppDbContext db,
    IEventBus events,
    CancellationToken ct) =>
{
    var trip = await db.Trips.FindAsync([tripId], ct);
    if (trip is null) return Results.NotFound();
    try
    {
        trip.Start();
        await db.SaveChangesAsync(ct);
        foreach (var evt in trip.Events) await events.PublishAsync(evt, ct);
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex) { return Results.Conflict(new { error = ex.Message }); }
});

// 5. Fahrt wird abgeschlossen
app.MapPost("/trips/{tripId:guid}/complete", async (
    Guid tripId,
    CompleteTripDto dto,
    AppDbContext db,
    IEventBus events,
    CancellationToken ct) =>
{
    var trip = await db.Trips.FindAsync([tripId], ct);
    if (trip is null) return Results.NotFound();
    try
    {
        trip.Complete(dto.FareAmount);
        await db.SaveChangesAsync(ct);
        foreach (var evt in trip.Events) await events.PublishAsync(evt, ct);
        // Die Freigabe des Fahrers erfolgt im TripCompleted-Event-Handler — nicht inline.
        // Das hält Abbrüche und Abschlüsse konsistent: beide Pfade geben den Fahrer
        // über denselben Event-Subscriber frei, nie über die API-Schicht.
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex) { return Results.Conflict(new { error = ex.Message }); }
});

// 6. Surge-Multiplikator für ein Gebiet abrufen (dem Fahrgast vor Bestätigung angezeigt)
app.MapGet("/surge", async (
    double lat,
    double lon,
    SurgePricingService surge) =>
{
    var gridCell = GeohashEncoder.Encode(lat, lon, precision: 5);
    var multiplier = await surge.GetSurgeMultiplierAsync(gridCell);
    return Results.Ok(new { multiplier });
});

// 7. Fahrer geht online
app.MapPost("/drivers/{driverId}/online", async (
    string driverId,
    DriverAvailabilityService availability,
    SurgePricingService surge,
    GoOnlineDto dto) =>
{
    await availability.SetAvailableAsync(driverId);
    var gridCell = GeohashEncoder.Encode(dto.Lat, dto.Lon, precision: 5);
    await surge.RecordDriverAvailableAsync(gridCell);
    return Results.Ok();
});

app.Run();
```

## Schritt 9: Das Angebots-Timeout

Wenn wir ein `DriverOfferSent`-Event senden, hat der Fahrer ein begrenztes Zeitfenster zum Annehmen. Antwortet er nicht, müssen wir die Fahrt dem nächsten Kandidaten anbieten. Das ist dasselbe Hintergrundmuster wie bei Fahrt-Timeouts, nur auf Angebotsebene:

```csharp
public class DriverOfferTimeoutService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private static readonly TimeSpan OfferTimeout = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan CheckInterval = TimeSpan.FromSeconds(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(CheckInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var matching = scope.ServiceProvider.GetRequiredService<DriverMatchingService>();
            var events = scope.ServiceProvider.GetRequiredService<IEventBus>();

            var cutoff = DateTimeOffset.UtcNow - OfferTimeout;

            // Findet Fahrten, die noch Requested sind (Angebot nicht angenommen) und das Timeout überschritten haben
            var stalled = await db.Trips
                .Where(t => t.Status == TripStatus.Requested && t.RequestedAt < cutoff)
                .ToListAsync(stoppingToken);

            foreach (var trip in stalled)
            {
                // Matching erneut ausführen — der ursprüngliche Kandidat könnte offline gegangen sein
                var nextCandidates = await matching.FindNearbyAsync(
                    trip.PickupLat, trip.PickupLon, radiusKm: 7); // etwas größerer Radius

                if (nextCandidates.Count == 0)
                {
                    // Fahrt abbrechen — keine Fahrer verfügbar
                    try
                    {
                        trip.Cancel("No drivers available after timeout.", "system");
                        await db.SaveChangesAsync(stoppingToken);
                    }
                    catch (Exception) { /* Bereits übergegangen */ }
                    continue;
                }

                var next = nextCandidates[0];
                await events.PublishAsync(new DriverOfferSent(trip.Id, next.DriverId, null), stoppingToken);
            }
        }
    }
}
```

Jeder weitere Versuch erweitert den Suchradius leicht. Nach einer konfigurierbaren Anzahl von Versuchen ohne Annahme wird die Fahrt abgebrochen. Der `TripTimeoutService` aus Teil 2 fungiert als letztes Sicherheitsnetz, falls dieser Dienst irgendwie eine Fahrt übersieht.

## Was Uber tatsächlich tut

Die hier gezeigte Architektur hat die richtige Form, aber Ubers Implementierung im großen Maßstab unterscheidet sich in wichtigen Punkten.

**Fahrer-Matching** nutzt einen eigenen geospatialen Index, kein Standard-Redis-GEO. Redis GEO nutzt ein Geohash-basiertes Sorted Set — schnell, aber die Präzision ist fest. Uber nutzt H3, Ubers eigenes hexagonales geospatiales Indexierungssystem, das dynamische Auflösungsänderungen erlaubt und Aggregationen (wie Surge Pricing pro Zelle) deutlich übersichtlicher macht.

**Angebotsverteilung** wird in diesem Artikel ein Angebot zur Zeit veröffentlicht. Uber nutzt **paralleles Dispatching** — die Fahrt wird mehreren Kandidaten gleichzeitig angeboten, und wer zuerst annimmt, gewinnt. Das reduziert die Zeit bis zur Zuweisung erheblich, zum Preis, dass gelegentlich ein Angebot „verschwendet" wird, wenn mehrere Fahrer annehmen und alle bis auf einen abgelehnt werden müssen.

**Surge Pricing** ist in Produktion ein gelerntes Modell, keine Verhältnistabelle. Nachfrageprognosen basieren auf historischen Mustern, aktuellen Ereignissen und Wetter. Der Surge-Multiplikator wird auf feingranularen H3-Zellen berechnet und an den Grenzen interpoliert, um das Problem „Warum ist es 10 Meter weiter billiger?" zu vermeiden.

**Fahrtzuweisung** nutzt ein Saga-Muster, nicht die hier gezeigten direkten Zustandsmaschinen-Aufrufe. Der Zuweisungs-Orchestrator auf Cadence/Temporal handhabt Fahrerannahme, Timeouts, Fallback-Sequenzen und Abbruchkompensation als dauerhaften Workflow — stürzt der Dienst mitten in der Zuweisung ab, setzt der Workflow dort fort, wo er aufgehört hat.

Nichts davon ändert die Konzepte: Fahrer finden, bewerten, einen Preis präsentieren, gültige Übergänge erzwingen, Fehlerfälle behandeln. Die Skalierung ändert die Implementierung, nicht das Modell.

## Häufige Fehler

### Fehler 1: Die Datenbank nach Fahrerstandorten abfragen

```csharp
// ❌ SQL kann das bei Volumen nicht effizient leisten
var nearbyDrivers = await db.Drivers
    .Where(d => d.Status == "Available"
             && HaversineDistance(d.Lat, d.Lon, pickupLat, pickupLon) < 5)
    .ToListAsync();
```

PostGIS macht das machbar, aber man führt immer noch eine Festplattenlesung pro Anfrage aus. Bei hohem Volumen verarbeitet Redis GEO Millionen Positionsupdates pro Sekunde und liefert nahegelegene Einträge in einstelligen Millisekunden zurück.

### Fehler 2: Surge Pricing mit einem globalen Zähler

```csharp
// ❌ Ein Zähler für die ganze Stadt
await _redis.StringIncrementAsync("total:requests");
```

Surge Pricing ist hyperlokal. Ein stadtweiter Fahrerüberschuss hilft einem Fahrgast in einem Viertel nicht, in dem jeder Fahrer unterwegs ist. Granulare Gitterzellen (Geohash oder H3) sind die Primitive, nicht stadtweite Aggregate.

### Fehler 3: Einen Fahrer zuweisen, ohne die Verfügbarkeit in derselben Operation zu prüfen

```csharp
// ❌ Lücke zwischen Verfügbarkeitsprüfung und Zustandsänderung
if (await _availability.IsAvailableAsync(driverId))
{
    // Eine andere Anfrage kommt hier dazwischen und weist diesen Fahrer anderswo zu
    await _trips.AssignDriverAsync(tripId, driverId);
}
```

Die optimistische Nebenläufigkeit bei der Fahrtzuweisung (Teil 2) schützt nur dann vor zwei Fahrten, die um einen Fahrer konkurrieren, wenn der `AssignDriver`-Aufruf atomar mit dem Datenbank-Write ist. Die Redis-Verfügbarkeitsprüfung ist ein separates System — es gibt immer eine Lücke. Behandle das: Die Retry-Schleife von `TripService` wird den veralteten Zustand zutage bringen und sauber fehlschlagen.

### Fehler 4: Den „keine Fahrer"-Fall nicht in der UI behandeln

Das Szenario „keine Fahrer" ist kein Fehler. Es ist ein erwartetes Ergebnis, das dem Fahrgast eine nützliche Nachricht, das aktuelle Surge-Level und eine geschätzte Wartezeit anzeigen sollte, falls er es erneut versuchen möchte. Einen `500` zurückzugeben oder den Fahrgast 30 Sekunden lang vor einem Spinner stehen zu lassen, ist ein Produktfehler, nicht nur ein technischer.

### Fehler 5: Vergessen, den Fahrer bei einem Abbruch freizugeben

```csharp
// ❌ Der Fahrer bleibt in Redis auf OnTrip hängen, selbst nach dem Abbruch
trip.Cancel("Rider cancelled.", "rider");
await db.SaveChangesAsync(ct);
// Der Fahrer geht nie zurück zu Available
```

Jeder `Cancel` — ob durch den Fahrgast, das System-Timeout oder einen Zahlungsfehler — muss den Fahrer zurück auf `Available` setzen. Verdrahte das über den `TripCancelled`-Domain-Event-Handler, nicht inline, damit es konsistent passiert, unabhängig davon, welcher Codepfad den Abbruch auslöst.

## Fazit

Drei Artikel, drei Schichten. Die Standort-Pipeline aus Teil 1 weiß, wo Fahrer sind. Die Zustandsmaschine aus Teil 2 weiß, was eine Fahrt ist. Die Matching- und Preislogik in diesem Artikel weiß, wie man einen Fahrgast mit einem Fahrer verbindet, mit einem Preis, der das aktuelle Angebot und die Nachfrage widerspiegelt.

Die Teile bleiben per Design unabhängig. Fahrerverfügbarkeit ist Redis-Zustand, kein Datenbank-Flag. Surge Pricing liest dieselben Redis-Zellen, ohne irgendetwas über Fahrten zu wissen. Die Zustandsmaschine der Fahrt weiß nichts von Redis. Jeder Dienst kann unabhängig ersetzt oder skaliert werden.

Was alles zusammenhält, ist der Event-Bus. `DriverOfferSent`, `TripStarted`, `TripCompleted`, `TripCancelled` — das sind die Verträge zwischen den Systemteilen. Wenn eine Fahrt abgeschlossen wird, ruft die Zustandsmaschine nicht den Zahlungsdienst auf. Sie veröffentlicht `TripCompleted`, und jedes System, das sich dafür interessiert — Zahlung, Benachrichtigungen, Verfügbarkeitsfreigabe, Surge-Anpassung — reagiert unabhängig.

Diese Trennung ist es, was diese Architektur im großen Maßstab wartbar macht. Füge eine neue Reaktion auf `TripCompleted` hinzu, und sonst ändert sich nichts. Füge einen neuen Fahrer-Bewertungsfaktor hinzu, und nur `DriverScoringService` ändert sich. Das Uber-ähnliche System, das man in diesen drei Artikeln gebaut hat, ist keine Tutorial-CRUD-App — es ist ein struktureller Ansatz, der standhält, wenn die Anforderungen komplizierter werden.

---

*Teil 3 der Serie [Entwurf eines Uber-ähnlichen Systems in .NET](/series).*

*Teile 1 und 2: [Echtzeit-Standortverfolgung](/blog/58-realtime-driver-location-dotnet) · [Zustandsmaschine der Fahrt](/blog/59-trip-state-machine-dotnet)*

*Vollständiger Quellcode: [github.com/AdrianBailador/uber-driver-matching-dotnet](https://github.com/AdrianBailador/uber-driver-matching-dotnet)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/uber-driver-matching-dotnet/issues).*
