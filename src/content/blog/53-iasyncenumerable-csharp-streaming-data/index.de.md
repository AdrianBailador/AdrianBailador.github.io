---
title: "IAsyncEnumerable<T> in C#: Daten streamen, ohne alles in den Speicher zu laden"
summary: "Beherrschen Sie IAsyncEnumerable, um große Datenmengen effizient zu verarbeiten. Lernen Sie Produktionsmuster mit Entity Framework, HttpClient-Streaming und echten Performance-Vergleichen."
date: 2026-04-05
tags: ["C#", ".NET", "IAsyncEnumerable", "performance", "Entity Framework", "Async Streaming"]
---

![IAsyncEnumerable<T> in C#: Daten streamen, ohne alles in den Speicher zu laden – von Adrian Bailador Panero](IAsyncEnumerable.png)

Meine API ist in Produktion abgestürzt. 500.000 Datensätze, ein List<T> und ein Server mit 8 GB RAM. Die Rechnung ging nicht auf.

Ich habe zwei Stunden auf die Logs gestarrt, bevor ich verstanden habe, was passiert war. Die Lösung hat zehn Minuten gedauert. Das habe ich gelernt — und so erspare ich Ihnen denselben Ärger.

## Das Problem, das wir lösen

Ich weiß, ich weiß. Sie haben das schon hundertmal geschrieben:

```csharp
// ❌ Das Problem: 1 Million Datensätze im Speicher
public async Task<List<LogEntry>> GetAllLogsAsync()
{
    return await _context.LogEntries.ToListAsync(); // Bumm! Speicherexplosion
}
```

Für eine Handvoll Datensätze? Kein Problem. Aber sobald Ihr Datenbestand über das hinauswächst, was in den RAM passt, wird das harmlose `ToListAsync()` zur Zeitbombe.

## Was ist IAsyncEnumerable<T>?

Mit C# 8.0 (.NET Core 3.0) eingeführt, ermöglicht `IAsyncEnumerable<T>` das **asynchrone Streaming von Daten** — Elemente werden einzeln verarbeitet, sobald sie eintreffen, ohne die gesamte Collection je im Speicher zu halten. Man kann es sich vorstellen wie das seitenweise Lesen eines Buchs, statt es vorher komplett zu kopieren.

```csharp
// ✅ Die Lösung: Streaming, während die Daten eintreffen
public IAsyncEnumerable<LogEntry> StreamLogsAsync()
{
    return _context.LogEntries.AsAsyncEnumerable(); // Speichereffizient
}
```

## Produktionsreife Muster

Das sind die vier Muster, auf die ich am häufigsten zurückgreife. Keine Theorie — Dinge, die ich tatsächlich produktiv eingesetzt habe.

### Muster 1: Streaming mit Entity Framework Core

Hier fangen die meisten an, und das aus gutem Grund. Wenn Sie EF Core nutzen und eine Tabelle haben, die mit der Zeit wächst, brauchen Sie dieses Muster früher oder später.

```csharp
public class LogRepository
{
    private readonly AppDbContext _context;

    public LogRepository(AppDbContext context)
    {
        _context = context;
    }

    /// <summary>
    /// Streamt Logs, die den Kriterien entsprechen, ohne alles in den Speicher zu laden.
    /// WARNUNG: NICHT ohne sorgfältige Überlegung mit OrderBy/Limit verwenden.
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
    /// Teilt große Exporte in Blöcke auf, um Verbindungs-Timeouts zu vermeiden.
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

        // Den unvollständigen letzten Block nicht vergessen
        if (batch.Count > 0)
        {
            yield return batch;
        }
    }
}
```

### Muster 2: HttpClient-Streaming mit JSON

APIs von Drittanbietern, die Tausende von Datensätzen in einer einzigen Antwort zurückgeben, sind überraschend häufig. Ohne Streaming puffern Sie die gesamte Antwort, bevor Sie überhaupt ein einziges Objekt deserialisieren. `HttpCompletionOption.ResponseHeadersRead` ist hier die entscheidende Zeile — vergessen Sie sie nicht.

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
            DefaultBufferSize = 4096 // An die Größe Ihrer Payload anpassen
        };
    }

    /// <summary>
    /// Streamt Elemente von einem NDJSON-Endpunkt.
    /// Jede Zeile ist ein eigenständiges JSON-Objekt.
    /// </summary>
    public async IAsyncEnumerable<T> StreamFromNdJsonAsync<T>(
        string url,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        using var response = await _httpClient.GetAsync(
            url, 
            HttpCompletionOption.ResponseHeadersRead, // Entscheidend: streamen, nicht puffern
            ct);

        response.EnsureSuccessStatusCode();

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream, Encoding.UTF8);

        string? line;
        while ((line = await reader.ReadLineAsync(ct)) != null)
        {
            if (string.IsNullOrWhiteSpace(line))
                continue;

            // Jede Zeile unabhängig deserialisieren
            var item = JsonSerializer.Deserialize<T>(line, _jsonOptions);
            
            if (item != null)
                yield return item;
        }
    }

    /// <summary>
    /// Streamt mithilfe der integrierten asynchronen Deserialisierung von System.Text.Json.
    /// Erfordert das JSON-Array-Format: [{}, {}, {}]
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

