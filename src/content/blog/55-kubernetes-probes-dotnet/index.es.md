---
title: "Kubernetes Probes + .NET: Liveness, Readiness y Startup en producción"
summary: "Un único endpoint /health no es suficiente para Kubernetes. Aprende a configurar correctamente las probes de Liveness, Readiness y Startup en .NET — con Health Checks etiquetados, YAML de producción, errores habituales y el razonamiento detrás de cada parámetro."
date: "2026-04-22"
tags: ["dotnet", "kubernetes", "aspnetcore", "healthchecks", "devops", "production", "csharp"]
---

![Kubernetes Probes + .NET: Liveness, Readiness and Startup in Production – by Adrian Bailador Panero](kubernetes-probes.png)

Una vez vi un servicio .NET reiniciarse en bucle durante veinte minutos mientras todas las demás señales decían que estaba bien. La readiness probe pasaba. La liveness probe pasaba. El pod se mataba de todas formas.

El problema era que ambas probes apuntaban al mismo endpoint `/health` — uno que comprobaba la base de datos. La base de datos iba lenta durante una migración. El pod fallaba la liveness, se mataba, se reiniciaba, intentaba conectar de nuevo a la base de datos, volvía a fallar la liveness. Un proceso perfectamente sano estaba siendo asesinado por su propio health check.

Esto es lo que me habría gustado que alguien me explicara antes de desplegar aquello.

## Por qué un único endpoint `/health` no es suficiente

El instinto es comprensible. Añades un endpoint `/health`, lo mapeas a las probes de Kubernetes y te sientes responsable. Pero un único endpoint no puede responder a tres preguntas fundamentalmente distintas:

- **¿Está este proceso vivo y merece la pena mantenerlo?** (Liveness)
- **¿Está este proceso listo para servir tráfico de usuario ahora mismo?** (Readiness)
- **¿Ha terminado este proceso su secuencia de arranque?** (Startup)

Usar el mismo endpoint para las tres es como tener un único semáforo que controla a la vez el paso de peatones y la entrada a la autopista. Las señales significan cosas distintas y las consecuencias de equivocarse son distintas.

Las consecuencias de mezclar probes:

| Qué falla | Qué hace Kubernetes | Qué pasa en realidad |
|---|---|---|
| La base de datos va lenta | Falla la liveness | El pod se reinicia — empeorando el problema |
| Redis es inalcanzable | Falla la liveness | El pod se reinicia — Redis sigue inalcanzable |
| La app está arrancando | La liveness se dispara demasiado pronto | El pod se mata antes de estar listo |
| El pod está desbordado | Falla la readiness | El pod deja de recibir tráfico — comportamiento correcto |

El modelo mental correcto: la liveness trata sobre el proceso, la readiness trata sobre las dependencias.

## Las tres probes, explicadas

### Liveness Probe

**Pregunta que responde:** ¿Está este contenedor lo suficientemente vivo como para seguir ejecutándose?

**Acción al fallar:** Kubernetes reinicia el contenedor.

**Qué comprobar:** Solo cosas que indiquen que el propio proceso está roto — un deadlock, un panic irrecuperable, un estado interno corrupto. No dependencias externas. Si tu base de datos está caída, eso no es motivo para reiniciar tu proceso. Reiniciar no arreglará la base de datos.

Un check de liveness que falla debería responder sí a: "¿Reiniciar este proceso solucionaría el problema?"

### Readiness Probe

**Pregunta que responde:** ¿Debería este contenedor recibir tráfico ahora mismo?

**Acción al fallar:** Kubernetes elimina el pod de los endpoints del Service. No se le enruta tráfico. El pod sigue ejecutándose.

**Qué comprobar:** Todo lo que el pod necesita para servir una request con éxito — conectividad con la base de datos, servicios dependientes, disponibilidad de la caché. Cuando la readiness falla, el tráfico deja de fluir hacia ese pod hasta que se recupera.

### Startup Probe

**Pregunta que responde:** ¿Ha terminado este contenedor de arrancar?

**Acción al fallar:** Kubernetes mata el contenedor (igual que la liveness).

**Qué reemplaza:** `initialDelaySeconds` en las probes de liveness/readiness.

La startup probe se ejecuta hasta que tiene éxito, y entonces cede el control a la liveness y la readiness. Mientras la startup probe está en marcha, la liveness y la readiness quedan suspendidas. Esto significa que tu contenedor de arranque lento no será matado antes de estar listo, sin tener que configurar valores de `initialDelaySeconds` peligrosamente largos en todas las demás probes.

