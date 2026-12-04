---
title: "ASP.NET Core APIs auf Geschwindigkeit und Effizienz optimieren: praktische Techniken zur Reduzierung von Latenz, CPU-Auslastung und Speicherzuweisungen"
summary: "Eine funktionierende API zu bauen ist eine Sache — eine *schnelle und effiziente* API zu bauen eine andere. Mit wachsender Skalierung oder steigender Nutzerzahl wird Performance zu einem kritischen Thema."
date: "2025-05-17"
tags: [".NET", "performance", "Memory", "api"]

---

![Optimising](Optimising.png)

---

Eine funktionierende API zu bauen ist eine Sache — eine *schnelle und effiziente* API zu bauen eine andere. Mit wachsender Skalierung oder steigender Nutzerzahl wird Performance zu einem kritischen Thema.

In diesem Artikel gehen wir praktische Techniken durch, um ASP.NET Core APIs auf Geschwindigkeit und Effizienz zu optimieren — dabei behandeln wir Kompression, Caching, effiziente Serialisierung, Speicherdruck, Streaming und Monitoring.

---

## 🚀 1. Response Compression aktivieren

ASP.NET Core aktiviert Kompression standardmäßig nicht. Sie zu aktivieren kann die Payload-Größe drastisch reduzieren — besonders bei JSON-schweren Antworten.

📉 *Beispiel*: Eine 45KB große JSON-Payload lässt sich mit Gzip-Kompression auf 8KB reduzieren.

```csharp
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(
        new[] { "application/json" });
});

builder.Services.Configure<GzipCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
```

📖 [Response compression in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/response-compression)

---

## 🧠 2. Caching strategisch einsetzen

Caching reduziert redundante Arbeit und verbessert den Durchsatz erheblich.

### 🔸 a) Response Caching

Response Caching speichert komplette Antworten und liefert sie direkt aus — das spart CPU-Zyklen und Datenbankzugriffe.

```csharp
builder.Services.AddResponseCaching();
app.UseResponseCaching();

[HttpGet]
[ResponseCache(Duration = 60)]
public IActionResult GetCachedData()
{
    return Ok(new { message = "Cached response", time = DateTime.UtcNow });
}
```

### 🔸 b) In-Memory- oder Distributed Caching

Nutze `IMemoryCache` oder `IDistributedCache`, um Ergebnisse aus der Datenbank oder aufwendige Berechnungen zu cachen.

```csharp
public class MyService
{
    private readonly IMemoryCache _cache;

    public MyService(IMemoryCache cache) => _cache = cache;

    public async Task<string> GetDataAsync()
    {
        return await _cache.GetOrCreateAsync("data-key", entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(10);
            return FetchFromDatabaseAsync();
        });
    }
}
```

📖 [Caching in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/overview?view=aspnetcore-9.0)

---

## 🧩 3. Effiziente JSON-Serialisierung nutzen

ASP.NET Core verwendet standardmäßig `System.Text.Json` — das ist schnell, aber du kannst es für noch bessere Ergebnisse feinjustieren.

### ✅ Empfohlene Optionen:

```csharp
builder.Services.Configure<JsonOptions>(options =>
{
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});
```

### ⚡ Fortgeschritten: Source Generators

Verbessert die Serialisierungsgeschwindigkeit und reduziert Allocations.

```csharp
[JsonSerializable(typeof(MyResponseModel))]
internal partial class MyJsonContext : JsonSerializerContext { }
```

```csharp
var json = JsonSerializer.Serialize(myData, MyJsonContext.Default.MyResponseModel);
```

📖 [System.Text.Json overview](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json-overview)

---

## ♻️ 4. Allocations und GC-Druck reduzieren

Übermäßige Allocations → häufige Garbage Collections → Latenzspitzen. Nutze wo immer möglich Low-Allocation-Patterns.

### ✅ Tipps:

* Buffer mit `ArrayPool<T>` wiederverwenden:

  ```csharp
  var buffer = ArrayPool<byte>.Shared.Rent(1024);
  // Buffer verwenden...
  ArrayPool<byte>.Shared.Return(buffer);
  ```

* Bevorzuge `readonly struct`, wenn das Objekt unveränderlich ist und per Referenz übergeben wird.

* Vermeide unnötige `.ToList()`, `.Select()` und LINQ-Operationen in Hot Paths.

* Gib kein `IEnumerable<T>` zurück, wenn die Daten bereits materialisiert sind.

📖 [Performance best practices for .NET](https://learn.microsoft.com/en-us/aspnet/core/performance/overview?view=aspnetcore-9.0)

---

## 🌊 5. Daten streamen, wenn möglich

Beim Zurückgeben großer Datensätze solltest du vermeiden, das gesamte Ergebnis in den Speicher zu laden.

### ✅ `IAsyncEnumerable<T>` verwenden:

```csharp
[HttpGet]
public async IAsyncEnumerable<MyItem> StreamItems()
{
    await foreach (var item in _repository.GetItemsAsync())
    {
        yield return item;
    }
}
```

Das ermöglicht effizientes Streaming über HTTP/2, reduziert den Speicherdruck und verbessert die Time-to-First-Byte.

---

## ⚙️ 6. Dependency Injection effizient nutzen

Die korrekte Registrierung deiner Services vermeidet unnötige Instanziierungen und Speicherverschwendung.

### ✅ Richtlinien:

* `Singleton`: für zustandslose, thread-sichere Services.
* `Scoped`: für eine Lebensdauer pro Request.
* Vermeide es, große Services zu injizieren, wenn sie nur bedingt genutzt werden.
* Erwäge Lazy Loading über `Lazy<T>` oder Factory-Methoden.

```csharp
services.AddSingleton<HttpClient>();
services.AddScoped<IMyService, MyService>();
```

📖 [Dependency injection in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/dependency-injection)

---

## 📈 7. Messen und überwachen

**Optimiere nicht blind. Profiliere immer zuerst.**

### ✅ Werkzeuge:

* [`BenchmarkDotNet`](https://benchmarkdotnet.org/) — für isolierte Performance-Tests.
* [Visual Studio Profiler](https://learn.microsoft.com/en-us/visualstudio/profiling/) oder [JetBrains dotTrace](https://www.jetbrains.com/profiler/)
* Laufzeitmetriken mit [OpenTelemetry](https://opentelemetry.io/), [Application Insights](https://learn.microsoft.com/en-us/azure/azure-monitor/app/app-insights-overview) oder [Prometheus](https://prometheus.io/).

---

## ✅ Performance-Checkliste

* [ ] Ist Response Compression aktiviert?
* [ ] Nutzt du `System.Text.Json` mit den richtigen Einstellungen?
* [ ] Cachst du teure Operationen oder Ergebnisse?
* [ ] Hast du Speicherallokationen gemessen und reduziert?
* [ ] Streamst du große Datenmengen, statt sie komplett zu laden?
* [ ] Ist deine Dependency Injection korrekt gescoped?
* [ ] Überwachst du reale Performance-Metriken in Produktion?

---

## 🔚 Fazit

Effiziente APIs sind nicht nur schneller Code — sie sind durchdachtes Design, strategische Trade-offs und die richtigen Werkzeuge. Diese Techniken helfen, Latenz, CPU-Last und Speicherverbrauch zu reduzieren und machen deine APIs bereit für den realen Maßstab.

Optimiere mit Verstand. Profiliere oft. Und ship schnell.

---
