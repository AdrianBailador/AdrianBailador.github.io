---
title: "Les Channels en C#"
summary: "Apprenez à construire des applications producteur-consommateur performantes et thread-safe avec System.Threading.Channels. Explorez les channels bornés et non bornés, les stratégies de backpressure et des patterns d'implémentation concrets."
date: "2026-01-04"
tags: ["csharp", "dotnet", "concurrency", "async", "channels", "producer-consumer", "threading", "performance"]
---
![Channels in C# – par Adrian Bailador Panero](Channels.png)

Les applications modernes doivent fréquemment gérer du traitement de données concurrent, où un ou plusieurs producteurs génèrent des données tandis que des consommateurs les traitent. L'espace de noms `System.Threading.Channels` fournit un mécanisme puissant et thread-safe pour implémenter ces patterns producteur-consommateur sans la complexité d'une synchronisation manuelle.

## Que sont les Channels ?

Les channels sont une abstraction de haut niveau pour transmettre des données entre producteurs et consommateurs de manière asynchrone. Imaginez un channel comme une file thread-safe permettant à plusieurs threads d'envoyer et de recevoir des messages sans verrous externes ni mécanismes de synchronisation.

Les composants clés d'un channel sont :

- **Writer** : envoie des données dans le channel
- **Reader** : récupère les données du channel
- **Channel** : le conduit qui gère le flux de données entre writers et readers

Contrairement aux collections concurrentes traditionnelles, les channels sont conçus spécifiquement pour les patterns async/await et offrent un support natif de la signalisation de complétion et de la gestion du backpressure.

## Quand utiliser les Channels ?

Les channels sont idéaux dans les scénarios où :

- Vous devez découpler les producteurs des consommateurs
- Plusieurs threads ou tâches doivent communiquer de manière sûre
- Vous voulez implémenter des pipelines de traitement en arrière-plan
- Vous avez besoin de backpressure pour éviter la surcharge du système
- Vous avez besoin d'une alternative en mémoire aux files de messages au sein d'une même application

Les channels sont particulièrement adaptés au streaming d'événements, au traitement de tâches en arrière-plan et à la construction de pipelines de données à haut débit.

## Types de Channel : bornés ou non bornés

La classe statique `Channel` fournit des méthodes factory pour créer deux types de channels :

### Channels non bornés

Un channel non borné n'a pas de limite de capacité et accepte autant de messages que la mémoire le permet :

```csharp
var channel = Channel.CreateUnbounded<string>();
```

Les channels non bornés sont plus simples à utiliser mais comportent un risque : si les producteurs génèrent des données plus vite que les consommateurs ne peuvent les traiter, l'utilisation mémoire peut croître sans limite.

### Channels bornés

Un channel borné a une capacité maximale fixe. Lorsque cette capacité est atteinte, le channel applique du backpressure pour contrôler le flux :

```csharp
var channel = Channel.CreateBounded<string>(new BoundedChannelOptions(100)
{
    FullMode = BoundedChannelFullMode.Wait
});
```

Les channels bornés offrent une meilleure gestion des ressources et sont généralement préférés en production.

## Comprendre BoundedChannelFullMode

Lorsqu'un channel borné atteint sa capacité, la propriété `FullMode` déterminé ce qui se passe :

| Mode | Comportement |
|------|-----------|
| `Wait` | Le writer attend qu'une place se libère (comportement par défaut, le plus sûr) |
| `DropWrite` | L'élément en cours d'écriture est abandonné ; le channel reste plein |
| `DropOldest` | L'élément le plus ancien du channel est retiré pour faire de la place |
| `DropNewest` | L'élément ajouté le plus récemment est retiré pour faire de la place |

Le choix du bon mode dépend de votre cas d'usage :

- **Wait** : idéal pour les tâches en arrière-plan où chaque message compte
- **DropOldest** : utile quand seules les données les plus récentes importent (p. ex. télémétrie temps réel)
- **DropNewest** : rarement utilisé, mais peut préserver des données historiques
- **DropWrite** : quand il est acceptable de perdre occasionnellement de nouveaux messages

Vous pouvez aussi enregistrer un callback pour observer les éléments abandonnés :

```csharp
var channel = Channel.CreateBounded(
    new BoundedChannelOptions(10)
    {
        FullMode = BoundedChannelFullMode.DropOldest
    },
    droppedItem => Console.WriteLine($"Dropped: {droppedItem}")
);
```

## Pattern producteur-consommateur de base

Voici un exemple fondamental illustrant le pattern producteur-consommateur :

```csharp
using System.Threading.Channels;

var channel = Channel.CreateUnbounded<int>();

// Tâche productrice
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

// Tâche consommatrice
var consumer = Task.Run(async () =>
{
    await foreach (var item in channel.Reader.ReadAllAsync())
    {
        Console.WriteLine($"Consumed: {item}");
    }
});

await Task.WhenAll(producer, consumer);
```

Points clés à retenir :

1. `WriteAsync` ajoute des éléments au channel de manière asynchrone
2. `ReadAllAsync` fournit un enumerable asynchrone pour consommer les éléments
3. `Complete()` signale qu'aucun autre élément ne sera écrit
4. Les deux opérations sont non bloquantes et thread-safe

## APIs du Writer et du Reader

### Méthodes du Writer

| Méthode | Description |
|--------|-------------|
| `WriteAsync(T item)` | Écrit un élément de manière asynchrone ; attend si le channel est plein |
| `TryWrite(T item)` | Tente une écriture synchrone ; retourne false si impossible |
| `WaitToWriteAsync()` | Attend que l'écriture devienne possible |
| `Complete()` | Marque le channel comme complet ; plus aucune écriture n'est autorisée |
| `TryComplete()` | Tente de marquer le channel comme complet ; retourne false s'il l'est déjà |

### Méthodes du Reader

| Méthode | Description |
|--------|-------------|
| `ReadAsync()` | Lit un élément de manière asynchrone ; attend si le channel est vide |
| `TryRead(out T item)` | Tente une lecture synchrone ; retourne false si vide |
| `WaitToReadAsync()` | Attend qu'un élément soit disponible ou que le channel se complète |
| `ReadAllAsync()` | Retourne un enumerable asynchrone de tous les éléments |
| `Completion` | Une Task qui se termine lorsque le channel est marqué comme complet |

## Intégrer les Channels avec ASP.NET Core

Les channels s'intègrent remarquablement bien avec l'injection de dépendances et les background services d'ASP.NET Core. Voici une implémentation concrète :

### Enregistrer le Channel

```csharp
builder.Services.AddSingleton(Channel.CreateBounded<WorkItem>(
    new BoundedChannelOptions(100)
    {
        FullMode = BoundedChannelFullMode.Wait,
        SingleReader = true,
        SingleWriter = false
    }));
```

### Consommateur en Background Service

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
        await Task.Delay(100, ct); // Simule un traitement
        _logger.LogInformation("Completed work item {Id}", item.Id);
    }
}
```

### Producteur en endpoint d'API

```csharp
app.MapPost("/api/work", async (
    WorkItem workItem,
    Channel<WorkItem> channel) =>
{
    await channel.Writer.WriteAsync(workItem);
    return Results.Accepted();
});
```

## Options de Channel pour l'optimisation des performances

Les channels bornés comme non bornés acceptent des options qui peuvent améliorer les performances dans certains scénarios :

```csharp
var options = new BoundedChannelOptions(100)
{
    // À définir sur true quand une seule tâche lit le channel
    SingleReader = true,
    
    // À définir sur true quand une seule tâche écrit dans le channel
    SingleWriter = false,
    
    // Autorise des continuations synchrones pour de meilleures performances
    // mais peut provoquer des stack dives dans certains scénarios
    AllowSynchronousContinuations = false,
    
    // Comportement quand le channel est plein
    FullMode = BoundedChannelFullMode.Wait
};
```

Définir correctement `SingleReader` et `SingleWriter` permet à l'implémentation du channel d'utiliser des chemins de code optimisés, ce qui améliore le débit.

## Bonnes pratiques

### Toujours utiliser les méthodes asynchrones

Les channels sont conçus pour du code asynchrone. Utilisez toujours `await` pour écrire ou lire afin d'éviter de bloquer des threads :

```csharp
// Bien
await channel.Writer.WriteAsync(data, cancellationToken);
await foreach (var item in channel.Reader.ReadAllAsync(cancellationToken))
{
    // Traiter l'élément
}

