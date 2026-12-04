---
title: Tâches en arrière-plan en C# 🧵
summary: "Dans les applications modernes, en particulier les applications web et desktop, exécuter des tâches longues sur le thread principal peut bloquer les interactions utilisateur ou dégrader la performance. C'est là qu'interviennent les tâches en arrière-plan."
date: "2025-05-09"
tags: ["ASP.NET Core", "Background Tasks", "Queue", "IHostedService", "Channel", ".NET", "concurrency", "scalability"]

---

![Background](back.png)

---

Dans cet article, nous allons explorer les différentes façons d'exécuter des tâches en arrière-plan en C#, notamment :

* `Task.Run` pour des opérations asynchrones simples.
* `BackgroundService` pour des services de longue durée dans ASP.NET Core.
* `IHostedService` pour des services avec plus de contrôle.
* Des tâches en arrière-plan en file d'attente via `IBackgroundTaskQueue`.

Nous fournirons également un exemple fonctionnel que vous pourrez utiliser comme point de départ dans vos projets.

---

### 🧠 Pourquoi utiliser des tâches en arrière-plan ?

Les tâches en arrière-plan sont utiles pour :

* Décharger des opérations longues (par ex. génération de rapports, traitement d'images).
* Éviter de bloquer le thread principal dans des API ou des apps avec interface utilisateur.
* Exécuter des tâches planifiées ou périodiques (par ex. envoi d'e-mails, synchronisation de données).
* Gérer des opérations asynchrones de façon scalable.

---

### 🔹 1. Utiliser `Task.Run` pour un travail léger en arrière-plan

Si vous devez exécuter une tâche simple en arrière-plan, `Task.Run` est la solution la plus rapide :

```csharp
public async Task ProcessImageAsync(string imagePath)
{
    await Task.Run(() =>
    {
        // Simule un traitement long
        Thread.Sleep(2000);
        Console.WriteLine($"Processed image: {imagePath}");
    });
}
```

⚠️ **Remarque** : évitez d'utiliser `Task.Run` pour des opérations intensives en CPU ou de longue durée dans des apps ASP.NET — c'est plus adapté à des tâches rapides et non bloquantes.

---

### 🔹 2. Créer un service en arrière-plan avec `BackgroundService`

Pour des besoins plus robustes, comme du polling ou du travail continu en arrière-plan dans ASP.NET Core, utilisez `BackgroundService`.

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

Enregistrez-le dans `Program.cs` :

```csharp
builder.Services.AddHostedService<WorkerService>();
```

---

### 🔹 3. Implémenter `IHostedService` manuellement

Si vous avez besoin de plus de contrôle sur les méthodes du cycle de vie, implémentez `IHostedService` directement :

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

### 🔹 4. Tâches en arrière-plan en file d'attente avec des Channels

Vous pouvez créer une file de tâches en arrière-plan en utilisant un pattern producteur-consommateur.

**Interface :**

```csharp
public interface IBackgroundTaskQueue
{
    void Enqueue(Func<CancellationToken, Task> workItem);
    Task<Func<CancellationToken, Task>> DequeueAsync(CancellationToken cancellationToken);
}
```

**Implémentation :**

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

**Worker :**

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

**Enregistrement dans `Program.cs` :**

```csharp
builder.Services.AddSingleton<IBackgroundTaskQueue, BackgroundTaskQueue>();
builder.Services.AddHostedService<QueuedHostedService>();
```

**Utilisation dans un endpoint d'API :**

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

### ⚠️ Pièges courants

* ❌ **Bloquer le thread** : n'utilisez pas `Thread.Sleep` dans des méthodes asynchrones — utilisez `await Task.Delay`.
* ❌ **Utiliser Task.Run dans ASP.NET** : évitez-le dans les apps web sauf absolue nécessité — cela consomme des ressources précieuses du thread pool.
* ❌ **Oublier l'annulation** : respectez toujours le `CancellationToken` dans les tâches longues.

---

### ✅ Bonnes pratiques

* Utilisez `BackgroundService` ou `IHostedService` pour les workers en arrière-plan.
* Utilisez l'injection de dépendances pour gérer les services au sein des tâches.
* Respectez les tokens d'annulation pour permettre un arrêt propre.
* Journalisez les exceptions dans les tâches en arrière-plan pour éviter les échecs silencieux.
* Surveillez la performance et la longueur de la file en production.

---

### 🔗 Liens utiles

* [.NET BackgroundService Docs](https://learn.microsoft.com/en-us/dotnet/core/extensions/background-service)
* [Queued Background Tasks in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/host/hosted-services?view=aspnetcore-8.0#queued-background-tasks)
* [Microsoft.Extensions.Hosting NuGet package](https://www.nuget.org/packages/Microsoft.Extensions.Hosting)

---

Pour le code complet et plus d'exemples, visitez mon [dépôt GitHub](https://github.com/AdrianBailador/BackgroundTasksExample).

---
