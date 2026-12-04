---
title: "Máquinas de estados en .NET: modelando el ciclo de vida de un viaje estilo Uber con EF Core"
summary: "Un viaje no es solo datos — es un ciclo de vida. Solicitado, asignado, en camino, completado, cancelado. Si te equivocas en las transiciones, dos conductores aceptan el mismo trayecto, o un pago se dispara dos veces. Así se modela correctamente en .NET."
date: "2026-05-17"
tags: ["dotnet", "csharp", "efcore", "architecture", "patterns", "production"]
series: "Diseño de un sistema estilo Uber en .NET"
seriesPart: 2
---

![State Machines in .NET: Modelling Uber's Trip Lifecycle – by Adrian Bailador Panero](trip-state-machine.png)

Un pasajero abre la app y solicita un viaje. Un conductor acepta. El conductor ya está yendo hacia el punto de recogida cuando un bug en el servicio de asignación se dispara una segunda vez —y asigna un conductor distinto al mismo viaje.

Ahora dos conductores se dirigen a la misma dirección, ambos creyendo que tienen la carrera. Uno de ellos llegará, esperará y se irá confundido. El otro completará el viaje. Dependiendo de cuál se marque como completado primero, al pasajero podrían cobrarle dos veces —o ninguna.

Esto es lo que pasa cuando almacenas los datos de un viaje como una fila plana en una base de datos sin forzar transiciones de estado válidas. No es un problema teórico. Es el tipo de bug que aparece en producción a las 2 de la madrugada de un viernes, después de meses funcionando bien en desarrollo.

Las máquinas de estados resuelven esto. No porque sean elegantes (aunque lo son) —sino porque hacen que las transiciones ilegales sean imposibles, no solo improbables.

Este es la Parte 2 de la serie Diseño de un sistema estilo Uber en .NET. En la [Parte 1](/blog/58-realtime-driver-location-dotnet) construimos la canalización de ubicación en tiempo real. Aquí modelamos el ciclo de vida del viaje: los estados, las transiciones, la persistencia y las condiciones de carrera.

## El ciclo de vida del viaje

Un viaje se mueve a través de una secuencia definida de estados. Cada estado tiene un conjunto limitado de transiciones válidas —y cualquier otra transición es un bug.

![The Trip Lifecycle – by Adrian Bailador Panero](diagram-serie2.png)

Las transiciones que más importan son las que *no* están permitidas. Un viaje no puede pasar de `Completed` de vuelta a `InProgress`. A un viaje `Cancelled` no se le puede asignar un conductor. Un pago no puede dispararse en un viaje `Requested`. No son casos extremos —son los límites que definen qué *es* un viaje.

## Paso 1: Modelando los estados

Empieza con un enum que exprese el ciclo de vida completo:

```csharp
public enum TripStatus
{
    Requested,
    DriverAssigned,
    DriverEnRoute,
    InProgress,
    Completed,
    Cancelled,
    PaymentFailed
}
```

Y un record para las transiciones que quieres lanzar como eventos de dominio:

```csharp
public abstract record TripEvent
{
    public Guid TripId { get; init; }
    public DateTimeOffset OccurredAt { get; init; } = DateTimeOffset.UtcNow;
}

public record DriverAssigned(Guid TripId, string DriverId) : TripEvent;
public record TripStarted(Guid TripId) : TripEvent;
public record TripCompleted(Guid TripId, decimal FareAmount) : TripEvent;
public record TripCancelled(Guid TripId, string Reason, string CancelledBy) : TripEvent;
public record PaymentFailed(Guid TripId, string Reason) : TripEvent;
```

## Paso 2: Las reglas de transición

La máquina de estados es solo un conjunto de reglas: dado el estado actual, ¿qué transiciones son válidas?

```csharp
public static class TripTransitions
{
    private static readonly Dictionary<TripStatus, HashSet<TripStatus>> _allowed = new()
    {
        [TripStatus.Requested]      = [TripStatus.DriverAssigned, TripStatus.Cancelled],
        [TripStatus.DriverAssigned] = [TripStatus.DriverEnRoute, TripStatus.Cancelled],
        [TripStatus.DriverEnRoute]  = [TripStatus.InProgress, TripStatus.Cancelled],
        [TripStatus.InProgress]     = [TripStatus.Completed, TripStatus.Cancelled],
        [TripStatus.Completed]      = [TripStatus.PaymentFailed],
        [TripStatus.PaymentFailed]  = [TripStatus.Completed, TripStatus.Cancelled],
        [TripStatus.Cancelled]      = [],
    };

    public static bool IsAllowed(TripStatus from, TripStatus to)
        => _allowed.TryGetValue(from, out var targets) && targets.Contains(to);

    public static void Validate(TripStatus from, TripStatus to)
    {
        if (!IsAllowed(from, to))
            throw new InvalidTripTransitionException(from, to);
    }
}

public class InvalidTripTransitionException : Exception
{
    public InvalidTripTransitionException(TripStatus from, TripStatus to)
        : base($"Cannot transition trip from {from} to {to}.") { }
}
```

Esto es la máquina de estados completa. Un diccionario. Cuando añades un nuevo estado o una nueva transición, cambias una línea. Cuando alguien intenta una transición ilegal, obtiene una excepción de inmediato —no una corrupción de datos silenciosa.

Una nota de diseño: `Validate` lanza una excepción, lo que significa que bajo alta carga concurrente la generación del stack trace tiene un coste pequeño pero medible. Si las transiciones ilegales son genuinamente *esperadas* a volumen (por ejemplo, una tormenta de reintentos golpeando un viaje ya cancelado), considera sustituir la excepción por un tipo `Result` —el mismo patrón usado en la capa de servicio más abajo. El método `IsAllowed` ya existe exactamente para esa comprobación sin asignar una excepción. Para la mayoría de sistemas el camino de la excepción está bien; para servicios de muy alto throughput vale la pena considerarlo.

## Paso 3: El agregado Trip

La clase `Trip` controla las transiciones de estado y lanza eventos de dominio. Nada fuera de ella puede cambiar su estado directamente. El `private set` en cada propiedad no es solo encapsulación —es una garantía de consistencia de invariantes. `DriverId` solo se establece durante `AssignDriver`, `FareAmount` solo durante `Complete`, `CompletedAt` solo cuando el viaje realmente termina. No hay forma de crear un `Trip` en un estado donde `Status` sea `Completed` pero `FareAmount` sea null, o donde `DriverId` esté asignado en un viaje `Cancelled`. La clase hace que esas combinaciones sean estructuralmente imposibles:

```csharp
public class Trip
{
    public Guid Id { get; private set; }
    public string RiderId { get; private set; }
    public string? DriverId { get; private set; }
    public TripStatus Status { get; private set; }
    public decimal? FareAmount { get; private set; }
    public DateTimeOffset RequestedAt { get; private set; }
    public DateTimeOffset? CompletedAt { get; private set; }
    public byte[] RowVersion { get; private set; } = [];

    private readonly List<TripEvent> _events = [];
    public IReadOnlyList<TripEvent> Events => _events.AsReadOnly();

    private Trip() { }

    public static Trip Create(Guid riderId)
    {
        return new Trip
        {
            Id = Guid.NewGuid(),
            RiderId = riderId.ToString(),
            Status = TripStatus.Requested,
            RequestedAt = DateTimeOffset.UtcNow
        };
    }

    public void AssignDriver(string driverId)
    {
        TripTransitions.Validate(Status, TripStatus.DriverAssigned);
        DriverId = driverId;
        Status = TripStatus.DriverAssigned;
        _events.Add(new DriverAssigned(Id, driverId));
    }

    public void DriverEnRoute()
    {
        TripTransitions.Validate(Status, TripStatus.DriverEnRoute);
        Status = TripStatus.DriverEnRoute;
    }

    public void Start()
    {
        TripTransitions.Validate(Status, TripStatus.InProgress);
        Status = TripStatus.InProgress;
        _events.Add(new TripStarted(Id));
    }

    public void Complete(decimal fareAmount)
    {
        TripTransitions.Validate(Status, TripStatus.Completed);
        Status = TripStatus.Completed;
        FareAmount = fareAmount;
        CompletedAt = DateTimeOffset.UtcNow;
        _events.Add(new TripCompleted(Id, fareAmount));
    }

    public void FailPayment(string reason)
    {
        TripTransitions.Validate(Status, TripStatus.PaymentFailed);
        Status = TripStatus.PaymentFailed;
        _events.Add(new PaymentFailed(Id, reason));
    }

    public void Cancel(string reason, string cancelledBy)
    {
        TripTransitions.Validate(Status, TripStatus.Cancelled);
        Status = TripStatus.Cancelled;
        _events.Add(new TripCancelled(Id, reason, cancelledBy));
    }
}
```

La propiedad `RowVersion` no es solo metadata —es la clave para prevenir la condición de carrera con la que abrimos el artículo. La usaremos en un momento.

## Paso 4: Persistiendo el estado con EF Core

El viaje necesita una tabla. La columna `RowVersion` es lo que hace seguras las actualizaciones concurrentes:

```csharp
public class TripConfiguration : IEntityTypeConfiguration<Trip>
{
    public void Configure(EntityTypeBuilder<Trip> builder)
    {
        builder.HasKey(t => t.Id);

        builder.Property(t => t.Status)
            .HasConversion<string>();

        builder.Property(t => t.RowVersion)
            .IsRowVersion();

        builder.Property(t => t.RiderId).IsRequired();
        builder.Property(t => t.FareAmount).HasColumnType("decimal(10,2)");
    }
}
```

`IsRowVersion()` le indica a EF Core que incluya esta columna en la cláusula `WHERE` de cada instrucción `UPDATE`. SQL Server usa `rowversion`; PostgreSQL usa `xmin`. En cualquier caso, si la fila ha sido modificada desde que la leíste, la actualización afectará a 0 filas y EF Core lanzará `DbUpdateConcurrencyException`.

Para los eventos de dominio, añade una tabla separada que actúe como registro de auditoría:

```csharp
public class TripEventLog
{
    public long Id { get; set; }
    public Guid TripId { get; set; }
    public string EventType { get; set; } = string.Empty;
    public string Payload { get; set; } = string.Empty;
    public DateTimeOffset OccurredAt { get; set; }
}
```

## Paso 5: Manejando la condición de carrera

Aquí es donde la mayoría de implementaciones se desmorona. Dos solicitudes llegan en el mismo milisegundo —una del pasajero cancelando, otra del servicio de asignación asignando un conductor. Ambas leen el viaje como `Requested`. Ambas intentan una transición. Sin protección, ambas tienen éxito, dejando el viaje en un estado indefinido.

El servicio que asigna un conductor:

```csharp
public class TripService
{
    private readonly AppDbContext _db;
    private readonly IEventBus _events;

    public TripService(AppDbContext db, IEventBus events)
    {
        _db = db;
        _events = events;
    }

    public async Task<Result> AssignDriverAsync(
        Guid tripId,
        string driverId,
        CancellationToken ct = default)
    {
        const int maxRetries = 3;

        for (var attempt = 0; attempt < maxRetries; attempt++)
        {
            var trip = await _db.Trips.FindAsync([tripId], ct);

            if (trip is null)
                return Result.Fail("Trip not found.");

            if (trip.Status == TripStatus.Cancelled)
                return Result.Fail("Trip was already cancelled.");

            try
            {
                trip.AssignDriver(driverId);
                await _db.SaveChangesAsync(ct);

                // Publica los eventos de dominio tras un guardado exitoso
                foreach (var evt in trip.Events)
                    await _events.PublishAsync(evt, ct);

                return Result.Ok();
            }
            catch (InvalidTripTransitionException ex)
            {
                return Result.Fail(ex.Message);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Otro proceso modificó este viaje entre nuestra lectura y nuestra escritura.
                // Refresca y reintenta — el estado que leímos está obsoleto.
                if (attempt == maxRetries - 1)
                    return Result.Fail("Trip is being modified concurrently. Please retry.");

                await Task.Delay(TimeSpan.FromMilliseconds(50 * (attempt + 1)), ct);
            }
        }

        return Result.Fail("Failed to assign driver after retries.");
    }
}
```

El bucle de reintentos es importante. `DbUpdateConcurrencyException` significa que *otro llegó primero* —el viaje se modificó entre cuando lo leímos y cuando intentamos escribirlo. No nos rendimos: recargamos el estado actual y reintentamos, hasta tres veces. Si el viaje fue cancelado mientras reintentábamos, la `InvalidTripTransitionException` nos detendrá limpiamente.

Este patrón —leer, modificar, guardar, capturar excepción de concurrencia, reintentar— es concurrencia optimista. Asume que los conflictos son raros y los gestiona cuando ocurren, en vez de bloquear la fila durante toda la operación.

## Paso 6: Eventos de dominio impulsando efectos secundarios

Cuando un viaje se completa, varias cosas tienen que pasar: cobrar el método de pago, enviar el recibo, actualizar las estadísticas del conductor, liberar al conductor de vuelta al pool disponible. Ninguna de estas pertenece a `TripService`. Son preocupaciones separadas, disparadas por el evento `TripCompleted`.

```csharp
public class TripCompletedHandler
{
    private readonly IPaymentService _payments;
    private readonly INotificationService _notifications;
    private readonly IDriverAvailabilityService _availability;

    public async Task HandleAsync(TripCompleted evt, CancellationToken ct = default)
    {
        // Cada una de estas es independiente — un fallo no debería bloquear a las otras
        var paymentResult = await _payments.ChargeAsync(evt.TripId, evt.FareAmount, ct);

        if (!paymentResult.Success)
        {
            // Publica PaymentFailed — TripService manejará la transición de estado
            await PublishPaymentFailedAsync(evt.TripId, paymentResult.Error, ct);
            return;
        }

        await Task.WhenAll(
            _notifications.SendReceiptAsync(evt.TripId, evt.FareAmount, ct),
            _availability.ReleaseDriverAsync(evt.TripId, ct));
    }
}
```

El `TripCompletedHandler` no sabe cómo funcionan los viajes. Sabe qué hacer cuando uno se completa. Esta separación significa que puedes añadir una nueva reacción a `TripCompleted` —un premio de puntos de lealtad, un ajuste de surge pricing, un evento de pipeline de datos— sin tocar ninguna lógica de viajes.

**El hueco que deberías conocer.** Despachar eventos después de `SaveChangesAsync` es el orden correcto —nunca quieres publicar un evento para una escritura que no se confirmó. Pero deja una ventana: si el proceso se cae después de que la escritura en base de datos tenga éxito pero antes de que `IEventBus.PublishAsync` se complete, el viaje queda `Completed` en la base de datos y el evento de pago nunca se despachó. Al pasajero no se le cobrará.

Para una fiabilidad del 100%, usa el **Patrón Outbox**: en lugar de publicar directamente al bus de eventos, guarda el payload del evento en una tabla `OutboxMessages` *dentro de la misma transacción de base de datos que el cambio de estado*. Un worker en segundo plano luego lee y despacha esos eventos, marcando cada uno como procesado. Si el proceso se cae a mitad del despacho, el worker reintenta. El evento nunca se pierde porque se confirmó atómicamente junto con el estado.

La implementación de este artículo es correcta para la mayoría de sistemas. Si los pagos perdidos o las notificaciones perdidas son genuinamente inaceptables, el Patrón Outbox es el siguiente paso.

## Paso 7: Manejando los timeouts

Un viaje `Requested` que no consigue conductor en 60 segundos debería cancelarse automáticamente. Esto es una preocupación en segundo plano, no parte de la lógica propia del viaje:

```csharp
public class TripTimeoutService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<TripTimeoutService> _logger;
    private static readonly TimeSpan CheckInterval = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(60);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(CheckInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var events = scope.ServiceProvider.GetRequiredService<IEventBus>();

            var cutoff = DateTimeOffset.UtcNow - RequestTimeout;

            var timedOut = await db.Trips
                .Where(t => t.Status == TripStatus.Requested && t.RequestedAt < cutoff)
                .ToListAsync(stoppingToken);

            foreach (var trip in timedOut)
            {
                try
                {
                    trip.Cancel("No driver found within timeout.", "system");
                    await db.SaveChangesAsync(stoppingToken);

                    foreach (var evt in trip.Events)
                        await events.PublishAsync(evt, stoppingToken);
                }
                catch (DbUpdateConcurrencyException)
                {
                    // Un conductor fue asignado en el mismo instante en que intentábamos cancelar.
                    // El conductor ganó — ese es el resultado correcto. Omitir.
                    _logger.LogInformation("Trip {TripId} was assigned during timeout window, skipping cancel.", trip.Id);
                }
                catch (InvalidTripTransitionException)
                {
                    // El viaje ya fue transicionado por otro proceso. Omitir.
                }
            }
        }
    }
}
```

Nota cómo `DbUpdateConcurrencyException` aquí no es un error —significa que el viaje fue asignado justo cuando estábamos a punto de cancelarlo. El conductor ganó la carrera. Ese es exactamente el resultado correcto, y lo registramos y seguimos adelante.

## Paso 8: Conectándolo todo

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));

