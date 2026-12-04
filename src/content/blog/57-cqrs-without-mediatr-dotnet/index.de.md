---
title: "CQRS ohne MediatR: Handgebaute Command- und Query-Handler in .NET"
summary: "MediatR ist auf ein kommerzielles Lizenzmodell umgestiegen, und die halbe .NET-Welt sucht seitdem nach einem Ausweg. Die gute Nachricht: CQRS war nie an MediatR gebunden. So baut man saubere, testbare Command- und Query-Handler allein mit dem eingebauten DI-Container."
date: "2026-05-04"
tags: ["dotnet", "csharp", "architecture", "cqrs", "patterns", "aspnetcore"]
---

![CQRS Without MediatR: Hand-Rolled Command and Query Handlers in .NET – by Adrian Bailador Panero](cqrs-without-mediatr.png)

Jahrelang begann jedes neue .NET-Projekt mit demselben Ritual: `dotnet add package MediatR`. Die Bibliothek wurde in der .NET-Community so sehr zum Synonym für CQRS, dass viele Entwickler kaum hätten sagen können, wo das Pattern aufhört und wo das Paket anfängt.

Dann wechselte MediatR auf eine kommerzielle Lizenz. Plötzlich stellte sich jedem Team, das seine Architektur darum herum aufgebaut hatte, dieselbe Frage: *Brauchen wir das überhaupt?*

Das ist keine Kritik an MediatR oder an Jimmy Bogard — die Bibliothek hat geprägt, wie eine ganze Generation von .NET-Entwicklern über Handler, Pipelines und saubere Trennung von Verantwortlichkeiten denkt, und die Community schuldet ihm viel. Die Lizenzänderung ist nur ein Anlass, einmal nachzusehen, was darunterliegt — und festzustellen, wie wenig davon überhaupt eine Bibliothek sein muss.

Die meisten Teams brauchen MediatR nicht. CQRS ist ein Pattern, keine Bibliothek — und der DI-Container von .NET bringt alles mit, um es sauber umzusetzen. Dieser Artikel zeigt, wie.

## Was CQRS wirklich ist

Command Query Responsibility Segregation besteht aus zwei Teilen:

1. **Commands** ändern Zustand. Sie haben Seiteneffekte. Sie können ein Ergebnis zurückgeben, aber ihr primärer Zweck ist es, das System zu verändern.
2. **Queries** lesen Zustand. Sie haben keine Seiteneffekte. Sie geben Daten zurück, und nichts sonst.

Das ist alles. Alles Weitere — der Dispatcher, die Handler, die Pipeline-Behaviors — ist Implementierungsdetail. Nichts davon erfordert eine Bibliothek.

MediatR wurde zum Standard, weil es bequem war: Handler-Discovery, ein Dispatcher und eine Behavior-Pipeline in drei Zeilen `Program.cs`. Aber jedes dieser Dinge sind etwa zehn Zeilen Code, und sie selbst zu schreiben gibt einem etwas, das MediatR nie konnte: volle Kontrolle über die Abstraktion.

## Die minimale Abstraktion

Beginnen Sie mit zwei Interface-Familien. Eine für Commands, eine für Queries.

```csharp
// Marker interfaces — they exist only for the type system
public interface ICommand { }
public interface ICommand<TResult> { }

public interface IQuery<TResult> { }

// Handlers
public interface ICommandHandler<TCommand>
    where TCommand : ICommand
{
    Task HandleAsync(TCommand command, CancellationToken ct = default);
}

public interface ICommandHandler<TCommand, TResult>
    where TCommand : ICommand<TResult>
{
    Task<TResult> HandleAsync(TCommand command, CancellationToken ct = default);
}

public interface IQueryHandler<TQuery, TResult>
    where TQuery : IQuery<TResult>
{
    Task<TResult> HandleAsync(TQuery query, CancellationToken ct = default);
}
```