### Muster 3: Datei-Verarbeitungspipeline

CSV-Importe, Log-Analysen, Datenmigrationen — alles, was eine Datei zeilenweise liest und mit jeder Zeile etwas tut. Der entscheidende Punkt hier: Sie können mehrere `IAsyncEnumerable<T>`-Methoden zu einer Pipeline verketten, bei der der Speicherverbrauch unabhängig von der Dateigröße konstant bleibt.

```csharp
public class LogFileProcessor
{
    /// <summary>
    /// Liest, transformiert und schreibt Logs in einer Streaming-Pipeline.
    /// Der Speicherverbrauch bleibt unabhängig von der Dateigröße konstant.
    /// </summary>
    public async IAsyncEnumerable<ProcessedLog> ProcessLogFileAsync(
        string filePath,
        [EnumeratorCancellation] CancellationToken ct = default)
    {
        await foreach (var rawLog in ReadLinesAsync(filePath, ct))
        {
            // Transformation im laufenden Betrieb - kein Speicheraufbau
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
        // Ihre Parsing-Logik hier
        parsed = default!;
        return true;
    }

    private static async Task<ProcessedLog> EnrichLogAsync(
        ParsedLog log, 
        CancellationToken ct)
    {
        // Asynchrone Anreicherung (z. B. Benutzerdaten nachschlagen)
        await Task.Delay(1, ct); // Simuliert asynchrone Arbeit
        return new ProcessedLog(log);
    }
}

public record ParsedLog(string Timestamp, string Level, string Message);
public record ProcessedLog(ParsedLog Original);
```

### Muster 4: Controller-Action mit Streaming-Antwort

ASP.NET Core unterstützt `IAsyncEnumerable<T>`-Rückgabetypen nativ — es serialisiert sie als NDJSON und beginnt sofort, Daten an den Client zu senden. Der Client wartet nicht auf den gesamten Datensatz; er empfängt Datensätze, sobald der erste bereit ist.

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
    /// Streamt CSV-Daten direkt an den Client.
    /// Der Client empfängt Daten sofort, ohne Server-seitiges Buffering.
    /// </summary>
    [HttpGet("export")]
    public IAsyncEnumerable<ReportRow> ExportData(
        [FromQuery] DateTime from,
        [FromQuery] DateTime to,
        CancellationToken ct)
    {
        // ASP.NET Core serialisiert IAsyncEnumerable automatisch als NDJSON
        // oder verwenden Sie ein eigenes Format für CSV
        return _reportService.StreamReportAsync(from, to, ct);
    }

    /// <summary>
    /// Eigenes Streaming für Server-Sent Events (SSE).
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

## Vorher vs. nachher: Performance-Vergleich

Machen wir es konkret. Gleiche Daten, gleiche Operation, zwei Ansätze.

### Die alte Methode: List<T> (vorher)

```csharp
public async Task<List<LargeRecord>> ProcessAllRecordsAsync()
{
    // Speicher: O(n) - wächst mit der Datenmenge
    // Zeit bis zum ersten Ergebnis: O(n) - warten, bis alles fertig ist
    var allRecords = await _repository.GetAllAsync();
    
    var processed = new List<LargeRecord>();
    foreach (var record in allRecords)
    {
        processed.Add(await ProcessAsync(record));
    }
    
    return processed;
}

// Verwendung - hier schießt der Speicherverbrauch hoch
var results = await ProcessAllRecordsAsync();
foreach (var item in results)
{
    await WriteToDiskAsync(item);
}
```