Un servicio .NET que ejecuta migraciones de EF Core, calienta cachés y establece pools de conexión al arrancar puede necesitar entre 30 y 90 segundos. La startup probe gestiona esto limpiamente.

## Configurando Health Checks en .NET

La base es el etiquetado. Cada health check recibe una o más tags, y cada probe de Kubernetes se mapea a un endpoint que solo ejecuta los checks con tags coincidentes.

### Instalando los paquetes

```bash
dotnet add package AspNetCore.HealthChecks.SqlServer
dotnet add package AspNetCore.HealthChecks.NpgSql
dotnet add package AspNetCore.HealthChecks.Redis
dotnet add package AspNetCore.HealthChecks.Uris
```

### Registrando checks con tags

```csharp
builder.Services.AddHealthChecks()
    // Liveness: only checks the process itself
    .AddCheck<SelfHealthCheck>(
        name: "self",
        tags: ["live"])

    // Readiness + Liveness: disk space affects both
    .AddCheck<DiskSpaceHealthCheck>(
        name: "disk-space",
        tags: ["live", "ready"])

    // Readiness only: external dependencies
    .AddSqlServer(
        connectionString: builder.Configuration.GetConnectionString("DefaultConnection")!,
        name: "sql-server",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["ready"])

    .AddNpgSql(
        connectionString: builder.Configuration.GetConnectionString("Postgres")!,
        name: "postgresql",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["ready"])

    .AddRedis(
        redisConnectionString: builder.Configuration.GetConnectionString("Redis")!,
        name: "redis",
        failureStatus: HealthStatus.Degraded, // cache miss is survivable
        tags: ["ready"])

    .AddUrlGroup(
        uri: new Uri("https://api.stripe.com/v1/"),
        name: "stripe-api",
        failureStatus: HealthStatus.Degraded,
        tags: ["ready"])

    // Startup: checks that migrations have run and caches are warm
    .AddCheck<StartupHealthCheck>(
        name: "startup-complete",
        tags: ["startup"]);
```

### El SelfHealthCheck

El check de liveness para el propio proceso. Casi siempre debería devolver healthy — si no lo hace, el contenedor se reiniciará.

```csharp
public class SelfHealthCheck : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        // Check for conditions that indicate the process is fundamentally broken.
        // Most of the time, this is just: I'm running, therefore I'm alive.
        var allocatedMemoryMb = GC.GetTotalMemory(forceFullCollection: false) / 1_048_576;

        if (allocatedMemoryMb > 2048)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy(
                $"Memory usage critical: {allocatedMemoryMb} MB allocated. Possible memory leak.",
                data: new Dictionary<string, object> { ["allocated_mb"] = allocatedMemoryMb }));
        }

        return Task.FromResult(HealthCheckResult.Healthy(
            data: new Dictionary<string, object> { ["allocated_mb"] = allocatedMemoryMb }));
    }
}
```

### El StartupHealthCheck

Rastrea si la aplicación ha completado su secuencia de inicialización. Fijas un flag cuando el arranque termina; la probe comprueba ese flag.

```csharp
public class StartupHealthCheck : IHealthCheck
{
    private static bool _startupComplete = false;

    // Call this from your startup logic when everything is ready
    public static void MarkStartupComplete() => _startupComplete = true;

    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (!_startupComplete)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy(
                "Application has not completed startup sequence yet."));
        }

        return Task.FromResult(HealthCheckResult.Healthy("Startup complete."));
    }
}
```

Márcalo como completado en `Program.cs` después de las migraciones, el calentamiento de caché, o lo que sea que implique tu secuencia de arranque:

```csharp
var app = builder.Build();

// Run migrations
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}

// Warm up caches, establish connection pools, etc.
await WarmUpCachesAsync(app.Services);

// Signal that startup is complete
StartupHealthCheck.MarkStartupComplete();

app.Run();
```

### Mapeando los tres endpoints

```csharp
// Liveness — is the process alive?
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("live"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,  // degraded = still alive
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

// Readiness — can it serve traffic?
app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,  // degraded can still serve
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

// Startup — has initialisation finished?
app.MapHealthChecks("/health/startup", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("startup"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable, // not ready yet
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});
```

## YAML de Kubernetes

Aquí tienes un Deployment completo con las tres probes configuradas para una API .NET típica.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-dotnet-api
  namespace: production
