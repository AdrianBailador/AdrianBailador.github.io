---
title: "Health Checks en ASP.NET Core: más allá del endpoint /health básico"
summary: "La mayoría de los desarrolladores añaden un endpoint /health y lo dan por terminado. Así se construyen health checks que realmente te dicen qué está fallando — base de datos, APIs externas, espacio en disco y probes de Kubernetes, todo con código listo para producción."
date: "2026-04-12"
tags: ["aspnetcore", "dotnet", "csharp", "healthchecks", "kubernetes", "devops", "production"]
---

![Health Checks in ASP.NET Core: Beyond the Basic /health Endpoint – by Adrian Bailador Panero](health-checks.png)

Un servicio que devuelve `200 OK` en `/health` no significa que esté sano. Significa que el proceso está vivo y que el route handler se ha ejecutado. Tu base de datos podría ser inalcanzable, tu message broker estar offline, tu disco al 99% de capacidad — y `/health` seguiría devolviendo verde.

He visto exactamente esta situación causar una caída silenciosa. El load balancer estaba contento, Kubernetes no reiniciaba nada, y el dashboard de monitorización mostraba todos los servicios up. Mientras tanto, cada request que tocaba la base de datos estaba fallando. El health check estaba mintiendo.

Así es como se le hace decir la verdad.

## La configuración que todo el mundo tiene

```csharp
// Program.cs — the version that gives you false confidence
app.MapGet("/health", () => "Healthy");
```

O algo mejor, usando el middleware integrado:

```csharp
builder.Services.AddHealthChecks();
app.MapHealthChecks("/health");
```

Ambas devuelven `200 OK` mientras el proceso esté en marcha. Ninguna de las dos comprueba nada significativo.

## Qué te dan realmente los Health Checks de ASP.NET Core

El paquete `Microsoft.AspNetCore.Diagnostics.HealthChecks` (incluido en el metapaquete de ASP.NET Core) ofrece un pipeline extensible donde cada check implementa `IHealthCheck`:

```csharp
public interface IHealthCheck
{
    Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default);
}
```

Un `HealthCheckResult` es uno de tres estados:

- `HealthCheckResult.Healthy()` — todo va bien
- `HealthCheckResult.Degraded()` — funciona, pero no a capacidad completa
- `HealthCheckResult.Unhealthy()` — algo está roto

El estado global del endpoint es el peor estado de todos los checks registrados. Un único check `Unhealthy` hace que todo el endpoint devuelva `503 Service Unavailable`.

## Comprobando lo que realmente importa

### Conectividad con la base de datos

El check más crítico para la mayoría de las APIs. Instala el paquete NuGet de tu base de datos:

```bash
dotnet add package AspNetCore.HealthChecks.SqlServer
dotnet add package AspNetCore.HealthChecks.NpgSql       # PostgreSQL
dotnet add package AspNetCore.HealthChecks.MySql         # MySQL
```

```csharp
builder.Services.AddHealthChecks()
    .AddSqlServer(
        connectionString: builder.Configuration.GetConnectionString("DefaultConnection")!,
        healthQuery: "SELECT 1",
        name: "sql-server",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["database", "sql"])
    .AddNpgSql(
        connectionString: builder.Configuration.GetConnectionString("Postgres")!,
        name: "postgresql",
        tags: ["database", "postgres"]);
```

> **Una nota sobre `SELECT 1`:** es el estándar de la industria para este check — rápido, universalmente soportado e inofensivo. Algunos puristas argumentan que solo verifica la conexión, no si la base de datos está bloqueada o si el usuario de la aplicación tiene permisos de escritura. Tienen razón. Para la mayoría de los servicios, la conectividad es suficiente. Si necesitas más garantías, sustitúyelo por una query ligera contra una tabla conocida: `SELECT TOP 1 1 FROM Orders WITH (NOLOCK)`. Simplemente no te excedas — un health check que tarda 500ms bajo carga es peor que `SELECT 1`.

### Caché de Redis

