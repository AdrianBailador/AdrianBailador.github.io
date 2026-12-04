---
title: "Système façon Uber en .NET : appariement de chauffeurs, tarification dynamique et flux de requête complet"
summary: "Nous avons construit le pipeline de localisation et la machine à états du trajet. Maintenant nous les connectons : trouver le chauffeur disponible le plus proche, calculer la tarification dynamique, et tracer le cycle de vie complet, de la demande du passager à la course terminée."
date: "2026-05-25"
tags: ["dotnet", "csharp", "redis", "efcore", "architecture", "production"]
series: "Conception d'un système façon Uber en .NET"
seriesPart: 3
---

![Uber-like System in .NET: Driver Matching, Surge Pricing and the Complete Request Flow – by Adrian Bailador Panero](uber-driver-matching.png)

Un passager ouvre l'application et appuie sur « Demander ». Dans les deux secondes qui suivent, le système doit déterminer à qui, parmi les centaines de chauffeurs proches, proposer la course, calculer un prix qui reflète la demande actuelle, et envoyer l'offre — tout cela avant que la patience du passager ne s'épuise.

L'essentiel de ce qui rend cela difficile, ce ne sont pas les composants individuels. C'est de les connecter. Le pipeline de localisation ne connaît rien des courses. La machine à états du trajet ne connaît rien des chauffeurs. La tarification dynamique ne connaît ni l'un ni l'autre. Les faire fonctionner ensemble, sous charge, sans races ni données périmées — voilà le problème d'ingénierie.

Ceci est la Partie 3 de la série Conception d'un système façon Uber en .NET. Dans la [Partie 1](/blog/58-realtime-driver-location-dotnet), nous avons construit le suivi de position en temps réel avec Redis GEO et SignalR. Dans la [Partie 2](/blog/59-trip-state-machine-dotnet), nous avons modélisé le cycle de vie du trajet avec des machines à états et EF Core. Ici, nous construisons l'appariement de chauffeurs, la tarification dynamique, et nous traçons le flux de requête complet de bout en bout.

## L'architecture complète

Avant le code, l'image :

![Complete architecture – by Adrian Bailador Panero](diagram-serie3.png)

Le flux de requête à haut niveau :
1. Le passager demande une course → estimation de tarif avec surge appliqué
2. Le système interroge Redis GEO pour les chauffeurs disponibles à proximité
3. Les chauffeurs sont notés et classés ; le meilleur candidat reçoit l'offre
4. Le chauffeur accepte → la course transite à travers sa machine à états
5. La course se termine → le paiement se déclenche, le chauffeur est libéré vers le pool

Chaque étape est suffisamment indépendante pour être testée et déployée séparément. La machine à états de la Partie 2 est l'épine dorsale — tout le reste s'y connecte via des événements de domaine ou des appels directs.

## Étape 1 : L'état de disponibilité du chauffeur

Le pipeline de localisation de la Partie 1 sait *où* se trouvent les chauffeurs. L'appariement de chauffeurs doit savoir *lesquels* sont disponibles. Ce sont des préoccupations séparées qui partagent Redis.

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

`drivers:available` est un Set Redis d'ID de chauffeurs. Quand un chauffeur se connecte, son ID est ajouté ; quand il accepte une course ou se déconnecte, il est retiré. La vérification de disponibilité est en O(1). L'intersection du set avec le résultat de la requête GEO est le cœur de l'appariement.

## Étape 2 : Trouver les chauffeurs disponibles à proximité

Redis GEO stocke les positions des chauffeurs. `GEOSEARCH` retourne les chauffeurs dans un rayon, triés par distance. La requête d'appariement croise ce résultat avec l'ensemble des disponibilités :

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
            count: maxResults * 3); // récupère plus qu'il n'en faut pour compenser les indisponibles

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

Récupérer `maxResults * 3` depuis Redis et filtrer côté client évite un aller-retour par chauffeur pour la vérification de disponibilité. Le compromis : si la plupart des chauffeurs proches sont indisponibles (scénario de surge), on risque de manquer des candidats en bordure du rayon. Pour un système de production, on élargirait dynamiquement le rayon de recherche plutôt que de récupérer un multiplicateur fixe.