spec:
  replicas: 3
  selector:
    matchLabels:
      app: my-dotnet-api
  template:
    metadata:
      labels:
        app: my-dotnet-api
    spec:
      containers:
        - name: api
          image: myregistry/my-dotnet-api:latest
          ports:
            - containerPort: 8080

          # Startup probe: runs until the app finishes initialising.
          # Liveness and readiness are suspended while this is running.
          # 30 attempts × 5s interval = up to 150 seconds to start.
          startupProbe:
            httpGet:
              path: /health/startup
              port: 8080
            initialDelaySeconds: 0   # start checking immediately
            periodSeconds: 5         # check every 5 seconds
            failureThreshold: 30     # allow up to 150 seconds to start
            successThreshold: 1
            timeoutSeconds: 3

          # Liveness probe: runs after startup succeeds.
          # Failure → container restart.
          # Only check what a restart would actually fix.
          livenessProbe:
            httpGet:
              path: /health/live
              port: 8080
            initialDelaySeconds: 0   # startup probe already handled the delay
            periodSeconds: 15        # don't hammer it — 15s is usually enough
            failureThreshold: 3      # 3 consecutive failures → restart
            successThreshold: 1
            timeoutSeconds: 5

          # Readiness probe: runs after startup succeeds.
          # Failure → pod removed from Service, no traffic routed.
          # Check all dependencies needed to serve a request.
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 8080
            initialDelaySeconds: 0
            periodSeconds: 10        # check more frequently than liveness
            failureThreshold: 3      # 3 failures → stop sending traffic
            successThreshold: 2      # 2 successes to re-add to rotation
            timeoutSeconds: 5

          resources:
            requests:
              memory: "256Mi"
              cpu: "250m"
            limits:
              memory: "512Mi"
              cpu: "500m"

          env:
            - name: ASPNETCORE_URLS
              value: "http://+:8080"
            - name: ConnectionStrings__DefaultConnection
              valueFrom:
                secretKeyRef:
                  name: my-dotnet-api-secrets
                  key: db-connection-string
```

### Entendiendo los números

**`periodSeconds`** — con qué frecuencia comprueba Kubernetes. Demasiado bajo y añades carga innecesaria; demasiado alto y reaccionas lento a los fallos.

- Liveness: 15–30 segundos. Un proceso atascado no necesita detección en menos de un segundo.
- Readiness: 5–10 segundos. Quieres que el tráfico se reenrute rápido cuando un pod se recupera.
- Startup: 5 segundos. Quieres saber en cuanto la app esté lista.

**`failureThreshold`** — cuántos fallos consecutivos antes de actuar.

- Fíjalo en 3 como mínimo. Un hiccup de red transitorio o una query lenta momentánea no debería matar tu pod. `failureThreshold: 1` casi siempre está mal en producción.
- Para startup: fíjalo a `maxStartupSeconds / periodSeconds`. Si tu app puede tardar 90 segundos en arrancar: `90 / 5 = 18` fallos.

**`successThreshold`** — cuántos éxitos consecutivos para considerar que la probe pasa.

- Para readiness: fijarlo en 2 evita que un pod todavía recuperándose vuelva a la rotación tras un único éxito casual. El valor por defecto es 1.
- Para liveness: debe ser 1 (Kubernetes lo impone).

**`timeoutSeconds`** — cuánto espera Kubernetes a que la probe responda.

- Tu health check debe completarse dentro de este tiempo o se cuenta como fallo. Asegúrate de que tus checks tienen timeouts más cortos que este valor.

## Errores habituales

### Error 1: comprobar dependencias externas en la liveness probe

```yaml
# ❌ This will cause restart loops
livenessProbe:
  httpGet:
    path: /health  # checks database
    port: 8080
```

Si la base de datos está caída o va lenta, la liveness probe falla, el pod se reinicia, se reconecta a la misma base de datos, vuelve a fallar. Has creado un bucle de reinicios que empeora el incidente.

```yaml
# ✅ Liveness only checks the process
livenessProbe:
  httpGet:
    path: /health/live  # only checks self and disk
    port: 8080
```

### Error 2: usar `initialDelaySeconds` en lugar de una startup probe

```yaml
# ❌ Guessing how long startup takes
livenessProbe:
  initialDelaySeconds: 60  # hope it's enough
```

Esto crea dos problemas. Si el arranque tarda 61 segundos, el pod se mata. Si el arranque suele tardar 10 segundos pero fijas 60, cada pod está innecesariamente indisponible durante 60 segundos — esto importa durante los rolling updates.

```yaml
# ✅ Let the startup probe determine when the app is ready
startupProbe:
  httpGet:
    path: /health/startup
    port: 8080
  periodSeconds: 5
  failureThreshold: 30  # up to 150 seconds, no guessing