```bash
dotnet add package AspNetCore.HealthChecks.Redis
```

```csharp
builder.Services.AddHealthChecks()
    .AddRedis(
        redisConnectionString: builder.Configuration.GetConnectionString("Redis")!,
        name: "redis",
        failureStatus: HealthStatus.Degraded, // degraded, not unhealthy — cache miss is survivable
        tags: ["cache"]);
```

Fíjate en que aquí uso `Degraded`. Si Redis cae, mi app sigue funcionando — irá más lenta, pero no fallará. Esta distinción importa para las probes de Kubernetes, como veremos más adelante.

### Dependencias HTTP externas

```bash
dotnet add package AspNetCore.HealthChecks.Uris
```

```csharp
builder.Services.AddHealthChecks()
    .AddUrlGroup(
        uri: new Uri("https://api.stripe.com/v1/"),
        name: "stripe-api",
        failureStatus: HealthStatus.Degraded,
        tags: ["external"]);
```

### Escribiendo un health check personalizado

Cuando no existe un paquete para tu dependencia, escribe el tuyo. Es sencillo:

```csharp
public class OrderServiceHealthCheck : IHealthCheck
{
    private readonly IOrderRepository _orderRepository;

    public OrderServiceHealthCheck(IOrderRepository orderRepository)
    {
        _orderRepository = orderRepository;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var canConnect = await _orderRepository.CanConnectAsync(cancellationToken);

            if (!canConnect)
            {
                return HealthCheckResult.Unhealthy("Order repository is unreachable.");
            }

            var pendingOrders = await _orderRepository.GetPendingCountAsync(cancellationToken);

            // Degraded if queue is building up — not broken, but worth knowing
            if (pendingOrders > 10_000)
            {
                return HealthCheckResult.Degraded(
                    $"Order queue is growing: {pendingOrders} pending orders.",
                    data: new Dictionary<string, object> { ["pending_orders"] = pendingOrders });
            }

            return HealthCheckResult.Healthy(
                data: new Dictionary<string, object> { ["pending_orders"] = pendingOrders });
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy(
                "Order service check threw an exception.",
                exception: ex);
        }
    }
}
```

Regístralo:

```csharp
builder.Services.AddHealthChecks()
    .AddCheck<OrderServiceHealthCheck>(
        name: "order-service",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["orders", "database"]);
```

### Espacio en disco

Un check que casi siempre falta — y que te muerde en el peor momento:

```csharp
public class DiskSpaceHealthCheck : IHealthCheck
{
    private readonly long _minimumFreeBytesThreshold;

    public DiskSpaceHealthCheck(long minimumFreeMegabytes = 500)
    {
        _minimumFreeBytesThreshold = minimumFreeMegabytes * 1024 * 1024;
    }

    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        var drive = DriveInfo.GetDrives()
            .FirstOrDefault(d => d.IsReady && d.Name == "/");

        if (drive is null)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy("Root drive not found."));
        }

        var freeBytes = drive.AvailableFreeSpace;
        var freeMb = freeBytes / (1024 * 1024);

        var data = new Dictionary<string, object>
        {
            ["free_mb"] = freeMb,
            ["total_mb"] = drive.TotalSize / (1024 * 1024)
        };

        if (freeBytes < _minimumFreeBytesThreshold)
        {
            return Task.FromResult(
                HealthCheckResult.Unhealthy($"Low disk space: {freeMb} MB free.", data: data));
        }

        if (freeBytes < _minimumFreeBytesThreshold * 2)
        {
            return Task.FromResult(
                HealthCheckResult.Degraded($"Disk space getting low: {freeMb} MB free.", data: data));
        }

        return Task.FromResult(HealthCheckResult.Healthy(data: data));
    }
}
```

## Etiquetando checks para las probes de Kubernetes

Aquí es donde los health checks pasan de útiles a imprescindibles. Kubernetes usa tres probes:

