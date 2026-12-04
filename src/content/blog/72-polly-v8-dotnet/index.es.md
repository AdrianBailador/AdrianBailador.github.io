---
title: "Polly v8 se reescribió desde cero. Esto es lo que cambió de verdad"
summary: "Polly v8 no se limitó a añadir funciones a la API fluida de policies de v7. Sustituyó todo el modelo: Policy.Handle<T>() e IAsyncPolicy han desaparecido, y cada estrategia (retry, circuit breaker, timeout, fallback, hedging, rate limiting) ahora se compone a través de un único ResiliencePipelineBuilder. Esto es lo que cambió, las seis estrategias integradas, y cómo testear retries y circuit breakers sin esperar delays reales."
date: "2026-10-03"
tags: ["dotnet", "csharp", "polly", "resilience", "testing"]
heroImage: "hero.png"
---

![Polly v8 se reescribió desde cero. Esto es lo que cambió de verdad – por Adrian Bailador Panero](hero.png)

Polly apareció brevemente en [un post anterior sobre modernizar una base de código empresarial legacy](/blog/63-modernising-enterprise-dotnet) en este blog, cableando resiliencia en un conjunto de llamadas externas que antes fallaban con nada más que un try/catch desnudo. Merecía más espacio que una sección dentro de un post mayor, porque v8 no fue una actualización incremental de v7. No se limitó a añadir funciones a la API fluida de `Policy`: introdujo un modelo de resiliencia distinto, construido alrededor de un único pipeline de estrategias componibles en lugar de un objeto policy por cada preocupación.

Si aprendiste Polly con `Policy.Handle<SomeException>().WaitAndRetryAsync(...)`, devolviendo un `IAsyncPolicy` que esperabas directamente, nada de eso existe en el Polly actual. Cada estrategia (retry, circuit breaker, timeout, fallback, hedging, rate limiting) ahora se compone a través de un único `ResiliencePipelineBuilder`, produciendo un `ResiliencePipeline` que ejecutas una vez. Este post cubre qué cambió, las estrategias que obtienes, y cómo testear las dos más delicadas (retry y circuit breaker) sin una suite de pruebas que espere delays reales.

## Código