**Remarque de production — rayon de repli :** Le multiplicateur `* 3` est fragile face à la demande de pointe. Un vendredi soir après un concert, 95 % des chauffeurs proches peuvent être `OnTrip`. Redis retourne 30 résultats, tous indisponibles, et la méthode retourne une liste vide alors même qu'il existe des chauffeurs libres à 6 km. La correction en production est une boucle de recherche expansive : si la première requête retourne moins de candidats que nécessaire, on élargit le rayon et on interroge à nouveau — en s'arrêtant quand on a assez de candidats ou qu'on atteint un seuil de rayon maximal.

## Étape 3 : Noter et classer les chauffeurs

La distance seule est un mauvais signal. Un chauffeur à 500 mètres avec une note de 3,2 est un moins bon choix qu'un chauffeur à 800 mètres avec un 4,8. La fonction de notation pondère les facteurs qui comptent :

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
        // Distance : plus proche est meilleur, plafonné à 5 km ; pénalité décroissante au-delà
        var distanceFactor = Math.Max(0, 1 - (distanceKm / 5.0));

        // Note : normalisée 0–1 depuis une échelle 1–5
        var ratingFactor = (profile.Rating - 1.0) / 4.0;

        // Taux d'acceptation : les chauffeurs qui refusent fréquemment sont pénalisés
        var acceptanceFactor = profile.AcceptanceRate;

        // Somme pondérée — ajustez les poids selon les besoins produit
        return (distanceFactor * 0.5) + (ratingFactor * 0.35) + (acceptanceFactor * 0.15);
    }
}

public record ScoredDriver(string DriverId, double DistanceKm, double Rating, double Score);

public record DriverProfile(string DriverId, double Rating, double AcceptanceRate);
```

Les poids sont ajustables. Dans un système réel, ils seraient configurés par ville et par moment de la journée. Pendant les trajets du matin, le poids de la distance augmente — les passagers veulent la prise en charge la plus rapide. Tard le soir, le poids de la note augmente — la sécurité compte plus que la vitesse.

## Étape 4 : Tarification dynamique (surge pricing)

La tarification dynamique est un signal d'offre/demande. Quand de nombreux passagers font des demandes et que peu de chauffeurs sont disponibles, le prix monte pour attirer plus de chauffeurs et réduire la demande.

Le modèle le plus simple utilise un ratio :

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

        if (supply == 0) return 3.0m; // aucun chauffeur → surge maximal

        var ratio = demand / supply;

        return ratio switch
        {
            <= 1.0 => 1.0m,
            <= 1.5 => 1.2m,
            <= 2.0 => 1.5m,
            <= 3.0 => 2.0m,
            <= 4.0 => 2.5m,
            _ => 3.0m  // plafonné à 3x
        };
    }
}
```

`gridCell` est un identifiant de cellule H3 ou geohash — une chaîne qui encode une zone géographique. On le dérive des coordonnées de prise en charge du passager. Tous les passagers et chauffeurs dans la même cellule partagent les mêmes compteurs de demande/offre.

La fenêtre glissante de 5 minutes garde le surge réactif. Les compteurs expirent naturellement ; aucun job de nettoyage n'est nécessaire. Le plafond à 3x est une décision métier — un surge sans plafond génère de la mauvaise presse et du désabonnement de passagers plus vite qu'il n'attire des chauffeurs.

## Étape 5 : Estimation du tarif

Avant de confirmer la demande, le passager voit un tarif estimé. L'estimation utilise le multiplicateur de surge de l'Étape 4 et un taux simple par km/par minute :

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
        var estimatedMinutes = distanceKm / 0.5; // moyenne approximative de 30 km/h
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

L'estimation est une fourchette, pas un engagement. Le tarif réel est calculé à la fin de la course, en fonction de la distance et du temps réels. Ce qui compte au moment de la demande, c'est que le passager comprenne qu'il est dans une zone de surge.

## Étape 6 : Le coordinateur de demande de course

