---
title: "CQRS sans MediatR : command et query handlers faits main en .NET"
summary: "MediatR est passé en licence commerciale et la moitié du monde .NET s'est mise à chercher une sortie. La bonne nouvelle : CQRS n'a jamais dépendu de MediatR. Voici comment construire des command et query handlers propres et testables en n'utilisant que le conteneur de DI intégré."
date: "2026-05-04"
tags: ["dotnet", "csharp", "architecture", "cqrs", "patterns", "aspnetcore"]
---

![CQRS Without MediatR: Hand-Rolled Command and Query Handlers in .NET – by Adrian Bailador Panero](cqrs-without-mediatr.png)

Pendant des années, démarrer un nouveau projet .NET signifiait le même rituel d'ouverture : `dotnet add package MediatR`. La librairie est devenue si synonyme de CQRS dans la communauté .NET que beaucoup de développeurs n'auraient pas su dire où s'arrêtait le pattern et où commençait le package.

Puis MediatR est passé en licence commerciale. D'un coup, toutes les équipes ayant construit leur architecture autour se sont posé la même question : *en avons-nous vraiment besoin ?*

Ceci n'est pas une critique de MediatR ni de Jimmy Bogard — la librairie a façonné la manière dont toute une génération de développeurs .NET pense les handlers, les pipelines et la séparation propre des responsabilités, et la communauté lui doit beaucoup. Le changement de licence est juste l'occasion de regarder ce qu'il y a dessous, et de constater combien peu de tout cela a réellement besoin d'être une librairie.

La plupart des équipes n'ont pas besoin de MediatR. CQRS est un pattern, pas une librairie — et le conteneur de DI de .NET a tout ce qu'il faut pour l'implémenter proprement. Cet article montre comment.

## Ce qu'est réellement CQRS

Command Query Responsibility Segregation comporte deux volets :

1. **Les commands** modifient l'état. Elles ont des effets de bord. Elles peuvent retourner un résultat, mais leur but premier est de modifier le système.
2. **Les queries** lisent l'état. Elles n'ont aucun effet de bord. Elles retournent des données, rien d'autre.

C'est tout. Tout le reste — le dispatcher, les handlers, les pipeline behaviors — relève du détail d'implémentation. Rien de tout cela n'exige une librairie.

La raison pour laquelle MediatR est devenu le choix par défaut, c'est la commodité : il offrait la découverte des handlers, un dispatcher et un pipeline de behaviors en trois lignes dans `Program.cs`. Mais chacune de ces choses représente une dizaine de lignes de code, et les écrire soi-même donne quelque chose que MediatR n'a jamais pu offrir : un contrôle total sur l'abstraction.

## L'abstraction minimale

Partez de deux familles d'interfaces. Une pour les commands, une pour les queries.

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

Cinq interfaces. Aucune dépendance externe. Aucune magie de reflection. Le compilateur impose la relation entre commands, queries et leurs handlers.

Une remarque sur les interfaces vides `ICommand` et `IQuery` : certains développeurs considèrent les marker interfaces comme un anti-pattern, et dans bien des cas ils ont raison — un attribut ou une convention de nommage suffit généralement. Ici, elles se justifient pleinement. Elles donnent au scanner d'assembly un point d'ancrage sans ambiguïté (`AssignableTo(typeof(ICommand<>))` est impossible sans elles), et elles permettent au dispatcher de contraindre ses paramètres génériques, de sorte qu'une mauvaise utilisation devienne une erreur de compilation plutôt qu'une erreur d'exécution. Ce n'est pas de la décoration — c'est le contrat du système de types qui rend tout le reste type-safe.

Une command et son handler concrets ressemblent à ceci :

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

Et une query :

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

C'est tout le pattern. Tout ce qui suit n'est que plomberie.

## Le dispatcher

Le dispatcher résout le handler correspondant à une command ou une query donnée et l'invoque. Il existe pour que les appelants n'aient pas à injecter chaque handler qu'ils souhaitent utiliser — ils injectent un seul dispatcher et envoient leurs messages à travers lui.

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

