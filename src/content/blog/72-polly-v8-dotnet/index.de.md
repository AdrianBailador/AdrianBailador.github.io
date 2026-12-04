---
title: "Polly v8 hat sich komplett neu geschrieben. Das hat sich wirklich geändert"
summary: "Polly v8 hat nicht einfach Features an die fluent Policy API von v7 angehängt. Es hat das gesamte Modell ersetzt: Policy.Handle<T>() und IAsyncPolicy sind weg, und jede Strategie (Retry, Circuit Breaker, Timeout, Fallback, Hedging, Rate Limiting) wird jetzt über einen einzigen ResiliencePipelineBuilder komponiert. Hier ist, was sich geändert hat, die sechs eingebauten Strategien, und wie man Retries und Circuit Breaker testet, ohne auf echte Delays zu warten."
date: "2026-10-03"
tags: ["dotnet", "csharp", "polly", "resilience", "testing"]
heroImage: "hero.png"
---

![Polly v8 hat sich komplett neu geschrieben. Das hat sich wirklich geändert – von Adrian Bailador Panero](hero.png)

Polly tauchte kurz in [einem früheren Beitrag über die Modernisierung einer historisch gewachsenen Enterprise-Codebasis](/blog/63-modernising-enterprise-dotnet) auf diesem Blog auf, wo es Resilienz in eine Reihe externer Aufrufe einbaute, die früher nur mit einem blanken try/catch scheiterten. Es verdiente mehr Raum als einen Abschnitt in einem größeren Beitrag, denn v8 war kein inkrementelles Update von v7. Es hat nicht einfach Features an die fluent `Policy`-API angehängt: Es hat ein anderes Resilienz-Modell eingeführt, aufgebaut um eine einzige Pipeline komponierbarer Strategien statt eines Policy-Objekts pro Anliegen.

Wer Polly mit `Policy.Handle<SomeException>().WaitAndRetryAsync(...)` gelernt hat und dabei ein `IAsyncPolicy` zurückbekam, das direkt awaited wurde — nichts davon existiert im aktuellen Polly. Jede Strategie (Retry, Circuit Breaker, Timeout, Fallback, Hedging, Rate Limiting) wird jetzt über einen einzigen `ResiliencePipelineBuilder` komponiert und erzeugt eine `ResiliencePipeline`, die man einmal ausführt. Dieser Beitrag behandelt, was sich geändert hat, welche Strategien es gibt, und wie man die zwei heikelsten (Retry und Circuit Breaker) testet, ohne eine Testsuite, die echte Delays abwartet.

## Code