| Probe | Propósito | Consecuencia si falla |
|---|---|---|
| **Liveness** | ¿Está el proceso vivo? | Reiniciar el contenedor |
| **Readiness** | ¿Puede servir tráfico? | Eliminarlo del load balancer |
| **Startup** | ¿Ha terminado de arrancar? | No comprobar aún liveness/readiness |

No quieres que un Redis lento reinicie tu pod. Quieres que deje de recibir tráfico hasta que Redis se recupere. Las tags te permiten enrutar distintos checks a distintos endpoints:

```csharp
builder.Services.AddHealthChecks()
    .AddSqlServer(
        connectionString: connectionString,
        name: "sql-server",
        tags: ["ready"])                        // readiness only
    .AddRedis(
        redisConnectionString: redisConnection,
        name: "redis",
        failureStatus: HealthStatus.Degraded,
        tags: ["ready"])                        // readiness only
    .AddCheck<DiskSpaceHealthCheck>(
        name: "disk-space",
        tags: ["live", "ready"])                // both
    .AddCheck<OrderServiceHealthCheck>(
        name: "order-service",
        tags: ["ready"]);                       // readiness only
```

Mapea endpoints separados filtrados por tag:

```csharp
// Liveness — only checks the process is alive and has disk space
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("live"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,    // degraded still alive
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

// Readiness — checks everything needed to serve requests
app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,    // degraded can still serve
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});
```

Configuración de Kubernetes:

```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 8080
  initialDelaySeconds: 10
  periodSeconds: 15
  failureThreshold: 3

readinessProbe:
  httpGet:
    path: /health/ready
    port: 8080
  initialDelaySeconds: 5
  periodSeconds: 10
  failureThreshold: 3

startupProbe:
  httpGet:
    path: /health/live
    port: 8080
  initialDelaySeconds: 0
  periodSeconds: 5
  failureThreshold: 30   # 30 * 5s = 150 seconds to start up
```

## Respuestas JSON enriquecidas

Por defecto, el endpoint de salud devuelve texto plano (`Healthy`, `Degraded`, `Unhealthy`). Para dashboards de monitorización y depuración, quieres JSON:

```csharp
app.MapHealthChecks("/health", new HealthCheckOptions
{
    ResponseWriter = WriteHealthCheckResponse
});

static Task WriteHealthCheckResponse(HttpContext context, HealthReport report)
{
    context.Response.ContentType = "application/json";

    var response = new
    {
        status = report.Status.ToString(),
        duration = report.TotalDuration.TotalMilliseconds,
        checks = report.Entries.Select(e => new
        {
            name = e.Key,
            status = e.Value.Status.ToString(),
            description = e.Value.Description,
            duration = e.Value.Duration.TotalMilliseconds,
            data = e.Value.Data,
            exception = e.Value.Exception?.Message
        })
    };

    return context.Response.WriteAsync(
        JsonSerializer.Serialize(response, new JsonSerializerOptions
        {
            WriteIndented = true,
            PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower
        }));
}
```

Salida:

```json
{
  "status": "Degraded",
  "duration": 142.5,
  "checks": [
    {
      "name": "sql-server",
      "status": "Healthy",
      "duration": 12.3,
      "data": {}
    },
    {
      "name": "redis",
      "status": "Degraded",
      "description": "Redis connection timeout after 5000ms",
      "duration": 5001.2,
      "data": {}
    },
    {
      "name": "disk-space",
      "status": "Healthy",
      "duration": 0.8,
      "data": {
        "free_mb": 42301,
        "total_mb": 102400
      }
    }
  ]
}
```

## Añadiendo un timeout por check

Un health check que se cuelga es peor que uno que falla rápido. Añade un timeout para que una dependencia lenta no bloquee todo el endpoint de salud:

```csharp
public class ExternalPaymentApiHealthCheck : IHealthCheck
{
    private readonly HttpClient _httpClient;

    public ExternalPaymentApiHealthCheck(IHttpClientFactory factory)
    {
        _httpClient = factory.CreateClient("payment-api");
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        cts.CancelAfter(TimeSpan.FromSeconds(3)); // never wait more than 3 seconds

        try
        {
            var response = await _httpClient.GetAsync("/ping", cts.Token);

            return response.IsSuccessStatusCode
                ? HealthCheckResult.Healthy()
                : HealthCheckResult.Degraded($"Payment API returned {(int)response.StatusCode}");
        }
        catch (OperationCanceledException)
        {
            return HealthCheckResult.Degraded("Payment API timed out after 3 seconds.");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("Payment API unreachable.", ex);
        }
    }
}
```

## Errores habituales

### Error 1: exponer públicamente los detalles del health check

La respuesta JSON con nombres de bases de datos, pistas de información de conexión en mensajes de excepción y stack traces no debería ser pública. He visto stack traces de excepciones filtrar connection strings a través de un endpoint `/health/detail` público. Restríngelo.

La opción más simple es filtrar por host:

```csharp
// Public endpoint — minimal response
app.MapHealthChecks("/health", new HealthCheckOptions
{
    ResponseWriter = (ctx, report) =>
    {
        ctx.Response.ContentType = "text/plain";
        return ctx.Response.WriteAsync(report.Status.ToString());
    }
});

// Internal endpoint — full details, restricted by host
app.MapHealthChecks("/health/detail", new HealthCheckOptions
{
    ResponseWriter = WriteHealthCheckResponse
}).RequireHost("*.internal.mycompany.com");
```

Pero en entornos corporativos con un Service Mesh como Istio, filtrar por host puede ser poco fiable — el mesh reescribe cabeceras y el enrutado interno hace que `RequireHost` sea impredecible. En esos casos, un middleware simple de API key es más robusto:

```csharp
app.MapHealthChecks("/health/detail", new HealthCheckOptions
{
    ResponseWriter = WriteHealthCheckResponse
}).AddEndpointFilter(async (context, next) =>
{
    var config = context.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
    var expectedKey = config["HealthChecks:ApiKey"];
    var providedKey = context.HttpContext.Request.Headers["X-Health-Key"].FirstOrDefault();

    if (string.IsNullOrEmpty(expectedKey) || providedKey != expectedKey)
    {
        context.HttpContext.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Results.Unauthorized();
    }

    return await next(context);
});
```

Guarda la clave en tu gestor de secretos, no en `appsettings.json`. Tu herramienta de monitorización la envía como cabecera. No se necesitan suposiciones sobre la topología de red.

### Error 2: ejecutar checks costosos con demasiada frecuencia

Las probes de Kubernetes pueden ejecutarse cada 5-10 segundos. Un check que ejecuta una query completa a la base de datos en cada probe añade carga que no necesitas. Cachea el resultado:

```csharp
public class CachedDatabaseHealthCheck : IHealthCheck
{
    private readonly IDbConnectionFactory _factory;
    private HealthCheckResult _cachedResult = HealthCheckResult.Healthy();
    private DateTime _lastCheck = DateTime.MinValue;
    private static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(30);

    public CachedDatabaseHealthCheck(IDbConnectionFactory factory)
    {
        _factory = factory;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (DateTime.UtcNow - _lastCheck < CacheDuration)
            return _cachedResult;

        try
        {
            await using var conn = await _factory.CreateConnectionAsync(cancellationToken);
            await conn.ExecuteAsync("SELECT 1");
            _cachedResult = HealthCheckResult.Healthy();
        }
        catch (Exception ex)
        {
            _cachedResult = HealthCheckResult.Unhealthy("Database check failed.", ex);
        }

        _lastCheck = DateTime.UtcNow;
        return _cachedResult;
    }
}
```

### Error 3: usar el mismo endpoint para liveness y readiness

Si tu base de datos está caída y la readiness devuelve `503`, Kubernetes también reiniciará tu pod si ese mismo endpoint se usa para la liveness. Terminas en un bucle de reinicios por un problema que no tiene nada que ver con la salud de tu proceso. Sepáralos siempre.

### Error 4: no comprobar las cosas que realmente fallan