L'implémentation est courte. Elle utilise le type d'exécution du message pour trouver le bon handler dans le conteneur de DI.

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

Les appels `dynamic` sont l'astuce. Sans eux il faudrait de la reflection (`MethodInfo.Invoke`) pour un coût similaire — mais `dynamic` garde le code lisible et met en cache le call site après la première invocation.

Si vous voulez éviter `dynamic` complètement, l'alternative consiste en une méthode supplémentaire par arité générique utilisant `MethodInfo.Invoke`. La différence de performance est négligeable pour tout sauf les boucles critiques, et les handlers CQRS ne sont pas une boucle critique. Depuis .NET 8, le compilateur JIT excelle à dévirtualiser et inliner le dispatch générique — la version « faite main » se comporte de façon identique à MediatR pour la grande majorité des applications, ce qui est une raison supplémentaire de ne pas se laisser intimider à l'idée d'écrire cela soi-même.

Une subtilité à signaler dans le code du dispatcher : `command.GetType()` retourne le type *d'exécution* de l'instance de command. Si vous construisez une hiérarchie de commands où une classe dérivée traverse le pipeline mais que seul un handler pour le type de base est enregistré, la résolution échouera à l'exécution — le conteneur recherche un handler du type concret. En pratique c'est rarement un problème car les commands sont généralement des `record` scellés, mais c'est bon à savoir si vous envisagez un jour de partager des handlers entre variantes d'une command.

## Tout connecter

Il vous faut trois choses dans `Program.cs` :

1. Enregistrer les dispatchers
2. Enregistrer tous les handlers
3. (Optionnellement) enregistrer les pipeline behaviors

L'enregistrement manuel fonctionne pour les petits projets :

```csharp
builder.Services.AddScoped<ICommandDispatcher, CommandDispatcher>();
builder.Services.AddScoped<IQueryDispatcher, QueryDispatcher>();

builder.Services.AddScoped<ICommandHandler<CreateOrder, OrderId>, CreateOrderHandler>();
builder.Services.AddScoped<IQueryHandler<GetOrderById, OrderDto?>, GetOrderByIdHandler>();
// ...une ligne par handler
```

Cela fonctionne, mais pour une base de code réelle, vous voulez de l'auto-enregistrement. La méthode la plus propre est [Scrutor](https://github.com/khellang/Scrutor), qui ajoute le scan d'assembly au conteneur de DI standard.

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

Trois blocs de scan, et chaque handler de votre projet est enregistré. Ajouter un nouveau handler signifie écrire la classe — aucun changement dans `Program.cs` n'est nécessaire.

Si vous ne voulez pas dépendre de Scrutor, vous pouvez scanner manuellement avec la reflection :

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

Appelez-la une fois : `builder.Services.AddCqrsHandlers(typeof(CreateOrder).Assembly);`. Une trentaine de lignes de code qui remplacent toute une dépendance.

## Pipeline behaviors sans magie

C'est là que la plupart des gens pensent avoir besoin de MediatR. Ce n'est pas le cas. Le pattern decorator combiné à Scrutor donne exactement le même résultat, sans surprise.

Supposons que vous vouliez que chaque command soit journalisée et validée. Définissez les behaviors comme des décorateurs de `ICommandHandler<,>` :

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

Branchez-les avec `Scrutor.Decorate` :

```csharp
builder.Services.Decorate(typeof(ICommandHandler<,>), typeof(ValidationCommandHandler<,>));
builder.Services.Decorate(typeof(ICommandHandler<,>), typeof(LoggingCommandHandler<,>));
```

L'ordre compte : le dernier appel à `Decorate` constitue la couche la plus externe. Avec la configuration ci-dessus, chaque command traverse `Logging → Validation → handler réel`.

