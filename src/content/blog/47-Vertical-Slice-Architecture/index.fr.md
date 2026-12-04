---
title: "Vertical Slice Architecture en .NET"
summary: "Découvrez comment Vertical Slice Architecture organise le code par fonctionnalités plutôt que par couches, réduisant le couplage et accélérant le développement dans les applications .NET"
date: "2026-02-13"
tags: ["csharp", "dotnet", "architecture", "design-patterns", "mediatr", "best-practices"]
---

![Vertical Slice Architecture en .NET – par Adrian Bailador Panero](VSA.png)

## Organisez votre code selon ce qu'il fait, pas selon l'endroit où il vit

La plupart des applications .NET sont organisées en couches horizontales : Présentation, Logique métier, et Accès aux données. Mais que se passerait-il si on organisait le code par **fonctionnalités métier** à la place ?

Bienvenue dans **Vertical Slice Architecture (VSA)**, un pattern qui change la façon dont on structure les applications .NET modernes.

> **TL;DR :** Vertical Slice Architecture regroupe tout le code d'une fonctionnalité au même endroit (API → Logique → Base de données). Plus besoin de sauter entre 5 dossiers pour comprendre une seule chose.

---

## 🎂 Qu'est-ce que Vertical Slice Architecture ?

Vertical Slice Architecture est un pattern d'organisation du code qui regroupe tout le code d'une seule fonctionnalité ou cas d'usage, de l'interface utilisateur jusqu'à la base de données.

### Le concept central

Pensez à votre application comme à un gâteau. Les architectures traditionnelles découpent le gâteau **horizontalement** en couches :

* **Couche supérieure :** Présentation (Controllers, Views)
* **Couche intermédiaire :** Logique métier (Services, Commands)
* **Couche inférieure :** Accès aux données (Repositories, DbContext)

**Vertical Slice Architecture** découpe le gâteau verticalement. Chaque tranche (slice) contient tout ce qu'il faut pour une fonctionnalité précise :

* **Slice 1 :** "Créer un produit" → Complet, de l'API à la base de données
* **Slice 2 :** "Expédier une commande" → Complet, de l'API à la base de données
* **Slice 3 :** "Inscrire un utilisateur" → Complet, de l'API à la base de données

### Pourquoi "vertical" ?

Une tranche verticale **traverse toutes les couches** pour une fonctionnalité donnée. Quand vous devez ajouter un champ à "Créer un produit", vous ne touchez qu'aux fichiers dans `Features/Products/Create/`. Plus besoin de sauter entre Controllers → Services → Repositories.

---

## 📁 Structure du projet

```
MyApp/
├── Features/
│   ├── Products/
│   │   ├── Create/
│   │   │   ├── CreateProduct.cs
│   │   │   └── CreateProductEndpoint.cs
│   │   ├── Update/
│   │   ├── Delete/
│   │   └── GetById/
│   ├── Orders/
│   │   ├── Create/
│   │   ├── Ship/
│   │   └── Cancel/
│   └── Customers/
├── Common/              # Seulement l'infrastructure vraiment partagée
│   ├── Behaviors/       # Pipeline behaviors MediatR
│   └── Results/
├── Data/
│   ├── AppDbContext.cs
│   └── Entities/
└── Program.cs
```

Tout ce qui concerne "Créer un produit" vit en un seul endroit : `Features/Products/Create/`.

---

## ⚖️ Principes fondamentaux

### 1. Organisation orientée fonctionnalités (feature-first)

Le code est organisé selon **ce qu'il fait** (capacité métier), pas selon **ce qu'il est** (rôle technique).

