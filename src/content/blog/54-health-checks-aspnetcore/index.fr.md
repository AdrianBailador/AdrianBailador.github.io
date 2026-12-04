---
title: "Health Checks en ASP.NET Core : au-delà de l'endpoint /health basique"
summary: "La plupart des développeurs ajoutent un endpoint /health et considèrent l'affaire classée. Voici comment construire des health checks qui disent réellement ce qui ne va pas — base de données, API externes, espace disque et probes Kubernetes, avec du code prêt pour la production."
date: "2026-04-12"
tags: ["aspnetcore", "dotnet", "csharp", "healthchecks", "kubernetes", "devops", "production"]
---

![Health Checks in ASP.NET Core: Beyond the Basic /health Endpoint – by Adrian Bailador Panero](health-checks.png)

Un service qui renvoie `200 OK` sur `/health` ne signifie pas qu'il est en bonne santé. Cela signifie que le processus est vivant et que le route handler s'est exécuté. Votre base de données pourrait être inaccessible, votre message broker hors ligne, votre disque à 99 % de capacité — et `/health` continuerait de renvoyer du vert.

J'ai vu cette situation exacte provoquer une panne silencieuse. Le load balancer était content, Kubernetes ne redémarrait rien, et le tableau de bord de monitoring affichait tous les services up. Pendant ce temps, chaque requête touchant la base de données échouait. Le health check mentait.

Voici comment lui faire dire la vérité.

## La configuration que tout le monde a

```csharp
// Program.cs — the version that gives you false confidence
app.MapGet("/health", () => "Healthy");
```

Ou légèrement mieux, en utilisant le middleware intégré :

```csharp
builder.Services.AddHealthChecks();
app.MapHealthChecks("/health");
```

Les deux renvoient `200 OK` tant que le processus tourne. Aucune des deux ne vérifie quoi que ce soit de significatif.

## Ce que les Health Checks d'ASP.NET Core offrent vraiment

Le package `Microsoft.AspNetCore.Diagnostics.HealthChecks` (inclus dans le métapackage ASP.NET Core) fournit un pipeline extensible où chaque check implémente `IHealthCheck` :

```csharp
public interface IHealthCheck
{
    Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default);
}
```

Un `HealthCheckResult` est l'un de ces trois états :

- `HealthCheckResult.Healthy()` — tout va bien
- `HealthCheckResult.Degraded()` — fonctionne, mais pas à pleine capacité
- `HealthCheckResult.Unhealthy()` — quelque chose est cassé

Le statut global de l'endpoint est le pire statut parmi tous les checks enregistrés. Un seul check `Unhealthy` fait renvoyer `503 Service Unavailable` à l'ensemble de l'endpoint.

## Vérifier ce qui compte vraiment

### Connectivité à la base de données

Le check le plus critique pour la plupart des API. Installez le package NuGet correspondant à votre base de données :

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

> **Une remarque sur `SELECT 1`** : c'est le standard de l'industrie pour ce check — rapide, universellement supporté, et sans danger. Certains puristes objectent qu'il ne vérifie que la connexion, pas si la base de données est verrouillée ou si l'utilisateur applicatif a les droits d'écriture. Ils ont raison. Pour la plupart des services, la connectivité suffit. Si vous avez besoin de garanties plus poussées, remplacez-le par une requête légère sur une table connue : `SELECT TOP 1 1 FROM Orders WITH (NOLOCK)`. Ne poussez simplement pas trop loin — un health check qui prend 500ms sous charge est pire que `SELECT 1`.

### Cache Redis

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

Remarquez que j'utilise `Degraded` ici. Si Redis tombe, mon app fonctionne toujours — elle sera plus lente, mais ne plantera pas. Cette distinction compte pour les probes Kubernetes, comme nous le verrons plus loin.

### Dépendances HTTP externes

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

### Écrire un health check personnalisé

Quand aucun package n'existe pour votre dépendance, écrivez le vôtre. C'est simple :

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

Enregistrez-le :

```csharp
builder.Services.AddHealthChecks()
    .AddCheck<OrderServiceHealthCheck>(
        name: "order-service",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["orders", "database"]);
```

### Espace disque

Un check presque toujours absent — et qui vous mord au pire moment :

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

## Tagger les checks pour les probes Kubernetes

C'est ici que les health checks passent d'utiles à essentiels. Kubernetes utilise trois probes :

| Probe | Objectif | Conséquence en cas d'échec |
|---|---|---|
| **Liveness** | Le processus est-il vivant ? | Redémarrer le conteneur |
| **Readiness** | Peut-il servir du trafic ? | Le retirer du load balancer |
| **Startup** | A-t-il fini de démarrer ? | Ne pas encore vérifier liveness/readiness |

Vous ne voulez pas qu'un Redis lent redémarre votre pod. Vous voulez qu'il arrête de recevoir du trafic jusqu'à ce que Redis récupère. Les tags vous permettent de router différents checks vers différents endpoints :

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

Mappez des endpoints séparés filtrés par tag :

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

Configuration Kubernetes :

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

## Réponses JSON enrichies

Par défaut, l'endpoint de santé renvoie du texte brut (`Healthy`, `Degraded`, `Unhealthy`). Pour les tableaux de bord de monitoring et le débogage, vous voulez du JSON :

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

Sortie :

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

## Ajouter un timeout par check

Un health check qui se bloque est pire qu'un health check qui échoue rapidement. Ajoutez un timeout pour qu'une dépendance lente ne bloque pas l'ensemble de l'endpoint de santé :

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

## Erreurs courantes

### Erreur 1 : exposer publiquement les détails du health check

