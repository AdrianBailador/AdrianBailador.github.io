---
title: Hintergrundaufgaben in C# 🧵
summary: "In modernen Anwendungen, besonders bei Web- und Desktop-Apps, kann die Ausführung lang laufender Tasks auf dem Hauptthread Benutzerinteraktionen blockieren oder die Performance verschlechtern. Genau hier kommen Background Tasks ins Spiel."
date: "2025-05-09"
tags: ["ASP.NET Core", "Background Tasks", "Queue", "IHostedService", "Channel", ".NET", "concurrency", "scalability"]

---

![Background](back.png)

---

In diesem Artikel untersuchen wir die verschiedenen Möglichkeiten, Tasks in C# im Hintergrund auszuführen, darunter:

* `Task.Run` für einfache asynchrone Operationen.
* `BackgroundService` für lang laufende Services in ASP.NET Core.
* `IHostedService` für stärker kontrollierte Services.
* In eine Queue eingereihte Background Tasks mit `IBackgroundTaskQueue`.

Außerdem liefern wir ein funktionierendes Beispiel, das du als Ausgangspunkt für deine eigenen Projekte verwenden kannst.

---

### 🧠 Warum Background Tasks verwenden?

Background Tasks sind nützlich für:

* Das Auslagern lang laufender Operationen (z. B. Reporterstellung, Bildverarbeitung).
* Das Vermeiden von Blockierungen des Hauptthreads in APIs oder UI-Apps.
* Das Ausführen geplanter oder wiederkehrender Jobs (z. B. E-Mail-Versand, Datensynchronisation).
* Die skalierbare Handhabung asynchroner Operationen.

---

### 🔹 1. `Task.Run` für leichte Hintergrundarbeit verwenden

Wenn du eine einfache Aufgabe im Hintergrund ausführen musst, ist `Task.Run` der schnellste Weg:

```csharp
public async Task ProcessImageAsync(string imagePath)
{
    await Task.Run(() =>
    {
        // Simuliert eine lange Verarbeitung
        Thread.Sleep(2000);
        Console.WriteLine($"Processed image: {imagePath}");
    });
}
```

⚠️ **Hinweis**: Vermeide `Task.Run` für CPU-intensive oder lang laufende Operationen in ASP.NET-Apps — es ist besser für kurze, nicht blockierende Aufgaben geeignet.

---

### 🔹 2. Einen Background Service mit `BackgroundService` erstellen

Für robustere Anforderungen, etwa Polling oder kontinuierliche Hintergrundarbeit in ASP.NET Core, verwende `BackgroundService`.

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

Registriere ihn in `Program.cs`:

```csharp
builder.Services.AddHostedService<WorkerService>();
```

---

### 🔹 3. `IHostedService` manuell implementieren

Wenn du mehr Kontrolle über die Lifecycle-Methoden brauchst, implementiere `IHostedService` direkt:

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

### 🔹 4. Background Tasks mit Channels in eine Queue einreihen

Du kannst eine Queue für Background Tasks mit einem Producer-Consumer-Pattern erstellen.

**Interface:**

```csharp
public interface IBackgroundTaskQueue
{
    void Enqueue(Func<CancellationToken, Task> workItem);
    Task<Func<CancellationToken, Task>> DequeueAsync(CancellationToken cancellationToken);
}
```

**Implementierung:**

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

**Registrierung in `Program.cs`:**

```csharp
builder.Services.AddSingleton<IBackgroundTaskQueue, BackgroundTaskQueue>();
builder.Services.AddHostedService<QueuedHostedService>();
```

**Verwendung in einem API-Endpunkt:**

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

### ⚠️ Häufige Fallstricke

* ❌ **Den Thread blockieren**: Verwende kein `Thread.Sleep` in asynchronen Methoden — nutze `await Task.Delay`.
* ❌ **Task.Run in ASP.NET verwenden**: Vermeide es in Web-Apps, sofern nicht absolut notwendig — es verbraucht wertvolle Thread-Pool-Ressourcen.
* ❌ **Cancellation vergessen**: Respektiere bei lang laufenden Tasks immer das `CancellationToken`.

---

### ✅ Best Practices

* Verwende `BackgroundService` oder `IHostedService` für Background Worker.
* Nutze Dependency Injection, um Services innerhalb von Tasks zu verwalten.
* Respektiere Cancellation Tokens, um einen geordneten Shutdown zu ermöglichen.
* Protokolliere Exceptions in Background Tasks, um stille Fehler zu vermeiden.
* Überwache Performance und Queue-Länge in Produktion.

---

### 🔗 Nützliche Links

* [.NET BackgroundService Docs](https://learn.microsoft.com/en-us/dotnet/core/extensions/background-service)
* [Queued Background Tasks in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/host/hosted-services?view=aspnetcore-8.0#queued-background-tasks)
* [Microsoft.Extensions.Hosting NuGet package](https://www.nuget.org/packages/Microsoft.Extensions.Hosting)

---

Den vollständigen Code und weitere Beispiele findest du in meinem [GitHub-Repository](https://github.com/AdrianBailador/BackgroundTasksExample).

---
