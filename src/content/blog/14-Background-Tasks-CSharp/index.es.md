---
title: Tareas en segundo plano en C# 🧵
summary: "En las aplicaciones modernas, especialmente en apps web y de escritorio, ejecutar tareas de larga duración en el hilo principal puede bloquear las interacciones del usuario o degradar el rendimiento. Ahí es donde entran las tareas en segundo plano."
date: "2025-05-09"
tags: ["ASP.NET Core", "Background Tasks", "Queue", "IHostedService", "Channel", ".NET", "concurrency", "scalability"]

---

![Background](back.png)

---

En este artículo exploraremos las distintas formas de ejecutar tareas en segundo plano en C#, incluyendo:

* `Task.Run` para operaciones asíncronas simples.
* `BackgroundService` para servicios de larga duración en ASP.NET Core.
* `IHostedService` para servicios con más control.
* Tareas en segundo plano en cola usando `IBackgroundTaskQueue`.

También proporcionaremos un ejemplo funcional que puedes usar como punto de partida en tus proyectos.

---

### 🧠 ¿Por qué usar tareas en segundo plano?

Las tareas en segundo plano son útiles para:

* Descargar operaciones de larga duración (p. ej. generación de informes, procesamiento de imágenes).
* Evitar bloquear el hilo principal en APIs o apps con interfaz de usuario.
* Ejecutar tareas programadas o periódicas (p. ej. envío de emails, sincronización de datos).
* Gestionar operaciones asíncronas de forma escalable.

---

### 🔹 1. Usar `Task.Run` para trabajo ligero en segundo plano

Si necesitas ejecutar una tarea sencilla en segundo plano, `Task.Run` es la forma más rápida:

```csharp
public async Task ProcessImageAsync(string imagePath)
{
    await Task.Run(() =>
    {
        // Simula un procesamiento largo
        Thread.Sleep(2000);
        Console.WriteLine($"Processed image: {imagePath}");
    });
}
```

⚠️ **Nota**: evita usar `Task.Run` para operaciones intensivas en CPU o de larga duración en apps ASP.NET — es más adecuado para tareas rápidas y no bloqueantes.

---

### 🔹 2. Crear un servicio en segundo plano con `BackgroundService`

Para necesidades más robustas, como polling o trabajo continuo en segundo plano en ASP.NET Core, usa `BackgroundService`.

```csharp
public class WorkerService : BackgroundService
{
    private readonly ILogger<WorkerService> _logger;

    public WorkerService(ILogger<WorkerService> logger)
    {
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            _logger.LogInformation("Worker running at: {time}", DateTimeOffset.Now);
            await Task.Delay(5000, stoppingToken);
        }
    }
}
```

Regístralo en `Program.cs`:

```csharp
builder.Services.AddHostedService<WorkerService>();
```

---

### 🔹 3. Implementar `IHostedService` manualmente

Si necesitas más control sobre los métodos del ciclo de vida, implementa `IHostedService` directamente:

```csharp
public class TimedService : IHostedService, IDisposable
{
    private Timer _timer;
    
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _timer = new Timer(DoWork, null, TimeSpan.Zero, TimeSpan.FromSeconds(10));
        return Task.CompletedTask;
    }

    private void DoWork(object state)
    {
        Console.WriteLine($"Work executed at {DateTime.Now}");
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _timer?.Change(Timeout.Infinite, 0);
        return Task.CompletedTask;
    }

    public void Dispose()
    {
        _timer?.Dispose();
    }
}
```

---

### 🔹 4. Tareas en segundo plano en cola con Channels

Puedes crear una cola de tareas en segundo plano usando un patrón productor-consumidor.

**Interfaz:**

```csharp
public interface IBackgroundTaskQueue
{
    void Enqueue(Func<CancellationToken, Task> workItem);
    Task<Func<CancellationToken, Task>> DequeueAsync(CancellationToken cancellationToken);
}
```

**Implementación:**

```csharp
public class BackgroundTaskQueue : IBackgroundTaskQueue
{
    private readonly Channel<Func<CancellationToken, Task>> _queue = Channel.CreateUnbounded<Func<CancellationToken, Task>>();

    public void Enqueue(Func<CancellationToken, Task> workItem)
    {
        _queue.Writer.TryWrite(workItem);
    }

    public async Task<Func<CancellationToken, Task>> DequeueAsync(CancellationToken cancellationToken)
    {
        return await _queue.Reader.ReadAsync(cancellationToken);
    }
}
```

**Worker:**

```csharp
public class QueuedHostedService : BackgroundService
{
    private readonly IBackgroundTaskQueue _taskQueue;

    public QueuedHostedService(IBackgroundTaskQueue taskQueue)
    {
        _taskQueue = taskQueue;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var workItem = await _taskQueue.DequeueAsync(stoppingToken);
            await workItem(stoppingToken);
        }
    }
}
```

**Regístralo en `Program.cs`:**

```csharp
builder.Services.AddSingleton<IBackgroundTaskQueue, BackgroundTaskQueue>();
builder.Services.AddHostedService<QueuedHostedService>();
```

**Úsalo en un endpoint de la API:**

```csharp
app.MapPost("/enqueue", (IBackgroundTaskQueue queue) =>
{
    queue.Enqueue(async token =>
    {
        await Task.Delay(3000, token);
        Console.WriteLine("Background task finished.");
    });

    return Results.Ok("Task enqueued.");
});
```

---

### ⚠️ Errores comunes

* ❌ **Bloquear el hilo**: no uses `Thread.Sleep` en métodos asíncronos — usa `await Task.Delay`.
* ❌ **Usar Task.Run en ASP.NET**: evítalo en apps web salvo que sea absolutamente necesario — consume recursos valiosos del thread pool.
* ❌ **Olvidar la cancelación**: respeta siempre el `CancellationToken` en tareas de larga duración.

---

### ✅ Buenas prácticas

* Usa `BackgroundService` o `IHostedService` para workers en segundo plano.
* Usa inyección de dependencias para gestionar servicios dentro de las tareas.
* Respeta los tokens de cancelación para permitir un apagado controlado.
* Registra las excepciones en las tareas en segundo plano para evitar fallos silenciosos.
* Monitoriza el rendimiento y la longitud de la cola en producción.

---

### 🔗 Enlaces útiles

* [.NET BackgroundService Docs](https://learn.microsoft.com/en-us/dotnet/core/extensions/background-service)
* [Queued Background Tasks in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/host/hosted-services?view=aspnetcore-8.0#queued-background-tasks)
* [Microsoft.Extensions.Hosting NuGet package](https://www.nuget.org/packages/Microsoft.Extensions.Hosting)

---

Para el código completo y más ejemplos, visita mi [repositorio de GitHub](https://github.com/AdrianBailador/BackgroundTasksExample).

---
