---
title: "Sistema estilo Uber en .NET: emparejamiento de conductores, surge pricing y el flujo completo de solicitud"
summary: "Hemos construido la canalización de ubicación y la máquina de estados del viaje. Ahora los conectamos: encontrar al conductor disponible más cercano, calcular el surge pricing, y trazar el ciclo de vida completo desde la solicitud del pasajero hasta el viaje completado."
date: "2026-05-25"
tags: ["dotnet", "csharp", "redis", "efcore", "architecture", "production"]
series: "Diseño de un sistema estilo Uber en .NET"
seriesPart: 3
---

![Uber-like System in .NET: Driver Matching, Surge Pricing and the Complete Request Flow – by Adrian Bailador Panero](uber-driver-matching.png)

Un pasajero abre la app y toca "Solicitar". En los siguientes dos segundos, el sistema tiene que encontrar a cuál de los cientos de conductores cercanos ofrecer el viaje, calcular un precio que refleje la demanda actual, y enviar la oferta —todo antes de que se agote la paciencia del pasajero.

La mayor parte de lo que hace esto difícil no son las piezas individuales. Es conectarlas. La canalización de ubicación no sabe nada de viajes. La máquina de estados del viaje no sabe nada de conductores. El surge pricing no sabe nada de ninguno de los dos. Hacer que trabajen juntos, bajo carga, sin carreras ni datos obsoletos —ese es el problema de ingeniería.

Esta es la Parte 3 de la serie Diseño de un sistema estilo Uber en .NET. En la [Parte 1](/blog/58-realtime-driver-location-dotnet) construimos el seguimiento de ubicación en tiempo real con Redis GEO y SignalR. En la [Parte 2](/blog/59-trip-state-machine-dotnet) modelamos el ciclo de vida del viaje con máquinas de estados y EF Core. Aquí construimos el emparejamiento de conductores, el surge pricing, y trazamos el flujo completo de la solicitud de principio a fin.

## La arquitectura completa

Antes del código, la imagen:

![Complete architecture – by Adrian Bailador Panero](diagram-serie3.png)

El flujo de solicitud a alto nivel:
1. El pasajero solicita un viaje → estimación de tarifa con surge aplicado
2. El sistema consulta Redis GEO por conductores disponibles cercanos
3. Los conductores se puntúan y clasifican; el mejor candidato recibe la oferta
4. El conductor acepta → el viaje transiciona a través de su máquina de estados
5. El viaje se completa → se dispara el pago, el conductor se libera de vuelta al pool

Cada paso es lo bastante independiente para probarse y desplegarse por separado. La máquina de estados de la Parte 2 es la columna vertebral —todo lo demás se conecta a ella mediante eventos de dominio o llamadas directas.

## Paso 1: Estado de disponibilidad del conductor

La canalización de ubicación de la Parte 1 sabe *dónde* están los conductores. El emparejamiento de conductores necesita saber *cuáles* conductores están disponibles. Son preocupaciones separadas que comparten Redis.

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

`drivers:available` es un Set de Redis con IDs de conductores. Cuando un conductor se conecta, su ID se añade; cuando acepta un viaje o se desconecta, se elimina. La comprobación de disponibilidad es O(1). La intersección del set con el resultado de la consulta GEO es el núcleo del emparejamiento.

## Paso 2: Encontrando conductores disponibles cercanos

Redis GEO almacena las posiciones de los conductores. `GEOSEARCH` devuelve conductores dentro de un radio ordenados por distancia. La consulta de emparejamiento intersecta ese resultado con el set de disponibilidad:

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
            count: maxResults * 3); // obtiene más de los necesarios para compensar los no disponibles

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

Obtener `maxResults * 3` de Redis y filtrar en el cliente evita un viaje de ida y vuelta por conductor para la comprobación de disponibilidad. El trade-off: si la mayoría de los conductores cercanos no están disponibles (escenario de surge), podrías perder candidatos en el borde del radio. Para un sistema de producción, expandirías el radio de búsqueda dinámicamente en vez de obtener un multiplicador fijo.

