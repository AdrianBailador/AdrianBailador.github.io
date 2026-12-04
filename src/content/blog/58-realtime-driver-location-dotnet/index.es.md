---
title: "Seguimiento de ubicación de conductores en tiempo real en .NET: Redis GEO, buffer de estado y SignalR"
summary: "Uber procesa millones de actualizaciones GPS cada segundo. Así se construye en .NET la misma canalización de seguimiento de ubicación en tiempo real —desde la actualización del conductor hasta el mapa del pasajero— usando Redis GEO, un buffer de estado mutable y SignalR."
date: "2026-05-11"
tags: ["dotnet", "csharp", "redis", "signalr", "architecture", "production"]
series: "Diseño de un sistema estilo Uber en .NET"
seriesPart: 1
---

![Real-time Driver Location Tracking in .NET – by Adrian Bailador Panero](realtime-driver-location.png)

Cada cuatro segundos, cada conductor activo de Uber envía sus coordenadas GPS a un servidor.

En hora pico, eso son aproximadamente 5 millones de actualizaciones por minuto —antes incluso de contar a los pasajeros viendo moverse a su conductor en un mapa en tiempo real. La canalización de ubicación es el latido de toda la plataforma. Si se ralentiza, conductores y pasajeros se desincronizan. Si cae, la app es efectivamente inútil.

Construir algo así en .NET es un buen ejercicio para saber cuándo *no* recurrir a una base de datos. Los datos de ubicación son de alta frecuencia, de vida corta y geoespaciales. Una base de datos relacional colapsaría bajo esa carga de escritura. Lo que se necesita es Redis.

Este es el primer artículo de una miniserie sobre el diseño de un sistema estilo Uber en .NET. Aquí construimos la canalización de seguimiento de ubicación. En los dos próximos artículos cubriremos la máquina de estados del viaje y el diseño completo del sistema.

## El problema en términos concretos

Antes de escribir código, ayuda hacer tangibles los números:

- **5 millones de conductores activos** en hora pico, cada uno enviando una actualización GPS cada 4 segundos
- **~1,25 millones de escrituras por segundo** en la capa de Redis
- **Pasajeros** viendo un punto moviéndose en un mapa —las actualizaciones deben sentirse instantáneas (menos de 1 segundo de latencia)
- **Emparejamiento de conductores** —cuando un pasajero solicita un viaje, el sistema necesita encontrar conductores disponibles en un radio en milisegundos

Una implementación naíf almacena cada actualización en una tabla SQL. Tras dos minutos de carga se convierte en una tabla de 150 millones de filas con una cola de escritura acumulada hasta el horizonte. Ese no es el cuello de botella que quieres depurar a las 11 de la noche.

La arquitectura que construiremos en su lugar:

![Architecture – by Adrian Bailador Panero](diagram.png)
## Paso 1: Modelando la actualización de ubicación

Mantenlo simple. Una actualización de ubicación es un mensaje delgado:

```csharp
public record LocationUpdate(
    string DriverId,
    double Latitude,
    double Longitude,
    DateTimeOffset Timestamp);
```

El conductor envía esto cada cuatro segundos. No almacenamos historial aquí —eso es una preocupación separada para analítica. Lo que almacenamos es la *posición actual*.

## Paso 2: El buffer de estado de ubicación

El primer instinto aquí es usar una cola —`Channel<T>`, un bus de mensajes, algo que retenga actualizaciones hasta que puedan procesarse. Ese instinto está equivocado para este problema.

Una cola implica que cada elemento importa. En el seguimiento de ubicación, solo importa la posición *más reciente* por conductor. Si un conductor envía 10 actualizaciones mientras el procesador está ocupado, 9 de ellas son ruido —solo necesitas la más reciente. Una cola retiene las 10 y las procesa en orden; para cuando llega a la actualización 10 está procesando historia, no el presente.

El modelo correcto es estado mutable por conductor. Un `ConcurrentDictionary<string, LocationUpdate>` donde cada escritura simplemente sobrescribe el valor anterior:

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

El conjunto `_dirty` rastrea qué conductores han enviado actualizaciones desde el último volcado. `TakeSnapshot` devuelve solo esos conductores —si un conductor no se ha movido, no hay nada que escribir en Redis. Esto significa que el volcado es proporcional a la actividad, no al número total de conductores.

Las escrituras del endpoint son O(1) y nunca bloquean, sin importar lo que esté haciendo el procesador en segundo plano:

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

