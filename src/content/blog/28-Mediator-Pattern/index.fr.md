---
title: "Appliquer le Pattern Mediator dans ASP.NET Core avec MediatR"
summary: "Découplez vos applications ASP.NET Core grâce au pattern Mediator et à MediatR. Ce guide montre comment structurer votre code pour gagner en maintenabilité, en testabilité et en architecture propre, avec des exemples concrets et des pipeline behaviours."
date: "2025-07-27"
tags: [".NET", "ASP.NET Core", "mediatr", "Design Patterns", "Clean Architecture", "Dependency Injection", "C#"]
---

![Appliquer le Pattern Mediator dans ASP.NET Core avec MediatR – par Adrián Bailador Panero](MediatorPattern.png)

Dans une application ASP.NET Core classique, il est tentant de placer beaucoup de logique dans les contrôleurs ou les services. À mesure que l'application grossit, cela peut conduire à :

* Des contrôleurs surchargés de logique métier
* Des services fortement couplés et difficiles à tester
* Un enchevêtrement de dépendances qui devient un cauchemar à maintenir

Ça vous dit quelque chose ?

C'est là qu'intervient le **pattern Mediator**, et plus précisément [**MediatR**](https://github.com/jbogard/MediatR) : une bibliothèque légère qui apporte ce pattern à vos applications .NET.

---

## Qu'est-ce que le Pattern Mediator ?

Le pattern Mediator favorise la communication entre objets via un "médiateur" central plutôt que par des références directes. Il promeut :

- Un **couplage faible** entre les composants
- Une **responsabilité unique** dans les handlers
- Une **coordination centralisée** du comportement

Dans ASP.NET Core, cela signifie qu'au lieu d'appeler directement les services depuis les contrôleurs, on envoie une **request** à MediatR, qui la route vers un **handler**.

---

## Pourquoi Utiliser MediatR ?

Quelques avantages clés :

✅ Vos contrôleurs restent propres et ciblés
✅ La logique métier est encapsulée dans des unités petites et testables
✅ Excellente synergie avec le [pattern CQRS](https://martinfowler.com/bliki/CQRS.html)
✅ Support natif pour les behaviours (logging, validation, cache)

---

## Premiers Pas avec MediatR

Installez les packages NuGet :

```bash
dotnet add package MediatR
dotnet add package MediatR.Extensions.Microsoft.DependencyInjection
````

Enregistrez MediatR dans votre application (exemple avec les Minimal APIs de .NET 8) :

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMediatR(cfg =>
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly));

var app = builder.Build();
```

---

## Définir une Request

Créez une request représentant votre action. Par exemple, récupérer une liste de produits :

```csharp
public record GetAllProductsQuery() : IRequest<IEnumerable<Product>>;
```

C'est une **query** (opération de lecture) utilisant l'interface `IRequest<TResponse>` de MediatR.

---

## Créer le Handler

Définissez maintenant un handler qui contient la logique réelle :

```csharp
public class GetAllProductsHandler : IRequestHandler<GetAllProductsQuery, IEnumerable<Product>>
{
    private readonly ProductDbContext _context;

    public GetAllProductsHandler(ProductDbContext context)
    {
        _context = context;
    }

    public async Task<IEnumerable<Product>> Handle(GetAllProductsQuery request, CancellationToken cancellationToken)
    {
        return await _context.Products
            .AsNoTracking()
            .ToListAsync(cancellationToken);
    }
}
```

Ce handler peut facilement être testé de manière isolée.

---

## L'Utiliser dans Votre Endpoint

Votre endpoint devient alors propre et ciblé :

```csharp
app.MapGet("/products", async (ISender sender) =>
{
    var products = await sender.Send(new GetAllProductsQuery());
    return Results.Ok(products);
});
```

Remarquez que nous n'injectons ni le contexte de base de données ni le repository directement — seulement le `ISender` de MediatR.

---

## Structure : Commands vs Queries

Lorsqu'on applique **CQRS** avec MediatR, on sépare généralement :

* `IRequest<T>` : les **Queries** (lecture uniquement, renvoient des données)
* `IRequest<Unit>` ou `IRequest<bool>` : les **Commands** (opérations d'écriture, ne renvoient rien ou un succès/échec)

Cela favorise une séparation claire des responsabilités.

---

## Ajouter des Pipeline Behaviours (Validation, Logging, etc.)

L'une des fonctionnalités les plus puissantes de MediatR est le **pipeline**.

Vous pouvez injecter des préoccupations transverses comme la validation, le logging, le cache, etc., sans toucher à vos handlers.

Exemple : un behaviour de logging simple

```csharp
public class LoggingBehaviour<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    private readonly ILogger<LoggingBehaviour<TRequest, TResponse>> _logger;

    public LoggingBehaviour(ILogger<LoggingBehaviour<TRequest, TResponse>> logger)
    {
        _logger = logger;
    }

    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        _logger.LogInformation("Handling {RequestName}", typeof(TRequest).Name);
        var response = await next();
        _logger.LogInformation("Handled {RequestName}", typeof(TRequest).Name);
        return response;
    }
}
```

Enregistrez-le dans votre `Program.cs` :

```csharp
builder.Services.AddTransient(typeof(IPipelineBehavior<,>), typeof(LoggingBehaviour<,>));
```

Vous pouvez faire de même pour FluentValidation, les politiques de retry ou le traçage de performance.

---

## Puis-je Toujours Utiliser la Dependency Injection ?

Absolument ! Tous vos handlers et behaviours peuvent utiliser l'injection par constructeur comme d'habitude. MediatR s'intègre très bien avec le système de DI standard d'ASP.NET Core.

---

## Comment le Tester ?

Les tests sont simples. Il suffit d'instancier le handler et de lui passer la request directement :

```csharp
[Fact]
public async Task GetAllProducts_ReturnsData()
{
    // Arrange
    var context = FakeDbContextFactory.Create(); // utilise EF Core InMemory pour les tests
    var handler = new GetAllProductsHandler(context);

    // Act
    var result = await handler.Handle(new GetAllProductsQuery(), default);

    // Assert
    Assert.NotNull(result);
    Assert.NotEmpty(result);
}
```

Aucun serveur web ni test d'intégration n'est nécessaire.

---

## Quand Ne Pas Utiliser MediatR ?

MediatR est formidable dans de nombreux scénarios, mais ce n'est pas toujours le meilleur choix :

* Si votre application est très petite, cela peut ajouter une complexité inutile
* Si les handlers deviennent trop fragmentés, ils peuvent devenir difficiles à gérer
* Pour des chaînes de commandes synchrones, préférez une classe de service

Utilisez-le là où il apporte **clarté et structure**, pas par défaut.

---

## Conclusion

Le pattern Mediator — implémenté avec MediatR — est un excellent moyen d'améliorer la structure, la testabilité et la maintenabilité de vos applications ASP.NET Core.

En centralisant le traitement des messages et en permettant des behaviours transverses via des pipelines, MediatR vous aide à écrire un code plus propre et plus robuste — en particulier dans les applications adoptant **Clean Architecture** ou **CQRS**.

Essayez-le sur votre prochaine fonctionnalité. Vous pourriez ne plus jamais vouloir revenir en arrière.

---




