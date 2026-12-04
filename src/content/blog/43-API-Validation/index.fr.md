---
title: "Validation des Minimal API dans .NET 10"
summary: "Découvrez le nouveau support de validation natif pour les Minimal API dans .NET 10. Apprenez à utiliser DataAnnotations, des attributs de validation personnalisés et IValidatableObject sans paquet externe."
date: "2026-1-12"
tags: ["csharp", "dotnet", "dotnet10", "aspnetcore", "minimalapi", "validation", "dataannotations", "webapi"]
---


![CMinimal API Validation in .NET 10 – par Adrian Bailador Panero](API-Validation.png)

Les Minimal API ont été l'un des meilleurs ajouts à ASP.NET Core ces dernières années. Elles sont légères, rapides et parfaitement adaptées aux microservices et aux API simples. Pourtant, une fonctionnalité clé leur manquait depuis leur introduction : un support de validation natif.

Avec .NET 10, cela change enfin. Microsoft a introduit un support de validation natif pour les Minimal API en s'appuyant sur les attributs DataAnnotations déjà familiers, supprimant le besoin de paquets externes comme FluentValidation ou MiniValidation pour les scénarios courants.

## Le problème avant .NET 10

Avant .NET 10, si vous vouliez valider des modèles de requête dans les Minimal API, vous aviez plusieurs options, aucune idéale :

- **Validation manuelle** : écrire la logique de validation dans chaque endpoint
- **MiniValidation** : une bibliothèque légère de Damian Edwards
- **FluentValidation** : une dépendance externe puissante mais plus lourde
- **MinimalApis.Extensions** : un paquet communautaire avec des filtres de validation

Toutes ces approches nécessitaient du code, des paquets ou de la configuration supplémentaires. Pendant ce temps, les contrôleurs MVC disposaient déjà d'une validation de modèle intégrée.

## Activer la validation dans .NET 10

Mettre en place la validation dans .NET 10 est simple. Commencez par enregistrer les services de validation :

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddValidation();

var app = builder.Build();
```

Vous devez également ajouter une ligne de configuration à votre fichier `.csproj` pour activer les intercepteurs de validation générés par le générateur de code source :

```xml
<PropertyGroup>
    <InterceptorsNamespaces>$(InterceptorsNamespaces);Microsoft.AspNetCore.Http.Validation.Generated</InterceptorsNamespaces>
</PropertyGroup>
```

Cette étape supplémentaire active l'approche astucieuse de Microsoft basée sur un générateur de code source, qui permet une découverte de la validation à la compilation, sans surcoût de réflexion à l'exécution.

## Validation de base avec DataAnnotations

Une fois activée, ASP.NET Core valide automatiquement les paramètres des Minimal API à l'aide des attributs standard de DataAnnotations. Voici un exemple simple :

```csharp
using System.ComponentModel.DataAnnotations;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddValidation();
var app = builder.Build();

app.MapPost("/products", (CreateProductRequest request) =>
{
    // Ce code ne s'exécute que si la validation réussit
    return Results.Created($"/products/{request.Name}", request);
});

app.Run();

public class CreateProductRequest
{
    [Required(ErrorMessage = "Product name is required")]
    [StringLength(100, MinimumLength = 3, 
        ErrorMessage = "Name must be between 3 and 100 characters")]
    public string Name { get; set; } = string.Empty;

    [Required]
    [Range(0.01, 10000.00, 
        ErrorMessage = "Price must be between £0.01 and £10,000")]
    public decimal Price { get; set; }

    [Range(0, 1000, ErrorMessage = "Stock cannot exceed 1000 units")]
    public int Stock { get; set; }
}
```

Lorsque la validation échoue, ASP.NET Core retourne automatiquement une réponse `ProblemDetails` standardisée :

```json
{
    "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
    "title": "One or more validation errors occurred.",
    "status": 400,
    "errors": {
        "Name": ["Product name is required"],
        "Price": ["Price must be between £0.01 and £10,000"]
    }
}
```

## Attributs DataAnnotations courants

.NET propose un large ensemble d'attributs de validation dans l'espace de noms `System.ComponentModel.DataAnnotations` :

| Attribut | Rôle |
|-----------|---------|
| `[Required]` | Le champ doit avoir une valeur |
| `[StringLength]` | Limite la longueur d'une chaîne (min/max) |
| `[Range]` | Valeur numérique dans une plage donnée |
| `[EmailAddress]` | Format d'e-mail valide |
| `[Phone]` | Format de numéro de téléphone valide |
| `[Url]` | Format d'URL valide |
| `[CreditCard]` | Numéro de carte bancaire valide |
| `[RegularExpression]` | Correspond à un motif regex |
| `[Compare]` | Compare deux propriétés |
| `[MinLength]` / `[MaxLength]` | Longueur de collection ou de chaîne |
| `[Length]` | Longueurs min et max dans un seul attribut |

## Valider différents types de paramètres

Le nouveau système de validation fonctionne sur toutes les sources de binding de paramètres :

### Corps de la requête

```csharp
app.MapPost("/orders", (OrderRequest order) => 
    Results.Created($"/orders/{order.Id}", order));
