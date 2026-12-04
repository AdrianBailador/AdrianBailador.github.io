---
title: "Optimiser les API ASP.NET Core pour la rapidité et l'efficacité : techniques pratiques pour réduire la latence, l'usage CPU et les allocations mémoire"
summary: "Construire une API qui fonctionne est une chose — construire une API *rapide et efficace* en est une autre. À mesure que votre application évolue ou gère davantage d'utilisateurs, la performance devient un enjeu critique."
date: "2025-05-17"
tags: [".NET", "performance", "Memory", "api"]

---

![Optimising](Optimising.png)

---

Construire une API qui fonctionne est une chose — construire une API *rapide et efficace* en est une autre. À mesure que votre application évolue ou gère davantage d'utilisateurs, la performance devient un enjeu critique.

Dans cet article, nous allons parcourir des techniques pratiques pour optimiser les API ASP.NET Core en termes de rapidité et d'efficacité, en couvrant la compression, le cache, la sérialisation efficace, la pression mémoire, le streaming et le monitoring.

---

## 🚀 1. Activez la compression des réponses

ASP.NET Core n'active pas la compression par défaut. L'activer peut réduire drastiquement la taille des payloads — en particulier pour les réponses riches en JSON.

📉 *Exemple* : un payload JSON de 45 Ko peut être réduit à 8 Ko avec la compression Gzip.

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

## 🧠 2. Utilisez le cache de façon stratégique

Le cache réduit le travail redondant et améliore nettement le débit.

### 🔸 a) Response Caching

Le response caching stocke des réponses entières et les sert directement, économisant des cycles CPU et des accès base de données.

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

### 🔸 b) Cache en mémoire ou distribué

Utilisez `IMemoryCache` ou `IDistributedCache` pour mettre en cache des résultats de base de données ou de calculs coûteux.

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

## 🧩 3. Utilisez une sérialisation JSON efficace

ASP.NET Core utilise `System.Text.Json` par défaut — c'est rapide, mais vous pouvez encore l'ajuster pour de meilleurs résultats.

### ✅ Options recommandées :

```csharp
builder.Services.Configure<JsonOptions>(options =>
{
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});
```

### ⚡ Avancé : Source Generators

Améliore la vitesse de sérialisation et réduit les allocations.

```csharp
[JsonSerializable(typeof(MyResponseModel))]
internal partial class MyJsonContext : JsonSerializerContext { }
```

```csharp
var json = JsonSerializer.Serialize(myData, MyJsonContext.Default.MyResponseModel);
```

📖 [System.Text.Json overview](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json-overview)

---

## ♻️ 4. Réduisez les allocations et la pression sur le GC

Allocations excessives → garbage collections fréquents → pics de latence. Utilisez des patterns à faible allocation dès que possible.

### ✅ Conseils :

* Réutilisez les buffers avec `ArrayPool<T>` :

  ```csharp
  var buffer = ArrayPool<byte>.Shared.Rent(1024);
  // utiliser le buffer...
  ArrayPool<byte>.Shared.Return(buffer);
  ```

* Préférez `readonly struct` lorsque l'objet est immuable et passé par référence.

* Évitez les `.ToList()`, `.Select()` et opérations LINQ inutiles dans les hot paths.

* Ne retournez pas `IEnumerable<T>` si les données sont déjà matérialisées.

📖 [Performance best practices for .NET](https://learn.microsoft.com/en-us/aspnet/core/performance/overview?view=aspnetcore-9.0)

---

## 🌊 5. Faites du streaming de données quand c'est possible

Lors du retour de grands jeux de données, évitez de charger l'ensemble du résultat en mémoire.

### ✅ Utilisez `IAsyncEnumerable<T>` :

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

Cela permet un streaming efficace sur HTTP/2, réduisant la pression mémoire et améliorant le time-to-first-byte.

---

## ⚙️ 6. Utilisez l'injection de dépendances efficacement

Enregistrer correctement vos services évite les instanciations inutiles et le gaspillage de mémoire.

### ✅ Recommandations :

* `Singleton` : pour les services sans état et thread-safe.
* `Scoped` : pour un cycle de vie par requête.
* Évitez d'injecter des services lourds s'ils ne sont utilisés que conditionnellement.
* Envisagez le chargement différé via `Lazy<T>` ou des méthodes factory.

```csharp
services.AddSingleton<HttpClient>();
services.AddScoped<IMyService, MyService>();
```

📖 [Dependency injection in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/dependency-injection)

---

## 📈 7. Mesurez et surveillez

**N'optimisez pas à l'aveugle. Profilez toujours d'abord.**

### ✅ Outils :

* [`BenchmarkDotNet`](https://benchmarkdotnet.org/) — pour des tests de performance isolés.
* [Visual Studio Profiler](https://learn.microsoft.com/en-us/visualstudio/profiling/) ou [JetBrains dotTrace](https://www.jetbrains.com/profiler/)
* Métriques runtime avec [OpenTelemetry](https://opentelemetry.io/), [Application Insights](https://learn.microsoft.com/en-us/azure/azure-monitor/app/app-insights-overview) ou [Prometheus](https://prometheus.io/).

---

## ✅ Checklist de performance

* [ ] La compression des réponses est-elle activée ?
* [ ] Utilisez-vous `System.Text.Json` avec les bons réglages ?
* [ ] Mettez-vous en cache les opérations ou résultats coûteux ?
* [ ] Avez-vous mesuré et réduit les allocations mémoire ?
* [ ] Faites-vous du streaming pour les grandes données plutôt que de tout charger d'un coup ?
* [ ] Votre injection de dépendances a-t-elle le bon scope ?
* [ ] Surveillez-vous des métriques de performance réelles en production ?

---

## 🔚 Conclusion

Des API efficaces ne se résument pas à du code rapide — il s'agit d'une conception réfléchie, de compromis stratégiques et des bons outils. Ces techniques aident à réduire la latence, la charge CPU et l'usage mémoire, préparant vos API à l'échelle réelle.

Optimisez intelligemment. Profilez souvent. Et mettez en production rapidement.

---