Fünf Interfaces. Keine externen Abhängigkeiten. Keine Reflection-Magie. Der Compiler erzwingt die Beziehung zwischen Commands, Queries und ihren Handlern.

Eine Anmerkung zu den leeren Interfaces `ICommand` und `IQuery`: Manche Entwickler halten Marker-Interfaces für ein Anti-Pattern, und in vielen Fällen haben sie recht — ein Attribut oder eine Namenskonvention reicht meist aus. Hier verdienen sie sich ihren Platz. Sie geben dem Assembly-Scanner einen eindeutigen Ankerpunkt (`AssignableTo(typeof(ICommand<>))` ist ohne sie unmöglich), und sie erlauben es dem Dispatcher, seine generischen Parameter einzuschränken, sodass Missbrauch zu einem Compile-Fehler wird statt zu einem Laufzeitfehler. Sie sind keine Dekoration — sie sind der Typsystem-Vertrag, der alles andere typsicher macht.

Ein konkreter Command und sein Handler sehen so aus:

```csharp
public record CreateOrder(string CustomerEmail, List<OrderLine> Lines) : ICommand<OrderId>;

public class CreateOrderHandler : ICommandHandler<CreateOrder, OrderId>
{
    private readonly IOrderRepository _orders;
    private readonly IEventBus _events;

    public CreateOrderHandler(IOrderRepository orders, IEventBus events)
    {
        _orders = orders;
        _events = events;
    }

    public async Task<OrderId> HandleAsync(CreateOrder command, CancellationToken ct = default)
    {
        var order = Order.Create(command.CustomerEmail, command.Lines);

        await _orders.SaveAsync(order, ct);
        await _events.PublishAsync(new OrderCreated(order.Id), ct);

        return order.Id;
    }
}
```

Und eine Query:

```csharp
public record GetOrderById(Guid OrderId) : IQuery<OrderDto?>;

public class GetOrderByIdHandler : IQueryHandler<GetOrderById, OrderDto?>
{
    private readonly IOrderReadModel _reads;

    public GetOrderByIdHandler(IOrderReadModel reads)
    {
        _reads = reads;
    }

    public Task<OrderDto?> HandleAsync(GetOrderById query, CancellationToken ct = default)
        => _reads.GetByIdAsync(query.OrderId, ct);
}
```

Das ist das ganze Pattern. Alles ab hier ist Verkabelung.

## Der Dispatcher

Der Dispatcher löst den passenden Handler für einen gegebenen Command oder eine Query auf und ruft ihn auf. Er existiert, damit Aufrufer nicht jeden Handler injizieren müssen, den sie benutzen wollen — sie injizieren einen einzigen Dispatcher und schicken Nachrichten durch ihn.

```csharp
public interface ICommandDispatcher
{
    Task SendAsync(ICommand command, CancellationToken ct = default);
    Task<TResult> SendAsync<TResult>(ICommand<TResult> command, CancellationToken ct = default);
}

public interface IQueryDispatcher
{
    Task<TResult> SendAsync<TResult>(IQuery<TResult> query, CancellationToken ct = default);
}
```

Die Implementierung ist kurz. Sie nutzt den Laufzeittyp der Nachricht, um den richtigen Handler im DI-Container zu finden.

```csharp
public class CommandDispatcher : ICommandDispatcher
{
    private readonly IServiceProvider _provider;

    public CommandDispatcher(IServiceProvider provider)
    {
        _provider = provider;
    }

    public Task SendAsync(ICommand command, CancellationToken ct = default)
    {
        var handlerType = typeof(ICommandHandler<>).MakeGenericType(command.GetType());
        dynamic handler = _provider.GetRequiredService(handlerType);
        return handler.HandleAsync((dynamic)command, ct);
    }

    public Task<TResult> SendAsync<TResult>(ICommand<TResult> command, CancellationToken ct = default)
    {
        var handlerType = typeof(ICommandHandler<,>)
            .MakeGenericType(command.GetType(), typeof(TResult));
        dynamic handler = _provider.GetRequiredService(handlerType);
        return handler.HandleAsync((dynamic)command, ct);
    }
}

public class QueryDispatcher : IQueryDispatcher
{
    private readonly IServiceProvider _provider;

    public QueryDispatcher(IServiceProvider provider)
    {
        _provider = provider;
    }

    public Task<TResult> SendAsync<TResult>(IQuery<TResult> query, CancellationToken ct = default)
    {
        var handlerType = typeof(IQueryHandler<,>)
            .MakeGenericType(query.GetType(), typeof(TResult));
        dynamic handler = _provider.GetRequiredService(handlerType);
        return handler.HandleAsync((dynamic)query, ct);
    }
}
```

