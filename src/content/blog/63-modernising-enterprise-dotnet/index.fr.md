---
title: "Moderniser des applications .NET legacy sans tout réécrire"
summary: "La plupart des applications .NET legacy n'ont pas besoin d'une réécriture — elles ont besoin d'un plan. Voici comment faire migrer une vraie base de code d'entreprise de .NET Framework vers .NET moderne sans arrêter le travail sur les fonctionnalités : accès aux données async-first, logging structuré, résilience avec Polly, health checks, et le pattern strangler fig fait correctement."
date: "2026-06-21"
tags: ["dotnet", "csharp", "architecture", "aspnetcore", "legacy", "refactoring", "production"]
---

![Moderniser des applications .NET legacy sans tout réécrire – par Adrian Bailador Panero](modernising-enterprise-dotnet.png)

La base de code avait douze ans. Elle avait démarré comme une simple Web API .NET Framework 4.5, avait grossi à travers quatre acquisitions, et alimentait désormais une plateforme logistique traitant six mille commandes par jour. Personne ne la comprenait entièrement. L'équipe qui l'avait construite était en grande partie partie. La documentation était un document Word de 200 pages décrivant un système qui n'existait plus.

L'entreprise avait besoin de trois choses : une fonctionnalité que l'architecture existante ne pouvait pas supporter, des performances de plus en plus difficiles à expliquer aux parties prenantes, et des développeurs prêts à y travailler — chose devenue réellement difficile à obtenir quand .NET Framework 4.x apparaissait dans une offre d'emploi.

La réponse qui revenait sans cesse dans les réunions d'architecture était "réécrivons tout". Greenfield. Stack moderne. Table rase.

On ne l'a pas fait. Voici pourquoi, et ce qu'on a fait à la place.

## Pourquoi les réécritures échouent

Une réécriture donne une impression de clarté. On échappe aux décisions accumulées, aux contournements empilés sur d'autres contournements, aux API qui n'ont plus de sens. On a l'occasion de bien faire.

Le problème, c'est que l'ancien système contient douze ans de logique métier que personne n'a entièrement documentée. Des cas limites découverts en production en 2016 et corrigés de manières qui ne sont pas évidentes à la lecture du code. Des règles qui viennent de contrats avec des clients spécifiques. Un comportement qui existe parce qu'un régulateur l'a exigé en 2019 et que le ticket a été fermé quand quelqu'un a commité une ligne dans une méthode que personne d'autre ne touche.

Une réécriture livre quelque chose qui paraît correct et échoue en production de manières qui prennent des mois à diagnostiquer. L'argument de Joel Spolsky — que l'ancien code contient des corrections de bugs que vous ne connaissez pas — n'est pas théorique. Ça arrive sur presque toutes les réécritures, et ce n'est presque jamais budgété.

L'alternative, c'est la modernisation incrémentale : améliorer le système sans l'arrêter, remplacer des pièces sans tout réécrire, et mesurer le progrès par rapport à des résultats réels plutôt qu'à des idéaux architecturaux.

## Commencez par un diagnostic, pas un plan

Avant de changer quoi que ce soit, vous devez comprendre ce que vous avez réellement. C'est l'étape que les équipes sautent parce qu'elle ressemble à un retard. C'est l'étape qui fait fonctionner tout le reste.

Exécutez ceci sur la solution :

```bash
# .NET Upgrade Assistant — évalue la préparation à la mise à niveau
dotnet tool install -g upgrade-assistant
upgrade-assistant analyze MySolution.sln

# Voir quels projets ciblent encore Framework
grep -r "TargetFramework" **/*.csproj

# Trouver les appels base de données synchrones (heuristique approximative)
grep -rn "\.ExecuteNonQuery\(\)\|\.ExecuteReader\(\)\|\.Fill(" --include="*.cs" .
```

Ce que vous cherchez :

- **Répartition des target frameworks** — tous les projets sont-ils sur la même version, ou est-ce un mélange ?
- **I/O synchrone** — `ExecuteNonQuery()`, `SqlDataReader` sans async, `Thread.Sleep` dans les chemins de requête
- **État statique** — service locators statiques, instances `HttpClient` statiques, état mutable global
- **Patterns d'exceptions non gérées** — exceptions avalées, blocs catch vides, exceptions utilisées comme flux de contrôle
- **Appels à des dépendances externes** — appels HTTP, appels base de données, interactions avec des files de messages sans timeout ni retry