// À éviter sauf raison précise
channel.Writer.TryWrite(data);  // Synchrone, peut perdre des données
```

### Toujours utiliser des cancellation tokens

Passez des cancellation tokens pour permettre un arrêt propre :

```csharp
await channel.Writer.WriteAsync(item, cancellationToken);
await channel.Reader.ReadAsync(cancellationToken);
```

### Signaler la complétion

Appelez toujours `Complete()` sur le writer une fois la production terminée :

```csharp
try
{
    // Produire des éléments
}
finally
{
    channel.Writer.Complete();
}
```

### Gérer correctement les exceptions

Utilisez `TryComplete(Exception)` pour propager les erreurs aux consommateurs :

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

### Préférer les channels bornés en production

Sauf raison spécifique d'utiliser des channels non bornés, privilégiez les channels bornés pour éviter les problèmes de mémoire :

```csharp
// Configuration prête pour la production
var channel = Channel.CreateBounded<T>(new BoundedChannelOptions(capacity)
{
    FullMode = BoundedChannelFullMode.Wait,
    SingleReader = true
});
```

## Channels face aux autres approches

| Approche | Quand l'utiliser |
|----------|------------|
| **Channels** | Scénarios producteur-consommateur rapides, traitement en arrière-plan, streaming de données |
| **TPL Dataflow** | Pipelines complexes avec branchements, jointures et transformations |
| **ConcurrentQueue** | Scénarios simples sans support async ni signalisation de complétion |
| **BlockingCollection** | Code legacy ou quand une sémantique bloquante est requise |
| **Files de messages** | Communication inter-processus ou distribuée |

Les channels offrent un excellent compromis entre simplicité et puissance, avec d'excellentes performances pour les scénarios producteur-consommateur en mémoire, tout en conservant une API propre et adaptée à l'async.

## Conclusion

`System.Threading.Channels` fournit une base solide pour construire des applications concurrentes en .NET. En comprenant les différences entre channels bornés et non bornés, en choisissant le bon comportement `FullMode` et en suivant les bonnes pratiques de programmation asynchrone, vous pouvez créer des systèmes producteur-consommateur efficaces et scalables.

Les points clés à retenir :

- Utilisez des channels bornés avec une capacité adaptée pour les charges de production
- Choisissez `FullMode` selon que la perte de messages est acceptable ou non
- Utilisez toujours des méthodes asynchrones et des cancellation tokens
- Signalez la complétion une fois la production terminée
- Envisagez les options `SingleReader`/`SingleWriter` pour optimiser les performances

Commencez dès aujourd'hui à intégrer les channels dans vos applications pour simplifier la programmation concurrente et améliorer le débit et la réactivité de votre application.
