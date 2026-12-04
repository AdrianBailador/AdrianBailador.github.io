---
title: "Polly v8 s'est entièrement réécrit. Voici ce qui a vraiment changé"
summary: "Polly v8 ne s'est pas contenté d'ajouter des fonctionnalités à l'API fluide de policies de v7. Il a remplacé tout le modèle : Policy.Handle<T>() et IAsyncPolicy ont disparu, et chaque stratégie (retry, circuit breaker, timeout, fallback, hedging, rate limiting) se compose désormais via un unique ResiliencePipelineBuilder. Voici ce qui a changé, les six stratégies intégrées, et comment tester les retries et circuit breakers sans attendre de vrais délais."
date: "2026-10-03"
tags: ["dotnet", "csharp", "polly", "resilience", "testing"]
heroImage: "hero.png"
---

![Polly v8 s'est entièrement réécrit. Voici ce qui a vraiment changé – par Adrian Bailador Panero](hero.png)

Polly est apparu brièvement dans [un article précédent sur la modernisation d'une base de code d'entreprise historique](/blog/63-modernising-enterprise-dotnet) sur ce blog, en câblant de la résilience sur un ensemble d'appels externes qui échouaient autrefois avec un simple try/catch nu. Il méritait plus de place qu'une section d'un article plus large, parce que v8 n'était pas une mise à jour incrémentale de v7. Il ne s'est pas contenté d'ajouter des fonctionnalités à l'API fluide `Policy` : il a introduit un modèle de résilience différent, construit autour d'un seul pipeline de stratégies composables plutôt qu'un objet policy par préoccupation.

Si vous avez appris Polly avec `Policy.Handle<SomeException>().WaitAndRetryAsync(...)`, renvoyant un `IAsyncPolicy` que vous attendiez directement, rien de tout cela n'existe dans la Polly actuelle. Chaque stratégie (retry, circuit breaker, timeout, fallback, hedging, rate limiting) se compose désormais via un unique `ResiliencePipelineBuilder`, produisant un `ResiliencePipeline` que vous exécutez une fois. Cet article couvre ce qui a changé, les stratégies disponibles, et comment tester les deux plus délicates (retry et circuit breaker) sans une suite de tests qui attend de vrais délais.

## Code

Trois pipelines, chacun avec ses propres tests, sont exécutables dans un repo compagnon : [polly-v8-dotnet](https://github.com/AdrianBailador/polly-v8-dotnet). Les 6 tests passent ; exécutée cinq fois de suite pendant l'écriture de cet article, la suite s'est terminée en 206-210ms chaque fois. Épinglé sur `Polly.Core` 8.8.0.

## Ce qui a vraiment changé

Le modèle de Polly v7 construisait un objet policy via une chaîne fluide enracinée dans une factory statique `Policy`, et cet objet était ce que vous exécutiez :

```csharp
// v7 - ce n'est plus comme ça que Polly fonctionne actuellement
IAsyncPolicy policy = Policy
    .Handle<HttpRequestException>()
    .WaitAndRetryAsync(3, attempt => TimeSpan.FromSeconds(attempt));

var result = await policy.ExecuteAsync(() => CallServiceAsync());
```

v8 remplace l'objet policy par un pipeline construit à partir de stratégies nommées, chacune configurée via son propre type d'options :

```csharp
ResiliencePipeline pipeline = new ResiliencePipelineBuilder()
    .AddRetry(new RetryStrategyOptions
    {
        MaxRetryAttempts = 3,
        Delay = TimeSpan.FromSeconds(1),
        BackoffType = DelayBackoffType.Exponential,
    })
    .Build();

var result = await pipeline.ExecuteAsync(ct => CallServiceAsync(ct));
```

La différence va au-delà de la syntaxe. Un `ResiliencePipeline` est construit une fois et réutilisé ; les stratégies se composent en les ajoutant au même builder plutôt qu'en imbriquant des appels de policy enveloppante ; et chaque stratégie partage la même forme `ExecuteAsync` au lieu que chaque type de policy ait ses propres particularités d'exécution. Le vocabulaire se transpose, mais pas un-à-un : `Policy` devient `ResiliencePipelineBuilder`, `IAsyncPolicy` devient `ResiliencePipeline`, et `Policy.Handle<T>()` devient un prédicat `ShouldHandle` (construit avec `new PredicateBuilder().Handle<T>()`) défini sur les propres options de chaque stratégie. Le code écrit contre l'API `Policy` de v7 ne compile pas sans modification contre l'API `Polly.Core` de v8 ; le pipeline doit être reconstruit autour de stratégies, pas simplement renommé.

## Les six stratégies

Selon la [référence des stratégies de Polly elle-même](https://www.pollydocs.org/strategies/index.html), les six stratégies intégrées se répartissent en deux groupes. Les stratégies réactives répondent à un échec déjà survenu : [Retry](https://www.pollydocs.org/strategies/retry.html) relance l'opération après un délai, [Circuit Breaker](https://www.pollydocs.org/strategies/circuit-breaker.html) arrête d'appeler une dépendance pendant une période une fois que les échecs franchissent un seuil, [Fallback](https://www.pollydocs.org/strategies/fallback.html) renvoie une valeur alternative ou exécute une action alternative en cas d'échec, et [Hedging](https://www.pollydocs.org/strategies/hedging.html) lance des tentatives en parallèle et retient celle qui termine la première. Les stratégies proactives empêchent un échec de prendre trop de temps ou trop de ressources : [Timeout](https://www.pollydocs.org/strategies/timeout.html) garantit que l'appelant n'attend pas au-delà d'une limite, et [Rate Limiter](https://www.pollydocs.org/strategies/rate-limiter.html) plafonne le nombre d'exécutions simultanées. Rate Limiter est l'anomalie de la liste : ses `RateLimiterStrategyOptions` (namespace `Polly.RateLimiting`) sont une fine enveloppe autour du package séparé `System.Threading.RateLimiting`, plutôt qu'une implémentation native de Polly.

N'importe quel nombre de ces stratégies se compose dans un seul pipeline via des appels répétés à `.Add*()` sur le même builder.

## Retry, testé sans attendre

Le pipeline builder vous permet de fournir un `TimeProvider`, que les stratégies de Polly basées sur le temps (délais de retry, durées de circuit breaker, timeouts) lisent au lieu de l'horloge réelle. Les stratégies qui ne traitent pas de temps l'ignorent complètement.

```csharp
public sealed class RetryDemo
{
    private readonly ResiliencePipeline _pipeline;

    public RetryDemo(TimeProvider timeProvider)
    {
        _pipeline = new ResiliencePipelineBuilder
        {
            TimeProvider = timeProvider,
        }
        .AddRetry(new RetryStrategyOptions
        {
            MaxRetryAttempts = 2,
            Delay = TimeSpan.FromSeconds(1),
            BackoffType = DelayBackoffType.Constant,
        })
        .Build();
    }

    public Task<string> CallAsync(Func<CancellationToken, ValueTask<string>> operation, CancellationToken cancellationToken = default) =>
        _pipeline.ExecuteAsync(operation, cancellationToken).AsTask();
}
```

En venant de `Policy.Handle<HttpRequestException>()` en v7, la question évidente est de savoir où va l'équivalent ici. `RetryStrategyOptions` a un prédicat `ShouldHandle` exactement pour ça, et le `RetryDemo` ci-dessus ne le définit pas volontairement : non défini, il gère par défaut n'importe quelle exception sauf `OperationCanceledException`. Le restreindre à des types d'exception précis se fait avec `ShouldHandle = new PredicateBuilder().Handle<HttpRequestException>()`, la même forme de prédicat utilisée pour le circuit breaker ci-dessous.

Dans les tests, ce `TimeProvider` est un `FakeTimeProvider` issu de `Microsoft.Extensions.TimeProvider.Testing` :

```csharp
var timeProvider = new FakeTimeProvider();
var demo = new RetryDemo(timeProvider);
var attempts = 0;

var callTask = demo.CallAsync(_ =>
{
    attempts++;
    if (attempts < 3) throw new InvalidOperationException("flaky");
    return ValueTask.FromResult("ok");
});

for (var i = 0; i < 2; i++)
{
    await Task.Delay(10); // laisse la continuation du pipeline enregistrer son timer de délai
    timeProvider.Advance(TimeSpan.FromSeconds(1));
}

var result = await callTask;
```

Deux délais complets d'une seconde, compressés dans un test qui s'exécute en 63ms. Le `Task.Delay(10)` est une attente réelle, petite : la continuation du retry a besoin d'un vrai tour du scheduler asynchrone pour enregistrer son timer de délai avant que `Advance()` n'ait quoi que ce soit à avancer. Passez-le, et l'avancée peut dépasser le pipeline et ne rien faire. Les 10ms en eux-mêmes ne sont pas l'essentiel, et ce n'est pas un chiffre à copier tel quel dans chaque test ; ce qui compte, c'est de céder le tour assez longtemps pour que le pipeline programme son timer avant d'avancer au-delà, et le plus petit yield fiable peut varier selon le scénario.

## Circuit breaker, vérifié par état plutôt que par exception

Un circuit breaker au-dessus d'une dépendance peu fiable, avec son fournisseur d'état exposé directement plutôt que déduit en attrapant la bonne exception :

```csharp
public sealed class CircuitBreakerDemo
{
    private readonly ResiliencePipeline _pipeline;

    public CircuitBreakerStateProvider StateProvider { get; } = new();

    public CircuitBreakerDemo(TimeProvider timeProvider)
    {
        _pipeline = new ResiliencePipelineBuilder
        {
            TimeProvider = timeProvider,
        }
        .AddCircuitBreaker(new CircuitBreakerStrategyOptions
        {
            FailureRatio = 0.5,
            MinimumThroughput = 4,
            SamplingDuration = TimeSpan.FromSeconds(10),
            BreakDuration = TimeSpan.FromSeconds(5),
            ShouldHandle = new PredicateBuilder().Handle<InvalidOperationException>(),
            StateProvider = StateProvider,
        })
        .Build();
    }

    public Task<string> CallAsync(Func<CancellationToken, ValueTask<string>> operation, CancellationToken cancellationToken = default) =>
        _pipeline.ExecuteAsync(operation, cancellationToken).AsTask();
}
```

Le test envoie assez d'échecs pour franchir `MinimumThroughput` avec un taux d'échec de 100%, confirme que le circuit s'est ouvert, confirme qu'un circuit ouvert refuse même d'invoquer le délégué, puis avance directement au-delà de `BreakDuration` pour confirmer la reprise :

```csharp
for (var i = 0; i < 4; i++)
{
    await Assert.ThrowsAsync<InvalidOperationException>(() =>
        demo.CallAsync(_ => throw new InvalidOperationException("down")));
}

Assert.Equal(CircuitState.Open, demo.StateProvider.CircuitState);

timeProvider.Advance(TimeSpan.FromSeconds(5)); // BreakDuration, sans attente réelle

var result = await demo.CallAsync(_ => ValueTask.FromResult("ok"));
Assert.Equal(CircuitState.Closed, demo.StateProvider.CircuitState);
```

Cinq secondes simulées de reprise, vérifiées en lisant `CircuitState.Closed` directement, en 20ms.

## Là où `FakeTimeProvider` cesse d'être pratique

Toutes les interactions temporelles ne valent pas la peine d'être simulées. Une stratégie `Timeout` met en course une opération en cours contre un timer construit à partir du même `TimeProvider` ; pour tester cette course de façon déterministe, l'opération elle-même devrait aussi être pilotée par l'horloge factice, ce qui signifie que l'entrelacement exact que le test contrôle ne ressemble plus du tout au code testé.

La démo d'ordonnancement du repo compagnon teste cela honnêtement plutôt que de l'éluder : de petits délais *réels*, de l'ordre de dizaines de millisecondes, plutôt qu'une horloge factice. C'est le seul endroit du repo où `FakeTimeProvider` n'est pas utilisé, et la raison vaut la peine d'être énoncée clairement plutôt que passée sous silence : certaines interactions temporelles sont véritablement plus difficiles à simuler qu'à simplement exécuter rapidement pour de vrai.

Cette démo existe pour prouver un point précis et vérifié sur l'ordre des stratégies. Construire les deux mêmes stratégies, Retry et Timeout, dans l'ordre inverse produit un comportement différent :

```csharp
// Retry à l'extérieur, Timeout à l'intérieur : chaque tentative a son propre budget
new ResiliencePipelineBuilder { TimeProvider = timeProvider }
    .AddRetry(retryOptions)
    .AddTimeout(perAttemptTimeout)
    .Build();

// Timeout à l'extérieur, Retry à l'intérieur : un seul délai couvre chaque tentative et chaque pause combinés
new ResiliencePipelineBuilder { TimeProvider = timeProvider }
    .AddTimeout(overallTimeout)
    .AddRetry(retryOptions)
    .Build();
```

| Pipeline | Le timeout s'applique à | Résultat |
|---|---|---|
| Retry à l'extérieur, Timeout à l'intérieur | Chaque tentative individuellement | Chaque retry reçoit une fenêtre de timeout neuve |
| Timeout à l'extérieur, Retry à l'intérieur | L'ensemble du pipeline | Un seul délai couvre chaque tentative et chaque pause combinés |

Selon la [documentation des pipelines de Polly](https://www.pollydocs.org/pipelines/index.html), la première forme donne à chaque tentative de retry sa propre fenêtre de timeout ; si une tentative expire, la stratégie de retry l'intercepte et la tentative suivante démarre avec une horloge neuve. La seconde forme place un seul délai global sur toute la séquence ; si ce délai s'écoule en plein retry, le pipeline entier est annulé, même si la stratégie de retry avait encore des tentatives disponibles. Les tests du repo compagnon prouvent les deux directions avec des chiffres réels : un timeout interne de 30ms laisse les 3 tentatives se terminer individuellement (215ms au total, incluant deux délais réels), tandis qu'un délai externe de 70ms coupe une séquence de 5 retries après 2-3 tentatives au lieu des environ 150ms qu'il faudrait pour l'épuiser naturellement.

C'est la même leçon que [l'ordre des middlewares de Microsoft.Extensions.AI](/blog/66-microsoft-extensions-ai-ichatclient) a déjà enseignée sur ce blog, appliquée à un pipeline différent : ce que vous composez compte moins que l'ordre dans lequel vous le composez.

## La version que presque tout le monde utilise réellement

La plupart du code .NET ne construit pas à la main un `ResiliencePipeline` pour chaque appel `HttpClient`. `AddStandardResilienceHandler()` de `Microsoft.Extensions.Http.Resilience` câble un pipeline pré-composé (rate limiter, un timeout global, retry, circuit breaker, et un timeout par tentative) directement sur `IHttpClientBuilder` :

```csharp
services.AddHttpClient("my-client")
    .AddStandardResilienceHandler();
```

Cinq des six stratégies de cet article, combinées en une seule ligne. La nomenclature elle-même, un timeout "total" à côté d'un timeout "attempt" séparé, est la même distinction extérieur/intérieur que la démo d'ordonnancement ci-dessus prouve avec des chiffres réels.

## Conclusion

L'API fluide `Policy` que la plupart des tutoriels Polly montrent encore n'est pas la façon dont la Polly actuelle fonctionne : le code écrit contre l'API `Policy` de v7 ne compile pas sans modification contre l'API `Polly.Core` de v8, parce que le pipeline qu'elle construit est une forme différente, pas simplement renommée. Ce que cette forme vous apporte : six stratégies composables avec une seule forme d'exécution, un point d'accroche `TimeProvider` qui transforme les tests de retry et de circuit breaker, d'attentes de plusieurs secondes, en millisecondes à un ou deux chiffres, et un modèle de pipeline assez précis pour que changer deux lignes d'ordre fasse toute la différence entre un timeout par tentative et un délai sur toute votre séquence de retry.