**Nota de producción — radio de respaldo:** El multiplicador `* 3` es frágil bajo demanda pico. Un viernes noche después de un concierto, el 95% de los conductores cercanos pueden estar `OnTrip`. Redis devuelve 30 resultados, todos no disponibles, y el método devuelve una lista vacía aunque existan conductores libres a 6 km de distancia. La solución de producción es un bucle de búsqueda expansivo: si la primera consulta devuelve menos candidatos de los necesarios, amplía el radio y consulta de nuevo —deteniéndote cuando tengas suficientes candidatos o alcances un umbral de radio máximo.

## Paso 3: Puntuando y clasificando conductores

La distancia sola es una señal pobre. Un conductor a 500 metros con una valoración de 3,2 es un peor emparejamiento que un conductor a 800 metros con un 4,8. La función de puntuación pondera los factores que importan:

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
        // Distancia: más cerca es mejor, con tope en 5 km; penalización decreciente más allá
        var distanceFactor = Math.Max(0, 1 - (distanceKm / 5.0));

        // Valoración: normalizada 0–1 desde escala 1–5
        var ratingFactor = (profile.Rating - 1.0) / 4.0;

        // Tasa de aceptación: los conductores que rechazan con frecuencia se penalizan
        var acceptanceFactor = profile.AcceptanceRate;

        // Suma ponderada — ajusta los pesos según requisitos de producto
        return (distanceFactor * 0.5) + (ratingFactor * 0.35) + (acceptanceFactor * 0.15);
    }
}

public record ScoredDriver(string DriverId, double DistanceKm, double Rating, double Score);

public record DriverProfile(string DriverId, double Rating, double AcceptanceRate);
```

Los pesos son ajustables. En un sistema real se configurarían por ciudad y hora del día. Durante los desplazamientos matutinos, el peso de la distancia sube —los pasajeros quieren la recogida más rápida. De noche, el peso de la valoración sube —la seguridad importa más que la velocidad.

## Paso 4: Surge pricing

El surge pricing es una señal de oferta/demanda. Cuando muchos pasajeros están solicitando y hay pocos conductores disponibles, el precio sube para atraer más conductores y reducir la demanda.

El modelo más simple usa una ratio:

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

        if (supply == 0) return 3.0m; // sin conductores → surge máximo

        var ratio = demand / supply;

        return ratio switch
        {
            <= 1.0 => 1.0m,
            <= 1.5 => 1.2m,
            <= 2.0 => 1.5m,
            <= 3.0 => 2.0m,
            <= 4.0 => 2.5m,
            _ => 3.0m  // tope en 3x
        };
    }
}
```

`gridCell` es un identificador de celda H3 o geohash —una cadena que codifica un área geográfica. Se deriva de las coordenadas de recogida del pasajero. Todos los pasajeros y conductores en la misma celda comparten los mismos contadores de demanda/oferta.

La ventana móvil de 5 minutos mantiene el surge reactivo. Los contadores expiran de forma natural; no se necesita ningún job de limpieza. El tope en 3x es una decisión de negocio —un surge sin límite genera mala prensa y abandono de pasajeros más rápido de lo que atrae conductores.

## Paso 5: Estimación de tarifa

Antes de confirmar la solicitud, el pasajero ve una tarifa estimada. La estimación usa el multiplicador de surge del Paso 4 y una tarifa simple por km/por minuto:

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
        var estimatedMinutes = distanceKm / 0.5; // promedio aproximado de 30 km/h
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

La estimación es un rango, no un compromiso. La tarifa real se calcula al completar el viaje, basada en la distancia y el tiempo reales. Lo que importa en el momento de la solicitud es que el pasajero entienda que está en una zona de surge.

## Paso 6: El coordinador de solicitud de viaje