Sin desbordamiento. Sin actualizaciones obsoletas bloqueando a las más nuevas. Limitación de tasa natural incorporada —si un conductor envía 10 actualizaciones entre volcados, solo ocurre 1 escritura en Redis.

## Paso 3: Redis GEO

Redis tiene un tipo de dato geoespacial nativo respaldado por sorted sets. Los comandos clave:

- `GEOADD key longitude latitude member` —almacena o actualiza una posición
- `GEOSEARCH key FROMMEMBER member BYRADIUS radius unit` —encuentra todos los miembros dentro de un radio
- `GEOPOS key member` —obtiene la posición actual de un miembro

En StackExchange.Redis:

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

`GEOSEARCH` devuelve conductores ordenados por distancia y es lo bastante rápido para consultarlo en cada solicitud de un pasajero —se ejecuta en O(N+log(M)) donde N es el tamaño del conjunto de resultados, no el total de conductores.

Una nota importante: Redis GEO almacena posiciones como floats comprimidos, así que hay una pequeña pérdida de precisión (~0,6mm de error). Para navegación eso es irrelevante. Lo que importa es que un `GEOSEARCH` devolviendo los 10 conductores más cercanos en un radio de 5km termina en menos de un milisegundo incluso con millones de posiciones almacenadas.

## Paso 4: El procesador en segundo plano

El `BackgroundService` vuelca el buffer de estado a Redis cada 500ms usando `PeriodicTimer`:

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

`PeriodicTimer` es la forma idiomática en .NET 6+ de ejecutar trabajo periódico en un servicio hospedado —no deriva (cada tick se mide desde el inicio del tick anterior, no desde su fin) y la cancelación se gestiona automáticamente.

Cada volcado toca solo a los conductores que enviaron actualizaciones desde el último tick. Si ningún conductor se movió, `TakeSnapshot` devuelve una lista vacía y el bucle se salta de inmediato. La escritura en Redis y el push de SignalR son independientes —un push fallido no bloquea la actualización en Redis, y una única notificación de UI perdida es invisible para el pasajero.

## Paso 5: Hub de SignalR

El pasajero abre una conexión WebSocket cuando está siguiendo un viaje. Se une a un grupo nombrado según el conductor al que está rastreando:

```csharp
public class DriverLocationHub : Hub
{
    public async Task WatchDriver(string driverId)
    {
        // Abandona primero cualquier grupo anterior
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

En el lado del cliente (TypeScript mínimo):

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

El `withAutomaticReconnect()` es crítico: las conexiones móviles se caen constantemente. Sin él, un pequeño corte de red deja al pasajero con un mapa congelado y sin indicación de que algo va mal.

## Paso 6: Conectándolo todo

```csharp
var builder = WebApplication.CreateBuilder(args);

// Redis
var redis = await ConnectionMultiplexer.ConnectAsync(builder.Configuration["Redis:ConnectionString"]!);
builder.Services.AddSingleton<IConnectionMultiplexer>(redis);
builder.Services.AddSingleton<ILocationStore, RedisLocationStore>();

// Buffer de estado de ubicación — estado mutable por conductor, volcado periódicamente
builder.Services.AddSingleton<LocationStateBuffer>();

// SignalR — añade .AddStackExchangeRedis(...) al escalar horizontalmente
builder.Services.AddSignalR();

// Procesador en segundo plano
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

## Gestionando la escala

La versión de instancia única de arriba funciona bien hasta unos pocos miles de conductores concurrentes. Cuando necesitas escalar horizontalmente, dos cosas cambian:

**El backplane de SignalR.** Por defecto, SignalR solo envía a conexiones en la misma instancia de servidor. Con múltiples instancias, una actualización de conductor que llega a la instancia A no alcanzará a un pasajero conectado a la instancia B. La solución es un backplane de Redis:

```csharp
builder.Services.AddSignalR()
    .AddStackExchangeRedis(builder.Configuration["Redis:ConnectionString"]!);
```

Una línea, y SignalR usa pub/sub de Redis para distribuir mensajes entre todas las instancias.

**El buffer de estado es por instancia.** `LocationStateBuffer` está en memoria —no sobrevive a reinicios ni abarca instancias. Para este caso de uso eso está bien: los conductores reenvían su posición cada 4 segundos, así que tras un reinicio el buffer se rellena en segundos sin impacto visible para el usuario.

## Lo que Uber realmente hace

La arquitectura real de Uber es más compleja —usan un sistema de particionamiento geoespacial personalizado llamado H3 (indexación geoespacial jerárquica hexagonal), particionan las actualizaciones de conductores por ciudad y región, y procesan los datos de ubicación a través de una canalización de streaming (Apache Kafka → Flink). Su sistema de despacho es un servicio separado con su propio algoritmo de emparejamiento.