builder.Services.AddScoped<TripService>();
builder.Services.AddHostedService<TripTimeoutService>();

var app = builder.Build();

// Solicitar un viaje
app.MapPost("/trips", async (
    RequestTripDto request,
    TripService service,
    AppDbContext db,
    CancellationToken ct) =>
{
    var trip = Trip.Create(request.RiderId);
    db.Trips.Add(trip);
    await db.SaveChangesAsync(ct);
    return Results.Created($"/trips/{trip.Id}", new { tripId = trip.Id });
});

// Asignar un conductor
app.MapPost("/trips/{tripId:guid}/assign", async (
    Guid tripId,
    AssignDriverDto request,
    TripService service,
    CancellationToken ct) =>
{
    var result = await service.AssignDriverAsync(tripId, request.DriverId, ct);
    return result.Success ? Results.Ok() : Results.Conflict(new { error = result.Error });
});

// Iniciar el viaje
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
        foreach (var evt in trip.Events)
            await events.PublishAsync(evt, ct);
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex)
    {
        return Results.Conflict(new { error = ex.Message });
    }
});

// Completar el viaje
app.MapPost("/trips/{tripId:guid}/complete", async (
    Guid tripId,
    CompleteTripDto request,
    AppDbContext db,
    IEventBus events,
    CancellationToken ct) =>
{
    var trip = await db.Trips.FindAsync([tripId], ct);
    if (trip is null) return Results.NotFound();

    try
    {
        trip.Complete(request.FareAmount);
        await db.SaveChangesAsync(ct);
        foreach (var evt in trip.Events)
            await events.PublishAsync(evt, ct);
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex)
    {
        return Results.Conflict(new { error = ex.Message });
    }
});