Aquí es donde las piezas se conectan. El coordinador se ejecuta cuando un pasajero toca "Solicitar". Es un servicio, no un controlador —orquesta los otros servicios y no tiene ningún conocimiento de HTTP:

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

        // Estima la tarifa con surge antes de crear el viaje
        var fareEstimate = await _fares.EstimateAsync(
            command.PickupLat, command.PickupLon,
            command.DropoffLat, command.DropoffLon,
            gridCell, _surge);

        // Encuentra conductores disponibles
        var candidates = await _matching.FindNearbyAsync(
            command.PickupLat, command.PickupLon,
            radiusKm: 5);

        if (candidates.Count == 0)
        {
            _logger.LogInformation("No drivers available near {Lat},{Lon}", 
                command.PickupLat, command.PickupLon);
            return TripRequestResult.NoDriversAvailable(fareEstimate);
        }

        // Crea el viaje en estado Requested
        var trip = Trip.Create(command.RiderId);
        _db.Trips.Add(trip);
        await _db.SaveChangesAsync(ct);

        // Registra la demanda para el cálculo de surge
        await _surge.RecordRequestAsync(gridCell);

        // Ofrece al mejor candidato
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

El coordinador no llama a `AssignDriver` directamente —publica un evento `DriverOfferSent`. El conductor recibe una notificación push, toca "Aceptar", y *eso* dispara `AssignDriver` a través del `TripService` de la Parte 2. Esto importa: el conductor podría rechazar, la oferta podría expirar, o el conductor podría desconectarse antes de responder. El viaje permanece en `Requested` hasta que el conductor acepta activamente.

## Paso 7: El flujo de aceptación del conductor

Cuando el conductor toca "Aceptar", necesitamos comprobar atómicamente que sigue disponible y asignar el viaje:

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
        // Comprueba la disponibilidad antes de confirmar la asignación
        if (!await _availability.IsAvailableAsync(driverId))
            return Result.Fail("Driver is no longer available.");

        // AssignDriver maneja el caso de concurrencia: si dos conductores
        // de alguna forma intentan aceptar el mismo viaje, el segundo
        // obtendrá DbUpdateConcurrencyException y fallará limpiamente.
        var result = await _trips.AssignDriverAsync(tripId, driverId, ct);

        if (result.Success)
            await _availability.SetOnTripAsync(driverId);

        return result;
    }
}
```

El `TripService.AssignDriverAsync` de la Parte 2 usa concurrencia optimista. Incluso si de alguna forma dos conductores tocan "Aceptar" en el mismo milisegundo, solo una escritura tiene éxito. El segundo obtiene una `DbUpdateConcurrencyException`, reintenta, descubre que el viaje ya está `DriverAssigned`, y falla limpiamente con un error significativo.

## Paso 8: El flujo completo de solicitud en Minimal API

Conectando el flujo completo a los endpoints:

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

// 1. El pasajero solicita un viaje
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

// 2. El conductor acepta el viaje
app.MapPost("/trips/{tripId:guid}/accept", async (
    Guid tripId,
    AcceptTripDto dto,
    DriverAcceptanceService acceptance,
    CancellationToken ct) =>
{
    var result = await acceptance.AcceptTripAsync(tripId, dto.DriverId, ct);
    return result.Success ? Results.Ok() : Results.Conflict(new { error = result.Error });
});

// 3. El conductor en camino a la recogida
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

// 4. El viaje comienza (conductor y pasajero en el punto de recogida)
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

// 5. El viaje se completa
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
        // La liberación del conductor sucede en el manejador del evento TripCompleted — no en línea.
        // Esto mantiene cancelaciones y completados consistentes: ambos caminos liberan
        // al conductor a través del mismo suscriptor de eventos, nunca desde la capa de API.
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex) { return Results.Conflict(new { error = ex.Message }); }
});

// 6. Obtener el multiplicador de surge para un área (mostrado al pasajero antes de confirmar)
app.MapGet("/surge", async (
    double lat,
    double lon,
    SurgePricingService surge) =>
{
    var gridCell = GeohashEncoder.Encode(lat, lon, precision: 5);
    var multiplier = await surge.GetSurgeMultiplierAsync(gridCell);
    return Results.Ok(new { multiplier });
});

// 7. El conductor se conecta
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

## Paso 9: El timeout de la oferta

Cuando enviamos un evento `DriverOfferSent`, el conductor tiene una ventana limitada para aceptar. Si no responde, necesitamos ofrecer el viaje al siguiente candidato. Este es el mismo patrón en segundo plano que los timeouts de viaje, pero a nivel de la oferta:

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

            // Encuentra viajes todavía en Requested (oferta no aceptada) pasado el timeout
            var stalled = await db.Trips
                .Where(t => t.Status == TripStatus.Requested && t.RequestedAt < cutoff)
                .ToListAsync(stoppingToken);

            foreach (var trip in stalled)
            {
                // Vuelve a ejecutar el emparejamiento — el candidato original podría haberse desconectado
                var nextCandidates = await matching.FindNearbyAsync(
                    trip.PickupLat, trip.PickupLon, radiusKm: 7); // radio ligeramente más amplio

                if (nextCandidates.Count == 0)
                {
                    // Cancela el viaje — no hay conductores disponibles
                    try
                    {
                        trip.Cancel("No drivers available after timeout.", "system");
                        await db.SaveChangesAsync(stoppingToken);
                    }
                    catch (Exception) { /* Ya transicionado */ }
                    continue;
                }

                var next = nextCandidates[0];
                await events.PublishAsync(new DriverOfferSent(trip.Id, next.DriverId, null), stoppingToken);
            }
        }
    }
}
```