Ce diagnostic produit une carte. Pas tous les éléments de cette carte n'ont besoin d'être corrigés. L'objectif est de savoir lesquels bloquent les fonctionnalités dont l'entreprise a besoin, lesquels sont des risques de performance sous charge, et lesquels sont simplement de la dette technique qui peut être remboursée plus tard.

![La roadmap de modernisation en huit phases, du diagnostic au strangler fig](roadmap-8-phases.svg)

## Phase 1 : mettre à niveau le target framework

La première étape concrète consiste à faire migrer les projets de .NET Framework vers une version LTS actuelle. Cela débloque toutes les API modernes, toutes les améliorations de performance, et tous les avantages de tooling. C'est aussi l'étape avec le risque perçu le plus élevé et le risque réel le plus prévisible, car le .NET Upgrade Assistant existe précisément pour ça.

```bash
dotnet tool install -g upgrade-assistant
upgrade-assistant upgrade MySolution.sln --target-tfm net9.0
```

L'assistant s'exécute en mode interactif, vous montre ce qu'il compte changer, et vous laisse confirmer chaque étape. Pour la plupart des projets, il gère :

- La mise à jour de `<TargetFramework>` dans les fichiers `.csproj`
- La migration de `packages.config` vers `PackageReference`
- La mise à jour des versions de packages vers des équivalents compatibles .NET
- Le signalement des API qui n'existent pas en .NET moderne pour révision manuelle

Les éléments signalés constituent le vrai travail. Les plus courants :

```csharp
// ❌ .NET Framework — aucun équivalent en .NET 8
ConfigurationManager.AppSettings["key"]

// ✅ .NET moderne
IConfiguration config; // injecté
config["key"]

// ❌ HttpContext.Current — ASP.NET Classic
var user = HttpContext.Current.User.Identity.Name;

// ✅ ASP.NET Core
// injectez IHttpContextAccessor ou recevez HttpContext directement dans les contrôleurs
```

Exécutez la suite de tests complète après chaque mise à niveau de projet. Si vous n'avez pas de suite de tests, la mise à niveau est le moment d'écrire des characterisation tests — des tests qui capturent le comportement existant, correct ou pas, pour savoir si vous l'avez changé.

