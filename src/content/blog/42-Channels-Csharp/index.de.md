---
title: "Channels in C#"
summary: "Lerne, wie du performante, thread-sichere Producer-Consumer-Anwendungen mit System.Threading.Channels baust. Erfahre mehr über Bounded und Unbounded Channels, Backpressure-Strategien und praxisnahe Implementierungsmuster."
date: "2026-01-04"
tags: ["csharp", "dotnet", "concurrency", "async", "channels", "producer-consumer", "threading", "performance"]
---
![Channels in C# – von Adrian Bailador Panero](Channels.png)

Moderne Anwendungen müssen häufig nebenläufige Datenverarbeitung bewältigen, bei der ein oder mehrere Producer Daten erzeugen, während Consumer sie verarbeiten. Der Namespace `System.Threading.Channels` bietet einen leistungsfähigen, thread-sicheren Mechanismus, um diese Producer-Consumer-Muster ohne die Komplexität manueller Synchronisation umzusetzen.

## Was sind Channels?

Channels sind eine High-Level-Abstraktion zum asynchronen Übergeben von Daten zwischen Producern und Consumern. Man kann sich einen Channel als thread-sichere Queue vorstellen, die es mehreren Threads erlaubt, Nachrichten zu senden und zu empfangen, ohne externe Locks oder Synchronisationsmechanismen zu benötigen.

Die zentralen Bestandteile eines Channels sind:

- **Writer**: schreibt Daten in den Channel
- **Reader**: liest Daten aus dem Channel
- **Channel**: der Kanal, der den Datenfluss zwischen Writern und Readern steuert

Im Gegensatz zu klassischen nebenläufigen Collections sind Channels gezielt für async/await-Muster konzipiert und bieten integrierte Unterstützung für Abschlusssignalisierung und Backpressure-Management.

## Wann solltest du Channels einsetzen?

Channels eignen sich ideal für Szenarien, in denen:

- du Producer und Consumer voneinander entkoppeln musst
- mehrere Threads oder Tasks sicher kommunizieren müssen
- du Hintergrund-Verarbeitungspipelines aufbauen willst
- du Backpressure benötigst, um eine Systemüberlastung zu verhindern
- du eine In-Memory-Alternative zu Message Queues innerhalb einer einzelnen Anwendung brauchst

Channels passen besonders gut zu Event-Streaming, Hintergrundverarbeitung und dem Aufbau von durchsatzstarken Datenpipelines.

## Channel-Typen: Bounded vs. Unbounded

Die statische Klasse `Channel` stellt Factory-Methoden zum Erstellen zweier Channel-Typen bereit:

### Unbounded Channels

Ein Unbounded Channel hat kein Kapazitätslimit und nimmt so viele Nachrichten an, wie der Arbeitsspeicher erlaubt:

```csharp
var channel = Channel.CreateUnbounded<string>();
```

Unbounded Channels sind einfacher zu verwenden, bergen aber ein Risiko: Erzeugen Producer Daten schneller, als Consumer sie verarbeiten können, kann der Speicherverbrauch unbegrenzt wachsen.

### Bounded Channels

Ein Bounded Channel hat eine feste maximale Kapazität. Ist diese erreicht, wendet der Channel Backpressure an, um den Fluss zu steuern:

```csharp
var channel = Channel.CreateBounded<string>(new BoundedChannelOptions(100)
{
    FullMode = BoundedChannelFullMode.Wait
});
```

Bounded Channels bieten ein besseres Ressourcenmanagement und werden in Produktionsszenarien im Allgemeinen bevorzugt.

## BoundedChannelFullMode verstehen

Erreicht ein Bounded Channel seine Kapazität, bestimmt die Eigenschaft `FullMode`, was passiert:

| Modus | Verhalten |
|------|-----------|
| `Wait` | Der Writer wartet, bis wieder Platz frei wird (Standard, am sichersten) |
| `DropWrite` | Das gerade geschriebene Element wird verworfen; der Channel bleibt voll |
| `DropOldest` | Das älteste Element im Channel wird entfernt, um Platz zu schaffen |
| `DropNewest` | Das zuletzt hinzugefügte Element wird entfernt, um Platz zu schaffen |

Die Wahl des richtigen Modus hängt vom Anwendungsfall ab:

- **Wait**: am besten für Hintergrundaufgaben, bei denen jede Nachricht zählt
- **DropOldest**: sinnvoll, wenn nur die aktuellsten Daten relevant sind (z. B. Echtzeit-Telemetrie)
- **DropNewest**: selten genutzt, kann aber historische Daten bewahren
- **DropWrite**: wenn es akzeptabel ist, gelegentlich neue Nachrichten zu verlieren

Du kannst außerdem einen Callback registrieren, um verworfene Elemente zu beobachten:

```csharp
var channel = Channel.CreateBounded(
    new BoundedChannelOptions(10)
    {
        FullMode = BoundedChannelFullMode.DropOldest
    },
    droppedItem => Console.WriteLine($"Dropped: {droppedItem}")
);
```

## Grundlegendes Producer-Consumer-Muster

Hier ist ein grundlegendes Beispiel, das das Producer-Consumer-Muster demonstriert:

```csharp
using System.Threading.Channels;

var channel = Channel.CreateUnbounded<int>();

// Producer-Task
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

// Consumer-Task
var consumer = Task.Run(async () =>
{
    await foreach (var item in channel.Reader.ReadAllAsync())
    {
        Console.WriteLine($"Consumed: {item}");
    }
});

await Task.WhenAll(producer, consumer);
```

Wichtige Punkte dabei:

1. `WriteAsync` fügt Elemente asynchron in den Channel ein
2. `ReadAllAsync` liefert ein asynchrones Enumerable zum Konsumieren von Elementen
3. `Complete()` signalisiert, dass keine weiteren Elemente mehr geschrieben werden
4. Beide Operationen sind nicht blockierend und thread-sicher

## Writer- und Reader-APIs

### Writer-Methoden

| Methode | Beschreibung |
|--------|-------------|
| `WriteAsync(T item)` | Schreibt ein Element asynchron; wartet, wenn der Channel voll ist |
| `TryWrite(T item)` | Versucht synchron zu schreiben; gibt false zurück, wenn nicht möglich |
| `WaitToWriteAsync()` | Wartet, bis Schreiben möglich ist |
| `Complete()` | Markiert den Channel als abgeschlossen; keine weiteren Schreibvorgänge erlaubt |
| `TryComplete()` | Versucht, den Channel als abgeschlossen zu markieren; gibt false zurück, wenn bereits abgeschlossen |

### Reader-Methoden

| Methode | Beschreibung |
|--------|-------------|
| `ReadAsync()` | Liest ein Element asynchron; wartet, wenn der Channel leer ist |
| `TryRead(out T item)` | Versucht synchron zu lesen; gibt false zurück, wenn leer |
| `WaitToReadAsync()` | Wartet, bis ein Element verfügbar ist oder der Channel abgeschlossen wird |
| `ReadAllAsync()` | Gibt ein asynchrones Enumerable aller Elemente zurück |
| `Completion` | Eine Task, die abgeschlossen wird, wenn der Channel als abgeschlossen markiert wird |

## Channels in ASP.NET Core integrieren

Channels funktionieren hervorragend mit Dependency Injection und Background Services von ASP.NET Core. Hier eine praktische Umsetzung:

### Den Channel registrieren

```csharp
builder.Services.AddSingleton(Channel.CreateBounded<WorkItem>(
    new BoundedChannelOptions(100)
    {
        FullMode = BoundedChannelFullMode.Wait,
        SingleReader = true,
        SingleWriter = false
    }));
```

### Consumer als Background Service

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
        await Task.Delay(100, ct); // Simuliert Arbeit
        _logger.LogInformation("Completed work item {Id}", item.Id);
    }
}
```

### Producer als API-Endpoint

```csharp
app.MapPost("/api/work", async (
    WorkItem workItem,
    Channel<WorkItem> channel) =>
{
    await channel.Writer.WriteAsync(workItem);
    return Results.Accepted();
});
```

## Channel-Optionen zur Performance-Optimierung

Sowohl Bounded als auch Unbounded Channels unterstützen Optionen, die die Performance in bestimmten Szenarien verbessern können:

```csharp
var options = new BoundedChannelOptions(100)
{
    // Auf true setzen, wenn nur eine Task aus dem Channel liest
    SingleReader = true,
    
    // Auf true setzen, wenn nur eine Task in den Channel schreibt
    SingleWriter = false,
    
    // Erlaubt synchrone Continuations für bessere Performance,
    // kann in manchen Szenarien aber Stack Dives verursachen
    AllowSynchronousContinuations = false,
    
    // Verhalten, wenn der Channel voll ist
    FullMode = BoundedChannelFullMode.Wait
};
```

Werden `SingleReader` und `SingleWriter` passend gesetzt, kann die Channel-Implementierung optimierte Codepfade nutzen und so den Durchsatz verbessern.

## Best Practices

### Immer asynchrone Methoden verwenden

Channels sind für asynchronen Code konzipiert. Verwende beim Schreiben oder Lesen immer `await`, um das Blockieren von Threads zu vermeiden:

```csharp
// Gut
await channel.Writer.WriteAsync(data, cancellationToken);
await foreach (var item in channel.Reader.ReadAllAsync(cancellationToken))
{
    // Element verarbeiten
}

