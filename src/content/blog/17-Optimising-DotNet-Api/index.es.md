---
title: "Optimización de APIs en ASP.NET Core para velocidad y eficiencia: técnicas prácticas para reducir la latencia, el uso de CPU y las asignaciones de memoria"
summary: "Construir una API que funcione es una cosa — construir una API *rápida y eficiente* es otra muy distinta. A medida que tu aplicación escala o atiende a más usuarios, el rendimiento se convierte en una preocupación crítica."
date: "2025-05-17"
tags: [".NET", "performance", "Memory", "api"]

---

![Optimising](Optimising.png)

---

Construir una API que funcione es una cosa — construir una API *rápida y eficiente* es otra muy distinta. A medida que tu aplicación escala o atiende a más usuarios, el rendimiento se convierte en una preocupación crítica.

En este artículo repasaremos técnicas prácticas para optimizar las APIs de ASP.NET Core en velocidad y eficiencia, cubriendo compresión, caché, serialización eficiente, presión de memoria, streaming y monitorización.

---

## 🚀 1. Habilita la compresión de respuestas

ASP.NET Core no habilita la compresión por defecto. Activarla puede reducir drásticamente el tamaño de los payloads — especialmente en respuestas con mucho JSON.

📉 *Ejemplo*: un payload JSON de 45KB puede reducirse a 8KB con compresión Gzip.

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

## 🧠 2. Usa el caché de forma estratégica

El caché reduce el trabajo redundante y mejora el throughput de forma notable.

### 🔸 a) Response Caching

El response caching almacena respuestas completas y las sirve directamente, ahorrando ciclos de CPU y accesos a base de datos.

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

### 🔸 b) Caché en memoria o distribuido

Usa `IMemoryCache` o `IDistributedCache` para cachear resultados de base de datos o cálculos costosos.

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

## 🧩 3. Usa una serialización JSON eficiente

ASP.NET Core usa `System.Text.Json` por defecto — es rápido, pero aún puedes ajustarlo para obtener mejores resultados.

### ✅ Opciones recomendadas:

```csharp
builder.Services.Configure<JsonOptions>(options =>
{
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});
```

### ⚡ Avanzado: Source Generators

Mejora la velocidad de serialización y reduce las asignaciones.

```csharp
[JsonSerializable(typeof(MyResponseModel))]
internal partial class MyJsonContext : JsonSerializerContext { }
```

```csharp
var json = JsonSerializer.Serialize(myData, MyJsonContext.Default.MyResponseModel);
```

📖 [System.Text.Json overview](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json-overview)

---

## ♻️ 4. Reduce las asignaciones y la presión sobre el GC

Asignaciones excesivas → garbage collections frecuentes → picos de latencia. Usa patrones de baja asignación siempre que sea posible.

### ✅ Consejos:

* Reutiliza buffers con `ArrayPool<T>`:

  ```csharp
  var buffer = ArrayPool<byte>.Shared.Rent(1024);
  // usa el buffer...
  ArrayPool<byte>.Shared.Return(buffer);
  ```

* Prefiere `readonly struct` cuando el objeto es inmutable y se pasa por referencia.

* Evita `.ToList()`, `.Select()` y operaciones LINQ innecesarias en hot paths.

* No devuelvas `IEnumerable<T>` si los datos ya están materializados.

📖 [Performance best practices for .NET](https://learn.microsoft.com/en-us/aspnet/core/performance/overview?view=aspnetcore-9.0)

---

## 🌊 5. Haz streaming de datos cuando sea posible

Al devolver grandes conjuntos de datos, evita cargar el resultado completo en memoria.

### ✅ Usa `IAsyncEnumerable<T>`:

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

Esto permite un streaming eficiente sobre HTTP/2, reduciendo la presión de memoria y mejorando el time-to-first-byte.

---

## ⚙️ 6. Usa la inyección de dependencias de forma eficiente

Registrar tus servicios correctamente evita instanciaciones innecesarias y desperdicio de memoria.

### ✅ Pautas:

* `Singleton`: para servicios sin estado y thread-safe.
* `Scoped`: para un ciclo de vida por request.
* Evita inyectar servicios pesados si solo se usan condicionalmente.
* Considera la carga diferida mediante `Lazy<T>` o métodos factory.

```csharp
services.AddSingleton<HttpClient>();
services.AddScoped<IMyService, MyService>();
```

📖 [Dependency injection in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/dependency-injection)

---

## 📈 7. Mide y monitoriza

**No optimices a ciegas. Siempre haz profiling primero.**

### ✅ Herramientas:

* [`BenchmarkDotNet`](https://benchmarkdotnet.org/) — para pruebas de rendimiento aisladas.
* [Visual Studio Profiler](https://learn.microsoft.com/en-us/visualstudio/profiling/) o [JetBrains dotTrace](https://www.jetbrains.com/profiler/)
* Métricas en tiempo de ejecución con [OpenTelemetry](https://opentelemetry.io/), [Application Insights](https://learn.microsoft.com/en-us/azure/azure-monitor/app/app-insights-overview) o [Prometheus](https://prometheus.io/).

---

## ✅ Checklist de rendimiento

* [ ] ¿Está habilitada la compresión de respuestas?
* [ ] ¿Estás usando `System.Text.Json` con la configuración adecuada?
* [ ] ¿Estás cacheando operaciones o resultados costosos?
* [ ] ¿Has medido y reducido las asignaciones de memoria?
* [ ] ¿Estás haciendo streaming de datos grandes en lugar de cargarlos de golpe?
* [ ] ¿Tu inyección de dependencias tiene el scope adecuado?
* [ ] ¿Estás monitorizando métricas de rendimiento reales en producción?

---

## 🔚 Conclusión

Las APIs eficientes no se reducen a código rápido — se trata de un diseño cuidado, decisiones de compromiso estratégicas y las herramientas adecuadas. Estas técnicas ayudan a reducir la latencia, la carga de CPU y el uso de memoria, preparando tus APIs para la escala del mundo real.

Optimiza con criterio. Haz profiling a menudo. Y ponlo en producción rápido.

---
