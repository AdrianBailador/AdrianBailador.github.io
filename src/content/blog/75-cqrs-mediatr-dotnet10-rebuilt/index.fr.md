---
title: "CQRS avec MediatR, Revisité pour .NET 10"
summary: "Un guide de 2024 sur le CQRS avec MediatR, reconstruit de zéro sur .NET 10 plutôt que corrigé sur place : ce que la licence de MediatR 14 exige réellement en pratique, des endpoints de minimal API et IExceptionHandler remplaçant le comportement d'exception placeholder de l'original, SQLite en mémoire remplaçant un DbContext mocké dans les tests, les limitations Native AOT de la découverte de handlers par réflexion, et une alternative générée par source generator qui contourne entièrement la question de la licence."
date: "2026-10-26"
tags: ["dotnet", "csharp", "mediatr", "cqrs", "architecture"]
heroImage: "hero.png"
---

![CQRS avec MediatR, Revisité pour .NET 10 – par Adrian Bailador Panero](hero.png)

## Code

Solution complète et exécutable — API, pipeline behaviors, tests et une comparaison côte à côte avec une alternative générée par source generator : [cqrs-mediatr-dotnet10](https://github.com/AdrianBailador/cqrs-mediatr-dotnet10).

## Reconstruire Plutôt que Corriger

En 2024, j'ai écrit un guide pour implémenter CQRS avec MediatR sur .NET 8. Il a bien fonctionné — repris, partagé, il apparaît encore quand on recherche MediatR et CQRS ensemble. Des gens l'ont utilisé pour apprendre le pattern, et certains font encore tourner le code de cet article, non modifié, en production.

Deux ans m'ont semblé une distance suffisante pour que corriger l'original sur place ne suffise plus, alors je l'ai reconstruit de zéro — nouveau projet, nouveaux tests, même pattern — sur .NET 10 et le MediatR actuel, plutôt que de differ l'ancien code contre les nouvelles versions de packages et appeler ça « à jour ». Le pattern lui-même n'avait pas besoin d'être réinventé. Ce qui méritait un second regard, c'était tout ce qui l'entoure : ce que la licence de MediatR exige vraiment maintenant, quelles parties du code original étaient plus fragiles qu'elles ne le paraissaient, et ce que .NET 10 fait différemment par défaut.

## Configuration, et ce que la Licence Exige

MediatR a changé de licence en juillet 2025 — la dernière version Apache 2.0 était 12.5.0, et à partir de la 13.0 elle est double licence (RPL-1.5, ou commerciale) via [Lucky Penny Software](https://www.jimmybogard.com/automapper-and-mediatr-commercial-editions-launch-today/). Pour la plupart des gens, cela ne change rien de concret : l'édition Community est gratuite sous les $5 000 000 de revenu brut annuel, et vous enregistrez une clé sur [mediatr.io](https://mediatr.io) et la définissez via `MEDIATR_LICENSE_KEY`. Si vous l'ignorez, MediatR logue un rappel ; ça ne casse rien.

J'ai écrit sur [la construction de CQRS sans MediatR du tout](https://adrianbailador.github.io/blog/57-cqrs-without-mediatr-dotnet/) à l'époque où le changement de licence faisait l'actualité — c'est l'article pour « je veux ce pattern avec zéro dépendance tierce ». Celui-ci suppose que vous restez sur MediatR, ou proche, et s'intéresse à ce qui a changé d'autre.

L'enregistrement ressemble à ceci, avec la clé branchée sur la configuration plutôt que codée en dur :

```csharp
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssemblyContaining<Program>();
    cfg.AddOpenBehavior(typeof(LoggingBehavior<,>));
    cfg.AddOpenBehavior(typeof(ValidationBehavior<,>));

    var licenseKey = builder.Configuration["MediatR:LicenseKey"];
    if (!string.IsNullOrWhiteSpace(licenseKey))
    {
        cfg.LicenseKey = licenseKey;
    }
});
```

`appsettings.json` est livré avec `"MediatR": { "LicenseKey": "" }` comme placeholder — la vraie clé vient de la configuration ou des variables d'environnement dans tout déploiement réel, jamais commitée avec le code.

## Le Reconstruire, sur .NET 10

Même forme que l'original : un `CreateProductCommand` qui écrit, un `GetProductByIdQuery` qui lit, les deux passant par le pipeline de MediatR plutôt que d'appeler un service directement. Ce qui diffère, c'est la plomberie environnante — des endpoints de minimal API plutôt qu'un controller, `Results.Created`/`Results.NotFound` plutôt qu'un `IActionResult` générique, et un `IExceptionHandler` plutôt qu'un behavior qui attrapait `Exception` sans en faire rien d'utile :

```csharp
app.MapPost("/products", async (CreateProductCommand command, ISender sender, CancellationToken ct) =>
{
    var id = await sender.Send(command, ct);
    return Results.Created($"/products/{id}", new { id });
});

app.MapGet("/products/{id:int}", async (int id, ISender sender, CancellationToken ct) =>
{
    var product = await sender.Send(new GetProductByIdQuery(id), ct);
    return product is Product found ? Results.Ok(found) : Results.NotFound();
});
```

Les endpoints dépendent de `ISender`, pas de l'`IMediator` complet — ils ne font qu'envoyer des requêtes, jamais publier de notifications directement, donc l'interface plus étroite est ce qu'ils devraient demander.

## Les Pipeline Behaviors : Validation et Logging

L'`ExceptionHandlingBehavior` du guide original attrapait `Exception`, laissait un commentaire `// Log and handle the exception`, et relançait l'exception. C'était un placeholder qui ressemblait à une fonctionnalité. Cette version le remplace par quelque chose qui se résout réellement en une réponse HTTP :

```csharp
public sealed class ValidationBehavior<TRequest, TResponse>(IEnumerable<IValidator<TRequest>> validators)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        if (!validators.Any())
        {
            return await next(cancellationToken);
        }

        var context = new ValidationContext<TRequest>(request);
        var failures = (await Task.WhenAll(validators.Select(v => v.ValidateAsync(context, cancellationToken))))
            .SelectMany(result => result.Errors)
            .Where(failure => failure is not null)
            .ToList();

        if (failures.Count > 0)
        {
            throw new ValidationException(failures);
        }

        return await next(cancellationToken);
    }
}
```

`ValidationException` est attrapée par un `IExceptionHandler` enregistré qui la transforme en un 400 avec des erreurs au niveau des champs, au lieu d'un 500 générique ou d'un try/catch artisanal dispersé sur chaque endpoint.

Encore une chose sur la bibliothèque, énoncée comme un fait plutôt qu'un avertissement : le paramètre `CancellationToken` de `RequestHandlerDelegate<TResponse>` est optionnel, donc `next()` compile sans lui. L'appeler ainsi n'est pas le piège qu'il semble être — le wrapper de pipeline de MediatR lui-même vérifie explicitement ce cas. Dans le code source réel :

```csharp
Task<TResponse> Handler(CancellationToken t = default) =>
    serviceProvider.GetRequiredService<IRequestHandler<TRequest, TResponse>>()
        .Handle((TRequest) request, t == default ? cancellationToken : t);
```

Chaque couche du pipeline resubstitue le token de la requête originale dès qu'elle voit `default`. Appeler `next(cancellationToken)` explicitement, comme le fait ce repo, ne corrige rien — MediatR se défend déjà contre le cas omis. C'est juste plus clair à lire, et c'est la seule façon de passer délibérément un token *différent* en aval (un token de timeout dérivé, par exemple) sans que cette substitution ne l'écrase silencieusement : passez n'importe quoi d'autre que `default`, et ce fallback ne s'applique pas. `CancellationTokenPipelineTests.Send_IgnoresADeliberateCancellationTokenNone_AndUsesTheOriginalToken` le démontre de bout en bout, à travers le vrai pipeline plutôt qu'un delegate fait main : un behavior qui appelle délibérément `next(CancellationToken.None)` ne peut toujours pas empêcher le token original de `Send()` d'atteindre le handler.

Le `LoggingBehavior` suit le même style explicite :

```csharp
public sealed class LoggingBehavior<TRequest, TResponse>(ILogger<LoggingBehavior<TRequest, TResponse>> logger)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        var requestName = typeof(TRequest).Name;
        var stopwatch = Stopwatch.StartNew();

        try
        {
            return await next(cancellationToken);
        }
        finally
        {
            logger.LogInformation(
                "{RequestName} completed in {ElapsedMilliseconds}ms",
                requestName,
                stopwatch.ElapsedMilliseconds);
        }
    }
}
```

Les behaviors s'exécutent dans l'ordre d'enregistrement — logging enveloppe validation qui enveloppe le handler — donc une requête qui échoue à la validation est quand même chronométrée et loguée, au lieu de disparaître avant que rien n'enregistre qu'elle a eu lieu.

## Les Domain Events, Inchangés dans l'Esprit

Le côté événementiel du guide original n'avait pas besoin d'être reconstruit, juste resserré. Un command handler qui crée un `Product` publie une notification ensuite ; un handler séparé y réagit. Même découplage qu'avant, maintenant via `IPublisher` plutôt que l'`IMediator` complet :

```csharp
public sealed class CreateProductCommandHandler(ApplicationDbContext context, IPublisher publisher)
    : IRequestHandler<CreateProductCommand, int>
{
    public async Task<int> Handle(CreateProductCommand request, CancellationToken cancellationToken)
    {
        var product = new Product { Name = request.Name, Price = request.Price };

        context.Products.Add(product);
        await context.SaveChangesAsync(cancellationToken);

        await publisher.Publish(new ProductCreatedEvent(product.Id), cancellationToken);

        return product.Id;
    }
}
```

Le handler ne sait pas, et ne se soucie pas de savoir, ce qui réagit à `ProductCreatedEvent` — du logging, un futur email, un futur événement d'intégration vers un bus. C'est toujours le but du pattern, et ça n'a pas changé.

## Tester les Handlers sans Mocker le DbContext

Le test du guide original mockait `ApplicationDbContext` directement avec Moq et vérifiait que `SaveChangesAsync` avait été appelé une fois. Ce pattern est plus fragile qu'il n'y paraît : `DbContext` et `DbSet<T>` ne sont pas conçus pour être mockés fidèlement — `Add` ne se comporte pas comme le ferait un vrai change tracker face à un mock, et le test finit par vérifier « ai-je appelé une méthode » plutôt que « les bonnes données ont-elles fini par être persistées ».

Le premier réflexe est le provider InMemory d'EF Core, et c'est une réelle amélioration par rapport au mocking — mais il vaut la peine d'être précis sur ce qu'il est réellement : un store simplifié en mémoire de processus qui ignore entièrement le comportement relationnel. Il ne détectera pas une violation de contrainte, et sa traduction LINQ ne passe pas par le même chemin que celle d'un vrai provider. Pour des tests de handlers qui n'ont besoin que de « les données ont-elles fini là », cet écart mord rarement. Pour tout ce qui doit se comporter comme la base de données contre laquelle ça tournera réellement, c'est le mauvais outil.

Le repo compagnon utilise à la place une vraie base SQLite, maintenue en mémoire pour la durée du test — même moteur relationnel, même comportement de contraintes et de requêtes qu'un déploiement SQLite en production verrait, simplement sans persistance sur disque :

```csharp
internal sealed class SqliteTestContext : IAsyncDisposable
{
    private readonly SqliteConnection _connection;

    public ApplicationDbContext Context { get; }

    private SqliteTestContext(SqliteConnection connection, ApplicationDbContext context)
    {
        _connection = connection;
        Context = context;
    }

    public static async Task<SqliteTestContext> CreateAsync()
    {
        var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite(connection)
            .Options;

        var context = new ApplicationDbContext(options);
        await context.Database.EnsureCreatedAsync();

        return new SqliteTestContext(connection, context);
    }

    public async ValueTask DisposeAsync()
    {
        await Context.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
```

La connexion doit rester ouverte aussi longtemps que le context — SQLite abandonne une base en mémoire dès que sa connexion unique se ferme, c'est pourquoi elle est enveloppée ici plutôt qu'ouverte et jetée à l'intérieur de `DbContextOptionsBuilder`. Chaque test obtient sa propre connexion, pour ne pas partager d'état :

```csharp
[Fact]
public async Task Handle_PersistsProduct_AndReturnsItsId()
{
    await using var db = await SqliteTestContext.CreateAsync();
    var context = db.Context;
    var publisher = new RecordingPublisher();
    var handler = new CreateProductCommandHandler(context, publisher);

    var id = await handler.Handle(new CreateProductCommand("Keyboard", 49.99m), CancellationToken.None);

    var stored = await context.Products.FindAsync(id);
    Assert.NotNull(stored);
    Assert.Equal("Keyboard", stored!.Name);
}
```

`RecordingPublisher` est une implémentation fake à deux méthodes de `IPublisher` qui ajoute à une liste — suffisant pour vérifier que `ProductCreatedEvent` a bien été publié, avec le vrai ID de produit, sans importer un framework de mocking pour une interface triviale à implémenter directement.

## Les Limitations Native AOT de la Découverte de Handlers par Réflexion

Trois choses distinctes sont faciles à confondre ici, donc ça vaut le coup de les séparer. L'enregistrement par défaut de MediatR — `RegisterServicesFromAssemblyContaining<T>()` — trouve les handlers en scannant les types de l'assembly par réflexion (`ConnectImplementationsToTypesClosing`, parcourant `assembliesToScan` dans le code source même du `ServiceRegistrar` de MediatR). C'est une *découverte* basée sur la réflexion, orthogonale à l'AOT en soi — beaucoup de code riche en réflexion tourne parfaitement sur le runtime JIT normal. Le vrai conflit est avec le *trimming* : une étape séparée au moment de la publication qui supprime les types et membres dont elle ne peut pas prouver qu'ils sont atteignables. Un type handler uniquement référencé dynamiquement, via ce scan d'assembly, ne donne au trimmer rien pour s'ancrer, donc il peut être retiré d'un build trimmé. Native AOT est l'endroit où cela mord en pratique car, selon [la documentation officielle de Microsoft](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/), une publication Native AOT *exige* le trimming — les deux ne sont plus des interrupteurs indépendants une fois `PublishAot` activé.

Rien de tout cela n'est de la négligence de la part de MediatR. Interrogé directement sur GitHub [sur la prise en charge de l'AOT par MediatR](https://github.com/LuckyPennySoftware/MediatR/issues/892), la réponse de Jimmy Bogard a été franche : « I have no idea... it's not something any of my clients need, none of them need any kind of AOT. » C'est une déclaration honnête de priorités, pas un bug report en souffrance — et c'est exactement pourquoi un petit écosystème d'alternatives à source generator a grandi autour de ce même fil d'issue : [FastMediatR](https://mykolaaleksandrov.dev/posts/2026/05/fastmediatr-zero-reflection-mediator-dotnet-10/), [ZeroAlloc.Mediator](https://www.nuget.org/packages/ZeroAlloc.Mediator.Generator), et celle que cet article utilise pour comparaison ci-dessous, toutes déplaçant la découverte de handlers vers la compilation plutôt que de s'appuyer sur un scan runtime que le trimming ne peut pas voir à travers.

Si vous ne publiez pas avec `PublishAot`, rien de tout cela ne vous concerne — passez. Si vous le faites, mieux vaut le savoir maintenant qu'en débogant un build trimmé incapable de trouver un handler qu'il trouvait sans problème sous `dotnet run`.

## Une Troisième Option : Mediator, Généré par Source Generator

Si écrire le dispatcher à la main vous-même — [l'approche de l'article « sans MediatR »](https://adrianbailador.github.io/blog/57-cqrs-without-mediatr-dotnet/) — représente plus de contrôle que vous n'en voulez, il existe un terrain intermédiaire. [martinothamar/Mediator](https://github.com/martinothamar/Mediator) — le nom du package est simplement `Mediator`, facile à confondre avec le pattern qu'il implémente — est un mediator in-process généré par source generator, sous licence MIT, sans réflexion. Pas de clé de licence, pas de scan d'assembly à l'exécution, et aucune interface à concevoir soi-même : il existe en partie *à cause* du changement de licence de MediatR, construit pour être assez proche de l'API de MediatR pour que changer ne soit pas une réécriture.

Assez proche pour que le même handler de `CreateProductCommand` change à peine de forme :

```csharp
public sealed record CreateProductCommand(string Name, decimal Price) : IRequest<int>;

public sealed class CreateProductCommandHandler : IRequestHandler<CreateProductCommand, int>
{
    private static int _nextId = 1;

    public ValueTask<int> Handle(CreateProductCommand request, CancellationToken cancellationToken)
    {
        var id = _nextId++;
        return new ValueTask<int>(id);
    }
}
```

Mêmes noms `IRequest<TResponse>`, même `IRequestHandler<TRequest, TResponse>`. La différence qui compte : `Handle` retourne `ValueTask<TResponse>` au lieu de `Task<TResponse>` — un vrai changement de signature, pas cosmétique, puisqu'un `ValueTask` ne peut pas être awaité deux fois comme un `Task`. L'enregistrement se fait via `services.AddMediator()`, généré par le source generator plutôt que résolu au démarrage via un scan d'assembly. Et ce sont deux packages, pas un : `Mediator.SourceGenerator` va dans votre projet exécutable le plus externe, `Mediator.Abstractions` va où vous définissez messages et handlers.

Cet exemple est délibérément minimal — un compteur statique faisant office d'écriture, aucune persistance, aucun équivalent de `ProductCreatedEvent` publié ensuite. Il est là pour comparer la plomberie du mediator, pas pour prétendre que c'est un remplacement fonctionnel direct de la version MediatR, qui persiste via EF Core et publie une vraie notification. `Mediator` a son propre `INotification`/`INotificationHandler<T>` pour ce côté du pattern ; le brancher relève du même type de correspondance montré ici, pas d'une histoire différente.

Ce qu'on perd : plus d'une décennie de réponses Stack Overflow, d'articles de blog et d'extensions tierces spécifiques à MediatR qui supposent son API exacte — une partie ne se traduira pas proprement. Pour un service greenfield où Native AOT ou les termes de licence sont une contrainte réelle, c'est un choix par défaut légitime. Pour une base de code MediatR existante, c'est une migration avec un coût réel, pas un remplacement direct — n'en démarrez pas une sur la seule préférence de licence.

## Quand le CQRS avec un Mediator a Encore du Sens

Rien de ce qui précède ne change le moment où ce pattern vaut le coup. Ça reste le cas quand :

- Les commands et les queries ont des besoins de scalabilité ou de cohérence véritablement différents — un modèle de lecture eventually consistent et fortement caché, à côté d'un chemin d'écriture qui ne l'est pas.
- Les préoccupations transverses — validation, logging, autorisation — sont assez nombreuses pour qu'un pipeline se justifie plutôt que de disperser les mêmes vérifications dans les services.
- L'équipe est assez grande, ou le domaine assez complexe, pour que « chaque handler fait exactement une chose » vaille les fichiers supplémentaires que ça coûte.

Et ça reste inutile pour une API CRUD avec cinq endpoints et un développeur. Un pipeline de mediator ajoute de l'indirection — tracer une requête signifie suivre `Send` jusqu'à un handler sur lequel on ne peut pas faire Ctrl+clic dans tous les IDE, à travers des behaviors qui s'exécutent dans un ordre qu'il faut se rappeler. Ce coût ne disparaît pas parce que la bibliothèque est devenue plus intéressante ; si quoi que ce soit, une décision de licence et une mise en garde AOT sont deux raisons de plus à peser contre un pattern dont vous n'aviez peut-être pas besoin.

## Pièges en Production

- **Une clé de licence manquante ou expirée n'échoue pas bruyamment.** Elle logue. Si votre pipeline de logging filtre le bruit de niveau `Information` en production, vous pouvez tourner sans licence pendant des mois sans que personne ne le remarque — sachez ce que MediatR logue avant de décider que c'est acceptable.
- **Les échecs d'un notification handler peuvent faire échouer la command qui les déclenche.** Le publisher par défaut de MediatR attend chaque notification handler à son tour ; si `ProductCreatedEventHandler` lève une exception, elle se propage en retour via `Publish` et jusqu'au command handler qui l'a appelé. Décidez délibérément si c'est ce que vous voulez ; ça ne l'est généralement pas pour des effets secondaires vraiment fire-and-forget.
- **L'ordre d'`AddOpenBehavior` est l'ordre d'enregistrement, pas un ordre alphabétique ou de type déclaré.** Réordonner deux appels `cfg.AddOpenBehavior` change quel behavior voit une requête en premier. Traitez cet ordre comme faisant partie de la conception, pas comme un détail d'implémentation.
- **Le seuil de 5M$ de revenu est un revenu brut, pas un profit, et il est évalué par entreprise, pas par projet.** Une petite équipe au sein d'une grande entreprise ne peut pas revendiquer le tier Community parce que son projet spécifique est petit.
- **Si vous voulez délibérément passer `CancellationToken.None` en aval, vous ne pouvez pas, ni par accident ni intentionnellement.** Le pipeline de MediatR resubstitue le token de la requête originale dès qu'il voit `default` à n'importe quelle couche — pratique pour le cas commun, mais ça signifie qu'il n'y a aucune façon de dire « ce sous-appel spécifique ne doit pas observer l'annulation » via le seul paramètre de token.

## Bonnes Pratiques

1. **Définissez la clé de licence depuis la configuration ou l'environnement, jamais codée en dur.** `MEDIATR_LICENSE_KEY` en variable d'environnement la garde entièrement hors du contrôle de version — pas de valeur placeholder à commiter par accident.
2. **Injectez `ISender`/`IPublisher`, pas `IMediator`, au site d'appel.** L'interface plus étroite documente l'intention : cet endpoint envoie des requêtes, ce handler publie des notifications, et aucun des deux n'a besoin de l'autre moitié de l'API.
3. **Appelez `next(cancellationToken)` explicitement dans un behavior, même si MediatR ne l'exige pas strictement.** C'est plus clair à lire, et c'est la seule façon de passer intentionnellement un token différent en aval sans que le fallback propre à la bibliothèque ne l'écrase.
4. **Testez les handlers contre un vrai moteur de base de données, pas un `DbContext` mocké ou le provider InMemory d'EF Core.** SQLite en mémoire reste rapide et jetable, mais exerce un vrai comportement relationnel — un `DbContext` mocké ne vous dit qu'une méthode a été appelée, et InMemory ignore les contraintes et la traduction de requêtes qu'applique un vrai provider.
5. **Gardez la validation dans le pipeline, pas dans les handlers.** Un `ValidationBehavior` qui s'exécute avant chaque handler signifie qu'aucun handler n'a à se rappeler d'appeler un validator manuellement — et aucun ne peut l'oublier.
6. **Décidez une fois, par écrit, si les échecs d'un event handler doivent faire échouer la command déclenchante.** `IPublisher.Publish` fait ce choix pour vous par défaut (oui, ils la font échouer) ; ne le découvrez pas lors d'un incident.
7. **Si vous ne livrez pas en Native AOT, la question réflexion-contre-source-generator n'est pas la vôtre à résoudre aujourd'hui.** Ne migrez pas hors de MediatR par anticipation pour une contrainte que vous n'avez pas.

## Conclusion

Le pattern de ce guide est le même pattern que celui de 2024 — commands et queries, pipeline behaviors pour les préoccupations transverses, notifications pour les effets secondaires que personne ne veut couplés au chemin d'écriture. Rien de tout cela n'avait besoin d'être réinventé, et le reconstruire de zéro l'a confirmé. Ce que la reconstruction a réellement changé, c'est tout ce qui entoure le pattern : une licence qui demande désormais quelque chose qu'elle ne demandait pas avant, un placeholder de gestion d'exceptions remplacé par quelque chose qui se résout en une vraie réponse, une suite de tests qui vérifie la persistance au lieu d'un appel de méthode mocké, et une alternative crédible générée par source generator qui n'existait pas quand le guide original a été écrit.

Si votre installation de MediatR date d'avant mi-2025 et que vous n'avez encore rien regardé de tout ça, c'est l'écart qui vaut la peine d'être comblé. Le CQRS a été correct tout ce temps.