// Vermeiden, außer es gibt einen konkreten Grund
channel.Writer.TryWrite(data);  // Synchron, kann Daten verlieren
```

### Immer Cancellation Tokens verwenden

Übergib Cancellation Tokens, um ein geordnetes Herunterfahren zu ermöglichen:

```csharp
await channel.Writer.WriteAsync(item, cancellationToken);
await channel.Reader.ReadAsync(cancellationToken);
```

### Den Abschluss signalisieren

Rufe immer `Complete()` auf dem Writer auf, wenn die Produktion beendet ist:

```csharp
try
{
    // Elemente produzieren
}
finally
{
    channel.Writer.Complete();
}
```

### Ausnahmen korrekt behandeln

Verwende `TryComplete(Exception)`, um Fehler an die Consumer weiterzugeben:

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

### In Produktion Bounded Channels bevorzugen

Sofern es keinen konkreten Grund für Unbounded Channels gibt, verwende Bounded Channels, um Speicherprobleme zu vermeiden:

```csharp
// Produktionsreife Konfiguration
var channel = Channel.CreateBounded<T>(new BoundedChannelOptions(capacity)
{
    FullMode = BoundedChannelFullMode.Wait,
    SingleReader = true
});
```

## Channels im Vergleich zu anderen Ansätzen

| Ansatz | Wann einsetzen |
|----------|------------|
| **Channels** | Schnelle Producer-Consumer-Szenarien, Hintergrundverarbeitung, Daten-Streaming |
| **TPL Dataflow** | Komplexe Pipelines mit Verzweigung, Zusammenführung und Transformation |
| **ConcurrentQueue** | Einfache Szenarien ohne Async-Unterstützung oder Abschlusssignalisierung |
| **BlockingCollection** | Legacy-Code oder wenn blockierende Semantik benötigt wird |
| **Message Queues** | Prozessübergreifende oder verteilte Kommunikation |

Channels bieten einen idealen Mittelweg zwischen Einfachheit und Leistungsfähigkeit — mit exzellenter Performance für In-Memory-Producer-Consumer-Szenarien und einer sauberen, async-freundlichen API.

## Fazit

`System.Threading.Channels` liefert eine solide Grundlage für den Bau nebenläufiger Anwendungen in .NET. Wenn du die Unterschiede zwischen Bounded und Unbounded Channels verstehst, das passende `FullMode`-Verhalten wählst und Best Practices für asynchrone Programmierung befolgst, kannst du effiziente, skalierbare Producer-Consumer-Systeme bauen.

Die wichtigsten Erkenntnisse:

- Verwende Bounded Channels mit passender Kapazität für Produktions-Workloads
- Wähle `FullMode` danach, ob der Verlust von Nachrichten akzeptabel ist
- Verwende immer asynchrone Methoden und Cancellation Tokens
- Signalisiere den Abschluss, wenn die Produktion beendet ist
- Ziehe die Optionen `SingleReader`/`SingleWriter` zur Performance-Optimierung in Betracht

Beginne noch heute damit, Channels in deine Anwendungen einzubauen, um nebenläufige Programmierung zu vereinfachen und Durchsatz sowie Reaktionsfähigkeit deiner Anwendung zu verbessern.
