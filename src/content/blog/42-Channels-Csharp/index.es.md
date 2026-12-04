---
title: "Channels en C#"
summary: "Aprende a construir aplicaciones productor-consumidor de alto rendimiento y thread-safe con System.Threading.Channels. Explora los channels acotados y no acotados, las estrategias de backpressure y patrones de implementación reales."
date: "2026-01-04"
tags: ["csharp", "dotnet", "concurrency", "async", "channels", "producer-consumer", "threading", "performance"]
---
![Channels in C# – por Adrian Bailador Panero](Channels.png)

Las aplicaciones modernas necesitan con frecuencia gestionar procesamiento de datos concurrente, donde uno o más productores generan datos mientras los consumidores los procesan. El espacio de nombres `System.Threading.Channels` ofrece un mecanismo potente y thread-safe para implementar estos patrones productor-consumidor sin la complejidad de la sincronización manual.

## ¿Qué son los Channels?

Los channels son una abstracción de alto nivel para pasar datos entre productores y consumidores de forma asíncrona. Piensa en un channel como una cola thread-safe que permite a varios hilos enviar y recibir mensajes sin necesidad de locks externos ni mecanismos de sincronización.

Los componentes clave de un channel son:

- **Writer**: introduce datos en el channel
- **Reader**: extrae datos del channel
- **Channel**: el conducto que gestiona el flujo de datos entre writers y readers

A diferencia de las colecciones concurrentes tradicionales, los channels están diseñados específicamente para patrones async/await y ofrecen soporte integrado para señalización de finalización y gestión de backpressure.

## ¿Cuándo deberías usar Channels?

Los channels son ideales para escenarios donde:

- Necesitas desacoplar productores de consumidores
- Varios hilos o tareas necesitan comunicarse de forma segura
- Quieres implementar pipelines de procesamiento en segundo plano
- Necesitas backpressure para evitar la sobrecarga del sistema
- Necesitas una alternativa en memoria a las colas de mensajes dentro de una misma aplicación

Los channels son especialmente adecuados para streaming de eventos, procesamiento de tareas en segundo plano y construcción de pipelines de datos de alto rendimiento.

## Tipos de Channel: acotados frente a no acotados

La clase estática `Channel` ofrece métodos factory para crear dos tipos de channels:

### Channels no acotados

Un channel no acotado no tiene límite de capacidad y acepta tantos mensajes como la memoria permita:

```csharp
var channel = Channel.CreateUnbounded<string>();
```

Los channels no acotados son más simples de usar pero conllevan un riesgo: si los productores generan datos más rápido de lo que los consumidores pueden procesarlos, el uso de memoria puede crecer sin límite.

### Channels acotados

Un channel acotado tiene una capacidad máxima fija. Cuando se alcanza la capacidad, el channel aplica backpressure para controlar el flujo:

```csharp
var channel = Channel.CreateBounded<string>(new BoundedChannelOptions(100)
{
    FullMode = BoundedChannelFullMode.Wait
});
```

Los channels acotados ofrecen una mejor gestión de recursos y en general se prefieren para escenarios de producción.

## Entendiendo BoundedChannelFullMode

Cuando un channel acotado alcanza su capacidad, la propiedad `FullMode` determina qué ocurre:

| Modo | Comportamiento |
|------|-----------|
| `Wait` | El writer espera hasta que haya espacio disponible (por defecto, el más seguro) |
| `DropWrite` | El elemento que se está escribiendo se descarta; el channel sigue lleno |
| `DropOldest` | Se elimina el elemento más antiguo del channel para hacer sitio |
| `DropNewest` | Se elimina el elemento añadido más recientemente para hacer sitio |

Elegir el modo adecuado depende de tu caso de uso:

- **Wait**: ideal para tareas en segundo plano donde cada mensaje importa
- **DropOldest**: útil cuando solo importan los datos más recientes (p. ej., telemetría en tiempo real)
- **DropNewest**: se usa en raras ocasiones, pero puede preservar datos históricos
- **DropWrite**: cuando es aceptable perder mensajes nuevos de forma ocasional

También puedes registrar un callback para observar los elementos descartados:

```csharp
var channel = Channel.CreateBounded(
    new BoundedChannelOptions(10)
    {
        FullMode = BoundedChannelFullMode.DropOldest
    },
    droppedItem => Console.WriteLine($"Dropped: {droppedItem}")
);
```

## Patrón básico productor-consumidor

Aquí tienes un ejemplo fundamental que demuestra el patrón productor-consumidor:

```csharp
using System.Threading.Channels;

var channel = Channel.CreateUnbounded<int>();

// Tarea productora
var producer = Task.Run(async () =>
{
    for (int i = 0; i < 10; i++)
    {
        await channel.Writer.WriteAsync(i);
        Console.WriteLine($"Produced: {i}");
        await Task.Delay(100);
    }
    channel.Writer.Complete();
});

// Tarea consumidora
var consumer = Task.Run(async () =>
{
    await foreach (var item in channel.Reader.ReadAllAsync())
    {
        Console.WriteLine($"Consumed: {item}");
    }
});

await Task.WhenAll(producer, consumer);
```

Puntos clave a destacar:

1. `WriteAsync` añade elementos al channel de forma asíncrona
2. `ReadAllAsync` ofrece un enumerable asíncrono para consumir elementos
3. `Complete()` indica que no se escribirán más elementos
4. Ambas operaciones son no bloqueantes y thread-safe

## APIs de Writer y Reader

### Métodos del Writer

| Método | Descripción |
|--------|-------------|
| `WriteAsync(T item)` | Escribe un elemento de forma asíncrona; espera si el channel está lleno |
| `TryWrite(T item)` | Intenta escribir de forma síncrona; devuelve false si no es posible |
| `WaitToWriteAsync()` | Espera hasta que sea posible escribir |
| `Complete()` | Marca el channel como completo; no se permiten más escrituras |
| `TryComplete()` | Intenta marcar como completo; devuelve false si ya estaba completo |

### Métodos del Reader

| Método | Descripción |
|--------|-------------|
| `ReadAsync()` | Lee un elemento de forma asíncrona; espera si el channel está vacío |
| `TryRead(out T item)` | Intenta leer de forma síncrona; devuelve false si está vacío |
| `WaitToReadAsync()` | Espera hasta que haya un elemento disponible o el channel se complete |
| `ReadAllAsync()` | Devuelve un enumerable asíncrono de todos los elementos |
| `Completion` | Una Task que se completa cuando el channel se marca como completo |

## Integrar Channels con ASP.NET Core

Los channels funcionan excelentemente con la inyección de dependencias y los background services de ASP.NET Core. Aquí tienes una implementación práctica:

### Registrar el Channel

```csharp
builder.Services.AddSingleton(Channel.CreateBounded<WorkItem>(
    new BoundedChannelOptions(100)
    {
        FullMode = BoundedChannelFullMode.Wait,
        SingleReader = true,
        SingleWriter = false
    }));
```

### Consumidor como Background Service

```csharp
public class WorkItemProcessor : BackgroundService
{
    private readonly Channel<WorkItem> _channel;
    private readonly ILogger<WorkItemProcessor> _logger;

    public WorkItemProcessor(
        Channel<WorkItem> channel,
        ILogger<WorkItemProcessor> logger)
    {
        _channel = channel;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _logger.LogInformation("Work item processor starting");

        await foreach (var workItem in _channel.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await ProcessWorkItemAsync(workItem, stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error processing work item {Id}", workItem.Id);
            }
        }
    }

    private async Task ProcessWorkItemAsync(WorkItem item, CancellationToken ct)
    {
        _logger.LogInformation("Processing work item {Id}", item.Id);
        await Task.Delay(100, ct); // Simula trabajo
        _logger.LogInformation("Completed work item {Id}", item.Id);
    }
}
```

### Productor como endpoint de API

```csharp
app.MapPost("/api/work", async (
    WorkItem workItem,
    Channel<WorkItem> channel) =>
{
    await channel.Writer.WriteAsync(workItem);
    return Results.Accepted();
});
```

## Opciones de Channel para ajuste de rendimiento

Tanto los channels acotados como los no acotados admiten opciones que pueden mejorar el rendimiento en escenarios concretos:

```csharp
var options = new BoundedChannelOptions(100)
{
    // Establécelo en true cuando solo una tarea lee del channel
    SingleReader = true,
    
    // Establécelo en true cuando solo una tarea escribe en el channel
    SingleWriter = false,
    
    // Permite continuaciones síncronas para mejor rendimiento
    // pero puede provocar stack dives en algunos escenarios
    AllowSynchronousContinuations = false,
    
    // Comportamiento cuando el channel está lleno
    FullMode = BoundedChannelFullMode.Wait
};
```

Configurar `SingleReader` y `SingleWriter` adecuadamente permite que la implementación del channel use rutas de código optimizadas, mejorando el throughput.

## Buenas prácticas

### Usa siempre métodos asíncronos

Los channels están diseñados para código asíncrono. Usa siempre `await` al escribir o leer para evitar bloquear hilos:

```csharp
// Bien
await channel.Writer.WriteAsync(data, cancellationToken);
await foreach (var item in channel.Reader.ReadAllAsync(cancellationToken))
{
    // Procesar elemento
}

// Evítalo salvo que tengas una razón específica
channel.Writer.TryWrite(data);  // Síncrono, puede perder datos
```

### Usa siempre cancellation tokens

Pasa cancellation tokens para permitir un apagado controlado:

```csharp
await channel.Writer.WriteAsync(item, cancellationToken);
await channel.Reader.ReadAsync(cancellationToken);
```

### Señaliza la finalización

Llama siempre a `Complete()` en el writer cuando termines de producir:

```csharp
try
{
    // Producir elementos
}
finally
{
    channel.Writer.Complete();
}
```

### Gestiona las excepciones correctamente

Usa `TryComplete(Exception)` para propagar errores a los consumidores:

```csharp
try
{
    await ProduceItemsAsync(channel.Writer, cancellationToken);
    channel.Writer.Complete();
}
catch (Exception ex)
{
    channel.Writer.TryComplete(ex);
}
```

### Prefiere channels acotados en producción

Salvo que tengas una razón específica para usar channels no acotados, usa channels acotados para evitar problemas de memoria:

```csharp
// Configuración lista para producción
var channel = Channel.CreateBounded<T>(new BoundedChannelOptions(capacity)
{
    FullMode = BoundedChannelFullMode.Wait,
    SingleReader = true
});
```

## Channels frente a otros enfoques

| Enfoque | Cuándo usarlo |
|----------|------------|
| **Channels** | Escenarios productor-consumidor rápidos, procesamiento en segundo plano, streaming de datos |
| **TPL Dataflow** | Pipelines complejos con ramificación, unión y transformación |
| **ConcurrentQueue** | Escenarios simples sin soporte async ni señalización de finalización |
| **BlockingCollection** | Código legacy o cuando se requiere semántica de bloqueo |
| **Colas de mensajes** | Comunicación entre procesos o distribuida |

Los channels ofrecen un punto dulce entre simplicidad y potencia, aportando un rendimiento excelente para escenarios productor-consumidor en memoria mientras mantienen una API limpia y amigable para async.

## Conclusión

`System.Threading.Channels` proporciona una base sólida para construir aplicaciones concurrentes en .NET. Entendiendo las diferencias entre channels acotados y no acotados, eligiendo los comportamientos de `FullMode` adecuados y siguiendo buenas prácticas de programación asíncrona, puedes crear sistemas productor-consumidor eficientes y escalables.

Los puntos clave son:

- Usa channels acotados con una capacidad adecuada para cargas de trabajo de producción
- Elige `FullMode` según si perder mensajes es aceptable
- Usa siempre métodos asíncronos y cancellation tokens
- Señaliza la finalización cuando termine la producción
- Considera las opciones `SingleReader`/`SingleWriter` para optimizar el rendimiento

Empieza a incorporar channels en tus aplicaciones hoy mismo para simplificar la programación concurrente y mejorar el throughput y la capacidad de respuesta de tu aplicación.