La réponse JSON avec les noms de bases de données, des fragments d'informations de connexion dans les messages d'exception et des stack traces ne devrait pas être publique. J'ai vu des stack traces d'exceptions faire fuiter des chaînes de connexion via un endpoint `/health/detail` public. Restreignez-le.

L'option la plus simple est de filtrer par hôte :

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

Mais dans les environnements d'entreprise avec un Service Mesh comme Istio, filtrer par hôte peut être peu fiable — le mesh réécrit les en-têtes et le routage interne rend `RequireHost` imprévisible. Dans ces cas, un middleware de clé API simple est plus robuste :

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

Stockez la clé dans votre gestionnaire de secrets, pas dans `appsettings.json`. Votre outil de monitoring l'envoie en en-tête. Aucune hypothèse sur la topologie réseau n'est nécessaire.

### Erreur 2 : exécuter des checks coûteux trop fréquemment

Les probes Kubernetes peuvent s'exécuter toutes les 5 à 10 secondes. Un check qui exécute une requête complète en base à chaque probe ajoute une charge dont vous n'avez pas besoin. Mettez le résultat en cache :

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

### Erreur 3 : utiliser le même endpoint pour liveness et readiness

Si votre base de données est en panne et que la readiness renvoie `503`, Kubernetes redémarrera aussi votre pod si ce même endpoint est utilisé pour la liveness. Vous vous retrouvez dans une boucle de redémarrage pour un problème qui n'a rien à voir avec la santé de votre processus. Séparez-les toujours.

### Erreur 4 : ne pas vérifier ce qui échoue réellement

Un health check qui ne fait que vérifier que le processus tourne n'ajoute aucune observabilité. Vérifiez les choses qui ont réellement causé des incidents : la base de données, le message broker, les API externes dont dépend votre service, le système de fichiers si vous écrivez des logs ou des uploads.

## Bonnes pratiques

**Nommez vos checks clairement.** `sql-server`, `redis-cache`, `stripe-api` — les noms qui apparaissent dans les logs et les tableaux de bord devraient être immédiatement reconnaissables.

**Utilisez `Degraded` généreusement.** Tout problème n'est pas `Unhealthy`. Un cache lent, une profondeur de file élevée, un service externe non critique en panne — tout cela mérite `Degraded`, pas un redémarrage de pod.

**Incluez toujours des données dans vos résultats.** La profondeur de la file, l'espace disque libre, les temps de réponse — le dictionnaire de données dans `HealthCheckResult` est votre surface de débogage quand quelque chose tourne mal à 2 heures du matin.

**Testez vos health checks en staging.** Coupez délibérément votre base de données et vérifiez que la readiness probe renvoie `503` et que les pods arrêtent de recevoir du trafic. Ne découvrez pas que votre health check ne fonctionne pas pendant un véritable incident.

**Enregistrez les health checks en singleton ou transient avec soin.** Si votre check conserve un état (comme le résultat mis en cache ci-dessus), enregistrez-le en singleton. S'il prend une dépendance scoped comme `DbContext`, enregistrez-le en transient et résolvez les dépendances à chaque exécution du check.

## Bonus : HealthCheck UI en deux lignes

Si vous voulez impressionner un client ou un manager avec un effort minimal, installez le package UI :

```bash
dotnet add package AspNetCore.HealthChecks.UI
dotnet add package AspNetCore.HealthChecks.UI.InMemory.Storage
```

Configurez-le :

```csharp
builder.Services.AddHealthChecksUI(options =>
{
    options.SetEvaluationTimeInSeconds(30); // poll every 30 seconds
    options.AddHealthCheckEndpoint("API", "/health/detail");
}).AddInMemoryStorage();

// After app.MapHealthChecks(...)
app.MapHealthChecksUI(options => options.UIPath = "/health-ui");
```

Naviguez vers `/health-ui` et vous obtenez un tableau de bord en direct montrant le statut de chaque check, la tendance historique et les temps de réponse — tout généré à partir du JSON que votre endpoint renvoie déjà.

Ce n'est pas quelque chose que vous exposeriez publiquement, mais pour des tableaux de bord internes, des environnements de staging ou une démo pour des parties prenantes, c'est réellement utile. Un bémol : `AddInMemoryStorage` réinitialise l'historique au redémarrage. Pour un historique persistant, utilisez `AspNetCore.HealthChecks.UI.SqlServer.Storage` ou l'équivalent PostgreSQL.

## Conclusion

Un endpoint de santé qui renvoie toujours `200 OK` n'est pas un health check — c'est un battement de cœur. La différence compte à 2 heures du matin, quand votre pool de connexions à la base de données est épuisé, que votre cluster Redis est en split-brain, ou que votre disque est plein à 98 % sans que personne ne l'ait remarqué.

La panne silencieuse décrite au début ? Elle nous a coûté deux heures de débogage parce que chaque signal disait « healthy ». Une fois de vrais health checks mis en place, l'incident suivant a pris dix minutes à diagnostiquer — le check Redis était `Degraded`, la readiness probe avait déjà retiré ce pod de la rotation, et les logs contenaient le timeout de connexion exact.

La mise en place prend une heure. Le retour sur investissement, c'est chaque incident qui suit.

- Un endpoint de liveness — le processus mérite-t-il d'être maintenu en vie ?
- Un endpoint de readiness — est-il prêt à servir du trafic en ce moment ?
- Des checks personnalisés pour chaque dépendance ayant déjà causé un incident
- Du JSON enrichi pour savoir *pourquoi*, pas seulement *que*
- Et si vous voulez des points bonus avec votre équipe, l'UI vous prend cinq minutes

---

*Des questions ? Un problème avec les exemples ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/aspnetcore-health-checks-demo).*