L'avantage par rapport à l'`IPipelineBehavior` de MediatR, c'est que l'on voit exactement ce qui se passe. Il n'y a pas de délégué `next()` caché derrière un type générique — juste de simples décorateurs dont les dépendances sont visibles dans le constructeur.

## Se passer du dispatcher dans les Minimal APIs

Voici une question qui vaut la peine d'être posée : avez-vous vraiment besoin du dispatcher ?

Avec les Minimal APIs, le handler de l'endpoint est déjà une fonction qui a accès à la DI. Vous pouvez injecter le command handler directement :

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

Pas de dispatcher, pas de `dynamic`, pas de résolution de type à l'exécution. Le compilateur sait exactement quel handler est injecté. Les décorateurs continuent de s'appliquer puisqu'ils enveloppent l'interface de handler enregistrée.

Quand le dispatcher se justifie-t-il vraiment ? Quand vous avez des appelants qui ne connaissent pas le type concret de la command à la compilation — des workers en arrière-plan qui lisent une file, des pipelines de retry, ou des endpoints d'API génériques qui mappent une enveloppe JSON vers une command. Pour des endpoints typés, l'injection directe est plus simple et plus rapide.

Une bonne règle par défaut : évitez le dispatcher dans votre couche web, conservez-le pour le code d'infrastructure qui traite des enveloppes de messages.

## Ce que vous perdez sans MediatR

Il faut être honnête à ce sujet :

**La publication de notifications.** L'`IPublisher` de MediatR permet à un événement d'être diffusé vers plusieurs handlers. Si vous en avez besoin, écrivez-le — c'est une vingtaine de lignes.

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

**Les streaming requests.** `IStreamRequestHandler` retourne un `IAsyncEnumerable`. Si vous avez besoin de streaming, définissez une interface pour cela. La plupart des applications n'en ont pas besoin.

**La familiarité de la communauté.** Les nouveaux développeurs reconnaîtront MediatR. Une abstraction maison implique un paragraphe dans le README.

Ce que vous gagnez : aucune dépendance tierce, aucun souci de licence, aucune mise à jour à suivre, une transparence totale sur la façon dont les messages voyagent de l'émetteur au handler. Pour la plupart des projets, c'est un compromis juste.

## Erreurs courantes

### Erreur 1 : traiter CQRS comme deux bases de données

CQRS n'exige pas de modèles de lecture et d'écriture séparés, de bases de données séparées, ni de cohérence éventuelle. Ce sont des choix qui *peuvent* être faits par-dessus CQRS, mais le pattern lui-même ne concerne que la séparation des commands et des queries au niveau du code.

Vous pouvez avoir une seule base de données, un seul ORM, un seul jeu de tables, et toujours bénéficier de la séparation. `CreateOrderHandler` écrit via EF Core ; `GetOrderByIdHandler` lit via Dapper. Même base de données, stratégies d'optimisation différentes.

### Erreur 2 : mettre de la logique dans les commands ou les queries

```csharp
// ❌ Command avec de la logique
public record CreateOrder(...)
{
    public bool IsValid() => Lines.Count > 0 && CustomerEmail.Contains("@");
    public decimal CalculateTotal() => Lines.Sum(l => l.Price * l.Quantity);
}
```

Les commands et les queries sont des messages. Ils transportent des données ; ils ne les traitent pas. Toute la logique appartient au handler ou au domaine. Si un `record` commence à accumuler des méthodes, vous avez créé un service caché.

### Erreur 3 : des handlers qui appellent d'autres handlers

```csharp
// ❌ Un handler invoquant un autre handler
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

C'est ainsi que l'on se retrouve avec des graphes de dépendances implicites que personne ne peut tracer. Si `CreateOrderHandler` doit s'assurer qu'un client existe, injectez `ICustomerService` et appelez une méthode. Les handlers doivent être des feuilles de l'arbre d'appels, pas des branches.

### Erreur 4 : réutiliser les commands comme des DTOs

La forme qui arrive depuis l'API est rarement celle que votre handler devrait accepter. Validez, transformez, et *ensuite* construisez la command :

```csharp
// ❌ Traiter le corps de la requête comme une command
app.MapPost("/orders", (CreateOrderRequest req, ICommandDispatcher d) =>
    d.SendAsync(new CreateOrder(req.Email, req.Lines)));