Cada reintento amplía ligeramente el radio de búsqueda. Tras un número configurable de reintentos sin aceptación, el viaje se cancela. El `TripTimeoutService` de la Parte 2 actúa como el respaldo final si este servicio de alguna forma pierde un viaje.

## Lo que Uber realmente hace

La arquitectura aquí tiene la forma correcta, pero la implementación de Uber a escala difiere en aspectos importantes.

**El emparejamiento de conductores** usa su propio índice geoespacial, no Redis GEO de fábrica. Redis GEO usa un sorted set basado en geohash —rápido, pero la precisión es fija. Uber usa H3, el sistema de indexación geoespacial hexagonal propio de Uber, que permite cambios de resolución dinámicos y hace que las agregaciones (como el surge pricing por celda) sean mucho más limpias.

**El despacho de ofertas** en este artículo publica una oferta a la vez. Uber usa **despacho paralelo** —el viaje se ofrece a varios candidatos simultáneamente, y el primero en aceptar gana. Esto reduce significativamente el tiempo hasta la asignación al coste de "desperdiciar" ocasionalmente una oferta cuando múltiples conductores aceptan y todos menos uno tienen que ser rechazados.

**El surge pricing** en producción es un modelo aprendido, no una tabla de ratios. Las predicciones de demanda se basan en patrones históricos, eventos actuales y el clima. El multiplicador de surge se calcula en celdas H3 de grano fino y se interpola en los límites para evitar el problema de "¿por qué es más barato a 10 metros de aquí?".

**La asignación de viajes** usa un patrón saga, no las llamadas directas a la máquina de estados de aquí. El orquestador de asignación en Cadence/Temporal maneja la aceptación del conductor, los timeouts, las secuencias de respaldo, y la compensación de cancelación como un workflow durable —si el servicio se reinicia a mitad de la asignación, el workflow se reanuda desde donde lo dejó.

Nada de eso cambia los conceptos: encontrar conductores, puntuarlos, presentar un precio, forzar transiciones válidas, manejar casos de fallo. La escala cambia la implementación, no el modelo.

## Errores comunes

### Error 1: Consultar la base de datos para las ubicaciones de conductores

```csharp
// ❌ SQL no puede hacer esto eficientemente a volumen
var nearbyDrivers = await db.Drivers
    .Where(d => d.Status == "Available"
             && HaversineDistance(d.Lat, d.Lon, pickupLat, pickupLon) < 5)
    .ToListAsync();
```

PostGIS hace esto factible, pero sigues haciendo una lectura de disco por cada solicitud. A alto volumen, Redis GEO maneja millones de actualizaciones de posición por segundo y devuelve entradas cercanas en milisegundos de un solo dígito.

### Error 2: Surge pricing con un contador global

```csharp
// ❌ Un contador para toda la ciudad
await _redis.StringIncrementAsync("total:requests");
```