Die `dynamic`-Aufrufe sind der Trick. Ohne sie bräuchte man Reflection (`MethodInfo.Invoke`), mit ähnlichen Kosten — aber `dynamic` hält den Code lesbar und cacht den Call-Site nach dem ersten Aufruf.

Wer `dynamic` ganz vermeiden will, kommt mit einer zusätzlichen Methode pro generischer Arität über `MethodInfo.Invoke` aus. Der Performance-Unterschied ist für alles außer heißen Schleifen vernachlässigbar, und CQRS-Handler sind keine heiße Schleife. Seit .NET 8 ist der JIT-Compiler bemerkenswert gut im Devirtualisieren und Inlinen generischen Dispatches — die "handgebaute" Version performt für die große Mehrheit der Anwendungen identisch zu MediatR, was ein weiterer Grund ist, sich davon nicht abschrecken zu lassen, das selbst zu schreiben.

Eine Feinheit, die im Dispatcher-Code erwähnenswert ist: `command.GetType()` liefert den *Laufzeittyp* der Command-Instanz. Baut man eine Command-Hierarchie, in der eine abgeleitete Klasse durch die Pipeline geschickt wird, aber nur ein Handler für den Basistyp registriert ist, schlägt die Auflösung zur Laufzeit fehl — der Container sucht nach einem Handler für den konkreten Typ. In der Praxis ist das selten ein Problem, weil Commands meist versiegelte `record`-Typen sind, aber es lohnt sich, das zu wissen, falls man jemals Handler über Command-Varianten hinweg teilen möchte.

## Alles verdrahten

Sie brauchen drei Dinge in `Program.cs`:

1. Die Dispatcher registrieren
2. Alle Handler registrieren
3. (Optional) Pipeline-Behaviors registrieren

Manuelle Registrierung funktioniert für kleine Projekte:

```csharp
builder.Services.AddScoped<ICommandDispatcher, CommandDispatcher>();
builder.Services.AddScoped<IQueryDispatcher, QueryDispatcher>();

builder.Services.AddScoped<ICommandHandler<CreateOrder, OrderId>, CreateOrderHandler>();
builder.Services.AddScoped<IQueryHandler<GetOrderById, OrderDto?>, GetOrderByIdHandler>();
// ...eine Zeile pro Handler
```