app.Run();
```

## Lo que Uber realmente hace

La máquina de estados de viajes de Uber es significativamente más compleja. Tienen estados intermedios para confirmación de llegada del conductor, manejo de desviaciones de ruta, solicitudes de paradas, y cancelaciones parciales del trayecto. Su concurrencia se maneja no con versiones de fila en base de datos sino con bloqueos distribuidos y event sourcing —cada cambio de estado es un evento inmutable añadido a un stream, y el estado actual se deriva reproduciendo esos eventos.

Su sistema de timeouts es parte de una capa de orquestación más amplia (han escrito públicamente sobre el uso de Cadence/Temporal para esto) que maneja reintentos, transacciones compensatorias, y coordinación distribuida al estilo saga.

Lo que hemos construido es la forma estructural correcta: estados explícitos, transiciones validadas, concurrencia optimista, eventos de dominio como mecanismo de integración. A la escala de Uber, los mismos conceptos aplican con más piezas móviles y mayores requisitos de tolerancia a fallos.

## Errores comunes

### Error 1: Status como un string crudo sin forzar transiciones

```csharp
// ❌ Nada previene que se establezca cualquier valor
public class Trip
{
    public string Status { get; set; } = "Requested";
}

// En cualquier parte del código...
trip.Status = "Completed"; // Sin validación. Sin eventos. Corrupción silenciosa.
```

Si el campo de estado es públicamente asignable, no tienes una máquina de estados —tienes una columna de texto. Cualquier código en cualquier parte puede poner el viaje en cualquier estado, saltándose cada regla que creías tener.

### Error 2: Comprobar el estado en el servicio en vez de en el agregado

```csharp
// ❌ Regla de negocio filtrándose fuera del dominio
public async Task AssignDriverAsync(Guid tripId, string driverId)
{
    var trip = await _db.Trips.FindAsync(tripId);

    if (trip.Status != "Requested") // string mágico
        throw new Exception("Cannot assign driver");

    trip.DriverId = driverId;
    trip.Status = "DriverAssigned"; // seguimos con un string crudo
}
```

Cuando la lógica de transición vive en el servicio, se duplicará. El segundo endpoint que asigne un conductor copiará la comprobación o la olvidará. El agregado debe ser dueño de las reglas.

### Error 3: Despachar eventos antes de que SaveChangesAsync tenga éxito

```csharp
// ❌ Evento publicado antes de que el estado esté confirmadamente guardado
await _events.PublishAsync(new TripCompleted(trip.Id, fare));
await db.SaveChangesAsync(); // si esto falla, el evento ya está fuera
```

Si la escritura en base de datos falla, el evento ya está en el bus. Un handler de pago en algún lugar ha recibido `TripCompleted` para un viaje que la base de datos no reconoce como completado. Al pasajero se le cobra por un viaje que no terminó.

Guarda siempre el estado primero, publica después. Pero sé honesto contigo mismo: despachar después de `SaveChangesAsync` todavía deja un hueco —si el proceso muere después de la escritura en BD pero antes de la publicación, el evento se pierde. Ese hueco es aceptable en muchos sistemas. Cuando no lo es —cuando un pago perdido o una notificación perdida son genuinamente inaceptables— la solución es el Patrón Outbox descrito en el Paso 6.

### Error 4: Ignorar DbUpdateConcurrencyException

```csharp
// ❌ La excepción se propaga como un error 500
trip.AssignDriver(driverId);
await db.SaveChangesAsync(); // lanza DbUpdateConcurrencyException bajo carga
```

Bajo carga, las modificaciones concurrentes son esperadas, no excepcionales. Manéjalas explícitamente: reintenta con estado fresco, o devuelve una respuesta de conflicto significativa al llamador.

### Error 5: Sin timeout para viajes atascados

Un viaje atascado en `Requested` para siempre porque ningún conductor aceptó es invisible sin monitorización activa. Añade el servicio en segundo plano. Añade una alerta si la cola de timeouts crece por encima de un umbral.

## Conclusión

El ciclo de vida de un viaje es un contrato. Hace promesas: un viaje `Completed` alguna vez fue `InProgress`, un viaje `Cancelled` nunca se convertirá en `Completed`, a un conductor solo se le asignará una vez. Forzar esas promesas a nivel de código —a través de las reglas de transición del agregado, el token de concurrencia RowVersion, y los eventos de dominio como punto de integración— es lo que convierte una columna de estado en una máquina de estados propiamente dicha.

La condición de carrera con la que abrimos no se parchea añadiendo más comprobaciones. Se resuelve estructuralmente: la base de datos rechaza la segunda escritura a nivel de capa de datos, y la lógica de reintentos la maneja con elegancia. Sin bloqueos. Sin coordinación distribuida. Solo una cláusula `WHERE RowVersion = @expected` haciendo su trabajo.

En el próximo artículo lo uniremos todo: el diseño completo del sistema estilo Uber, combinando la canalización de ubicación de la Parte 1 y el ciclo de vida del viaje de este artículo en una arquitectura completa con emparejamiento de conductores, surge pricing y el flujo completo de solicitud.

---

*Parte 2 de la serie [Diseño de un sistema estilo Uber en .NET](/series).*

*Código fuente completo: [github.com/AdrianBailador/trip-state-machine-dotnet](https://github.com/AdrianBailador/trip-state-machine-dotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/trip-state-machine-dotnet/issues).*