El surge pricing es hiper-local. Un superávit de conductores a nivel de ciudad no ayuda a un pasajero en un barrio donde cada conductor está en un viaje. Las celdas de grid granulares (geohash o H3) son la primitiva, no los agregados a nivel de ciudad.

### Error 3: Asignar un conductor sin comprobar la disponibilidad en la misma operación

```csharp
// ❌ Hueco entre la comprobación de disponibilidad y el cambio de estado
if (await _availability.IsAvailableAsync(driverId))
{
    // Otra solicitud llega aquí y asigna a este conductor en otro lugar
    await _trips.AssignDriverAsync(tripId, driverId);
}
```

La concurrencia optimista en la asignación del viaje (Parte 2) protege contra dos viajes compitiendo por un conductor solo si la llamada a `AssignDriver` es atómica con la escritura en base de datos. La comprobación de disponibilidad en Redis es un sistema separado —siempre hay un hueco. Gestiónalo: el bucle de reintentos de `TripService` sacará a la luz el estado obsoleto y fallará limpiamente.

### Error 4: No manejar el caso de "no hay conductores" en la UI

El escenario de no-conductores no es un error. Es un resultado esperado que debería mostrar al pasajero un mensaje útil, el nivel de surge actual, y un tiempo de espera estimado si quiere reintentar. Devolver un `500` o dejar al pasajero en un spinner durante 30 segundos es un fallo de producto, no solo técnico.

### Error 5: Olvidar liberar al conductor al cancelar

```csharp
// ❌ El conductor queda atascado en OnTrip en Redis incluso tras la cancelación
trip.Cancel("Rider cancelled.", "rider");
await db.SaveChangesAsync(ct);
// El conductor nunca vuelve a Available
```

Cada `Cancel` —ya sea por el pasajero, el timeout del sistema, o un fallo de pago— debe liberar al conductor de vuelta a `Available`. Conéctalo a través del manejador del evento de dominio `TripCancelled`, no en línea, para que suceda de forma consistente sin importar qué camino de código dispara la cancelación.

## Conclusión

Tres artículos, tres capas. La canalización de ubicación de la Parte 1 sabe dónde están los conductores. La máquina de estados de la Parte 2 sabe qué es un viaje. La lógica de emparejamiento y precios de este artículo sabe cómo conectar a un pasajero con un conductor con un precio que refleja la oferta y la demanda actuales.

Las piezas se mantienen independientes por diseño. La disponibilidad del conductor es estado de Redis, no un flag de base de datos. El surge pricing lee las mismas celdas de Redis sin saber nada de viajes. La máquina de estados del viaje no sabe nada de Redis. Cada servicio puede reemplazarse o escalarse de forma independiente.

Lo que lo mantiene unido es el bus de eventos. `DriverOfferSent`, `TripStarted`, `TripCompleted`, `TripCancelled` —estos son los contratos entre las partes del sistema. Cuando un viaje se completa, la máquina de estados no llama al servicio de pagos. Publica `TripCompleted`, y cada sistema que se interesa —pago, notificaciones, liberación de disponibilidad, ajuste de surge— responde de forma independiente.

Esa separación es lo que hace mantenible esta arquitectura a escala. Añade una nueva reacción a `TripCompleted` y nada más cambia. Añade un nuevo factor de puntuación de conductores y solo `DriverScoringService` cambia. El sistema estilo Uber que has construido en estos tres artículos no es una app CRUD de tutorial —es un enfoque estructural que resiste cuando los requisitos se complican.

---

*Parte 3 de la serie [Diseño de un sistema estilo Uber en .NET](/series).*

*Partes 1 y 2: [Seguimiento de ubicación en tiempo real](/blog/58-realtime-driver-location-dotnet) · [Máquina de estados del viaje](/blog/59-trip-state-machine-dotnet)*

*Código fuente completo: [github.com/AdrianBailador/uber-driver-matching-dotnet](https://github.com/AdrianBailador/uber-driver-matching-dotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/uber-driver-matching-dotnet/issues).*
