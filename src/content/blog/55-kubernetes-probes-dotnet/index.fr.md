---
title: "Kubernetes Probes + .NET : Liveness, Readiness et Startup en production"
summary: "Un seul endpoint /health ne suffit pas pour Kubernetes. Apprenez à configurer correctement les probes Liveness, Readiness et Startup en .NET — avec des Health Checks taggés, du YAML de production, les erreurs courantes et le raisonnement derrière chaque paramètre."
date: "2026-04-22"
tags: ["dotnet", "kubernetes", "aspnetcore", "healthchecks", "devops", "production", "csharp"]
---

![Kubernetes Probes + .NET: Liveness, Readiness and Startup in Production – by Adrian Bailador Panero](kubernetes-probes.png)

J'ai un jour vu un service .NET redémarrer en boucle pendant vingt minutes alors que tous les autres signaux indiquaient que tout allait bien. La readiness probe passait. La liveness probe passait. Le pod était tué quand même.

Le problème était que les deux probes pointaient vers le même endpoint `/health` — un endpoint qui vérifiait la base de données. La base de données était lente pendant une migration. Le pod échouait la liveness, était tué, redémarrait, tentait de se reconnecter à la même base de données, échouait de nouveau la liveness. Un processus parfaitement sain était assassiné par son propre health check.

Voici ce que j'aurais aimé que quelqu'un m'explique avant de déployer ça.

## Pourquoi un seul endpoint `/health` ne suffit pas

L'instinct est compréhensible. On ajoute un endpoint `/health`, on le mappe aux probes Kubernetes, et on se sent tranquille. Mais un seul endpoint ne peut pas répondre à trois questions fondamentalement différentes :

- **Ce processus est-il vivant et mérite-t-il d'être conservé ?** (Liveness)
- **Ce processus est-il prêt à servir du trafic utilisateur en ce moment ?** (Readiness)
- **Ce processus a-t-il terminé sa séquence de démarrage ?** (Startup)

Utiliser le même endpoint pour les trois, c'est comme avoir un seul feu de signalisation qui contrôle à la fois le passage piéton et la bretelle d'autoroute. Les signaux ont des significations différentes et les conséquences d'une erreur sont différentes.

Les conséquences du mélange des probes :

| Ce qui ne va pas | Ce que fait Kubernetes | Ce qui se passe réellement |
|---|---|---|
| La base de données est lente | La liveness échoue | Le pod redémarre — aggravant le problème |
| Redis est inaccessible | La liveness échoue | Le pod redémarre — Redis reste inaccessible |
| L'app démarre | La liveness se déclenche trop tôt | Le pod est tué avant même d'être prêt |
| Le pod est submergé | La readiness échoue | Le pod cesse de recevoir du trafic — comportement correct |

Le bon modèle mental : la liveness concerne le processus, la readiness concerne les dépendances.

## Les trois probes, expliquées

### Liveness Probe

**Question qu'elle répond :** Ce conteneur est-il suffisamment vivant pour continuer à s'exécuter ?

**Action en cas d'échec :** Kubernetes redémarre le conteneur.

**Ce qu'il faut vérifier :** Uniquement ce qui indique que le processus lui-même est cassé — un deadlock, une panique irrécupérable, un état interne corrompu. Pas les dépendances externes. Si votre base de données est en panne, ce n'est pas une raison de redémarrer votre processus. Redémarrer ne réparera pas la base de données.

Une vérification de liveness qui échoue devrait répondre oui à : « Redémarrer ce processus résoudrait-il le problème ? »

### Readiness Probe

**Question qu'elle répond :** Ce conteneur devrait-il recevoir du trafic en ce moment ?

**Action en cas d'échec :** Kubernetes retire le pod des endpoints du Service. Aucun trafic ne lui est routé. Le pod continue de s'exécuter.

**Ce qu'il faut vérifier :** Tout ce dont le pod a besoin pour servir une requête avec succès — connectivité à la base de données, services dépendants, disponibilité du cache. Quand la readiness échoue, le trafic cesse d'affluer vers ce pod jusqu'à ce qu'il récupère.

### Startup Probe

**Question qu'elle répond :** Ce conteneur a-t-il fini de démarrer ?

**Action en cas d'échec :** Kubernetes tue le conteneur (comme pour la liveness).

**Ce qu'elle remplace :** `initialDelaySeconds` sur les probes de liveness/readiness.

La startup probe s'exécute jusqu'à ce qu'elle réussisse, puis cède le contrôle à la liveness et à la readiness. Pendant que la startup probe tourne, la liveness et la readiness sont suspendues. Cela signifie que votre conteneur à démarrage lent ne sera pas tué avant d'être prêt, sans devoir fixer des valeurs de `initialDelaySeconds` dangereusement longues sur toutes les autres probes.