**1 Mio. Datensätze à 100 KB — was tatsächlich passiert:**
- Spitzenspeicher: ~95 GB (ja, Gigabyte)
- Zeit bis zur ersten Ausgabe: 45 Sekunden Wartezeit
- Ergebnis: **OutOfMemoryException** — Ihr Server gibt auf, bevor Sie es tun

### Die neue Methode: IAsyncEnumerable<T> (nachher)

```csharp
public async IAsyncEnumerable<LargeRecord> ProcessAllRecordsAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    // Speicher: O(1) - konstant, unabhängig von der Datenmenge
    // Zeit bis zum ersten Ergebnis: O(1) - sofortiges Streaming
    await foreach (var record in _repository.StreamAllAsync(ct))
    {
        yield return await ProcessAsync(record);
    }
}

// Verwendung - konstanter Speicherbedarf
await foreach (var item in ProcessAllRecordsAsync().WithCancellation(ct))
{
    await WriteToDiskAsync(item);
}
```

**Dieselben 1 Mio. Datensätze — eine völlig andere Geschichte:**
- Spitzenspeicher: ~150 MB (konstant, unabhängig von der Datenmenge)
- Zeit bis zur ersten Ausgabe: 50 ms — der Client beginnt fast augenblicklich, Daten zu empfangen
- Ergebnis: **Flüssiges Streaming, der Server bleibt stabil**

### BenchmarkDotNet-Ergebnisse

![BenchmarkDotNet-Ergebnisse im Vergleich zwischen List-Ansatz und IAsyncEnumerable-Streaming](benchmark.png)

## Häufige Fehler und wie man sie behebt

Ich habe jeden einzelnen dieser Fehler selbst gemacht. Sie müssen das nicht.

### Fehler 1: CancellationToken vergessen

```csharp
// ❌ Schlecht: Keine Möglichkeit, mitten im Streaming abzubrechen
public async IAsyncEnumerable<Item> GetItemsAsync()
{
    await foreach (var item in _source.GetAsync())
    {
        yield return item; // Das kann man nicht abbrechen!
    }
}

// ✅ Gut: Immer Unterstützung für Abbruch einbauen
public async IAsyncEnumerable<Item> GetItemsAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    await foreach (var item in _source.GetAsync().WithCancellation(ct))
    {
        yield return item;
    }
}
```

### Fehler 2: Puffern mit ToListAsync()

```csharp
// ❌ Schlecht: Damit haben Sie den ganzen Zweck zunichtegemacht
public async Task<List<Item>> GetItemsAsync() // Gibt List<T> zurück, nicht IAsyncEnumerable
{
    var items = new List<Item>();
    await foreach (var item in _source.GetAsync())
    {
        items.Add(item);
    }
    return items;
}

// ✅ Gut: IAsyncEnumerable<T> direkt zurückgeben
public IAsyncEnumerable<Item> GetItemsAsync(CancellationToken ct)
{
    return _source.GetAsync(); // Direkt durchstreamen
}
```

### Fehler 3: Ressourcen zu früh freigeben

```csharp
// ❌ Schlecht: reader wird freigegeben, bevor das Streaming abgeschlossen ist
public async IAsyncEnumerable<string> ReadFileAsync(string path)
{
    using var reader = new StreamReader(path); // Wird beim ersten yield freigegeben!
    
    while (await reader.ReadLineAsync() is { } line)
    {
        yield return line; // reader ist bereits freigegeben
    }
}

// ✅ Gut: Scope am Leben halten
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
        // reader wird freigegeben, wenn die Iteration abgeschlossen oder abgebrochen wird
    }
}
```

### Fehler 4: Lebensdauer des DbContext nicht konfiguriert