Un health check que solo verifica que el proceso está en marcha no añade observabilidad. Comprueba las cosas que realmente han causado incidentes: la base de datos, el message broker, las APIs externas de las que depende tu servicio, el sistema de archivos si escribes logs o subidas.

## Buenas prácticas

**Nombra tus checks con claridad.** `sql-server`, `redis-cache`, `stripe-api` — los nombres que aparecen en logs y dashboards deberían ser reconocibles de inmediato.

**Usa `Degraded` con generosidad.** No todo problema es `Unhealthy`. Una caché lenta, una profundidad de cola alta, un servicio externo no crítico caído — todo esto merece `Degraded`, no un reinicio de pod.

**Incluye siempre datos en tus resultados.** La profundidad de la cola, el espacio libre en disco, los tiempos de respuesta — el diccionario de datos en `HealthCheckResult` es tu superficie de depuración cuando algo va mal a las 2 de la madrugada.

**Testea tus health checks en staging.** Tira deliberadamente tu base de datos y verifica que la readiness probe devuelve `503` y que los pods dejan de recibir tráfico. No descubras que tu health check no funciona durante un incidente real.

**Registra los health checks como singleton o transient con cuidado.** Si tu check mantiene estado (como el resultado cacheado anterior), regístralo como singleton. Si toma una dependencia scoped como `DbContext`, regístralo como transient y resuelve las dependencias por cada ejecución del check.

## Bonus: HealthCheck UI en dos líneas

Si quieres impresionar a un cliente o a un manager con el mínimo esfuerzo, instala el paquete de la UI:

```bash
dotnet add package AspNetCore.HealthChecks.UI
dotnet add package AspNetCore.HealthChecks.UI.InMemory.Storage
```

Configúralo:

```csharp
builder.Services.AddHealthChecksUI(options =>
{
    options.SetEvaluationTimeInSeconds(30); // poll every 30 seconds
    options.AddHealthCheckEndpoint("API", "/health/detail");
}).AddInMemoryStorage();

// After app.MapHealthChecks(...)
app.MapHealthChecksUI(options => options.UIPath = "/health-ui");
```

Navega a `/health-ui` y obtienes un dashboard en vivo que muestra el estado de cada check, la tendencia histórica y los tiempos de respuesta — todo generado a partir del JSON que tu endpoint ya devuelve.

No es algo que expondrías públicamente, pero para dashboards internos, entornos de staging o una demo para stakeholders es genuinamente útil. Una advertencia: `AddInMemoryStorage` reinicia el historial al reiniciar. Para un historial persistente usa `AspNetCore.HealthChecks.UI.SqlServer.Storage` o el equivalente para PostgreSQL.

## Conclusión

Un endpoint de salud que siempre devuelve `200 OK` no es un health check — es un latido. La diferencia importa a las 2 de la madrugada cuando el pool de conexiones de tu base de datos está agotado, tu cluster de Redis está en split-brain, o tu disco está al 98% y nadie se dio cuenta.

¿La caída silenciosa que describía al principio? Nos costó dos horas de depuración porque cada señal decía "healthy". Una vez que tuvimos health checks reales en su sitio, el siguiente incidente tardó diez minutos en diagnosticarse — el check de Redis estaba `Degraded`, la readiness probe ya había sacado a ese pod de la rotación, y los logs tenían el timeout de conexión exacto.

La configuración lleva una hora. El retorno es cada incidente después de esa hora.

- Un endpoint de liveness — ¿merece la pena mantener vivo el proceso?
- Un endpoint de readiness — ¿está listo para servir tráfico ahora mismo?
- Checks personalizados para cada dependencia que haya causado un incidente antes
- JSON enriquecido para que sepas *por qué*, no solo *que*
- Y si quieres puntos extra con tu equipo, la UI te lleva cinco minutos

---

*¿Preguntas? ¿Encontraste algún problema con los ejemplos? Abre un issue en [GitHub](https://github.com/AdrianBailador/aspnetcore-health-checks-demo).*