Das funktioniert, aber für eine echte Codebasis wollen Sie Auto-Registrierung. Der sauberste Weg ist [Scrutor](https://github.com/khellang/Scrutor), das Assembly-Scanning zum Standard-DI-Container hinzufügt.

```csharp
builder.Services.AddScoped<ICommandDispatcher, CommandDispatcher>();
builder.Services.AddScoped<IQueryDispatcher, QueryDispatcher>();

builder.Services.Scan(scan => scan
    .FromAssemblyOf<CreateOrder>()
    .AddClasses(c => c.AssignableTo(typeof(ICommandHandler<>)))
        .AsImplementedInterfaces()
        .WithScopedLifetime()
    .AddClasses(c => c.AssignableTo(typeof(ICommandHandler<,>)))
        .AsImplementedInterfaces()
        .WithScopedLifetime()
    .AddClasses(c => c.AssignableTo(typeof(IQueryHandler<,>)))
        .AsImplementedInterfaces()
        .WithScopedLifetime());
```

Drei Scan-Blöcke, und jeder Handler im Projekt ist registriert. Einen neuen Handler hinzuzufügen bedeutet, die Klasse zu schreiben — keine Änderung an `Program.cs` nötig.

Wer keine Abhängigkeit zu Scrutor will, kann manuell per Reflection scannen:

```csharp
public static IServiceCollection AddCqrsHandlers(this IServiceCollection services, Assembly assembly)
{
    var handlerInterfaces = new[]
    {
        typeof(ICommandHandler<>),
        typeof(ICommandHandler<,>),
        typeof(IQueryHandler<,>)
    };

    var handlerTypes = assembly.GetTypes()
        .Where(t => !t.IsAbstract && !t.IsInterface)
        .SelectMany(t => t.GetInterfaces()
            .Where(i => i.IsGenericType && handlerInterfaces.Contains(i.GetGenericTypeDefinition()))
            .Select(i => new { Implementation = t, Service = i }));

    foreach (var handler in handlerTypes)
        services.AddScoped(handler.Service, handler.Implementation);

    return services;
}
```

Einmal aufrufen: `builder.Services.AddCqrsHandlers(typeof(CreateOrder).Assembly);`. Rund dreißig Zeilen Code, die eine ganze Abhängigkeit ersetzen.

## Pipeline-Behaviors ohne Magie

Hier glauben die meisten, MediatR zu brauchen. Tun sie nicht. Das Decorator-Pattern plus Scrutor liefert dasselbe, ohne Überraschungen.

Angenommen, jeder Command soll geloggt und validiert werden. Definieren Sie die Behaviors als Decorators von `ICommandHandler<,>`:

```csharp
public class LoggingCommandHandler<TCommand, TResult> : ICommandHandler<TCommand, TResult>
    where TCommand : ICommand<TResult>
{
    private readonly ICommandHandler<TCommand, TResult> _inner;
    private readonly ILogger<TCommand> _logger;

    public LoggingCommandHandler(ICommandHandler<TCommand, TResult> inner, ILogger<TCommand> logger)
    {
        _inner = inner;
        _logger = logger;
    }

    public async Task<TResult> HandleAsync(TCommand command, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        _logger.LogInformation("Handling {Command}", typeof(TCommand).Name);

        try
        {
            var result = await _inner.HandleAsync(command, ct);
            _logger.LogInformation("Handled {Command} in {Elapsed}ms", typeof(TCommand).Name, sw.ElapsedMilliseconds);
            return result;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed handling {Command} after {Elapsed}ms", typeof(TCommand).Name, sw.ElapsedMilliseconds);
            throw;
        }
    }
}

public class ValidationCommandHandler<TCommand, TResult> : ICommandHandler<TCommand, TResult>
    where TCommand : ICommand<TResult>
{
    private readonly ICommandHandler<TCommand, TResult> _inner;
    private readonly IEnumerable<IValidator<TCommand>> _validators;

    public ValidationCommandHandler(
        ICommandHandler<TCommand, TResult> inner,
        IEnumerable<IValidator<TCommand>> validators)
    {
        _inner = inner;
        _validators = validators;
    }

    public async Task<TResult> HandleAsync(TCommand command, CancellationToken ct = default)
    {
        var failures = _validators
            .Select(v => v.Validate(command))
            .SelectMany(r => r.Errors)
            .Where(e => e is not null)
            .ToList();

        if (failures.Count != 0)
            throw new ValidationException(failures);

        return await _inner.HandleAsync(command, ct);
    }
}
```

Verdrahten Sie sie mit `Scrutor.Decorate`:

```csharp
builder.Services.Decorate(typeof(ICommandHandler<,>), typeof(ValidationCommandHandler<,>));
builder.Services.Decorate(typeof(ICommandHandler<,>), typeof(LoggingCommandHandler<,>));
```

Die Reihenfolge zählt: Der letzte `Decorate`-Aufruf bildet die äußerste Schicht. Mit der obigen Konfiguration läuft jeder Command durch `Logging → Validation → eigentlicher Handler`.

Der Vorteil gegenüber MediatRs `IPipelineBehavior` ist, dass man genau sieht, was passiert. Es gibt kein verstecktes `next()`-Delegate hinter einem generischen Typ — nur einfache Decorators mit sichtbaren Abhängigkeiten im Konstruktor.

## Den Dispatcher in Minimal APIs überspringen

Eine Frage, die es wert ist, gestellt zu werden: Brauchen Sie den Dispatcher überhaupt?

Mit Minimal APIs ist der Endpoint-Handler bereits eine Funktion mit Zugriff auf DI. Sie können den Command-Handler direkt injizieren:

```csharp
app.MapPost("/orders", async (
    CreateOrder command,
    ICommandHandler<CreateOrder, OrderId> handler,
    CancellationToken ct) =>
{
    var orderId = await handler.HandleAsync(command, ct);
    return Results.Created($"/orders/{orderId.Value}", new { orderId });
});

app.MapGet("/orders/{id:guid}", async (
    Guid id,
    IQueryHandler<GetOrderById, OrderDto?> handler,
    CancellationToken ct) =>
{
    var dto = await handler.HandleAsync(new GetOrderById(id), ct);
    return dto is null ? Results.NotFound() : Results.Ok(dto);
});
```

Kein Dispatcher, kein `dynamic`, keine Typauflösung zur Laufzeit. Der Compiler weiß genau, welcher Handler injiziert wird. Decorators greifen weiterhin, da sie das registrierte Handler-Interface umschließen.

Wann verdient sich der Dispatcher seinen Platz? Wenn Sie Aufrufer haben, die den konkreten Command-Typ zur Compile-Zeit nicht kennen — Background-Worker, die von einer Queue lesen, Retry-Pipelines oder generische API-Endpoints, die einen JSON-Envelope auf einen Command abbilden. Bei typisierten Endpoints ist direkte Injektion einfacher und schneller.

Eine vernünftige Grundregel: Verzichten Sie in der Web-Schicht auf den Dispatcher, behalten Sie ihn für Infrastruktur-Code, der mit Message-Envelopes umgeht.

## Was Sie ohne MediatR verlieren

Hier lohnt sich Ehrlichkeit:

**Notification-Publishing.** MediatRs `IPublisher` lässt ein Event an mehrere Handler fächern. Wenn Sie das brauchen, schreiben Sie es — etwa zwanzig Zeilen.

```csharp
public interface IDomainEventPublisher
{
    Task PublishAsync<TEvent>(TEvent @event, CancellationToken ct = default)
        where TEvent : IDomainEvent;
}

public class DomainEventPublisher : IDomainEventPublisher
{
    private readonly IServiceProvider _provider;

    public DomainEventPublisher(IServiceProvider provider) => _provider = provider;

    public async Task PublishAsync<TEvent>(TEvent @event, CancellationToken ct = default)
        where TEvent : IDomainEvent
    {
        var handlers = _provider.GetServices<IDomainEventHandler<TEvent>>();
        foreach (var handler in handlers)
            await handler.HandleAsync(@event, ct);
    }
}
```

**Streaming Requests.** `IStreamRequestHandler` gibt `IAsyncEnumerable` zurück. Wer Streaming braucht, definiert dafür ein Interface. Die meisten Anwendungen brauchen das nicht.

**Vertrautheit in der Community.** Neue Entwickler erkennen MediatR sofort. Eine eigene Abstraktion bedeutet einen Absatz im README.

Was Sie gewinnen: keine Drittanbieter-Abhängigkeit, keine Lizenzsorgen, kein Upgrade-Tretmühle, volle Transparenz darüber, wie Nachrichten vom Sender zum Handler gelangen. Für die meisten Projekte ist das ein fairer Tausch.

## Häufige Fehler

### Fehler 1: CQRS als zwei Datenbanken behandeln

CQRS erfordert keine getrennten Lese- und Schreibmodelle, keine getrennten Datenbanken und keine Eventual Consistency. Das sind Entscheidungen, die *auf* CQRS aufgesetzt werden *können*, aber das Pattern selbst betrifft nur die Trennung von Commands und Queries auf Code-Ebene.

Sie können eine einzige Datenbank, ein einziges ORM, einen einzigen Satz Tabellen haben und trotzdem von der Trennung profitieren. `CreateOrderHandler` schreibt über EF Core; `GetOrderByIdHandler` liest über Dapper. Gleiche Datenbank, unterschiedliche Optimierungsstrategien.

### Fehler 2: Logik in Commands oder Queries packen

```csharp
// ❌ Command mit Logik
public record CreateOrder(...)
{
    public bool IsValid() => Lines.Count > 0 && CustomerEmail.Contains("@");
    public decimal CalculateTotal() => Lines.Sum(l => l.Price * l.Quantity);
}
```

Commands und Queries sind Nachrichten. Sie transportieren Daten; sie verarbeiten sie nicht. Alle Logik gehört in den Handler oder die Domäne. Wenn ein `record` anfängt, Methoden anzusammeln, haben Sie einen versteckten Service erschaffen.

### Fehler 3: Handler, die andere Handler aufrufen

```csharp
// ❌ Ein Handler ruft einen anderen Handler auf
public class CreateOrderHandler : ICommandHandler<CreateOrder, OrderId>
{
    private readonly ICommandDispatcher _dispatcher;

    public async Task<OrderId> HandleAsync(CreateOrder command, CancellationToken ct = default)
    {
        var customerId = await _dispatcher.SendAsync(new EnsureCustomerExists(command.CustomerEmail), ct);
        // ...
    }
}
```

So entstehen implizite Abhängigkeitsgraphen, die niemand mehr nachvollziehen kann. Wenn `CreateOrderHandler` sicherstellen muss, dass ein Kunde existiert, injizieren Sie `ICustomerService` und rufen eine Methode auf. Handler sollten Blätter im Aufrufbaum sein, keine Zweige.

### Fehler 4: Commands als DTOs wiederverwenden

Die Form, die von der API ankommt, ist selten die Form, die Ihr Handler akzeptieren sollte. Validieren, transformieren und *dann* den Command konstruieren:

```csharp
// ❌ Den Request-Body als Command behandeln
app.MapPost("/orders", (CreateOrderRequest req, ICommandDispatcher d) =>
    d.SendAsync(new CreateOrder(req.Email, req.Lines)));
```

Wenn `CreateOrderRequest` und `CreateOrder` am Ende identisch sind, ist das in Ordnung — aber sie dürfen auseinanderlaufen, und genau diese Fähigkeit macht das Pattern nützlich.

## Best Practices

**Halten Sie Commands und Queries flach.** Ein Command sollte ein `record` mit primitiven Feldern oder Value-Objects sein. Wenn Sie Domain-Entities darin verschachteln, schicken Sie Zustand über einen Command-Bus statt Identifikatoren.

**Ein Handler pro Command.** Mehrere Handler für denselben Command erzeugen Fragen zu Reihenfolge und Zuständigkeit, auf die es keine guten Antworten gibt. Brauchen Sie Fan-out, ist das ein Event, kein Command.

**Machen Sie Handler dünn.** Ein Handler orchestriert: Aggregate laden, Domain-Methode aufrufen, speichern, Events veröffentlichen. Die Domain-Methode erledigt die Arbeit. Wenn Ihr Handler 80 Zeilen Logik enthält, gehört diese Logik in die Domäne.

**Testen Sie Handler als Einheiten.** Handler sind leicht zu testen — es sind einfach Klassen mit Konstruktor-Abhängigkeiten. Mocken Sie das Repository, rufen Sie `HandleAsync` auf, prüfen Sie das Ergebnis und die Seiteneffekte.

```csharp
[Fact]
public async Task CreateOrderHandler_PersistsOrder_AndPublishesEvent()
{
    var orders = Substitute.For<IOrderRepository>();
    var events = Substitute.For<IEventBus>();
    var handler = new CreateOrderHandler(orders, events);

    var result = await handler.HandleAsync(new CreateOrder("a@b.com", [new OrderLine("SKU1", 1, 10)]));

    await orders.Received(1).SaveAsync(Arg.Any<Order>(), Arg.Any<CancellationToken>());
    await events.Received(1).PublishAsync(Arg.Any<OrderCreated>(), Arg.Any<CancellationToken>());
}
```

**Halten Sie den Dispatcher dumm.** Widerstehen Sie der Versuchung, Caching, Retries oder "intelligentes" Routing in den Dispatcher einzubauen. Das sind Decorators, als solche registriert. Die Aufgabe des Dispatchers ist, einen Handler zu finden und aufzurufen.

## Wann MediatR weiterhin Sinn ergibt

Die Lizenzänderung ist real, aber wenn Ihr Team bereits für die kommerzielle Lizenz zahlt und jahrelang Code darum herum aufgebaut hat, ist es selten die richtige Entscheidung, es wieder herauszureißen. Das Pattern ändert sich nicht — nur das Paket.

Es gibt auch legitime Alternativen, wenn Sie eine gepflegte Bibliothek wollen: [Wolverine](https://wolverine.netlify.app/), [Brighter](https://www.goparamore.io/) und [MassTransit](https://masstransit.io/) machen CQRS mit Extras (durable Messaging, Sagas, Transports). Ein Blick lohnt sich, wenn Sie Prozessgrenzen überschreiten.

Aber für die überwiegende Mehrheit der Monolithen und modularen Monolithen ist der Code in diesem Artikel das komplette Werkzeugset. Fünf Interfaces, zwei Dispatcher, eine Decorator-basierte Pipeline. Keine Drittanbieter-Abhängigkeit, keine Breaking Changes zum Nachverfolgen, keine Überraschungen darüber, wie Nachrichten ihre Handler erreichen.

## Fazit

CQRS war schon immer ein Pattern zur Trennung von Schreib- und Lesezugriffen, keine Bibliothek zum Routen von Nachrichten. Der kommerzielle Schwenk von MediatR war ein nützlicher Anstoß — er zwang Teams dazu, sich zu fragen, ob sie diese Indirektion wirklich brauchten, und viele stellten fest, dass sie es nicht taten.

Die handgebaute Version ist kein Downgrade. Es ist dasselbe Pattern mit sichtbarer Implementierung. Sie können jede Zeile lesen, wie ein Command seinen Handler erreicht. Sie können es im Debugger durchschreiten. Sie können es ändern, wenn sich Ihre Anforderungen ändern. Der DI-Container erledigt die Schwerarbeit; der Rest sind Interfaces und ein Decorator oder zwei.

Wenn Ihre Codebasis bereits MediatR hat und gut funktioniert, lassen Sie es dabei. Wenn Sie neu anfangen oder die Lizenz ein Problem ist, ist dies eine saubere Alternative — und Sie werden wahrscheinlich feststellen, dass explizite Handler ohnehin leichter nachzuvollziehen sind als ein generischer Mediator.

Das Pattern war nie das Paket. Das Paket war immer nur die Bequemlichkeit.

---

*Vollständiger Quellcode: [github.com/AdrianBailador/cqrs-without-mediatr-dotnet](https://github.com/AdrianBailador/cqrs-without-mediatr-dotnet)*

*Fragen oder Anmerkungen? Eröffnen Sie ein Issue auf [GitHub](https://github.com/AdrianBailador/cqrs-without-mediatr-dotnet/issues).*
