---
title: "IAsyncEnumerable<T> en C# : streamer des données sans tout charger en mémoire"
summary: "Maîtrisez IAsyncEnumerable pour traiter efficacement de gros volumes de données. Découvrez des patterns de production avec Entity Framework, le streaming HttpClient et de vraies comparaisons de performance."
date: 2026-04-05
tags: ["C#", ".NET", "IAsyncEnumerable", "performance", "Entity Framework", "Async Streaming"]
---

![IAsyncEnumerable<T> en C# : streamer des données sans tout charger en mémoire – par Adrian Bailador Panero](IAsyncEnumerable.png)

Mon API a planté en production. 500 000 enregistrements en base, un List<T>, et un serveur avec 8 Go de RAM. Les chiffres ne tenaient pas.

J'ai passé deux heures à fixer les logs avant de comprendre ce qui s'était passé. La correction a pris dix minutes. Voici ce que j'en ai retenu — et comment cela vous évitera le même casse-tête.

## Le problème à résoudre

Je sais, je sais. Vous avez écrit ça cent fois :

```csharp
// ❌ Le problème : 1 million d'enregistrements en mémoire
public async Task<List<LogEntry>> GetAllLogsAsync()
{
    return await _context.LogEntries.ToListAsync(); // Boum ! Explosion mémoire
}
```

Pour une poignée d'enregistrements ? Aucun souci. Mais le jour où votre volume de données dépasse ce qui tient en RAM, cet innocent `ToListAsync()` devient une bombe à retardement.

## Qu'est-ce que IAsyncEnumerable<T> ?

Introduit en C# 8.0 (.NET Core 3.0), `IAsyncEnumerable<T>` vous permet de **streamer des données de façon asynchrone** — en traitant les éléments un par un à mesure qu'ils arrivent, sans jamais garder la collection complète en mémoire. C'est comme lire un livre page après page plutôt que de tout photocopier avant de commencer.

```csharp
// ✅ La solution : streamer les données au fur et à mesure
public IAsyncEnumerable<LogEntry> StreamLogsAsync()
{
    return _context.LogEntries.AsAsyncEnumerable(); // Efficace en mémoire
}
```

## Patterns de niveau production

Voici les quatre patterns que j'utilise le plus souvent. Pas de théorie — des choses que j'ai réellement mises en production.

### Pattern 1 : streaming avec Entity Framework Core

C'est par là que la plupart des gens commencent, et pour de bonnes raisons. Si vous utilisez EF Core et avez une table qui grossit avec le temps, vous aurez besoin de ce pattern tôt ou tard.

```csharp
public class LogRepository
{
    private readonly AppDbContext _context;

    public LogRepository(AppDbContext context)
    {
        _context = context;
    }

    /// <summary>
    /// Streame les logs correspondant aux critères sans tout charger en mémoire.
    /// ATTENTION : NE PAS utiliser avec OrderBy/Limit sans y réfléchir sérieusement.
    /// </summary>
    public async IAsyncEnumerable<LogEntry> StreamLogsAsync(
        DateTime from,
        DateTime to,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        await foreach (var log in _context.LogEntries
            .Where(l => l.Timestamp >= from && l.Timestamp <= to)
            .AsAsyncEnumerable()
            .WithCancellation(ct))
        {
            yield return log;
        }
    }

    /// <summary>
    /// Découpe les exports volumineux en lots pour éviter les timeouts de connexion.
    /// </summary>
    public async IAsyncEnumerable<IReadOnlyList<LogEntry>> StreamBatchedLogsAsync(
        int batchSize = 1000,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        var query = _context.LogEntries
            .OrderBy(l => l.Id)
            .AsAsyncEnumerable();

        var batch = new List<LogEntry>(batchSize);
        
        await foreach (var log in query.WithCancellation(ct))
        {
            batch.Add(log);

            if (batch.Count >= batchSize)
            {
                yield return batch.ToList();
                batch.Clear();
            }
        }

        // N'oubliez pas le lot partiel
        if (batch.Count > 0)
        {
            yield return batch;
        }
    }
}
```

### Pattern 2 : streaming HttpClient avec JSON

Les API tierces qui renvoient des milliers d'enregistrements dans une seule réponse sont étonnamment courantes. Sans streaming, vous bufferisez toute la réponse avant de désérialiser le moindre objet. `HttpCompletionOption.ResponseHeadersRead` est la ligne qui change tout ici — ne l'oubliez pas.

```csharp
public class StreamingApiClient
{
    private readonly HttpClient _httpClient;
    private readonly JsonSerializerOptions _jsonOptions;

    public StreamingApiClient(HttpClient httpClient)
    {
        _httpClient = httpClient;
        _jsonOptions = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true,
            DefaultBufferSize = 4096 // À ajuster selon la taille de votre payload
        };
    }

    /// <summary>
    /// Streame les éléments depuis un endpoint NDJSON.
    /// Chaque ligne est un objet JSON distinct.
    /// </summary>
    public async IAsyncEnumerable<T> StreamFromNdJsonAsync<T>(
        string url,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        using var response = await _httpClient.GetAsync(
            url, 
            HttpCompletionOption.ResponseHeadersRead, // Critique : streamer, pas bufferiser
            ct);

        response.EnsureSuccessStatusCode();

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream, Encoding.UTF8);

        string? line;
        while ((line = await reader.ReadLineAsync(ct)) != null)
        {
            if (string.IsNullOrWhiteSpace(line))
                continue;

            // Désérialise chaque ligne indépendamment
            var item = JsonSerializer.Deserialize<T>(line, _jsonOptions);
            
            if (item != null)
                yield return item;
        }
    }

    /// <summary>
    /// Streame en utilisant la désérialisation asynchrone intégrée de System.Text.Json.
    /// Nécessite un format de tableau JSON : [{}, {}, {}]
    /// </summary>
    public async IAsyncEnumerable<T> StreamJsonArrayAsync<T>(
        string url,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        using var response = await _httpClient.GetAsync(
            url,
            HttpCompletionOption.ResponseHeadersRead,
            ct);

        response.EnsureSuccessStatusCode();

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        
        await foreach (var item in JsonSerializer.DeserializeAsyncEnumerable<T>(
            stream, 
            _jsonOptions, 
            ct))
        {
            if (item != null)
                yield return item;
        }
    }
}
```

### Pattern 3 : pipeline de traitement de fichiers

Imports CSV, analyse de logs, migrations de données — tout ce qui lit un fichier ligne par ligne et fait quelque chose avec chaque ligne. L'idée clé ici est que vous pouvez chaîner plusieurs méthodes `IAsyncEnumerable<T>` dans un pipeline où la consommation mémoire reste stable, quelle que soit la taille du fichier.

```csharp
public class LogFileProcessor
{
    /// <summary>
    /// Lit, transforme et écrit des logs dans un pipeline de streaming.
    /// La consommation mémoire reste constante quelle que soit la taille du fichier.
    /// </summary>
    public async IAsyncEnumerable<ProcessedLog> ProcessLogFileAsync(
        string filePath,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        await foreach (var rawLog in ReadLinesAsync(filePath, ct))
        {
            // Transformation à la volée - pas d'accumulation en mémoire
            if (TryParseLog(rawLog, out var parsed))
            {
                var enriched = await EnrichLogAsync(parsed, ct);
                yield return enriched;
            }
        }
    }

    private static async IAsyncEnumerable<string> ReadLinesAsync(
        string path,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        using var reader = new StreamReader(path, Encoding.UTF8);
        
        string? line;
        while ((line = await reader.ReadLineAsync(ct)) != null)
        {
            yield return line;
        }
    }

    private static bool TryParseLog(string raw, out ParsedLog parsed)
    {
        // Votre logique de parsing ici
        parsed = default!;
        return true;
    }

    private static async Task<ProcessedLog> EnrichLogAsync(
        ParsedLog log, 
        CancellationToken ct)
    {
        // Enrichissement asynchrone (ex. : recherche d'infos utilisateur)
        await Task.Delay(1, ct); // Simule un traitement asynchrone
        return new ProcessedLog(log);
    }
}

public record ParsedLog(string Timestamp, string Level, string Message);
public record ProcessedLog(ParsedLog Original);
```

### Pattern 4 : action de contrôleur avec réponse en streaming

ASP.NET Core gère nativement les types de retour `IAsyncEnumerable<T>` — il les sérialise en NDJSON et commence à envoyer les données au client immédiatement. Le client n'attend pas l'intégralité du jeu de données ; il commence à recevoir des enregistrements dès que le premier est prêt.

```csharp
[ApiController]
[Route("api/[controller]")]
public class ReportsController : ControllerBase
{
    private readonly IReportService _reportService;

    public ReportsController(IReportService reportService)
    {
        _reportService = reportService;
    }

    /// <summary>
    /// Streame les données CSV directement vers le client.
    /// Le client commence à recevoir les données immédiatement, sans buffering côté serveur.
    /// </summary>
    [HttpGet("export")]
    public IAsyncEnumerable<ReportRow> ExportData(
        [FromQuery] DateTime from,
        [FromQuery] DateTime to,
        CancellationToken ct)
    {
        // ASP.NET Core sérialise automatiquement IAsyncEnumerable en NDJSON
        // ou utilisez un formatage personnalisé pour le CSV
        return _reportService.StreamReportAsync(from, to, ct);
    }

    /// <summary>
    /// Streaming personnalisé pour les Server-Sent Events (SSE).
    /// </summary>
    [HttpGet("live-events")]
    public async IAsyncEnumerable<ServerSentEvent> GetLiveEvents(
        [EnumeratorCancellation] CancellationToken ct)
    {
        await foreach (var evt in _reportService.SubscribeToEventsAsync(ct))
        {
            yield return new ServerSentEvent
            {
                Id = evt.Id,
                Event = evt.Type,
                Data = JsonSerializer.Serialize(evt.Payload)
            };
        }
    }
}

public record ReportRow(string Id, string Name, decimal Value);
public record ServerSentEvent(string Id, string Event, string Data);
```

## Avant vs après : comparaison de performance

Rendons ça concret. Mêmes données, même opération, deux approches.

### L'ancienne méthode : List<T> (avant)

```csharp
public async Task<List<LargeRecord>> ProcessAllRecordsAsync()
{
    // Mémoire : O(n) - croît avec la taille du jeu de données
    // Temps avant le premier résultat : O(n) - il faut tout attendre
    var allRecords = await _repository.GetAllAsync();
    
    var processed = new List<LargeRecord>();
    foreach (var record in allRecords)
    {
        processed.Add(await ProcessAsync(record));
    }
    
    return processed;
}

// Utilisation - c'est ici que la mémoire explose
var results = await ProcessAllRecordsAsync();
foreach (var item in results)
{
    await WriteToDiskAsync(item);
}
```

**1M d'enregistrements de 100 Ko chacun — ce qui se passe réellement :**
- Mémoire au pic : ~95 Go (oui, des gigaoctets)
- Temps avant le premier résultat : 45 secondes d'attente
- Résultat : **OutOfMemoryException** — votre serveur abandonne avant vous

### La nouvelle méthode : IAsyncEnumerable<T> (après)

```csharp
public async IAsyncEnumerable<LargeRecord> ProcessAllRecordsAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    // Mémoire : O(1) - constante quelle que soit la taille du jeu de données
    // Temps avant le premier résultat : O(1) - streaming immédiat
    await foreach (var record in _repository.StreamAllAsync(ct))
    {
        yield return await ProcessAsync(record);
    }
}

// Utilisation - empreinte mémoire constante
await foreach (var item in ProcessAllRecordsAsync().WithCancellation(ct))
{
    await WriteToDiskAsync(item);
}
```

**Les mêmes 1M d'enregistrements — une histoire complètement différente :**
- Mémoire au pic : ~150 Mo (constante, quelle que soit la taille du jeu de données)
- Temps avant le premier résultat : 50 ms — le client commence à recevoir des données presque instantanément
- Résultat : **Streaming fluide, le serveur reste en bonne santé**

### Résultats BenchmarkDotNet

![Résultats BenchmarkDotNet comparant l'approche List au streaming IAsyncEnumerable](benchmark.png)

## Erreurs courantes et comment les corriger

J'ai commis chacune de ces erreurs. Vous n'êtes pas obligé.

### Erreur 1 : oublier le CancellationToken

```csharp
// ❌ Mauvais : aucun moyen d'annuler en cours de streaming
public async IAsyncEnumerable<Item> GetItemsAsync()
{
    await foreach (var item in _source.GetAsync())
    {
        yield return item; // Impossible d'annuler ceci !
    }
}

// ✅ Bon : incluez toujours le support d'annulation
public async IAsyncEnumerable<Item> GetItemsAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    await foreach (var item in _source.GetAsync().WithCancellation(ct))
    {
        yield return item;
    }
}
```

### Erreur 2 : bufferiser avec ToListAsync()

```csharp
// ❌ Mauvais : vous venez d'annuler tout l'intérêt
public async Task<List<Item>> GetItemsAsync() // Retourne List<T>, pas IAsyncEnumerable
{
    var items = new List<Item>();
    await foreach (var item in _source.GetAsync())
    {
        items.Add(item);
    }
    return items;
}

// ✅ Bon : retournez directement IAsyncEnumerable<T>
public IAsyncEnumerable<Item> GetItemsAsync(CancellationToken ct)
{
    return _source.GetAsync(); // Streamez directement
}
```

### Erreur 3 : libérer les ressources trop tôt

```csharp
// ❌ Mauvais : reader libéré avant la fin du streaming
public async IAsyncEnumerable<string> ReadFileAsync(string path)
{
    using var reader = new StreamReader(path); // Libéré au premier yield !
    
    while (await reader.ReadLineAsync() is { } line)
    {
        yield return line; // le reader est déjà libéré
    }
}

// ✅ Bon : gardez la portée (scope) vivante
public async IAsyncEnumerable<string> ReadFileAsync(
    string path,
    [EnumeratorCancellation] CancellationToken ct = default)
{
    using var reader = new StreamReader(path);
    
    try
    {
        while (await reader.ReadLineAsync(ct) is { } line)
        {
            yield return line;
        }
    }
    finally
    {
        // reader libéré quand l'itération se termine ou s'interrompt
    }
}
```

### Erreur 4 : ne pas configurer la durée de vie du DbContext

```csharp
// ❌ Mauvais : DbContext scoped libéré en plein streaming dans ASP.NET Core
[HttpGet("stream")]
public async IAsyncEnumerable<Order> GetOrders()
{
    var db = _serviceProvider.GetRequiredService<OrderDbContext>();
    // db sera libéré dès que la méthode d'action retournera !
    
    await foreach (var order in db.Orders.AsAsyncEnumerable())
    {
        yield return order; // DbContext libéré ici
    }
}

// ✅ Bon : utilisez le pattern factory pour le streaming
public class StreamingOrderService
{
    private readonly IDbContextFactory<OrderDbContext> _contextFactory;

    public async IAsyncEnumerable<Order> StreamOrdersAsync(
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        await using var db = await _contextFactory.CreateDbContextAsync(ct);
        
        await foreach (var order in db.Orders.AsAsyncEnumerable().WithCancellation(ct))
        {
            yield return order;
        }
        // DbContext correctement libéré à la fin de l'itération
    }
}
```

### Erreur 5 : ignorer les timeouts de transaction

```csharp
// ❌ Mauvais : une requête longue peut dépasser le timeout
public async IAsyncEnumerable<Item> GetItemsAsync()
{
    await foreach (var item in _context.Items.AsAsyncEnumerable())
    {
        yield return item; // Connexion maintenue ouverte indéfiniment
    }
}

// ✅ Bon : définissez un timeout de commande explicite
public async IAsyncEnumerable<Item> GetItemsAsync(CancellationToken ct)
{
    _context.Database.SetCommandTimeout(TimeSpan.FromMinutes(5));
    
    await foreach (var item in _context.Items.AsAsyncEnumerable().WithCancellation(ct))
    {
        yield return item;
    }
}
```

## Bonnes pratiques

Quelques règles que je suis désormais sans y penser.

### 1. Acceptez toujours un CancellationToken

```csharp
public async IAsyncEnumerable<T> StreamAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    await foreach (var item in _source.WithCancellation(ct))
    {
        ct.ThrowIfCancellationRequested(); // Optionnel : vérifier entre les opérations
        yield return await TransformAsync(item, ct);
    }
}
```

### 2. Utilisez WithCancellation côté appelant

```csharp
await foreach (var item in service.StreamAsync().WithCancellation(ct))
{
    // Propagation correcte de l'annulation
}
```

### 3. Configurez la taille du buffer JSON pour HttpClient

```csharp
var options = new JsonSerializerOptions
{
    DefaultBufferSize = 8192 // À ajuster selon la taille moyenne du payload
};

await foreach (var item in JsonSerializer.DeserializeAsyncEnumerable<T>(
    stream, options, ct))
{
    // Utilisation mémoire optimale
}
```

### 4. Ajoutez de la contre-pression avec ConfigureAwait

```csharp
await foreach (var item in source.ConfigureAwait(false))
{
    // false réduit les changements de contexte dans les scénarios à fort débit
    await SlowOperationAsync(item).ConfigureAwait(false);
}
```

### 5. Utilisez IAsyncDisposable pour le nettoyage des ressources

```csharp
public async IAsyncEnumerable<byte[]> StreamFileChunksAsync(
    string path,
    int chunkSize = 8192,
    [EnumeratorCancellation] CancellationToken ct = default)
{
    await using var fs = new FileStream(
        path, 
        FileMode.Open, 
        FileAccess.Read, 
        FileShare.Read,
        bufferSize: chunkSize, 
        useAsync: true);

    var buffer = new byte[chunkSize];
    int bytesRead;

    while ((bytesRead = await fs.ReadAsync(buffer, ct)) > 0)
    {
        yield return buffer.AsSpan(0, bytesRead).ToArray();
    }
}
```

### 6. Regroupez en lots quand les éléments individuels sont trop petits

```csharp
public async IAsyncEnumerable<IReadOnlyList<T>> StreamBatchesAsync<T>(
    int batchSize = 100,
    [EnumeratorCancellation] CancellationToken ct = default)
    where T : class
{
    var batch = new List<T>(batchSize);
    
    await foreach (var item in _context.Set<T>().AsAsyncEnumerable().WithCancellation(ct))
    {
        batch.Add(item);
        
        if (batch.Count >= batchSize)
        {
            yield return batch;
            batch = new List<T>(batchSize);
        }
    }

    if (batch.Count > 0)
    {
        yield return batch;
    }
}
```

## Conclusion

Le changement mental est simple une fois qu'il fait tilt :

- **Avant** : Tout charger → Tout traiter → Tout retourner
- **Après** : Streamer un élément → Le traiter → Passer au suivant

C'est tout. Pas de magie, pas de configuration complexe. Juste une autre façon de penser le flux de données.

**Utilisez IAsyncEnumerable<T> quand :**
- ✅ Vous exportez des milliers d'enregistrements depuis une base de données
- ✅ Vous traitez de gros fichiers (CSV, logs, exports JSON)
- ✅ Vous consommez une API de streaming
- ✅ La mémoire est une vraie préoccupation sur votre serveur

**Restez sur List<T> quand :**
- ❌ Votre jeu de données est petit (moins de ~1 000 éléments) — le surcoût n'en vaut pas la peine
- ❌ Vous avez besoin d'un accès aléatoire ou de plusieurs itérations
- ❌ Vous chaînez des opérations LINQ complexes qui ne supportent pas le streaming

La réduction de 95 % de la mémoire que j'ai obtenue n'était pas théorique. C'était la différence entre un service qui plantait sous charge et un service qui traitait les mêmes données sans effort. Commencez par vos requêtes EF Core et vos clients API — c'est là que vous sentirez l'impact immédiatement.

---