C'est ici que les pièces se connectent. Le coordinateur s'exécute quand un passager appuie sur « Demander ». C'est un service, pas un contrôleur — il orchestre les autres services et n'a aucune connaissance de HTTP :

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

        // Estime le tarif avec surge avant de créer la course
        var fareEstimate = await _fares.EstimateAsync(
            command.PickupLat, command.PickupLon,
            command.DropoffLat, command.DropoffLon,
            gridCell, _surge);

        // Trouve les chauffeurs disponibles
        var candidates = await _matching.FindNearbyAsync(
            command.PickupLat, command.PickupLon,
            radiusKm: 5);

        if (candidates.Count == 0)
        {
            _logger.LogInformation("No drivers available near {Lat},{Lon}", 
                command.PickupLat, command.PickupLon);
            return TripRequestResult.NoDriversAvailable(fareEstimate);
        }

        // Crée la course à l'état Requested
        var trip = Trip.Create(command.RiderId);
        _db.Trips.Add(trip);
        await _db.SaveChangesAsync(ct);

        // Enregistre la demande pour le calcul du surge
        await _surge.RecordRequestAsync(gridCell);

        // Propose au meilleur candidat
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

Le coordinateur n'appelle pas directement `AssignDriver` — il publie un événement `DriverOfferSent`. Le chauffeur reçoit une notification push, appuie sur « Accepter », et *c'est cela* qui déclenche `AssignDriver` via le `TripService` de la Partie 2. C'est important : le chauffeur peut refuser, l'offre peut expirer, ou le chauffeur peut se déconnecter avant de répondre. La course reste à `Requested` jusqu'à ce que le chauffeur accepte activement.

## Étape 7 : Le flux d'acceptation du chauffeur

Quand le chauffeur appuie sur « Accepter », il faut vérifier atomiquement qu'il est toujours disponible et assigner la course :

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
        // Vérifie la disponibilité avant de valider l'assignation
        if (!await _availability.IsAvailableAsync(driverId))
            return Result.Fail("Driver is no longer available.");

        // AssignDriver gère le cas de concurrence : si deux chauffeurs
        // tentent d'une manière ou d'une autre d'accepter la même course,
        // le second obtiendra DbUpdateConcurrencyException et échouera proprement.
        var result = await _trips.AssignDriverAsync(tripId, driverId, ct);

        if (result.Success)
            await _availability.SetOnTripAsync(driverId);

        return result;
    }
}
```

Le `TripService.AssignDriverAsync` de la Partie 2 utilise la concurrence optimiste. Même si deux chauffeurs appuient d'une manière ou d'une autre sur « Accepter » à la même milliseconde, une seule écriture réussit. Le second obtient une `DbUpdateConcurrencyException`, réessaie, découvre que la course est déjà `DriverAssigned`, et échoue proprement avec une erreur significative.

## Étape 8 : Le flux de requête complet en Minimal API

Câbler le flux complet dans les endpoints :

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

// 1. Le passager demande une course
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

// 2. Le chauffeur accepte la course
app.MapPost("/trips/{tripId:guid}/accept", async (
    Guid tripId,
    AcceptTripDto dto,
    DriverAcceptanceService acceptance,
    CancellationToken ct) =>
{
    var result = await acceptance.AcceptTripAsync(tripId, dto.DriverId, ct);
    return result.Success ? Results.Ok() : Results.Conflict(new { error = result.Error });
});

// 3. Le chauffeur en route vers la prise en charge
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

// 4. La course commence (chauffeur et passager tous deux à la prise en charge)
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

// 5. La course se termine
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
        // La libération du chauffeur se fait dans le gestionnaire de l'événement TripCompleted — pas en ligne.
        // Cela garde les annulations et les complétions cohérentes : les deux chemins libèrent
        // le chauffeur via le même abonné d'événement, jamais depuis la couche API.
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex) { return Results.Conflict(new { error = ex.Message }); }
});

// 6. Obtenir le multiplicateur de surge pour une zone (affiché au passager avant confirmation)
app.MapGet("/surge", async (
    double lat,
    double lon,
    SurgePricingService surge) =>
{
    var gridCell = GeohashEncoder.Encode(lat, lon, precision: 5);
    var multiplier = await surge.GetSurgeMultiplierAsync(gridCell);
    return Results.Ok(new { multiplier });
});

// 7. Le chauffeur se connecte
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

## Étape 9 : Le timeout de l'offre

Quand on envoie un événement `DriverOfferSent`, le chauffeur a une fenêtre limitée pour accepter. S'il ne répond pas, il faut proposer la course au candidat suivant. C'est le même motif d'arrière-plan que les timeouts de course, mais au niveau de l'offre :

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

            // Trouve les courses encore à Requested (offre non acceptée) après le timeout
            var stalled = await db.Trips
                .Where(t => t.Status == TripStatus.Requested && t.RequestedAt < cutoff)
                .ToListAsync(stoppingToken);

            foreach (var trip in stalled)
            {
                // Relance l'appariement — le candidat original a pu se déconnecter
                var nextCandidates = await matching.FindNearbyAsync(
                    trip.PickupLat, trip.PickupLon, radiusKm: 7); // rayon légèrement plus large

                if (nextCandidates.Count == 0)
                {
                    // Annule la course — aucun chauffeur disponible
                    try
                    {
                        trip.Cancel("No drivers available after timeout.", "system");
                        await db.SaveChangesAsync(stoppingToken);
                    }
                    catch (Exception) { /* Déjà transitionnée */ }
                    continue;
                }

                var next = nextCandidates[0];
                await events.PublishAsync(new DriverOfferSent(trip.Id, next.DriverId, null), stoppingToken);
            }
        }
    }
}
```