```csharp
// ❌ Schlecht: Scoped DbContext wird in ASP.NET Core mitten im Streaming freigegeben
[HttpGet("stream")]
public async IAsyncEnumerable<Order> GetOrders()
{
    var db = _serviceProvider.GetRequiredService<OrderDbContext>();
    // db wird freigegeben, sobald die Action-Methode zurückkehrt!
    
    await foreach (var order in db.Orders.AsAsyncEnumerable())
    {
        yield return order; // DbContext hier freigegeben
    }
}

// ✅ Gut: Factory-Pattern für Streaming verwenden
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
        // DbContext wird ordnungsgemäß freigegeben, wenn die Iteration abgeschlossen ist
    }
}
```

### Fehler 5: Transaktions-Timeouts ignorieren

```csharp
// ❌ Schlecht: Lang laufende Abfrage kann in ein Timeout laufen
public async IAsyncEnumerable<Item> GetItemsAsync()
{
    await foreach (var item in _context.Items.AsAsyncEnumerable())
    {
        yield return item; // Verbindung bleibt unbegrenzt offen
    }
}

// ✅ Gut: Explizites Befehls-Timeout setzen
public async IAsyncEnumerable<Item> GetItemsAsync(CancellationToken ct)
{
    _context.Database.SetCommandTimeout(TimeSpan.FromMinutes(5));
    
    await foreach (var item in _context.Items.AsAsyncEnumerable().WithCancellation(ct))
    {
        yield return item;
    }
}
```

## Best Practices

Ein paar Regeln, die ich inzwischen automatisch befolge.

### 1. Immer ein CancellationToken annehmen

```csharp
public async IAsyncEnumerable<T> StreamAsync(
    [EnumeratorCancellation] CancellationToken ct = default)
{
    await foreach (var item in _source.WithCancellation(ct))
    {
        ct.ThrowIfCancellationRequested(); // Optional: zwischen Operationen prüfen
        yield return await TransformAsync(item, ct);
    }
}
```

### 2. WithCancellation beim Aufrufer verwenden

```csharp
await foreach (var item in service.StreamAsync().WithCancellation(ct))
{
    // Korrekte Weitergabe des Abbruchs
}
```

### 3. JSON-Puffergrößen für HttpClient konfigurieren

```csharp
var options = new JsonSerializerOptions
{
    DefaultBufferSize = 8192 // An die durchschnittliche Payload-Größe anpassen
};

await foreach (var item in JsonSerializer.DeserializeAsyncEnumerable<T>(
    stream, options, ct))
{
    // Optimale Speicherauslastung
}
```

### 4. Backpressure mit ConfigureAwait hinzufügen

```csharp
await foreach (var item in source.ConfigureAwait(false))
{
    // false reduziert Kontextwechsel in Szenarien mit hohem Durchsatz
    await SlowOperationAsync(item).ConfigureAwait(false);
}
```

### 5. IAsyncDisposable für das Aufräumen von Ressourcen verwenden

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

### 6. In Blöcken zusammenfassen, wenn einzelne Elemente zu klein sind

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

## Fazit

Der gedankliche Wechsel ist simpel, sobald er einmal klick macht:

- **Vorher**: Alles laden → Alles verarbeiten → Alles zurückgeben
- **Nachher**: Ein Element streamen → Verarbeiten → Zum nächsten übergehen

Das ist alles. Keine Magie, kein komplexes Setup. Nur eine andere Art, über den Datenfluss nachzudenken.

**Greifen Sie zu IAsyncEnumerable<T>, wenn:**
- ✅ Sie Tausende von Datenbankdatensätzen exportieren
- ✅ Sie große Dateien verarbeiten (CSV, Logs, JSON-Dumps)
- ✅ Sie eine Streaming-API konsumieren
- ✅ Speicher auf Ihrem Server ein echtes Thema ist

**Bleiben Sie bei List<T>, wenn:**
- ❌ Ihr Datenbestand klein ist (unter ~1.000 Elementen) — der Overhead lohnt sich nicht
- ❌ Sie wahlfreien Zugriff oder mehrfache Iterationen benötigen
- ❌ Sie komplexe LINQ-Operationen verketten, die kein Streaming unterstützen

Die 95-prozentige Speicherreduzierung, die ich erreicht habe, war nicht theoretisch. Sie war der Unterschied zwischen einem Dienst, der unter Last abstürzte, und einem, der dieselben Daten ohne mit der Wimper zu zucken verarbeitete. Fangen Sie bei Ihren EF-Core-Abfragen und API-Clients an — dort werden Sie die Wirkung sofort spüren.

---