Lo que hemos construido captura la forma esencial: un camino de escritura rápido que no bloquea sobre la persistencia, un índice geoespacial de Redis que responde "¿quién está cerca?" en milisegundos, y un canal WebSocket que mantiene en vivo el mapa del pasajero.

Las diferencias son de escala y complejidad operativa, no de dirección arquitectónica. Los bloques de construcción son los mismos.

## Errores comunes

### Error 1: Escribir la ubicación directamente en SQL

```csharp
// ❌ Cada actualización GPS golpea la base de datos
await _dbContext.DriverLocations.AddAsync(new DriverLocation
{
    DriverId = update.DriverId,
    Latitude = update.Latitude,
    Longitude = update.Longitude,
    Timestamp = update.Timestamp
});
await _dbContext.SaveChangesAsync();
```

Esto funciona en desarrollo y colapsa en producción. La ubicación es un dato efímero —solo necesitas la posición actual, no cada posición. Si necesitas historial para analítica, escribe a un almacén de series temporales o a un stream de solo-append de forma asíncrona, no en línea dentro del camino de la solicitud.

### Error 2: Bloquear el hilo HTTP en Redis

```csharp
// ❌ La solicitud del conductor se bloquea hasta que Redis confirma la escritura
await _redis.GeoAddAsync(DriversKey, new GeoEntry(lon, lat, driverId));
return Results.Ok();
```

Redis es rápido, pero añadir E/S de red a cada solicitud de conductor serializa tu throughput. El buffer de estado desacopla el tiempo de respuesta HTTP del tiempo de escritura en Redis —el conductor recibe un `202` en microsegundos y Redis se pone al día en el siguiente tick de volcado.

### Error 3: Usar una cola cuando necesitas estado mutable

```csharp
// ❌ El Channel encola cada actualización — procesa posiciones obsoletas
Channel.CreateBounded<LocationUpdate>(new BoundedChannelOptions(10_000)
{
    FullMode = BoundedChannelFullMode.DropOldest
});
```

Una cola con `DropOldest` descarta de forma impredecible bajo carga y procesa posiciones intermedias que ya están obsoletas para cuando el consumidor las alcanza. El seguimiento de ubicación es un problema de estado, no de paso de mensajes. Modélalo como estado.

### Error 4: Un grupo de SignalR por viaje en vez de por conductor

```csharp
// ❌ Nombrar el grupo según el viaje
await Groups.AddToGroupAsync(connectionId, $"trip:{tripId}");
```

Los IDs de viaje cambian con reintentos y reasignaciones. Los IDs de conductor no. Nombra el grupo según el conductor y el pasajero se une/abandona a medida que cambia la asignación.

### Error 5: Olvidar el backplane al escalar SignalR

```csharp
// ❌ Múltiples instancias, sin backplane
// Las actualizaciones de conductor llegan a la instancia A, el pasajero está conectado a la instancia B
// → el mapa del pasajero se congela
builder.Services.AddSignalR(); // falta .AddStackExchangeRedis(...)
```

Este es el bug de producción más común en despliegues de SignalR. Todo funciona en una sola instancia en desarrollo y se rompe silenciosamente al escalar a dos.

## Conclusión

La canalización de seguimiento de ubicación es un buen ejemplo de cómo hacer coincidir la abstracción con el problema. Las actualizaciones GPS son de alta frecuencia, de vida corta y geoespaciales —así que las modelamos como estado mutable (no una cola), las indexamos en Redis GEO (no una tabla relacional), y empujamos los cambios en tiempo real vía SignalR (no polling).

Nada de esto requirió un framework pesado ni un doctorado en sistemas distribuidos. Es un `ConcurrentDictionary`, un sorted set de Redis, y un grupo de WebSocket —primitivas estándar de .NET combinadas para manejar un problema de escala genuinamente difícil.

En el próximo artículo construiremos la máquina de estados del viaje: cómo un trayecto pasa de `Requested` a `Completed`, cómo manejar transiciones de estado concurrentes, y cómo persistir el ciclo de vida con EF Core.

---

*Parte 1 de la serie [Diseño de un sistema estilo Uber en .NET](#).*

*Código fuente completo: [github.com/AdrianBailador/realtime-driver-location-dotnet](https://github.com/AdrianBailador/realtime-driver-location-dotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/realtime-driver-location-dotnet/issues).*