Un service .NET qui exécute des migrations EF Core, réchauffe des caches et établit des pools de connexions au démarrage peut avoir besoin de 30 à 90 secondes. La startup probe gère cela proprement.

## Mettre en place les Health Checks en .NET

La base, c'est le taggage. Chaque health check reçoit un ou plusieurs tags, et chaque probe Kubernetes est mappée à un endpoint qui n'exécute que les checks aux tags correspondants.

### Installer les packages

```bash
dotnet add package AspNetCore.HealthChecks.SqlServer
dotnet add package AspNetCore.HealthChecks.NpgSql
dotnet add package AspNetCore.HealthChecks.Redis
dotnet add package AspNetCore.HealthChecks.Uris
```

### Enregistrer les checks avec des tags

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

### Le SelfHealthCheck

Le check de liveness pour le processus lui-même. Il devrait presque toujours retourner healthy — s'il ne le fait pas, le conteneur sera redémarré.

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

### Le StartupHealthCheck

Suit si l'application a terminé sa séquence d'initialisation. Vous positionnez un drapeau quand le démarrage est terminé ; la probe vérifie ce drapeau.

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

Marquez-le comme terminé dans `Program.cs` après les migrations, le réchauffement de cache, ou tout ce que comporte votre séquence de démarrage :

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

### Mapper les trois endpoints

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

## YAML Kubernetes

Voici un Deployment complet avec les trois probes configurées pour une API .NET typique.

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

### Comprendre les chiffres

**`periodSeconds`** — la fréquence des vérifications de Kubernetes. Trop bas et vous ajoutez une charge inutile ; trop haut et vous réagissez lentement aux pannes.

- Liveness : 15–30 secondes. Un processus bloqué n'a pas besoin d'une détection à la seconde.
- Readiness : 5–10 secondes. Vous voulez que le trafic se réoriente vite quand un pod récupère.
- Startup : 5 secondes. Vous voulez savoir dès que l'app est prête.

**`failureThreshold`** — le nombre d'échecs consécutifs avant qu'une action soit prise.

- Fixez-le à 3 minimum. Un hoquet réseau transitoire ou une requête momentanément lente ne devrait pas tuer votre pod. `failureThreshold: 1` est presque toujours une erreur en production.
- Pour le startup : fixez-le à `maxStartupSeconds / periodSeconds`. Si votre app peut mettre 90 secondes à démarrer : `90 / 5 = 18` échecs.

**`successThreshold`** — le nombre de succès consécutifs pour considérer que la probe passe.