Les characterisation tests contre un système legacy ne sont fiables que s'ils s'exécutent contre une vraie base de données, pas une simulée — les mocks ont tendance à confirmer toute hypothèse que vous aviez déjà sur l'ancien code, ce qui va à l'encontre du but recherché. [Testcontainers](https://dotnet.testcontainers.org/) résout ça en démarrant une base de données éphémère et jetable dans Docker pour la durée de l'exécution des tests :

```bash
dotnet add package Testcontainers.MsSql
```

```csharp
public class OrderServiceCharacterisationTests : IAsyncLifetime
{
    private readonly MsSqlContainer _sqlContainer = new MsSqlBuilder().Build();

    public async Task InitializeAsync()
    {
        await _sqlContainer.StartAsync();
        // exécutez ici les migrations existantes / restaurez un dump de schéma proche de la prod
    }

    public Task DisposeAsync() => _sqlContainer.DisposeAsync().AsTask();

    [Fact]
    public async Task ProcessOrder_AppliesLegacyDiscountRule_ForBulkCustomers()
    {
        using var connection = new SqlConnection(_sqlContainer.GetConnectionString());
        // exerce le chemin de code legacy contre une instance SQL Server réelle et jetable
    }
}
```

Cela compte davantage pour du .NET legacy que pour du code neuf : une base de code vieille de douze ans a souvent des règles métier implémentées sous forme de procédures stockées, de triggers, ou de colonnes calculées qu'un mock ne peut pas reproduire. Testcontainers permet à la suite de characterisation d'exercer le schéma réel et les procédures stockées réelles, de sorte qu'un changement de comportement, aussi bien dans la couche C# que dans la base de données, soit détecté.

## Phase 2 : migrer hors d'EF6 et d'EDMX

Si l'application est antérieure à EF Core, elle utilise presque certainement EF6 avec un EDMX — un modèle visuel généré par un designer avec un template `.tt` qui génère les classes d'entités, un `DbContext`, et un mapping XML dans un ensemble fortement couplé. EDMX n'existe pas dans EF Core, et c'est généralement le plus gros goulot d'étranglement de toute la modernisation, plus grand que la mise à niveau du framework elle-même.

La version honnête de ce travail comporte trois parties, et en sauter une est la raison pour laquelle les migrations s'enlisent pendant des mois :

**1 — Inventorier ce que fait réellement l'EDMX.** Ouvrez-le et cherchez spécifiquement :
- **Les mappings de procédures stockées** pour les inserts/updates/deletes (EF Core supporte l'appel de procédures stockées, mais la syntaxe de mapping générée par le designer ne se transpose pas — il faut les recâbler via `ModelBuilder`)
- **Les types complexes et le mapping d'héritage** (TPH/TPT/TPC) — le support d'EF Core diffère de celui d'EF6 d'une manière qui change le SQL généré
- **Les colonnes calculées par la base de données et les triggers** — ils nécessitent une configuration explicite avec `[DatabaseGenerated]` ou `HasComputedColumnSql` dans EF Core ; l'EDMX d'EF6 inférait beaucoup de cela depuis le designer

```bash
# EF Core a un outil communautaire pour rétro-ingénierer un EDMX en Code First
dotnet tool install -g ErikEJ.EFCorePowerTools
```

**2 — Passer en Code First, contre la base de données existante, avant de changer le moindre schéma.** L'objectif de cette phase est un modèle équivalent dans EF Core, pas un modèle amélioré. Résistez à l'envie de "nettoyer" le schéma en même temps — cela transforme une migration mécanique en une refonte avec un niveau de risque de refonte.

```csharp
// ✅ EF Core Code First, mappé sur le schéma legacy inchangé
public class AppDbContext : DbContext
{
    public DbSet<Order> Orders => Set<Order>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Order>(entity =>
        {
            entity.ToTable("tbl_Orders"); // nom de table legacy, conservé tel quel
            entity.Property(o => o.TotalAmount).HasColumnType("decimal(18,2)");
            // mapping de procédure stockée que l'EDMX générait visuellement
            entity.InsertUsingStoredProcedure("usp_InsertOrder", sp => sp
                .HasParameter(o => o.CustomerId)
                .HasParameter(o => o.TotalAmount)
                .HasResultColumn(o => o.OrderId));
        });
    }
}
```

**3 — Exécuter l'ancien et le nouvel accès aux données côte à côte contre les characterisation tests.** Avant de retirer le `DbContext` EF6, exécutez la même suite de tests adossée à Testcontainers contre le chemin EF6 et le nouveau chemin EF Core, et comparez les résultats. La traduction LINQ d'EF Core n'est pas identique à celle d'EF6 — des requêtes qui s'appuyaient sur de l'évaluation côté client dans EF6 lèvent des exceptions ou changent silencieusement de comportement dans EF Core. Cette étape de comparaison est ce qui attrape cela avant que la production ne le fasse.

Les modèles EDMX lourds à base de procédures stockées sont le cas où "réécrire proprement la couche de données" est tentant et généralement une erreur, pour la même raison qu'une réécriture complète est une erreur : les procédures stockées encodent des règles métier que personne n'a documentées. Migrez le mapping, pas la logique, et modernisez la logique plus tard comme une décision séparée et délibérée.

![EF6 et EDMX migrant vers EF Core Code First, vérifiés côte à côte avant le retrait de l'ancien contexte](ef6-to-efcore-migration.svg)

## Phase 3 : remplacer l'état statique et les service locators

Les applications .NET legacy sont pleines d'état statique. C'était idiomatique à l'époque.

```csharp
// ❌ Pattern courant dans les apps .NET Framework
public class OrderService
{
    public void ProcessOrder(int orderId)
    {
        var logger = LogManager.GetLogger(typeof(OrderService)); // recherche statique
        var db = DatabaseFactory.GetConnection();               // factory statique
        var emailService = ServiceLocator.Get<IEmailService>(); // service locator

        // logique métier
    }
}
```

Le problème n'est pas esthétique. Les dépendances statiques sont invisibles pour les tests, rendent le comportement imprévisible sous charge concurrente, et empêchent le conteneur DI de gérer les lifetimes. Remplacez-les par l'injection par constructeur :

```csharp
// ✅ Injection par constructeur — testable, explicite, gérée par le conteneur
public class OrderService
{
    private readonly ILogger<OrderService> _logger;
    private readonly AppDbContext _db;
    private readonly IEmailService _emailService;

    public OrderService(
        ILogger<OrderService> logger,
        AppDbContext db,
        IEmailService emailService)
    {
        _logger = logger;
        _db = db;
        _emailService = emailService;
    }

    public async Task ProcessOrderAsync(int orderId, CancellationToken ct = default)
    {
        // logique métier
    }
}
```

Enregistrez les services dans `Program.cs` :

```csharp
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<IEmailService, SmtpEmailService>();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Default")));
```

N'essayez pas de tout convertir d'un coup. Choisissez les services du chemin critique — ceux que l'entreprise a besoin de changer — et convertissez-les d'abord. Le reste peut attendre.

## Phase 4 : le rendre async — sans le casser

Les I/O synchrones dans une application web bloquent des threads. Sous charge soutenue, le thread pool s'épuise et les requêtes s'accumulent en file d'attente. C'est le problème de performance le plus difficile à diagnostiquer depuis l'extérieur (la latence grimpe progressivement ; le taux d'erreur explose quand la file se remplit) et le plus facile à corriger depuis l'intérieur.

Le terrain intermédiaire dangereux est le sync-over-async : appeler `.Result` ou `.Wait()` sur une Task depuis du code synchrone. Ça n'aide pas — ça bloque un thread tout comme le ferait un appel synchrone, et ça peut provoquer un deadlock sur d'anciens synchronization contexts.

```csharp
// ❌ Sync-over-async — bloque un thread, peut provoquer un deadlock
public Order GetOrder(int id)
{
    return _db.Orders.FindAsync(id).Result; // ne faites jamais ça
}

// ❌ Toujours incorrect — même problème, syntaxe différente
public Order GetOrder(int id)
{
    return _db.Orders.FindAsync(id).GetAwaiter().GetResult();
}

// ✅ Async de bout en bout
public async Task<Order?> GetOrderAsync(int id, CancellationToken ct = default)
{
    return await _db.Orders.FindAsync([id], ct);
}
```

La conversion async doit se propager vers le haut de la pile d'appels. Vous ne pouvez pas rendre une méthode async et laisser ses appelants synchrones — cela ne fait que déplacer le problème de sync-over-async d'un niveau plus haut. Commencez à la frontière I/O (appel base de données, appel HTTP, lecture de fichier) et remontez jusqu'à l'action du contrôleur.

Les actions de contrôleur dans ASP.NET Core supportent nativement `async Task<IActionResult>` :

```csharp
// ✅ Contrôleur async — ASP.NET Core gère correctement le thread
[HttpGet("{id}")]
public async Task<ActionResult<OrderDto>> GetOrder(int id, CancellationToken ct)
{
    var order = await _orderService.GetOrderAsync(id, ct);
    return order is null ? NotFound() : Ok(order.ToDto());
}
```

Faites passer le `CancellationToken` dans chaque appel async. Quand un client se déconnecte en cours de requête, ASP.NET Core annule le token — et chaque opération awaitée qui le respecte se termine proprement au lieu de s'exécuter jusqu'au bout pour un résultat que personne n'attend.

## Phase 5 : ajouter du logging structuré

Les applications legacy journalisent avec `Console.WriteLine`, `Debug.WriteLine`, ou des frameworks comme log4net écrivant dans des fichiers texte. Les logs texte ne s'agrègent pas, ne se filtrent pas, et ne supportent aucune requête au-delà de grep.

Remplacez-les par `Microsoft.Extensions.Logging` et un sink structuré. Le logger intégré fonctionne dès le premier jour ; ajoutez un provider pour l'endroit où vous expédiez vos logs :

```bash
dotnet add package Serilog.AspNetCore
dotnet add package Serilog.Sinks.Console
dotnet add package Serilog.Sinks.Seq  # ou Elasticsearch, OpenTelemetry, etc.
```

```csharp
// Program.cs
builder.Host.UseSerilog((context, config) =>
{
    config
        .ReadFrom.Configuration(context.Configuration)
        .Enrich.FromLogContext()
        .WriteTo.Console(outputTemplate:
            "[{Timestamp:HH:mm:ss} {Level:u3}] {Message:lj} {Properties:j}{NewLine}{Exception}")
        .WriteTo.Seq("http://localhost:5341"); // ou votre agrégateur de logs
});
```

Le changement le plus important, c'est de passer du formatage de messages au logging de propriétés :

```csharp
// ❌ Log texte — non recherchable, non structuré
_logger.LogInformation($"Order {orderId} processed in {elapsed}ms for customer {customerId}");

// ✅ Log structuré — chaque propriété est interrogeable
_logger.LogInformation(
    "Order {OrderId} processed in {ElapsedMs}ms for customer {CustomerId}",
    orderId, elapsed, customerId);
```

La chaîne a la même apparence dans un terminal. Dans un agrégateur de logs, `OrderId`, `ElapsedMs`, et `CustomerId` sont des champs indexés. Vous pouvez interroger "toutes les commandes du client 42 qui ont pris plus de 500 ms" sans parser du texte.

## Phase 6 : ajouter de la résilience pour les appels externes

Chaque appel que votre application fait à un système externe — une base de données, une API HTTP, un message broker — peut échouer. La plupart des applications legacy gèrent ça avec des try/catch et peut-être une boucle de retry écrite à la main. Les problèmes : la logique de retry n'est pas cohérente, les timeouts ne sont pas configurés, et il n'y a pas de circuit breaker pour arrêter de marteler une dépendance réellement hors service.

Polly v8 résout ça avec des pipelines de résilience typés :

```bash
dotnet add package Microsoft.Extensions.Http.Resilience
```

```csharp
// Program.cs — s'applique à chaque HttpClient enregistré sous ce nom
builder.Services.AddHttpClient<PaymentGatewayClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["PaymentGateway:BaseUrl"]!);
    client.Timeout = TimeSpan.FromSeconds(30);
})
.AddStandardResilienceHandler(options =>
{
    // Retry : 3 tentatives avec backoff exponentiel + jitter
    options.Retry.MaxRetryAttempts = 3;
    options.Retry.Delay = TimeSpan.FromSeconds(1);
    options.Retry.UseJitter = true;

    // Circuit breaker : s'ouvre après 5 échecs en 30s, retente après 30s
    options.CircuitBreaker.FailureRatio = 0.5;
    options.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(30);
    options.CircuitBreaker.BreakDuration = TimeSpan.FromSeconds(30);

    // Timeout par tentative
    options.AttemptTimeout.Timeout = TimeSpan.FromSeconds(10);
});
```

Pour les appels base de données et autres opérations non HTTP, utilisez le `ResiliencePipelineBuilder` générique :

```csharp
var pipeline = new ResiliencePipelineBuilder()
    .AddRetry(new RetryStrategyOptions
    {
        MaxRetryAttempts = 3,
        Delay = TimeSpan.FromMilliseconds(500),
        BackoffType = DelayBackoffType.Exponential,
        ShouldHandle = new PredicateBuilder()
            .Handle<SqlException>(ex => ex.IsTransient)
    })
    .AddTimeout(TimeSpan.FromSeconds(5))
    .Build();

await pipeline.ExecuteAsync(async ct =>
{
    await _db.SaveChangesAsync(ct);
}, cancellationToken);
```

L'idée clé : la résilience est une préoccupation transversale, pas quelque chose que chaque service devrait implémenter de façon ad hoc. Définissez-la une fois, au niveau de l'enregistrement du `HttpClient` ou de la construction du pipeline. Le code appelant reste propre.

## Phase 7 : ajouter des health checks

Un endpoint de health check est le contrat d'observabilité minimal entre votre service et son infrastructure. Kubernetes l'utilise pour les sondes de liveness et readiness. Les load balancers l'utilisent pour router le trafic. Les outils de monitoring de disponibilité l'utilisent pour envoyer des alertes.

```csharp
// Program.cs
builder.Services.AddHealthChecks()
    .AddDbContextCheck<AppDbContext>("database")
    .AddUrlGroup(new Uri(builder.Configuration["PaymentGateway:BaseUrl"] + "/health"),
        name: "payment-gateway",
        tags: ["external"])
    .AddCheck("memory", () =>
    {
        var allocated = GC.GetTotalMemory(forceFullCollection: false);
        var threshold = 1024L * 1024 * 512; // 512 Mo
        return allocated < threshold
            ? HealthCheckResult.Healthy($"{allocated / 1024 / 1024}MB")
            : HealthCheckResult.Degraded($"{allocated / 1024 / 1024}MB — approaching limit");
    });

// Mappe deux endpoints : un pour la liveness, un pour la readiness
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false // liveness : confirme juste que le processus est actif
});

app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => !check.Tags.Contains("external"), // readiness : dépendances internes uniquement
    ResponseWriter = UIResponseWriter.WriteHealthCheckUIResponse
});
```

La séparation entre liveness et readiness compte. Une sonde de liveness qui vérifie la base de données redémarrera le pod quand la base de données est lente — tuant un processus parfaitement sain. La liveness ne devrait vérifier que le processus est vivant et non en deadlock. La readiness vérifie que le service peut gérer du trafic.

## Phase 8 : le strangler fig — remplacer de façon incrémentale

Le strangler fig est le pattern architectural pour remplacer un système legacy sans réécriture. Vous construisez de la nouvelle fonctionnalité à côté de l'ancien système et vous routez progressivement le trafic de l'ancien vers le nouveau, étranglant le code legacy jusqu'à ce que rien n'en dépende plus.

![Trafic routé depuis un routeur de feature flags vers les systèmes legacy et nouveau, avec une Anti-Corruption Layer faisant le pont entre les deux sur une base de données partagée](strangler-fig-pattern.svg)

En .NET, cela ressemble typiquement à ça :

**1 — Nouveau service, même base de données (au départ)**

Construisez de nouveaux endpoints à côté des anciens. Ils peuvent partager la même base de données pendant que la migration est en cours — c'est un compromis pragmatique, pas un état permanent.

```
/api/v1/orders  → Contrôleur legacy (code existant, inchangé)
/api/v2/orders  → Nouveau contrôleur (code moderne, DI, async, validé)
```

**2 — Introduisez l'Anti-Corruption Layer**

Quand le nouveau code doit consommer des fonctionnalités de l'ancien système (pour des fonctionnalités pas encore reconstruites), encapsulez l'ancien code dans une ACL. Le nouveau système parle le nouveau modèle ; l'ACL traduit.

```csharp
// Nouveau modèle de domaine
public record OrderSummary(int Id, Money Total, OrderStatus Status);

// ACL — traduit du modèle legacy vers le nouveau modèle
public class LegacyOrderAdapter : IOrderRepository
{
    private readonly LegacyOrderService _legacy; // ancien code

    public async Task<OrderSummary?> GetOrderAsync(int id, CancellationToken ct)
    {
        // Appelle le code legacy, traduit le résultat
        var legacyOrder = _legacy.GetOrder(id); // synchrone, renvoie LegacyOrder
        if (legacyOrder is null) return null;

        return new OrderSummary(
            legacyOrder.OrderId,
            new Money(legacyOrder.TotalAmount, Currency.EUR),
            MapStatus(legacyOrder.StatusCode));
    }

    private static OrderStatus MapStatus(int code) => code switch
    {
        1 => OrderStatus.Pending,
        2 => OrderStatus.Processing,
        3 => OrderStatus.Completed,
        _ => OrderStatus.Unknown
    };
}
```

**3 — Routez progressivement, mesurez, retirez**

Utilisez des feature flags ou des règles de routage pour envoyer un pourcentage du trafic vers la nouvelle implémentation. Mesurez les taux d'erreur, la latence, et la justesse par rapport à l'ancien système. Quand la confiance est suffisante, routez tout vers le nouveau code et supprimez l'ancien.

```csharp
// Routage par feature flag — grossier mais efficace
app.MapGet("/api/orders/{id}", async (int id, IFeatureManager features, ...) =>
{
    if (await features.IsEnabledAsync("UseNewOrderService"))
        return await newOrderService.GetOrderAsync(id, ct);

    return await legacyOrderAdapter.GetOrderAsync(id, ct);
});
```

Le strangler fig fonctionne parce qu'il est réversible à chaque étape. Si le nouveau code casse, vous routez vers l'ancien code. Si l'ancien code a un bug que vous ne connaissiez pas, vous le reproduisez dans le nouveau code avant de retirer l'ancien. À aucun moment vous n'êtes engagé dans une réécriture qui ne peut pas être partiellement annulée.

## Ce qu'il ne faut pas moderniser

Tout ne devrait pas être touché. L'objectif est un système qui sert mieux l'entreprise — pas un système qui satisfait des principes architecturaux.

**Laissez tranquille le code stable et testé.** Si un module fonctionne correctement, n'a pas de problème de performance, et n'a pas besoin de changer pour une fonctionnalité à venir, le coût de sa modernisation est de la pure surcharge. L'entreprise ne tire aucun bénéfice de versions async de code qui s'exécute une fois par jour selon un planning.

**N'ajoutez pas d'abstractions pour une flexibilité future.** Chaque couche d'abstraction que vous ajoutez pour "faciliter le changement plus tard" doit être maintenue par chaque développeur qui lit ce code. Ajoutez-la quand la flexibilité est nécessaire, pas avant.

**N'imposez pas de patterns à du code qui n'en a pas besoin.** Le CQRS dans un service avec trois endpoints et vingt requêtes ajoute de la complexité sans bénéfice. Les patterns qui apparaissent tout au long de cet article — logging structuré, health checks, pipelines de résilience — apportent de la valeur indépendamment du trafic et de la taille de l'équipe. Les patterns architecturaux comme le CQRS, l'event sourcing, et le domain-driven design sont utiles quand le problème les exige.

## Mesurer le progrès

Moderniser sans mesurer, c'est rénover sans plan. Suivez ceci :

- **La latence P99** sur les endpoints modifiés — la conversion async et le connection pooling produisent des améliorations visibles ici.
- **Les événements de thread pool starvation** — disponibles via `EventCounters` ou `dotnet-counters monitor`. Ils tombent près de zéro après la conversion async.
- **Le temps de build** — passer à .NET moderne réduit généralement significativement les temps de build.
- **La fréquence de déploiement** — si la modernisation fonctionne, l'équipe va plus vite, pas plus lentement.
- **Le taux d'erreur sur le chemin critique** — les pipelines de résilience et une gestion d'exceptions correcte produisent des baisses mesurables ici.

Une modernisation qui ne se voit pas dans les métriques ne fonctionne pas, ou corrige les mauvaises choses.

## L'application de douze ans

On n'a pas réécrit la plateforme logistique. Sur dix-huit mois, on l'a fait migrer vers .NET 9, on a converti le chemin critique en async, on a remplacé les fichiers de logs par du logging structuré dans Seq, on a ajouté des pipelines Polly à chaque appel externe, on a scindé le health check en liveness et readiness, et on a reconstruit le module de traitement des commandes avec le strangler fig — nouveau code à côté de l'ancien, bascule progressive du trafic, ancien code retiré une fois la confiance établie.

L'équipe est plus rapide. La plateforme gère trois fois le volume quotidien de commandes sans ajout d'infrastructure. Les développeurs ont envie d'y travailler maintenant.

L'application de douze ans tourne toujours. Ce n'est simplement plus la même application de douze ans qu'elle était.

---

*Code source complet : [github.com/AdrianBailador/enterprise-dotnet-modernisation](https://github.com/AdrianBailador/enterprise-dotnet-modernisation)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/enterprise-dotnet-modernisation/issues).*