```

### Error 3: fijar `failureThreshold: 1`

```yaml
# ❌ Any single timeout kills the pod
livenessProbe:
  failureThreshold: 1
```

Una única respuesta lenta, una pausa momentánea de GC, un breve hiccup de red — todo esto se convierte en reinicios de pod. En un sistema de alto tráfico, esto crea cascadas: un pod se reinicia, más tráfico llega a los pods restantes, se ralentizan, se reinician, y así sucesivamente.

```yaml
# ✅ Require consecutive failures before action
livenessProbe:
  failureThreshold: 3  # three consecutive failures required
```

### Error 4: el timeout de la probe es más largo que el timeout del check

```yaml
livenessProbe:
  timeoutSeconds: 10
```

```csharp
// ❌ The health check has no timeout — it can block for 30+ seconds
public async Task<HealthCheckResult> CheckHealthAsync(
    HealthCheckContext context,
    CancellationToken cancellationToken = default)
{
    var response = await _httpClient.GetAsync("/ping"); // no timeout
    // ...
}
```

Si el check tarda 15 segundos, Kubernetes lo considera un fallo por timeout a los 10 segundos — pero el check sigue ejecutándose en segundo plano, consumiendo recursos y manteniendo conexiones abiertas.

```csharp
// ✅ Always add an explicit timeout inside your health check
public async Task<HealthCheckResult> CheckHealthAsync(
    HealthCheckContext context,
    CancellationToken cancellationToken = default)
{
    using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    cts.CancelAfter(TimeSpan.FromSeconds(3)); // well under the probe's timeoutSeconds

    try
    {
        var response = await _httpClient.GetAsync("/ping", cts.Token);
        return response.IsSuccessStatusCode
            ? HealthCheckResult.Healthy()
            : HealthCheckResult.Degraded($"Returned {(int)response.StatusCode}");
    }
    catch (OperationCanceledException)
    {
        return HealthCheckResult.Degraded("Timed out after 3 seconds.");
    }
}
```

### Error 5: no fijar `successThreshold` en la readiness

Cuando un pod se recupera de un fallo de readiness, Kubernetes lo vuelve a añadir al Service tras la primera probe exitosa. Ese pod podría estar en medio de un calentamiento de cachés o drenando un backlog. Fijar `successThreshold: 2` te da una comprobación extra antes de que vuelva el tráfico.

```yaml
readinessProbe:
  successThreshold: 2  # two consecutive successes before re-adding to rotation
```

### Error 6: exponer los detalles del health check a internet

El endpoint `/health/ready` puede devolver nombres de bases de datos, fragmentos de connection strings en mensajes de excepción, y direcciones IP internas. No lo expongas públicamente.

```csharp
// Route it through an internal ingress only
app.MapHealthChecks("/health/live").RequireHost("*.internal");
app.MapHealthChecks("/health/ready").RequireHost("*.internal");
app.MapHealthChecks("/health/startup").RequireHost("*.internal");
```

O, si tu service mesh hace que `RequireHost` no sea fiable, usa network policies a nivel de Kubernetes para restringir el acceso a los endpoints de health desde fuera del cluster.

## Buenas prácticas

**Una responsabilidad por probe.** Liveness = salud del proceso. Readiness = elegibilidad de tráfico. Startup = inicialización completa. Nunca mezcles estas preocupaciones en un único endpoint.

**Haz las comprobaciones de liveness triviales.** La liveness probe debería fallar solo cuando un reinicio realmente ayudaría. Eso es un conjunto pequeño: deadlocks, panics irrecuperables, memory leaks, estado interno corrupto. Si no estás seguro de si una condición debería disparar un reinicio, probablemente no debería.

**Haz las comprobaciones de readiness exhaustivas.** La readiness probe debería reflejar si el pod realmente puede servir una request de principio a fin. Si una request necesita la base de datos y la base de datos está caída, la readiness debería fallar. Ese es el comportamiento correcto — dejar de enviar tráfico a ese pod.

**Fija siempre `Degraded` para dependencias no críticas.** Redis caído → `Degraded`, no `Unhealthy`. Si la readiness mapea `Degraded` a `200 OK` (que es lo que debería hacer para la mayoría de los servicios), el pod permanece en la rotación y sirve requests sin caché. La alternativa — sacar al pod de la rotación porque Redis está caído — suele ser peor.

**Cachea los checks costosos.** Las probes se ejecutan cada 5–15 segundos. Un health check que ejecuta una query a la base de datos en cada llamada añade una carga medible. Cachea los resultados durante 15–30 segundos:

```csharp
public class CachedDatabaseHealthCheck : IHealthCheck
{
    private readonly IDbConnectionFactory _factory;
    private HealthCheckResult _cached = HealthCheckResult.Healthy();
    private DateTimeOffset _lastRun = DateTimeOffset.MinValue;
    private static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(20);