```

### Paramètres de requête (query)

```csharp
app.MapGet("/products", (
    [Range(1, 100)] int pageSize,
    [Range(1, int.MaxValue)] int page) =>
    Results.Ok($"Page {page}, Size {pageSize}"));
```

### Paramètres de route

```csharp
app.MapGet("/users/{id}", (
    [Range(1, int.MaxValue, ErrorMessage = "Invalid user ID")] int id) =>
    Results.Ok($"User {id}"));
```

### En-têtes

```csharp
app.MapGet("/secure", (
    [Required][FromHeader(Name = "X-Api-Key")] string apiKey) =>
    Results.Ok("Authenticated"));
```

## Créer des attributs de validation personnalisés

Pour une logique de validation allant au-delà des attributs intégrés, vous pouvez créer des validateurs personnalisés en étendant `ValidationAttribute` :

```csharp
[AttributeUsage(AttributeTargets.Property | AttributeTargets.Parameter)]
public class FutureDateAttribute : ValidationAttribute
{
    public override bool IsValid(object? value)
    {
        if (value is not DateTime date)
            return false;

        return date > DateTime.Today;
    }

    public override string FormatErrorMessage(string name)
    {
        return $"{name} must be a future date.";
    }
}

public class BookingRequest
{
    [Required]
    public string CustomerName { get; set; } = string.Empty;

    [Required]
    [FutureDate(ErrorMessage = "Booking date must be in the future")]
    public DateTime BookingDate { get; set; }
}
```

Un autre exemple, limité aux jours ouvrés :

```csharp
[AttributeUsage(AttributeTargets.Property)]
public class BusinessDayAttribute : ValidationAttribute
{
    protected override ValidationResult? IsValid(
        object? value, 
        ValidationContext validationContext)
    {
        if (value is not DateTime date)
            return new ValidationResult("Invalid date format");

        if (date.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday)
        {
            return new ValidationResult(
                "Delivery must be scheduled on a business day (Monday-Friday)");
        }

        return ValidationResult.Success;
    }
}
```

## Validation complexe avec IValidatableObject

Lorsque les règles de validation dépendent de plusieurs propriétés ou nécessitent l'accès à des services, implémentez l'interface `IValidatableObject` :

```csharp
public class OrderRequest : IValidatableObject
{
    [Required]
    public string ProductId { get; set; } = string.Empty;

    [Required]
    [Range(1, 100, ErrorMessage = "Quantity must be between 1 and 100")]
    public int Quantity { get; set; }

    [Required]
    [Range(0.01, double.MaxValue)]
    public decimal UnitPrice { get; set; }

    public string? DiscountCode { get; set; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        // Validation croisée entre propriétés : plafond du total de la commande
        var total = Quantity * UnitPrice;
        if (total > 10_000m)
        {
            yield return new ValidationResult(
                "Order total cannot exceed £10,000. Please contact sales for large orders.",
                new[] { nameof(Quantity), nameof(UnitPrice) });
        }

        // Validation conditionnelle : format du code de réduction
        if (!string.IsNullOrEmpty(DiscountCode) && !DiscountCode.StartsWith("PROMO-"))
        {
            yield return new ValidationResult(
                "Discount code must start with 'PROMO-'",
                new[] { nameof(DiscountCode) });
        }
    }
}
```

## Désactiver la validation pour des endpoints spécifiques

Parfois, vous devez contourner la validation pour certains endpoints, comme des API internes ou des mises à jour partielles. Utilisez `DisableValidation()` :

```csharp
app.MapPost("/internal/import", (RawDataRequest request) =>
{
    // La validation est ignorée pour cet endpoint
    return Results.Ok("Data imported");
})
.DisableValidation();
```

## Personnaliser les réponses d'erreur

Vous pouvez personnaliser le format des erreurs de validation en implémentant `IProblemDetailsService` :

```csharp
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = context =>
    {
        context.ProblemDetails.Instance = context.HttpContext.Request.Path;
        context.ProblemDetails.Extensions["traceId"] = 
            context.HttpContext.TraceIdentifier;
    };
});
```

## Exemple complet : API de produits

Voici un exemple complet réunissant toutes les fonctionnalités de validation :

```csharp
using System.ComponentModel.DataAnnotations;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddValidation();
var app = builder.Build();