```

Si `CreateOrderRequest` et `CreateOrder` finissent par être identiques, ce n'est pas un problème — mais ils ont le droit de diverger, et c'est cette possibilité qui rend le pattern utile.

## Bonnes pratiques

**Gardez les commands et les queries plates.** Une command devrait être un `record` avec des champs primitifs ou des value objects. Si vous y imbriquez des entités de domaine, vous envoyez de l'état à travers un bus de messages au lieu d'identifiants.

**Un seul handler par command.** Plusieurs handlers pour une même command créent des questions d'ordre et de propriété sans bonne réponse. Si vous avez besoin de fan-out, c'est un événement, pas une command.

**Gardez les handlers minces.** Un handler orchestre : charger l'aggregate, appeler la méthode de domaine, sauvegarder, publier des événements. C'est la méthode de domaine qui fait le travail. Si votre handler compte 80 lignes de logique, cette logique appartient au domaine.

**Testez les handlers comme des unités.** Les handlers sont faciles à tester — ce sont simplement des classes avec des dépendances de constructeur. Mockez le repository, appelez `HandleAsync`, vérifiez le résultat et les effets de bord.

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

**Gardez le dispatcher stupide.** Résistez à la tentation d'ajouter du cache, des retries ou un routage « intelligent » à l'intérieur du dispatcher. Ce sont des décorateurs, à enregistrer comme tels. Le rôle du dispatcher est de trouver un handler et de l'invoquer.

## Quand MediatR a encore du sens

Le changement de licence est réel, mais si votre équipe paie déjà la licence commerciale et a des années de code construit autour, l'arracher est rarement la bonne décision. Le pattern ne change pas — seulement le package.

Il existe aussi des alternatives légitimes si vous voulez une librairie maintenue : [Wolverine](https://wolverine.netlify.app/), [Brighter](https://www.goparamore.io/) et [MassTransit](https://masstransit.io/) font du CQRS avec des extras (messagerie durable, sagas, transports). Elles méritent un coup d'œil si vous traversez des frontières de processus.

Mais pour l'immense majorité des monolithes et des monolithes modulaires, le code de cet article constitue la boîte à outils complète. Cinq interfaces, deux dispatchers, un pipeline à base de décorateurs. Aucune dépendance tierce, aucun breaking change à surveiller, aucune surprise sur la façon dont les messages atteignent leurs handlers.

## Conclusion

CQRS a toujours été un pattern consistant à séparer les écritures des lectures, pas une librairie dédiée au routage de messages. Le virage commercial de MediatR a été un forcing function utile — il a poussé les équipes à se demander si elles avaient vraiment besoin de cette indirection, et beaucoup ont réalisé que non.

La version faite main n'est pas un downgrade. C'est le même pattern avec l'implémentation rendue visible. Vous pouvez lire chaque ligne du trajet d'une command jusqu'à son handler. Vous pouvez la parcourir pas à pas dans le débogueur. Vous pouvez la modifier quand vos besoins changent. Le conteneur de DI fait le gros du travail ; le reste, ce sont des interfaces et un décorateur ou deux.

Si votre base de code a déjà MediatR et qu'elle fonctionne bien, laissez-la en place. Si vous démarrez de zéro, ou si la licence pose problème, voici une alternative propre — et vous constaterez probablement que des handlers explicites sont de toute façon plus faciles à raisonner qu'un médiateur générique.

Le pattern n'a jamais été le package. Le package n'était que la commodité.

---

*Code source complet : [github.com/AdrianBailador/cqrs-without-mediatr-dotnet](https://github.com/AdrianBailador/cqrs-without-mediatr-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/cqrs-without-mediatr-dotnet/issues).*