Chaque nouvelle tentative élargit légèrement le rayon de recherche. Après un nombre configurable de tentatives sans acceptation, la course est annulée. Le `TripTimeoutService` de la Partie 2 agit comme filet de sécurité final si ce service manque une course d'une façon ou d'une autre.

## Ce que fait réellement Uber

L'architecture présentée ici a la bonne forme, mais l'implémentation d'Uber à grande échelle diffère sur des points importants.

**L'appariement de chauffeurs** utilise leur propre index géospatial, pas Redis GEO standard. Redis GEO utilise un sorted set basé sur geohash — rapide, mais la précision est fixe. Uber utilise H3, leur propre système d'indexation géospatiale hexagonale, qui permet des changements de résolution dynamiques et rend les agrégations (comme la tarification dynamique par cellule) beaucoup plus propres.

**La répartition des offres** dans cet article publie une offre à la fois. Uber utilise la **répartition parallèle** — la course est proposée à plusieurs candidats simultanément, et le premier à accepter l'obtient. Cela réduit significativement le temps d'affectation au prix de « gaspiller » occasionnellement une offre quand plusieurs chauffeurs acceptent et que tous sauf un doivent être rejetés.

**La tarification dynamique** en production est un modèle appris, pas une table de ratios. Les prévisions de demande se basent sur des schémas historiques, des événements en cours et la météo. Le multiplicateur de surge est calculé sur des cellules H3 fines et interpolé aux frontières pour éviter le problème « pourquoi est-ce moins cher 10 mètres plus loin ? ».

**L'affectation de course** utilise un motif saga, pas les appels directs à la machine à états présentés ici. L'orchestrateur d'affectation sur Cadence/Temporal gère l'acceptation du chauffeur, les timeouts, les séquences de repli, et la compensation d'annulation comme un workflow durable — si le service redémarre en cours d'affectation, le workflow reprend là où il s'était arrêté.

Rien de tout cela ne change les concepts : trouver des chauffeurs, les noter, présenter un prix, imposer des transitions valides, gérer les cas d'échec. L'échelle change l'implémentation, pas le modèle.

## Erreurs courantes

### Erreur 1 : Interroger la base de données pour les positions des chauffeurs

```csharp
// ❌ SQL ne peut pas faire cela efficacement à volume
var nearbyDrivers = await db.Drivers
    .Where(d => d.Status == "Available"
             && HaversineDistance(d.Lat, d.Lon, pickupLat, pickupLon) < 5)
    .ToListAsync();
```

PostGIS rend cela faisable, mais on effectue quand même une lecture disque par requête. À fort volume, Redis GEO gère des millions de mises à jour de position par seconde et retourne les entrées proches en quelques millisecondes à un seul chiffre.

### Erreur 2 : Tarification dynamique avec un compteur global