Tres pipelines, cada uno con sus propias pruebas, son ejecutables en un repositorio complementario: [polly-v8-dotnet](https://github.com/AdrianBailador/polly-v8-dotnet). Las 6 pruebas pasan; ejecutada cinco veces seguidas mientras escribía este post, la suite terminó en 206-210ms cada vez. Fijado a `Polly.Core` 8.8.0.

## Qué cambió de verdad

El modelo de Polly v7 construía un objeto policy a través de una cadena fluida enraizada en una factory estática `Policy`, y ese objeto era lo que ejecutabas:

```csharp
// v7 - ya no es así como funciona Polly actualmente
IAsyncPolicy policy = Policy
    .Handle<HttpRequestException>()
    .WaitAndRetryAsync(3, attempt => TimeSpan.FromSeconds(attempt));

var result = await policy.ExecuteAsync(() => CallServiceAsync());
```

v8 sustituye el objeto policy por un pipeline construido a partir de estrategias nombradas, cada una configurada mediante su propio tipo de opciones:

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

La diferencia es más que sintaxis. Un `ResiliencePipeline` se construye una vez y se reutiliza; las estrategias se componen añadiéndolas al mismo builder en lugar de anidar llamadas de envoltura de policies; y cada estrategia comparte la misma forma de `ExecuteAsync` en vez de que cada tipo de policy tenga sus propias peculiaridades de ejecución. El vocabulario se traslada, pero no uno a uno: `Policy` se convierte en `ResiliencePipelineBuilder`, `IAsyncPolicy` se convierte en `ResiliencePipeline`, y `Policy.Handle<T>()` se convierte en un predicado `ShouldHandle` (construido con `new PredicateBuilder().Handle<T>()`) establecido en las propias opciones de cada estrategia. El código escrito contra la API `Policy` de v7 no compila sin cambios contra la API `Polly.Core` de v8; el pipeline hay que reconstruirlo alrededor de estrategias, no solo renombrarlo.

## Las seis estrategias

Según la [referencia de estrategias de la propia Polly](https://www.pollydocs.org/strategies/index.html), las seis estrategias integradas se dividen en dos grupos. Las estrategias reactivas responden a un fallo que ya ha ocurrido: [Retry](https://www.pollydocs.org/strategies/retry.html) reejecuta la operación tras un delay, [Circuit Breaker](https://www.pollydocs.org/strategies/circuit-breaker.html) deja de llamar a una dependencia durante un periodo una vez que los fallos cruzan un umbral, [Fallback](https://www.pollydocs.org/strategies/fallback.html) devuelve un valor alternativo o ejecuta una acción alternativa ante el fallo, y [Hedging](https://www.pollydocs.org/strategies/hedging.html) ejecuta intentos en paralelo y toma el que termine primero. Las estrategias proactivas evitan que un fallo tarde demasiado o consuma demasiado: [Timeout](https://www.pollydocs.org/strategies/timeout.html) garantiza que el llamante no espera más allá de un límite, y [Rate Limiter](https://www.pollydocs.org/strategies/rate-limiter.html) limita cuántas ejecuciones corren a la vez. Rate Limiter es la rareza de la lista: sus `RateLimiterStrategyOptions` (namespace `Polly.RateLimiting`) son un envoltorio fino sobre el paquete separado `System.Threading.RateLimiting` en lugar de una implementación nativa de Polly.

Cualquier número de estas se componen en un único pipeline mediante llamadas repetidas a `.Add*()` sobre el mismo builder.

## Retry, testeado sin esperar

El pipeline builder te permite proporcionar un `TimeProvider`, que las estrategias de Polly basadas en tiempo (delays de retry, duraciones de circuit breaker, timeouts) leen en lugar del reloj real. Las estrategias que no tratan con tiempo lo ignoran por completo.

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

Viniendo de `Policy.Handle<HttpRequestException>()` en v7, la pregunta obvia es dónde va el equivalente aquí. `RetryStrategyOptions` tiene un predicado `ShouldHandle` exactamente para eso, y `RetryDemo` de arriba no lo establece a propósito: sin fijarlo, por defecto maneja cualquier excepción excepto `OperationCanceledException`. Acotarlo a tipos de excepción concretos es tan simple como `ShouldHandle = new PredicateBuilder().Handle<HttpRequestException>()`, la misma forma de predicado usada para el circuit breaker de más abajo.

En las pruebas, ese `TimeProvider` es un `FakeTimeProvider` de `Microsoft.Extensions.TimeProvider.Testing`:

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
    await Task.Delay(10); // deja que la continuación del pipeline registre su temporizador de delay
    timeProvider.Advance(TimeSpan.FromSeconds(1));
}

var result = await callTask;
```

Dos delays completos de un segundo, comprimidos en una prueba que corre en 63ms. El `Task.Delay(10)` es una espera real, pequeña: la continuación del retry necesita un turno real del scheduler asíncrono para registrar su temporizador de delay antes de que `Advance()` tenga algo que adelantar. Sáltatelo y el avance puede adelantarse al pipeline y no hacer nada. El propio 10ms no es lo importante, y no es un número para copiar literalmente en cada prueba; lo que importa es cederle el turno el tiempo suficiente para que el pipeline programe su temporizador antes de avanzar más allá de él, y el yield mínimo fiable puede variar según el escenario.

## Circuit breaker, verificado por estado en vez de por excepción

Un circuit breaker sobre una dependencia poco fiable, con su proveedor de estado expuesto directamente en lugar de inferido capturando la excepción correcta:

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

La prueba envía suficientes fallos para cruzar `MinimumThroughput` con una tasa de fallo del 100%, confirma que el circuito se abrió, confirma que un circuito abierto se niega incluso a invocar el delegado, y luego avanza directamente más allá de `BreakDuration` para confirmar la recuperación:

```csharp
for (var i = 0; i < 4; i++)
{
    await Assert.ThrowsAsync<InvalidOperationException>(() =>
        demo.CallAsync(_ => throw new InvalidOperationException("down")));
}

Assert.Equal(CircuitState.Open, demo.StateProvider.CircuitState);

timeProvider.Advance(TimeSpan.FromSeconds(5)); // BreakDuration, sin espera real

var result = await demo.CallAsync(_ => ValueTask.FromResult("ok"));
Assert.Equal(CircuitState.Closed, demo.StateProvider.CircuitState);
```

Cinco segundos simulados de recuperación, verificados leyendo `CircuitState.Closed` directamente, en 20ms.

## Donde `FakeTimeProvider` deja de ser práctico

No toda interacción de tiempo merece simularse. Una estrategia `Timeout` hace competir una operación en curso contra un temporizador construido a partir del mismo `TimeProvider`; para testear esa carrera de forma determinista, la propia operación también tendría que estar gobernada por el reloj falso, lo cual significa que el entrelazado exacto que la prueba controla deja de parecerse al código bajo prueba.

La demo de ordenación del repositorio complementario testea esto con honestidad en vez de rodearlo: delays *reales* pequeños, de decenas de milisegundos, en lugar de un reloj falso. Es el único lugar del repositorio donde no se usa `FakeTimeProvider`, y vale la pena decir el motivo claramente en lugar de pasarlo por alto: algunas interacciones de tiempo son genuinamente más difíciles de simular que de simplemente ejecutar rápido de verdad.

Esa demo existe para probar un punto concreto y verificado sobre el orden de las estrategias. Construir las mismas dos estrategias, Retry y Timeout, en orden inverso produce comportamientos distintos:

```csharp
// Retry fuera, Timeout dentro: cada intento tiene su propio presupuesto
new ResiliencePipelineBuilder { TimeProvider = timeProvider }
    .AddRetry(retryOptions)
    .AddTimeout(perAttemptTimeout)
    .Build();

// Timeout fuera, Retry dentro: un único plazo cubre cada intento y delay combinados
new ResiliencePipelineBuilder { TimeProvider = timeProvider }
    .AddTimeout(overallTimeout)
    .AddRetry(retryOptions)
    .Build();
```

| Pipeline | El timeout se aplica a | Resultado |
|---|---|---|
| Retry fuera, Timeout dentro | Cada intento individualmente | Cada retry obtiene una ventana de timeout nueva |
| Timeout fuera, Retry dentro | El pipeline completo | Un único plazo cubre cada intento y delay combinados |

Según la [documentación de pipelines de Polly](https://www.pollydocs.org/pipelines/index.html), la primera forma da a cada intento de retry su propia ventana de timeout; si un intento agota el tiempo, la estrategia de retry lo captura y el siguiente intento empieza con un reloj nuevo. La segunda forma pone un único plazo general sobre toda la secuencia; si ese plazo transcurre a mitad de un retry, el pipeline entero se cancela, aunque a la estrategia de retry le quedaran intentos. Las pruebas del repositorio complementario demuestran ambas direcciones con números reales: un timeout interno de 30ms deja que los 3 intentos corran hasta completarse individualmente (215ms en total, incluyendo dos delays reales), mientras que un plazo externo de 70ms corta una secuencia de 5 reintentos tras 2-3 intentos en vez de los aproximadamente 150ms que tardaría en agotarse de forma natural.

Esta es la misma lección que ya enseñó [el orden del middleware de Microsoft.Extensions.AI](/blog/66-microsoft-extensions-ai-ichatclient) en este blog, aplicada a un pipeline distinto: lo que compones importa menos que el orden en que lo compones.

## La versión que casi todo el mundo usa en realidad

La mayoría del código .NET no construye a mano un `ResiliencePipeline` para cada llamada de `HttpClient`. `AddStandardResilienceHandler()` de `Microsoft.Extensions.Http.Resilience` conecta un pipeline precompuesto (rate limiter, un timeout general, retry, circuit breaker, y un timeout por intento) directamente sobre `IHttpClientBuilder`:

```csharp
services.AddHttpClient("my-client")
    .AddStandardResilienceHandler();
```

Cinco de las seis estrategias de este post, combinadas en una línea. El propio nombrado, un timeout "total" junto a un timeout "attempt" separado, es la misma distinción exterior/interior que la demo de ordenación de arriba demuestra con números reales.

## Conclusión

La API fluida `Policy` que la mayoría de tutoriales de Polly todavía muestra no es cómo funciona la Polly actual: el código escrito contra la API `Policy` de v7 no compila sin cambios contra la API `Polly.Core` de v8, porque el pipeline que construye es una forma distinta, no solo renombrada. Lo que esa forma te da: seis estrategias componibles con una sola forma de ejecución, un gancho `TimeProvider` que convierte las pruebas de retry y circuit breaker de esperas de varios segundos en milisegundos de un dígito o de dos dígitos bajos, y un modelo de pipeline tan preciso que cambiar dos líneas de orden es toda la diferencia entre un timeout por intento y un plazo sobre toda tu secuencia de retry.