// Créer un produit avec validation complète
app.MapPost("/api/products", (CreateProductRequest request) =>
{
    var product = new Product(
        Guid.NewGuid(),
        request.Name,
        request.Description,
        request.Price,
        request.Category);

    return Results.Created($"/api/products/{product.Id}", product);
});

// Récupérer des produits avec des paramètres de requête validés
app.MapGet("/api/products", (
    [Range(1, 50)] int pageSize = 10,
    [Range(1, int.MaxValue)] int page = 1,
    string? category = null) =>
{
    return Results.Ok(new { page, pageSize, category });
});

// Endpoint interne sans validation
app.MapPost("/api/products/bulk-import", (List<Product> products) =>
{
    return Results.Ok($"Imported {products.Count} products");
})
.DisableValidation();

app.Run();

// Modèles
public record Product(Guid Id, string Name, string? Description, decimal Price, string Category);

public class CreateProductRequest : IValidatableObject
{
    [Required(ErrorMessage = "Product name is required")]
    [StringLength(100, MinimumLength = 2)]
    public string Name { get; set; } = string.Empty;

    [StringLength(500)]
    public string? Description { get; set; }

    [Required]
    [Range(0.01, 99999.99, ErrorMessage = "Price must be between £0.01 and £99,999.99")]
    public decimal Price { get; set; }

    [Required]
    [RegularExpression("^(Electronics|Clothing|Food|Books|Other)$",
        ErrorMessage = "Invalid category")]
    public string Category { get; set; } = string.Empty;

    public IEnumerable<ValidationResult> Validate(ValidationContext context)
    {
        // Les articles alimentaires doivent coûter moins de £100
        if (Category == "Food" && Price > 100)
        {
            yield return new ValidationResult(
                "Food items cannot exceed £100",
                new[] { nameof(Price) });
        }
    }
}
```

## Quand préférer FluentValidation

Même si la validation intégrée couvre la plupart des scénarios, envisagez FluentValidation lorsque vous avez besoin de :

- Règles de validation conditionnelles complexes
- Validation asynchrone (par exemple, vérifier l'unicité en base de données)
- Règles de validation réutilisables entre plusieurs modèles
- Un DSL de validation plus expressif
- Une validation nécessitant l'injection de dépendances

## Bonnes pratiques

### Garder la validation proche des modèles

Définissez les attributs de validation directement sur vos modèles de requête. Cela rend les règles de validation faciles à repérer et les garde à proximité des données qu'elles valident.

### Utiliser des messages d'erreur clairs

Fournissez toujours des messages d'erreur clairs et compréhensibles :

```csharp
// Bien
[Range(1, 100, ErrorMessage = "Quantity must be between 1 and 100 items")]

// Mal
[Range(1, 100)]  // Message générique : "The field must be between 1 and 100"
```

### Valider tôt, échouer vite

Laissez le framework gérer la validation avant que votre logique métier ne s'exécute. Ne dupliquez pas les contrôles de validation à l'intérieur des endpoints.

### Penser à la localisation

Pour des applications multilingues, utilisez des fichiers de ressources pour les messages d'erreur :

```csharp
[Required(ErrorMessageResourceType = typeof(ValidationMessages),
          ErrorMessageResourceName = "NameRequired")]
```

## Conclusion

La validation native des Minimal API dans .NET 10 est un ajout bienvenu qui apporte une parité fonctionnelle avec les contrôleurs MVC. Avec seulement deux lignes de configuration, vous obtenez une validation automatique via le système familier de DataAnnotations, avec des réponses d'erreur standardisées incluses.

Points clés à retenir :

- Ajoutez `builder.Services.AddValidation()` pour activer la validation
- Ajoutez la configuration `InterceptorsNamespaces` à votre `.csproj`
- Utilisez les attributs standard de DataAnnotations sur vos modèles
- Créez des attributs personnalisés pour les validations spécialisées
- Implémentez `IValidatableObject` pour la validation croisée entre propriétés
- Utilisez `DisableValidation()` lorsque nécessaire

Ce support natif supprime le besoin de paquets externes dans la plupart des scénarios, ce qui rend les Minimal API encore plus attractives pour construire des services web modernes.