```csharp
// ❌ Un seul compteur pour toute la ville
await _redis.StringIncrementAsync("total:requests");
```

La tarification dynamique est hyper-locale. Un surplus de chauffeurs à l'échelle de la ville n'aide pas un passager dans un quartier où tous les chauffeurs sont en course. Des cellules de grille granulaires (geohash ou H3) sont la primitive, pas des agrégats à l'échelle de la ville.

### Erreur 3 : Assigner un chauffeur sans vérifier la disponibilité dans la même opération

```csharp
// ❌ Écart entre la vérification de disponibilité et le changement d'état
if (await _availability.IsAvailableAsync(driverId))
{
    // Une autre requête arrive ici et assigne ce chauffeur ailleurs
    await _trips.AssignDriverAsync(tripId, driverId);
}
```

La concurrence optimiste sur l'affectation de course (Partie 2) ne protège contre deux courses se disputant un chauffeur que si l'appel `AssignDriver` est atomique avec l'écriture en base. La vérification de disponibilité Redis est un système séparé — il y a toujours un écart. Gérez-le : la boucle de réessai de `TripService` fera surface l'état périmé et échouera proprement.

### Erreur 4 : Ne pas gérer le cas « aucun chauffeur » dans l'UI

Le scénario sans chauffeur n'est pas une erreur. C'est un résultat attendu qui devrait afficher au passager un message utile, le niveau de surge actuel, et un temps d'attente estimé s'il veut réessayer. Retourner un `500` ou laisser le passager sur un spinner pendant 30 secondes est un échec produit, pas seulement technique.

### Erreur 5 : Oublier de libérer le chauffeur lors d'une annulation

```csharp
// ❌ Le chauffeur reste bloqué OnTrip dans Redis même après l'annulation
trip.Cancel("Rider cancelled.", "rider");
await db.SaveChangesAsync(ct);
// Le chauffeur ne revient jamais à Available
```

Chaque `Cancel` — qu'il soit déclenché par le passager, le timeout système, ou un échec de paiement — doit libérer le chauffeur vers `Available`. Câblez cela via le gestionnaire de l'événement de domaine `TripCancelled`, pas en ligne, pour que cela se produise de manière cohérente quel que soit le chemin de code qui déclenche l'annulation.

## Conclusion

Trois articles, trois couches. Le pipeline de localisation de la Partie 1 sait où se trouvent les chauffeurs. La machine à états de la Partie 2 sait ce qu'est une course. La logique d'appariement et de tarification de cet article sait comment connecter un passager à un chauffeur avec un prix qui reflète l'offre et la demande actuelles.

Les composants restent indépendants par conception. La disponibilité du chauffeur est un état Redis, pas un indicateur en base de données. La tarification dynamique lit les mêmes cellules Redis sans rien savoir des courses. La machine à états de la course ne sait rien de Redis. Chaque service peut être remplacé ou mis à l'échelle indépendamment.

Ce qui tient tout cela ensemble, c'est le bus d'événements. `DriverOfferSent`, `TripStarted`, `TripCompleted`, `TripCancelled` — ce sont les contrats entre les parties du système. Quand une course se termine, la machine à états n'appelle pas le service de paiement. Elle publie `TripCompleted`, et chaque système concerné — paiement, notifications, libération de disponibilité, ajustement du surge — répond indépendamment.

Cette séparation est ce qui rend cette architecture maintenable à l'échelle. Ajoutez une nouvelle réaction à `TripCompleted` et rien d'autre ne change. Ajoutez un nouveau facteur de notation de chauffeur et seul `DriverScoringService` change. Le système façon Uber que vous avez construit dans ces trois articles n'est pas une application CRUD de tutoriel — c'est une approche structurelle qui tient bon quand les exigences se complexifient.

---

*Partie 3 de la série [Conception d'un système façon Uber en .NET](/series).*

*Parties 1 et 2 : [Suivi de position en temps réel](/blog/58-realtime-driver-location-dotnet) · [Machine à états du trajet](/blog/59-trip-state-machine-dotnet)*

*Code source complet : [github.com/AdrianBailador/uber-driver-matching-dotnet](https://github.com/AdrianBailador/uber-driver-matching-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/uber-driver-matching-dotnet/issues).*