Drei Pipelines, jede mit eigenen Tests, sind in einem begleitenden Repo lauffähig: [polly-v8-dotnet](https://github.com/AdrianBailador/polly-v8-dotnet). Alle 6 Tests laufen durch; fünfmal hintereinander ausgeführt während des Schreibens dieses Beitrags, war die Suite jedes Mal in 206-210ms fertig. Festgenagelt auf `Polly.Core` 8.8.0.

## Was sich wirklich geändert hat

Das Modell von Polly v7 baute ein Policy-Objekt über eine fluent Chain auf, verwurzelt in einer statischen `Policy`-Factory, und dieses Objekt war das, was man ausführte:

```csharp
// v7 - so funktioniert das aktuelle Polly nicht mehr
IAsyncPolicy policy = Policy
    .Handle<HttpRequestException>()
    .WaitAndRetryAsync(3, attempt => TimeSpan.FromSeconds(attempt));

var result = await policy.ExecuteAsync(() => CallServiceAsync());
```

v8 ersetzt das Policy-Objekt durch eine Pipeline, die aus benannten Strategien aufgebaut wird, jede konfiguriert über ihren eigenen Options-Typ:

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

Der Unterschied ist mehr als Syntax. Eine `ResiliencePipeline` wird einmal gebaut und wiederverwendet; Strategien werden komponiert, indem man sie demselben Builder hinzufügt, statt Policy-Wrap-Aufrufe zu verschachteln; und jede Strategie teilt dieselbe `ExecuteAsync`-Form, statt dass jeder Policy-Typ seine eigenen Ausführungseigenheiten hat. Das Vokabular übersetzt sich, aber nicht eins zu eins: `Policy` wird zu `ResiliencePipelineBuilder`, `IAsyncPolicy` wird zu `ResiliencePipeline`, und `Policy.Handle<T>()` wird zu einem `ShouldHandle`-Prädikat (gebaut mit `new PredicateBuilder().Handle<T>()`), das auf den eigenen Options jeder Strategie gesetzt wird. Code, der gegen die v7-`Policy`-API geschrieben wurde, kompiliert nicht unverändert gegen die v8-`Polly.Core`-API; die Pipeline muss um Strategien herum neu aufgebaut werden, nicht nur umbenannt.

## Die sechs Strategien

Laut [Pollys eigener Strategie-Referenz](https://www.pollydocs.org/strategies/index.html) teilen sich die sechs eingebauten Strategien in zwei Gruppen. Reaktive Strategien reagieren auf einen bereits eingetretenen Fehler: [Retry](https://www.pollydocs.org/strategies/retry.html) führt die Operation nach einer Verzögerung erneut aus, [Circuit Breaker](https://www.pollydocs.org/strategies/circuit-breaker.html) stoppt den Aufruf einer Abhängigkeit für eine Zeitspanne, sobald Fehler einen Schwellenwert überschreiten, [Fallback](https://www.pollydocs.org/strategies/fallback.html) gibt bei einem Fehler einen alternativen Wert zurück oder führt eine alternative Aktion aus, und [Hedging](https://www.pollydocs.org/strategies/hedging.html) startet parallele Versuche und nimmt den, der zuerst fertig wird. Proaktive Strategien verhindern, dass ein Fehler zu lange dauert oder zu viel verbraucht: [Timeout](https://www.pollydocs.org/strategies/timeout.html) garantiert, dass der Aufrufer nicht über ein Limit hinaus wartet, und [Rate Limiter](https://www.pollydocs.org/strategies/rate-limiter.html) begrenzt, wie viele Ausführungen gleichzeitig laufen. Rate Limiter ist der Ausreißer in der Liste: Seine `RateLimiterStrategyOptions` (Namespace `Polly.RateLimiting`) sind ein dünner Wrapper über das separate Paket `System.Threading.RateLimiting`, statt einer Polly-eigenen Implementierung.

Beliebig viele davon komponieren sich zu einer Pipeline über wiederholte `.Add*()`-Aufrufe auf demselben Builder.

## Retry, getestet ohne zu warten

Der Pipeline-Builder lässt einen einen `TimeProvider` angeben, den Pollys zeitbasierte Strategien (Retry-Delays, Circuit-Breaker-Dauern, Timeouts) statt der echten Uhr lesen. Strategien, die nicht mit Zeit zu tun haben, ignorieren ihn vollständig.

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

Wer von `Policy.Handle<HttpRequestException>()` aus v7 kommt, fragt sich naheliegend, wo das Äquivalent hier hingehört. `RetryStrategyOptions` hat genau dafür ein `ShouldHandle`-Prädikat, und das obige `RetryDemo` setzt es absichtlich nicht: unverändert behandelt es standardmäßig jede Exception außer `OperationCanceledException`. Es auf bestimmte Exception-Typen einzuschränken ist nur ein `ShouldHandle = new PredicateBuilder().Handle<HttpRequestException>()` entfernt — dieselbe Prädikatform, die unten beim Circuit Breaker verwendet wird.

In Tests ist dieser `TimeProvider` ein `FakeTimeProvider` aus `Microsoft.Extensions.TimeProvider.Testing`:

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
    await Task.Delay(10); // lässt die Continuation der Pipeline ihren Delay-Timer registrieren
    timeProvider.Advance(TimeSpan.FromSeconds(1));
}

var result = await callTask;
```

Zwei volle Ein-Sekunden-Delays, komprimiert in einen Test, der in 63ms läuft. Das `Task.Delay(10)` ist eine echte, kleine Wartezeit: Die Retry-Continuation braucht eine echte Runde des asynchronen Schedulers, um ihren Delay-Timer zu registrieren, bevor `Advance()` überhaupt etwas hat, das es vorspulen kann. Lässt man es weg, kann der Advance der Pipeline vorauslaufen und nichts bewirken. Die 10ms selbst sind nicht der Punkt und keine Zahl, die man wortwörtlich in jeden Test kopieren sollte; entscheidend ist, lange genug abzugeben, damit die Pipeline ihren Timer einplanen kann, bevor man daran vorbei vorspult, und das kleinste verlässliche Yield kann je nach Szenario unterschiedlich sein.

## Circuit Breaker, per Zustand statt per Exception verifiziert

Ein Circuit Breaker über eine unzuverlässige Abhängigkeit, mit seinem State Provider direkt exponiert statt durch Abfangen der richtigen Exception erschlossen:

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

Der Test schickt genug Fehler, um `MinimumThroughput` bei einer Fehlerquote von 100% zu überschreiten, bestätigt, dass der Circuit offen ist, bestätigt, dass ein offener Circuit sich weigert, den Delegate überhaupt aufzurufen, und spult dann direkt über `BreakDuration` hinaus vor, um die Erholung zu bestätigen:

```csharp
for (var i = 0; i < 4; i++)
{
    await Assert.ThrowsAsync<InvalidOperationException>(() =>
        demo.CallAsync(_ => throw new InvalidOperationException("down")));
}

Assert.Equal(CircuitState.Open, demo.StateProvider.CircuitState);

timeProvider.Advance(TimeSpan.FromSeconds(5)); // BreakDuration, ohne echtes Warten

var result = await demo.CallAsync(_ => ValueTask.FromResult("ok"));
Assert.Equal(CircuitState.Closed, demo.StateProvider.CircuitState);
```

Fünf simulierte Sekunden Erholung, verifiziert durch direktes Lesen von `CircuitState.Closed`, in 20ms.

## Wo `FakeTimeProvider` aufhört, praktikabel zu sein

Nicht jede Zeit-Interaktion lohnt sich zu simulieren. Eine `Timeout`-Strategie lässt eine laufende Operation gegen einen Timer antreten, der aus demselben `TimeProvider` gebaut ist; um dieses Wettrennen deterministisch zu testen, müsste die Operation selbst ebenfalls von der Fake-Uhr gesteuert werden, was bedeutet, dass die exakte Verschachtelung, die der Test kontrolliert, nicht mehr annähernd wie der getestete Code aussieht.

Die Ordering-Demo im begleitenden Repo testet das ehrlich statt es zu umgehen: kleine *echte* Verzögerungen, im zweistelligen Millisekundenbereich, statt einer Fake-Uhr. Es ist die einzige Stelle im Repo, an der `FakeTimeProvider` nicht verwendet wird, und der Grund lohnt sich, klar auszusprechen statt ihn zu übergehen: Manche Zeit-Interaktionen sind wirklich schwerer zu simulieren, als sie einfach in echt schnell laufen zu lassen.

Diese Demo existiert, um einen konkreten, verifizierten Punkt zur Strategie-Reihenfolge zu belegen. Dieselben zwei Strategien, Retry und Timeout, in umgekehrter Reihenfolge aufzubauen, erzeugt unterschiedliches Verhalten:

```csharp
// Retry außen, Timeout innen: jeder Versuch bekommt sein eigenes Budget
new ResiliencePipelineBuilder { TimeProvider = timeProvider }
    .AddRetry(retryOptions)
    .AddTimeout(perAttemptTimeout)
    .Build();

// Timeout außen, Retry innen: eine einzige Deadline deckt jeden Versuch und jedes Delay zusammen ab
new ResiliencePipelineBuilder { TimeProvider = timeProvider }
    .AddTimeout(overallTimeout)
    .AddRetry(retryOptions)
    .Build();
```

| Pipeline | Timeout gilt für | Ergebnis |
|---|---|---|
| Retry außen, Timeout innen | Jeden Versuch einzeln | Jeder Retry bekommt ein frisches Timeout-Fenster |
| Timeout außen, Retry innen | Die ganze Pipeline | Eine einzige Deadline deckt jeden Versuch und jedes Delay zusammen ab |

Laut [Pollys Pipeline-Dokumentation](https://www.pollydocs.org/pipelines/index.html) gibt die erste Form jedem Retry-Versuch sein eigenes Timeout-Fenster; läuft ein Versuch in den Timeout, fängt die Retry-Strategie das ab, und der nächste Versuch startet mit einer frischen Uhr. Die zweite Form legt eine einzige übergreifende Deadline über die gesamte Sequenz; verstreicht diese Deadline mitten in einem Retry, wird die gesamte Pipeline abgebrochen, selbst wenn der Retry-Strategie noch Versuche übrig geblieben wären. Die Tests im begleitenden Repo belegen beide Richtungen mit echten Zahlen: ein innerer 30ms-Timeout lässt alle 3 Versuche einzeln zu Ende laufen (215ms insgesamt, inklusive zweier echter Delays), während eine äußere 70ms-Deadline eine Sequenz von 5 Retries nach 2-3 Versuchen abschneidet, statt der rund 150ms, die sie natürlich zum Ausschöpfen bräuchte.

Das ist dieselbe Lehre, die [die Middleware-Reihenfolge von Microsoft.Extensions.AI](/blog/66-microsoft-extensions-ai-ichatclient) auf diesem Blog bereits vermittelt hat, angewandt auf eine andere Pipeline: Was man komponiert, zählt weniger als die Reihenfolge, in der man es komponiert.

## Die Version, die die meisten tatsächlich verwenden

Der meiste .NET-Code baut nicht für jeden `HttpClient`-Aufruf von Hand eine `ResiliencePipeline`. `AddStandardResilienceHandler()` aus `Microsoft.Extensions.Http.Resilience` verdrahtet eine vorgefertigte Pipeline (Rate Limiter, ein Gesamt-Timeout, Retry, Circuit Breaker und ein Timeout pro Versuch) direkt mit `IHttpClientBuilder`:

```csharp
services.AddHttpClient("my-client")
    .AddStandardResilienceHandler();
```

Fünf der sechs Strategien aus diesem Beitrag, kombiniert in einer Zeile. Schon die Namensgebung — ein "Total"-Timeout neben einem separaten "Attempt"-Timeout — ist dieselbe äußere/innere Unterscheidung, die die Ordering-Demo oben mit echten Zahlen belegt.

## Fazit

Die fluent `Policy`-API, die die meisten Polly-Tutorials noch zeigen, ist nicht, wie das aktuelle Polly funktioniert: Code, der gegen die v7-`Policy`-API geschrieben wurde, kompiliert nicht unverändert gegen die v8-`Polly.Core`-API, weil die Pipeline, die sie baut, eine andere Form hat — nicht nur eine umbenannte. Was diese Form einem bringt: sechs komponierbare Strategien mit einer einzigen Ausführungsform, ein `TimeProvider`-Hook, der Retry- und Circuit-Breaker-Tests von mehrsekündigen Wartezeiten auf ein- oder niedrig-zweistellige Millisekunden verkürzt, und ein Pipeline-Modell, das präzise genug ist, dass der Unterschied zweier Zeilen Reihenfolge der gesamte Unterschied zwischen einem Timeout pro Versuch und einer Deadline über die ganze Retry-Sequenz ist.