| Traditionnel (en couches) | Vertical Slice |
| :--- | :--- |
| `Controllers/ProductsController.cs` | `Features/Products/Create/CreateProduct.cs` |
| `Services/ProductService.cs` | `Features/Products/Create/CreateProductEndpoint.cs` |
| `Repositories/ProductRepository.cs` | (La logique et l'accès aux données sont dans le slice) |

Pour comprendre "Créer un produit", vous lisez **un seul dossier** plutôt que **trois fichiers dans trois dossiers différents**.

### 2. Forte cohésion, faible couplage

* **Forte cohésion :** le code lié reste ensemble. La commande, la validation, et la logique sont toutes dans un seul fichier ou dossier. Vous voyez immédiatement le tableau complet.
* **Faible couplage :** les fonctionnalités ne dépendent pas les unes des autres. Supprimer "Créer un produit" ne casse pas "Expédier une commande". Chaque fonctionnalité peut évoluer indépendamment.

### 3. Abstractions minimales

Créez des abstractions seulement quand vous avez un comportement réellement partagé. En VSA, on utilise souvent le `DbContext` directement dans le handler.

**Ne faites pas ça :**
```csharp
// Abstraction pour une seule implémentation
public interface IProductRepository
{
    Task<Product> GetByIdAsync(int id);
}

public class ProductRepository : IProductRepository
{
    // Seule implémentation, ne sera jamais remplacée
}
```

**Faites plutôt ça :**
```csharp
// Accès direct à la base de données dans le handler
public class Handler : IRequestHandler<Query, Result<ProductDto>>
{
    private readonly AppDbContext _db;
    
    public async Task<Result<ProductDto>> Handle(Query request, CancellationToken ct)
    {
        var product = await _db.Products
            .Where(p => p.Id == request.Id)
            .Select(p => new ProductDto { Id = p.Id, Name = p.Name })
            .FirstOrDefaultAsync(ct);
        
        return product != null 
            ? Result<ProductDto>.Success(product)
            : Result<ProductDto>.Failure("Product not found");
    }
}
```

Si vous n'allez pas remplacer votre base de données par un fichier texte demain, vous n'avez probablement pas besoin d'une couche Repository.

### 4. La duplication plutôt qu'une mauvaise abstraction

C'est acceptable de dupliquer un DTO ou un petit bout de logique entre slices si cela les garde indépendants.

```csharp
// Products/Create
var product = new Product {
    CreatedAt = DateTime.UtcNow,
    CreatedBy = _currentUser.Id
};

// Orders/Create - Même code, et c'est OK !
var order = new Order {
    CreatedAt = DateTime.UtcNow,
    CreatedBy = _currentUser.Id
};
```

> **La règle de trois :** n'extrayez du code commun que lorsque vous l'utilisez dans 3 fonctionnalités ou plus, pas avant.

Pourquoi ? Parce que ces deux fonctionnalités pourraient diverger à l'avenir. Une abstraction prématurée crée du couplage.

---

## 🛠️ Implémentation complète : "Créer un produit"

Construisons une fonctionnalité de zéro avec **MediatR** et les **Minimal APIs**.

### Étape 1 : la commande et le handler

```csharp
// Features/Products/Create/CreateProduct.cs

namespace MyApp.Features.Products.Create;

public static class CreateProduct
{
    // La requête
    public record Command(
        string Name, 
        decimal Price, 
        int CategoryId
    ) : IRequest<Result<int>>;
    
    // Règles de validation
    public class Validator : AbstractValidator<Command>
    {
        public Validator()
        {
            RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
            RuleFor(x => x.Price).GreaterThan(0).LessThan(1000000);
            RuleFor(x => x.CategoryId).GreaterThan(0);
        }
    }
    
    // Logique métier
    public class Handler : IRequestHandler<Command, Result<int>>
    {
        private readonly AppDbContext _db;
        private readonly ILogger<Handler> _logger;
        
        public Handler(AppDbContext db, ILogger<Handler> logger)
        {
            _db = db;
            _logger = logger;
        }
        
        public async Task<Result<int>> Handle(Command request, CancellationToken ct)
        {
            // Règle métier : la catégorie doit exister
            var categoryExists = await _db.Categories
                .AnyAsync(c => c.Id == request.CategoryId, ct);
            
            if (!categoryExists)
                return Result<int>.Failure("Category not found");
            
            // Créer le produit
            var product = new Product {
                Name = request.Name,
                Price = request.Price,
                CategoryId = request.CategoryId,
                CreatedAt = DateTime.UtcNow
            };
            
            _db.Products.Add(product);
            await _db.SaveChangesAsync(ct);
            
            _logger.LogInformation(
                "Created product {ProductId}: {ProductName}",
                product.Id, product.Name);
            
            return Result<int>.Success(product.Id);
        }
    }
}
```

**Tout dans un seul fichier :** requête, validation, et logique métier. Vous pouvez comprendre toute la fonctionnalité sans ouvrir plusieurs fichiers.

### Étape 2 : l'endpoint

```csharp
// Features/Products/Create/CreateProductEndpoint.cs

public class CreateProductEndpoint : ICarterModule
{
    public void AddRoutes(IEndpointRouteBuilder app)
    {
        app.MapPost("/api/products", async (
            CreateProduct.Command request, 
            IMediator mediator,
            CancellationToken ct) =>
        {
            var result = await mediator.Send(request, ct);
            
            return result.IsSuccess 
                ? Results.Created($"/api/products/{result.Value}", new { id = result.Value }) 
                : Results.BadRequest(new { error = result.Error });
        })
        .WithName("CreateProduct")
        .WithTags("Products");
    }
}
```

Voilà, c'est tout ! Une fonctionnalité complète en **2 fichiers**.

### Étape 3 : les types de support

```csharp
// Common/Results/Result.cs

public class Result<T>
{
    public bool IsSuccess { get; }
    public T Value { get; }
    public string Error { get; }
    
    private Result(bool isSuccess, T value, string error)
    {
        IsSuccess = isSuccess;
        Value = value;
        Error = error;
    }
    
    public static Result<T> Success(T value) => new(true, value, string.Empty);
    public static Result<T> Failure(string error) => new(false, default!, error);
}
```

---

## 🌊 Le parcours d'une requête

Suivons une requête à travers le système :

**Requête utilisateur :** `POST /api/products`
```json
{
  "name": "Laptop",
  "price": 1299.99,
  "categoryId": 5
}
```

**Déroulement :**

1. **L'endpoint reçoit la requête** → La désérialise en `CreateProduct.Command`

2. **Le pipeline MediatR démarre** → `mediator.Send(request)`

3. **La validation s'exécute automatiquement** → `ValidationBehavior` intercepte et exécute `CreateProduct.Validator`
   - Si la validation échoue → Renvoie `400 Bad Request`
   - Si la validation passe → Continue vers le handler

4. **Logging (automatique)** → `LoggingBehavior` journalise la requête

5. **Le handler s'exécute** → Règles métier, opérations en base de données

6. **La réponse est renvoyée** → `Result<int>` est converti en réponse HTTP
   - Succès → `201 Created`
   - Échec → `400 Bad Request`

**Point clé :** la validation et le logging se font automatiquement via les pipeline behaviors de MediatR. Vous n'écrivez pas ce code dans chaque handler.

---

## 🔄 Cross-cutting concerns avec les behaviors MediatR

Les fonctionnalités communes sont gérées par des pipeline behaviors, pas par de l'héritage ou des classes de base.

### Validation Behavior

```csharp
// Common/Behaviors/ValidationBehavior.cs

public class ValidationBehavior<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TRequest : IRequest<TResponse>
{
    private readonly IEnumerable<IValidator<TRequest>> _validators;
    
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken ct)
    {
        if (!_validators.Any())
            return await next();
        
        var context = new ValidationContext<TRequest>(request);
        var failures = _validators
            .Select(v => v.Validate(context))
            .SelectMany(result => result.Errors)
            .Where(f => f != null)
            .ToList();
        
        if (failures.Any())
            throw new ValidationException(failures);
        
        return await next();
    }
}
```

### Logging Behavior

```csharp
// Common/Behaviors/LoggingBehavior.cs

public class LoggingBehavior<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TRequest : IRequest<TResponse>
{
    private readonly ILogger<LoggingBehavior<TRequest, TResponse>> _logger;
    
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken ct)
    {
        _logger.LogInformation("Handling {RequestName}", typeof(TRequest).Name);
        var response = await next();
        _logger.LogInformation("Handled {RequestName}", typeof(TRequest).Name);
        return response;
    }
}
```

### Enregistrer les behaviors dans Program.cs

```csharp
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly);
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
});
```

Chaque fonctionnalité obtient automatiquement validation et logging sans toucher à chaque handler.

---

## 🧪 Stratégie de tests

En VSA, on privilégie les **tests d'intégration**. Comme le slice est autonome, tester l'endpoint API avec une base de données réelle (ou en mémoire) vous donne le maximum de confiance pour le moins d'effort.

```csharp
public class CreateProductTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly HttpClient _client;
    
    public CreateProductTests(WebApplicationFactory<Program> factory)
    {
        _client = factory.CreateClient();
    }
    
    [Fact]
    public async Task CreateProduct_WithValidData_ReturnsCreated()
    {
        // Arrange
        var command = new { 
            name = "Laptop", 
            price = 999, 
            categoryId = 1 
        };
        
        // Act
        var response = await _client.PostAsJsonAsync("/api/products", command);
        
        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var productId = await response.Content.ReadFromJsonAsync<int>();
        productId.Should().BeGreaterThan(0);
    }
    
    [Fact]
    public async Task CreateProduct_WithInvalidPrice_ReturnsBadRequest()
    {
        // Arrange
        var command = new { 
            name = "Laptop", 
            price = -10,  // Invalide
            categoryId = 1 
        };
        
        // Act
        var response = await _client.PostAsJsonAsync("/api/products", command);
        
        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }
}
```

**Pourquoi des tests d'intégration ?**
- Testent le slice complet de bout en bout
- Valident que toutes les pièces fonctionnent ensemble
- Détectent les problèmes d'intégration tôt
- Plus proches de la façon dont les utilisateurs utilisent réellement le système

---

## 🔧 Configuration essentielle

### Packages NuGet requis

```bash
# MediatR pour le pattern request/response
dotnet add package MediatR

# FluentValidation pour la validation
dotnet add package FluentValidation
dotnet add package FluentValidation.DependencyInjectionExtensions

# Carter pour organiser les minimal APIs (optionnel)
dotnet add package Carter

# Entity Framework Core
dotnet add package Microsoft.EntityFrameworkCore
dotnet add package Microsoft.EntityFrameworkCore.SqlServer
```

### Configuration de Program.cs

```csharp
var builder = WebApplication.CreateBuilder(args);

// Base de données
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

// MediatR avec behaviors
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly);
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
});

// FluentValidation
builder.Services.AddValidatorsFromAssemblyContaining<Program>();

// Carter (si utilisé)
builder.Services.AddCarter();

var app = builder.Build();

app.UseHttpsRedirection();
app.MapCarter();  // Enregistre tous les endpoints

app.Run();
```

---

## 📚 Patterns courants

### Pattern 1 : fonctionnalités de requête (lecture seule)

```csharp
// Features/Products/GetById/GetProduct.cs

public static class GetProduct
{
    public record Query(int Id) : IRequest<Result<ProductDto>>;
    
    public record ProductDto(int Id, string Name, decimal Price, string CategoryName);
    
    public class Handler : IRequestHandler<Query, Result<ProductDto>>
    {
        private readonly AppDbContext _db;
        
        public async Task<Result<ProductDto>> Handle(Query request, CancellationToken ct)
        {
            var product = await _db.Products
                .Where(p => p.Id == request.Id)
                .Select(p => new ProductDto(
                    p.Id,
                    p.Name,
                    p.Price,
                    p.Category.Name
                ))
                .FirstOrDefaultAsync(ct);
            
            return product != null
                ? Result<ProductDto>.Success(product)
                : Result<ProductDto>.Failure("Product not found");
        }
    }
}
```

**Points clés :**
- Utilisez `Select` pour ne projeter que les données nécessaires
- Renvoyez des DTOs, pas des entités
- Une requête, optimisée pour ce cas d'usage précis

### Pattern 2 : fonctionnalités de liste/recherche

```csharp
// Features/Products/List/ListProducts.cs

public static class ListProducts
{
    public record Query(
        int Page = 1,
        int PageSize = 20,
        string? SearchTerm = null,
        int? CategoryId = null
    ) : IRequest<Result<PagedResult<ProductDto>>>;
    
    public record ProductDto(int Id, string Name, decimal Price);
    
    public record PagedResult<T>(List<T> Items, int TotalCount, int Page, int PageSize);
    
    public class Handler : IRequestHandler<Query, Result<PagedResult<ProductDto>>>
    {
        private readonly AppDbContext _db;
        
        public async Task<Result<PagedResult<ProductDto>>> Handle(
            Query request,
            CancellationToken ct)
        {
            var query = _db.Products.AsQueryable();
            
            // Appliquer les filtres
            if (!string.IsNullOrWhiteSpace(request.SearchTerm))
                query = query.Where(p => p.Name.Contains(request.SearchTerm));
            
            if (request.CategoryId.HasValue)
                query = query.Where(p => p.CategoryId == request.CategoryId.Value);
            
            // Récupérer le total
            var totalCount = await query.CountAsync(ct);
            
            // Pagination
            var items = await query
                .Skip((request.Page - 1) * request.PageSize)
                .Take(request.PageSize)
                .Select(p => new ProductDto(p.Id, p.Name, p.Price))
                .ToListAsync(ct);
            
            return Result<PagedResult<ProductDto>>.Success(
                new PagedResult<ProductDto>(items, totalCount, request.Page, request.PageSize));
        }
    }
}
```

### Pattern 3 : fonctionnalités avec événements de domaine

```csharp
// Features/Orders/Create/CreateOrder.cs

public static class CreateOrder
{
    public record Command(int CustomerId, List<OrderItemDto> Items) : IRequest<Result<int>>;
    
    public class Handler : IRequestHandler<Command, Result<int>>
    {
        private readonly AppDbContext _db;
        private readonly IMediator _mediator;
        
        public async Task<Result<int>> Handle(Command request, CancellationToken ct)
        {
            var order = new Order
            {
                CustomerId = request.CustomerId,
                Status = OrderStatus.Pending,
                CreatedAt = DateTime.UtcNow
            };
            
            _db.Orders.Add(order);
            await _db.SaveChangesAsync(ct);
            
            // Publier l'événement - les autres fonctionnalités peuvent réagir
            await _mediator.Publish(new OrderCreated(order.Id, request.Items), ct);
            
            return Result<int>.Success(order.Id);
        }
    }
}

// Features/Inventory/ReserveStock/OrderCreatedHandler.cs

public class OrderCreatedHandler : INotificationHandler<OrderCreated>
{
    private readonly AppDbContext _db;
    
    public async Task Handle(OrderCreated notification, CancellationToken ct)
    {
        // Mettre à jour l'inventaire dans sa propre fonctionnalité
        foreach (var item in notification.Items)
        {
            var product = await _db.Products.FindAsync(item.ProductId, ct);
            if (product != null)
                product.ReservedStock += item.Quantity;
        }
        
        await _db.SaveChangesAsync(ct);
    }
}
```

**Point clé :** les fonctionnalités restent découplées, mais peuvent réagir aux événements des autres via les notifications MediatR.

---

## 🚀 Puis-je utiliser ça sur une application existante ?

**Oui !** Le super-pouvoir de VSA, c'est que vous pouvez commencer AUJOURD'HUI sans rien réécrire.

### Stratégie d'adoption incrémentale

**Phase 1 : coexistence (mois 1-2)**

Gardez votre code en couches. Construisez les nouvelles fonctionnalités en slices. Elles peuvent coexister :

```
MyApp/
├── Controllers/          # Ancien code en couches - fonctionne toujours
│   ├── ProductsController.cs
│   └── OrdersController.cs
├── Services/             # Ancien code en couches - fonctionne toujours
│   ├── ProductService.cs
│   └── OrderService.cs
├── Repositories/         # Ancien code en couches - fonctionne toujours
│   └── ProductRepository.cs
├── Features/             # Nouveaux slices - commencez ici !
│   ├── Shipping/
│   │   ├── CalculateRate/
│   │   └── TrackPackage/
│   └── Notifications/
│       └── SendEmail/
```

**Bénéfices :**
✅ Risque zéro pour les fonctionnalités existantes  
✅ L'équipe apprend VSA progressivement  
✅ Les nouvelles fonctionnalités sortent plus vite  
✅ Facile à annuler si besoin  

**Phase 2 : migration stratégique (mois 3-6)**

Migrez une fonctionnalité à la fois. Commencez par du CRUD simple :

```csharp

// Étape 1 : choisir une fonctionnalité simple
// Bons candidats :
// - Fonctionnalités ajoutées récemment (moins de bagage historique)
// - Fonctionnalités qui changent souvent
// - CRUD simple avec peu de dépendances

// Étape 2 : créer le slice
Features/Products/Archive/ArchiveProduct.cs

// Étape 3 : tester en profondeur

// Étape 4 : supprimer l'ancien code SEULEMENT après que le nouveau soit en production
```

**Phase 3 : cohabitation des deux (en continu)**

Après 6 mois :
- 70-80 % basé sur des slices
- 20-30 % encore en couches
- **Et c'est parfaitement normal !**

Ne forcez pas la migration si l'ancien code fonctionne. Concentrez-vous sur le fait que les nouveaux développements se fassent en slices.

**Exemple de calendrier réel :**

```
Mois 1 : Construire 3 nouvelles fonctionnalités en slices
Mois 2 : Migrer 5 opérations CRUD simples
Mois 3 : Migrer 3 fonctionnalités moyennes
Mois 4 : Construire toutes les nouvelles fonctionnalités en slices
Mois 5 : Migrer 2 fonctionnalités complexes
Mois 6 : Arrêter la migration, se concentrer sur le nouveau développement
Résultat : ~75 % basé sur des slices, vélocité de l'équipe +40 %
```

**Quand arrêter de migrer :**
- La fonctionnalité est complexe et fonctionne bien
- Le coût de migration > le bénéfice
- La fonctionnalité change rarement
- L'équipe n'est pas encore à l'aise

---

## ⚠️ Pièges courants (et comment les éviter)

Même avec sa simplicité, il est facile de perdre l'esprit "vertical". Voici les erreurs les plus courantes :

### 1. Le piège du dossier "Shared"

**La question n°1 quand on débute avec VSA :** *"Où est-ce que je mets le code utilisé par plusieurs fonctionnalités ? Je ne vais pas finir avec un immense dossier Shared ?"*

**Le problème :**

Vous voyez deux fonctionnalités qui envoient toutes les deux des emails, et vous créez immédiatement :

```
Common/
├── Services/
│   └── EmailService.cs
├── DTOs/
│   ├── ProductDto.cs         # Spécifique à une fonctionnalité !
│   └── OrderDto.cs           # Spécifique à une fonctionnalité !
├── Validators/
│   └── CreateOrderValidator.cs  # Spécifique à une fonctionnalité !
└── Helpers/
    └── (Tout le reste)
```

Avant même de vous en rendre compte, `Common` devient un fourre-tout et les fonctionnalités deviennent fortement couplées.

**La solution : une règle simple**

> **Partagez l'infrastructure, dupliquez la logique métier.**

**✅ OK pour partager :**

```
Common/
├── Behaviors/              # Pipeline MediatR (logging, validation)
├── Results/               # Type générique Result<T>
├── Interfaces/
│   ├── IEmailSender.cs    # Services externes
│   └── IFileStorage.cs
└── Extensions/
    └── ValidationExtensions.cs  # Règles simples et réutilisables
```

**Pourquoi :** ce sont des cross-cutting concerns qui s'appliquent uniformément à TOUTES les fonctionnalités.

**❌ Ne partagez pas :**

- Les DTOs entre fonctionnalités (chaque fonctionnalité a les siens)
- La logique métier entre fonctionnalités (dupliquez-la plutôt)
- Les validateurs spécifiques à une fonctionnalité
- Les dossiers "Helpers" ou "Utilities"

**L'idée clé :**

Le simple fait que plusieurs fonctionnalités partagent la même entité en base de données ne signifie pas qu'elles doivent partager leurs DTOs :

```csharp
// Data/Entities/Product.cs - Entité de base de données partagée
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; }
    public decimal Price { get; set; }
}

// Features/Products/Create/CreateProduct.cs
public record Command(string Name, decimal Price); // Seulement ce dont Create a besoin

// Features/Products/List/ListProducts.cs  
public record ProductDto(int Id, string Name, decimal Price); // Différent !

// Features/Products/GetDetails/GetProductDetails.cs
public record DetailedProductDto(
    int Id, 
    string Name, 
    decimal Price, 
    string Description,
    List<ReviewDto> Reviews
); // Complètement différent !
```

**Le check-up de santé :**

Votre dossier `Common` est sain si :

✅ < 10 fichiers au total  
✅ Aucune logique métier  
✅ Aucun code spécifique à une fonctionnalité  
✅ Pourrait être publié comme un package NuGet  

Votre dossier `Common` a des problèmes si :

❌ > 20 fichiers  
❌ A un dossier "Helpers"  
❌ A des DTOs  
❌ Les fonctionnalités en dépendent fortement  

**En cas de doute :**

Demandez-vous : **"Est-ce de l'infrastructure ou de la logique métier ?"**
- Infrastructure → Common (peut-être)
- Logique métier → Feature (certainement)

**Rappelez-vous :** trois fichiers dans Common, c'est mieux que trente.

### 2. La logique qui s'infiltre dans les endpoints

**L'erreur :** mettre des règles métier `if/else` directement dans la minimal API ou le Controller.

```csharp
// ❌ NE FAITES PAS ÇA
app.MapPost("/api/products", async (CreateProductRequest request, AppDbContext db) =>
{
    // Logique métier dans l'endpoint !
    if (string.IsNullOrEmpty(request.Name))
        return Results.BadRequest("Name is required");
    
    if (request.Price <= 0)
        return Results.BadRequest("Price must be positive");
    
    var product = new Product { ... };
    db.Products.Add(product);
    await db.SaveChangesAsync();
    
    return Results.Created(...);
});
```

**La solution :** l'endpoint doit être un wrapper fin. Son seul travail est de recevoir la requête et d'appeler `mediator.Send()`.

```csharp
// ✅ FAITES ÇA
app.MapPost("/api/products", async (CreateProduct.Command request, IMediator mediator) =>
{
    var result = await mediator.Send(request);
    return result.IsSuccess ? Results.Created(...) : Results.BadRequest(result.Error);
});
```

Toute la logique métier et la validation restent dans le handler et le validator.

### 3. Créer des slices "Dieu"

**L'erreur :** créer un seul slice appelé `ProductManagement` qui gère Create, Update, Delete, List, Search, Export, Import.

```
Features/
└── Products/
    └── ProductManagement/     # ❌ Slice "Dieu"
        └── ProductManager.cs   # 2000 lignes de code
```

**La solution :** Découpez-les ! Chaque cas d'usage est son propre slice.

```
Features/
└── Products/
    ├── Create/               # ✅ Une seule responsabilité
    ├── Update/               # ✅ Une seule responsabilité
    ├── Delete/               # ✅ Une seule responsabilité
    ├── List/                 # ✅ Une seule responsabilité
    └── Search/               # ✅ Une seule responsabilité
```

**Pourquoi :** les garder séparés rend le code plus facile à :
- Trouver (on sait exactement où vit "Créer un produit")
- Tester (tests plus petits et ciblés)
- Modifier (les changements n'affectent pas les autres opérations)
- Supprimer (supprimez tout le dossier si la fonctionnalité est dépréciée)

### 4. Extraction prématurée vers Common

**L'erreur :** voir du code similaire deux fois et l'extraire immédiatement vers Common.

```csharp
// Deux fonctionnalités ont une validation similaire
// Features/Products/Create - valide le prix
// Features/Orders/Create - valide le total

// NE créez PAS immédiatement :
// Common/Validators/MoneyValidator.cs
```

**La solution :** attendez la troisième utilisation (la règle de trois). Le code pourrait diverger :
- Products pourrait avoir besoin de règles de prix différentes par catégorie
- Orders pourrait avoir besoin de règles différentes entre gros et détail

**Copiez-collez deux fois. Extrayez à la troisième utilisation.**

---

## ✅ Quand utiliser Vertical Slice Architecture

**Parfait pour :**

✅ **Applications riches en CRUD** - e-commerce, CMS, dashboards  
✅ **Microservices** - chaque service naturellement organisé par fonctionnalités  
✅ **APIs avec de nombreux endpoints** - facile de trouver et modifier des opérations précises  
✅ **Équipes qui valorisent la vélocité** - moins de cérémonie = développement plus rapide  
✅ **Systèmes évolutifs** - quand vous ne savez pas comment le système va grandir  

**Envisagez des alternatives quand :**

❌ **Logique de domaine partagée et complexe** - modélisation de domaine lourde avec des agrégats  
❌ **Besoin de changer d'infrastructure fréquemment** - plusieurs fournisseurs de base de données  
❌ **Construction de frameworks ou de librairies** - la réutilisabilité compte plus que la vélocité  

---

## 🎯 Points clés à retenir

1. **Organisez par fonctionnalité, pas par couche** - tout ce qui concerne "Créer un produit" au même endroit

2. **Forte cohésion, faible couplage** - les fonctionnalités sont autonomes et indépendantes

3. **Abstractions minimales** - ne les créez que lorsque vous avez un comportement réellement partagé

4. **Adoption incrémentale** - commencez aujourd'hui avec les nouvelles fonctionnalités, migrez progressivement

5. **Partagez l'infrastructure, dupliquez la logique métier** - gardez le dossier Common petit

6. **Les behaviors MediatR gèrent les cross-cutting concerns** - validation et logging sont automatiques

7. **Les tests d'intégration donnent la plus grande confiance** - testez des slices complets de bout en bout

---

## 💬 Et maintenant ?

Maintenant que vous comprenez Vertical Slice Architecture, voici quelques questions que vous pourriez vous poser :

**"Comment gérer les Domain Events pour faire communiquer les slices sans les coupler ?"**

Les domain events avec les notifications MediatR permettent aux fonctionnalités de réagir entre elles tout en restant indépendantes. Un événement `OrderCreated` peut déclencher des mises à jour d'inventaire, des notifications par email, et du tracking analytics - tout cela dans des handlers séparés.

**"Et pour les règles métier complexes partagées entre fonctionnalités ?"**

Si vous avez vraiment de la logique de domaine partagée (pas juste du code similaire), vous pouvez créer une petite couche de domaine avec cette logique centrale. Les fonctionnalités l'appellent, mais restent des slices indépendants.

**"Puis-je combiner ça avec le DDD ?"**

Absolument ! Utilisez les Vertical Slices pour la plupart des fonctionnalités, et une couche de domaine pour vos agrégats métier principaux. Ils se complètent très bien.

---