    public CachedDatabaseHealthCheck(IDbConnectionFactory factory)
    {
        _factory = factory;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (DateTimeOffset.UtcNow - _lastRun < CacheDuration)
            return _cached;

        try
        {
            await using var conn = await _factory.CreateConnectionAsync(cancellationToken);
            await conn.ExecuteAsync("SELECT 1");
            _cached = HealthCheckResult.Healthy();
        }
        catch (Exception ex)
        {
            _cached = HealthCheckResult.Unhealthy("Database unreachable.", ex);
        }

        _lastRun = DateTimeOffset.UtcNow;
        return _cached;
    }
}
```

**Registra los fallos de las probes.** Kubernetes registra los fallos de las probes en los eventos del pod, pero no siempre salen a la superficie bien. Añade logging estructurado dentro de tus health checks para tener contexto cuando algo vaya mal:

```csharp
public async Task<HealthCheckResult> CheckHealthAsync(
    HealthCheckContext context,
    CancellationToken cancellationToken = default)
{
    try
    {
        await _connection.ExecuteAsync("SELECT 1");
        return HealthCheckResult.Healthy();
    }
    catch (Exception ex)
    {
        _logger.LogError(ex, "Database health check failed for {CheckName}", context.Registration.Name);
        return HealthCheckResult.Unhealthy("Database check failed.", ex);
    }
}
```

**Testea tus probes en staging.** Mata tu base de datos, tira Redis, llena el disco. Verifica que:
- La readiness falla y los pods dejan de recibir tráfico
- La liveness no falla (y por tanto los pods no se reinician)
- El servicio se degrada con elegancia en lugar de caer
- El tráfico se reenruta automáticamente a los pods sanos

No descubras que tu configuración de probes está mal durante un incidente real.

## Juntándolo todo

Aquí está el `Program.cs` completo con todo conectado:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHealthChecks()
    .AddCheck<SelfHealthCheck>(
        name: "self",
        tags: ["live"])
    .AddCheck<DiskSpaceHealthCheck>(
        name: "disk-space",
        tags: ["live", "ready"])
    .AddSqlServer(
        connectionString: builder.Configuration.GetConnectionString("DefaultConnection")!,
        name: "sql-server",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["ready"])
    .AddRedis(
        redisConnectionString: builder.Configuration.GetConnectionString("Redis")!,
        name: "redis",
        failureStatus: HealthStatus.Degraded,
        tags: ["ready"])
    .AddCheck<StartupHealthCheck>(
        name: "startup-complete",
        tags: ["startup"]);

var app = builder.Build();

// Run startup sequence
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}

StartupHealthCheck.MarkStartupComplete();

// Map probe endpoints
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("live"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

app.MapHealthChecks("/health/startup", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("startup"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status503ServiceUnavailable,
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

app.Run();
```

## Conclusión

El bucle de reinicios que describía al principio fue causado por una única decisión equivocada: usar un único endpoint para tres preguntas distintas. La solución fueron veinte líneas de código y diez minutos de trabajo.

El modelo mental que hay que llevarse:

- **Liveness** pregunta: "¿Está este proceso roto sin remedio?" Reinicia solo si la respuesta es sí.
- **Readiness** pregunta: "¿Está este proceso listo para manejar una request ahora mismo?" Sácalo de la rotación si la respuesta es no.
- **Startup** pregunta: "¿Ha terminado este proceso de inicializarse?" No envíes probes de liveness o readiness hasta que la respuesta sea sí.

Tres preguntas. Tres endpoints. Tres probes. Cada una haciendo exactamente un trabajo, con consecuencias acordes a la respuesta.

Una vez tengas esto en marcha, Kubernetes se convierte en una auténtica red de seguridad — no en algo que empeora los incidentes reiniciando pods sanos en mitad de una caída de la base de datos.

---

*¿Tienes preguntas o has encontrado algún problema con los ejemplos? Abre un issue en [GitHub](https://github.com/AdrianBailador/kubernetes-probes-dotnet).*