- Pour la readiness : le fixer à 2 évite qu'un pod encore en cours de récupération soit réintégré à la rotation après un seul succès fortuit. La valeur par défaut est 1.
- Pour la liveness : doit être 1 (Kubernetes l'impose).

**`timeoutSeconds`** — combien de temps Kubernetes attend la réponse de la probe.

- Votre health check doit se terminer dans ce délai ou cela compte comme un échec. Assurez-vous que vos checks ont des timeouts plus courts que cette valeur.

## Erreurs courantes

### Erreur 1 : vérifier des dépendances externes dans la liveness probe

```yaml
# ❌ This will cause restart loops
livenessProbe:
  httpGet:
    path: /health  # checks database
    port: 8080
```

Si la base de données est en panne ou lente, la liveness probe échoue, le pod redémarre, se reconnecte à la même base de données, échoue de nouveau. Vous avez créé une boucle de redémarrage qui aggrave l'incident.

```yaml
# ✅ Liveness only checks the process
livenessProbe:
  httpGet:
    path: /health/live  # only checks self and disk
    port: 8080
```

### Erreur 2 : utiliser `initialDelaySeconds` au lieu d'une startup probe

```yaml
# ❌ Guessing how long startup takes
livenessProbe:
  initialDelaySeconds: 60  # hope it's enough
```

Cela crée deux problèmes. Si le démarrage prend 61 secondes, le pod est tué. Si le démarrage prend habituellement 10 secondes mais que vous fixez 60, chaque pod est indisponible inutilement pendant 60 secondes — ce qui compte lors des rolling updates.

```yaml
# ✅ Let the startup probe determine when the app is ready
startupProbe:
  httpGet:
    path: /health/startup
    port: 8080
  periodSeconds: 5
  failureThreshold: 30  # up to 150 seconds, no guessing
```

### Erreur 3 : fixer `failureThreshold: 1`

```yaml
# ❌ Any single timeout kills the pod
livenessProbe:
  failureThreshold: 1
```

Une seule réponse lente, une pause GC momentanée, un bref hoquet réseau — tout cela se transforme en redémarrages de pod. Dans un système à fort trafic, cela crée des cascades : un pod redémarre, davantage de trafic arrive sur les pods restants, ils ralentissent, ils redémarrent, et ainsi de suite.

```yaml
# ✅ Require consecutive failures before action
livenessProbe:
  failureThreshold: 3  # three consecutive failures required
```

### Erreur 4 : le timeout de la probe est plus long que le timeout du check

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

Si le check prend 15 secondes, Kubernetes le considère comme un échec par timeout à 10 secondes — mais le check continue de s'exécuter en arrière-plan, consommant des ressources et retenant des connexions.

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

### Erreur 5 : ne pas fixer `successThreshold` sur la readiness

Quand un pod récupère après un échec de readiness, Kubernetes le réintègre au Service dès la première probe réussie. Ce pod pourrait être en train de réchauffer ses caches ou de vider un backlog. Fixer `successThreshold: 2` offre une vérification supplémentaire avant le retour du trafic.

```yaml
readinessProbe:
  successThreshold: 2  # two consecutive successes before re-adding to rotation
```

### Erreur 6 : exposer les détails du health check sur Internet

L'endpoint `/health/ready` peut retourner des noms de bases de données, des fragments de chaînes de connexion dans les messages d'exception, et des adresses IP internes. Ne l'exposez pas publiquement.

```csharp
// Route it through an internal ingress only
app.MapHealthChecks("/health/live").RequireHost("*.internal");
app.MapHealthChecks("/health/ready").RequireHost("*.internal");
app.MapHealthChecks("/health/startup").RequireHost("*.internal");
```

Ou, si votre service mesh rend `RequireHost` peu fiable, utilisez des network policies au niveau Kubernetes pour restreindre l'accès aux endpoints de health depuis l'extérieur du cluster.

## Bonnes pratiques

**Une seule responsabilité par probe.** Liveness = santé du processus. Readiness = éligibilité au trafic. Startup = initialisation terminée. Ne mélangez jamais ces préoccupations dans un seul endpoint.

**Rendez les checks de liveness triviaux.** La liveness probe devrait échouer uniquement quand un redémarrage aiderait réellement. C'est un petit ensemble : deadlocks, paniques irrécupérables, fuites mémoire, état interne corrompu. Si vous n'êtes pas sûr qu'une condition devrait déclencher un redémarrage, elle ne devrait probablement pas le faire.

**Rendez les checks de readiness exhaustifs.** La readiness probe devrait refléter si le pod peut réellement servir une requête de bout en bout. Si une requête a besoin de la base de données et que la base de données est en panne, la readiness devrait échouer. C'est le comportement correct — arrêter d'envoyer du trafic à ce pod.

**Utilisez toujours `Degraded` pour les dépendances non critiques.** Redis en panne → `Degraded`, pas `Unhealthy`. Si la readiness mappe `Degraded` vers `200 OK` (ce qu'elle devrait faire pour la plupart des services), le pod reste dans la rotation et sert les requêtes sans cache. L'alternative — retirer le pod de la rotation parce que Redis est en panne — est généralement pire.

**Mettez en cache les checks coûteux.** Les probes s'exécutent toutes les 5 à 15 secondes. Un health check qui exécute une requête complète en base à chaque appel ajoute une charge mesurable. Mettez les résultats en cache pendant 15 à 30 secondes :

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

**Journalisez les échecs de probes.** Kubernetes journalise les échecs de probes dans les événements du pod, mais ils n'émergent pas toujours bien. Ajoutez du logging structuré dans vos health checks pour avoir du contexte quand les choses tournent mal :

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

**Testez vos probes en staging.** Tuez votre base de données, coupez Redis, remplissez le disque. Vérifiez que :
- La readiness échoue et les pods cessent de recevoir du trafic
- La liveness n'échoue pas (et donc les pods ne sont pas redémarrés)
- Le service se dégrade gracieusement au lieu de planter
- Le trafic se réoriente automatiquement vers les pods sains

Ne découvrez pas que votre configuration de probes est erronée pendant un véritable incident.

## Tout assembler

Voici le `Program.cs` complet avec tout branché :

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

## Conclusion

La boucle de redémarrage décrite au début était causée par une seule mauvaise décision : utiliser un seul endpoint pour trois questions différentes. La correction a pris vingt lignes de code et dix minutes de travail.

Le modèle mental à retenir :

- **Liveness** demande : « Ce processus est-il cassé au-delà de toute réparation ? » Ne redémarrez que si la réponse est oui.
- **Readiness** demande : « Ce processus est-il prêt à traiter une requête en ce moment ? » Retirez-le de la rotation si la réponse est non.
- **Startup** demande : « Ce processus a-t-il fini de s'initialiser ? » N'envoyez pas de probes de liveness ou de readiness avant que la réponse soit oui.

Trois questions. Trois endpoints. Trois probes. Chacune faisant exactement un travail, avec des conséquences adaptées à la réponse.

Une fois cela mis en place, Kubernetes devient un véritable filet de sécurité — pas quelque chose qui aggrave les incidents en redémarrant des pods sains en plein milieu d'une panne de base de données.

---

*Des questions ou un problème avec les exemples ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/kubernetes-probes-dotnet).*
