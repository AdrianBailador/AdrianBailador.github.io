---
title: "Minimal-API-Validierung in .NET 10"
summary: "Entdecke die neue integrierte Validierungsunterstützung für Minimal APIs in .NET 10. Lerne, wie du DataAnnotations, benutzerdefinierte Validierungsattribute und IValidatableObject ohne externe Pakete einsetzt."
date: "2026-1-12"
tags: ["csharp", "dotnet", "dotnet10", "aspnetcore", "minimalapi", "validation", "dataannotations", "webapi"]
---


![CMinimal API Validation in .NET 10 – von Adrian Bailador Panero](API-Validation.png)

Minimal APIs waren eine der besten Neuerungen in ASP.NET Core der letzten Jahre. Sie sind schlank, schnell und passen ideal zu Microservices und einfachen APIs. Seit ihrer Einführung fehlte ihnen jedoch ein zentrales Feature: integrierte Validierungsunterstützung.

Mit .NET 10 ändert sich das endlich. Microsoft hat native Validierungsunterstützung für Minimal APIs eingeführt, die auf den bekannten DataAnnotations-Attributen aufbaut und damit für die üblichen Szenarien keine externen Pakete wie FluentValidation oder MiniValidation mehr erfordert.

## Das Problem vor .NET 10

Vor .NET 10 hattest du mehrere Optionen, um Request-Modelle in Minimal APIs zu validieren – keine davon war wirklich ideal:

- **Manuelle Validierung**: Validierungslogik direkt in jedem Endpoint
- **MiniValidation**: eine schlanke Library von Damian Edwards
- **FluentValidation**: eine mächtige, aber schwerere externe Abhängigkeit
- **MinimalApis.Extensions**: ein Community-Paket mit Validierungsfiltern

Alle diese Ansätze erforderten zusätzlichen Code, Pakete oder Konfiguration. MVC-Controller hatten dagegen schon immer eine integrierte Modellvalidierung.

## Validierung in .NET 10 aktivieren

Die Einrichtung der Validierung in .NET 10 ist unkompliziert. Registriere zunächst die Validierungsdienste:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddValidation();

var app = builder.Build();
```

Außerdem musst du eine Konfigurationszeile in deiner `.csproj`-Datei ergänzen, um die vom Source Generator erzeugten Validierungs-Interceptors zu aktivieren:

```xml
<PropertyGroup>
    <InterceptorsNamespaces>$(InterceptorsNamespaces);Microsoft.AspNetCore.Http.Validation.Generated</InterceptorsNamespaces>
</PropertyGroup>
```

Dieser zusätzliche Schritt aktiviert Microsofts cleveren Source-Generator-Ansatz, der die Validierung bereits zur Compile-Zeit erkennt – ohne den Overhead von Reflection zur Laufzeit.

## Grundlegende Validierung mit DataAnnotations

Einmal aktiviert, validiert ASP.NET Core automatisch die Parameter der Minimal API mit den Standard-DataAnnotations-Attributen. Hier ein einfaches Beispiel:

```csharp
using System.ComponentModel.DataAnnotations;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddValidation();
var app = builder.Build();

app.MapPost("/products", (CreateProductRequest request) =>
{
    // Dieser Code läuft nur, wenn die Validierung erfolgreich ist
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

Schlägt die Validierung fehl, gibt ASP.NET Core automatisch eine standardisierte `ProblemDetails`-Antwort zurück:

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

## Gängige DataAnnotations-Attribute

.NET bietet im Namespace `System.ComponentModel.DataAnnotations` eine umfangreiche Sammlung von Validierungsattributen:

| Attribut | Zweck |
|-----------|---------|
| `[Required]` | Das Feld muss einen Wert haben |
| `[StringLength]` | Begrenzt die Stringlänge (min/max) |
| `[Range]` | Numerischer Wert innerhalb eines Bereichs |
| `[EmailAddress]` | Gültiges E-Mail-Format |
| `[Phone]` | Gültiges Telefonnummernformat |
| `[Url]` | Gültiges URL-Format |
| `[CreditCard]` | Gültige Kreditkartennummer |
| `[RegularExpression]` | Entspricht einem Regex-Muster |
| `[Compare]` | Vergleicht zwei Eigenschaften |
| `[MinLength]` / `[MaxLength]` | Länge von Collection oder String |
| `[Length]` | Min- und Max-Länge in einem Attribut |

## Unterschiedliche Parametertypen validieren

Das neue Validierungssystem funktioniert über alle Parameter-Binding-Quellen hinweg:

### Request Body

```csharp
app.MapPost("/orders", (OrderRequest order) => 
    Results.Created($"/orders/{order.Id}", order));
```

### Query-Parameter

```csharp
app.MapGet("/products", (
    [Range(1, 100)] int pageSize,
    [Range(1, int.MaxValue)] int page) =>
    Results.Ok($"Page {page}, Size {pageSize}"));
```

### Routenparameter

```csharp
app.MapGet("/users/{id}", (
    [Range(1, int.MaxValue, ErrorMessage = "Invalid user ID")] int id) =>
    Results.Ok($"User {id}"));
```

### Header

```csharp
app.MapGet("/secure", (
    [Required][FromHeader(Name = "X-Api-Key")] string apiKey) =>
    Results.Ok("Authenticated"));
```

## Benutzerdefinierte Validierungsattribute erstellen

Für Validierungslogik, die über die integrierten Attribute hinausgeht, kannst du eigene Validatoren erstellen, indem du `ValidationAttribute` erweiterst:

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

Ein weiteres Beispiel, nur für Werktage:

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

## Komplexe Validierung mit IValidatableObject

Wenn Validierungsregeln von mehreren Eigenschaften abhängen oder Zugriff auf Services benötigen, implementiere die Schnittstelle `IValidatableObject`:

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
        // Validierung über mehrere Eigenschaften hinweg: Obergrenze für die Bestellsumme
        var total = Quantity * UnitPrice;
        if (total > 10_000m)
        {
            yield return new ValidationResult(
                "Order total cannot exceed £10,000. Please contact sales for large orders.",
                new[] { nameof(Quantity), nameof(UnitPrice) });
        }

        // Bedingte Validierung: Format des Rabattcodes
        if (!string.IsNullOrEmpty(DiscountCode) && !DiscountCode.StartsWith("PROMO-"))
        {
            yield return new ValidationResult(
                "Discount code must start with 'PROMO-'",
                new[] { nameof(DiscountCode) });
        }
    }
}
```

## Validierung für bestimmte Endpoints deaktivieren

Manchmal musst du die Validierung für bestimmte Endpoints umgehen, etwa bei internen APIs oder Teilaktualisierungen. Verwende dafür `DisableValidation()`:

```csharp
app.MapPost("/internal/import", (RawDataRequest request) =>
{
    // Die Validierung wird für diesen Endpoint übersprungen
    return Results.Ok("Data imported");
})
.DisableValidation();
```

## Fehlerantworten anpassen

Du kannst das Format der Validierungsfehler anpassen, indem du `IProblemDetailsService` implementierst:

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

## Vollständiges Beispiel: Produkt-API

Hier ist ein vollständiges Beispiel, das alle Validierungsfeatures zusammenführt:

```csharp
using System.ComponentModel.DataAnnotations;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddValidation();
var app = builder.Build();

// Produkt mit vollständiger Validierung anlegen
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

// Produkte mit validierten Query-Parametern abrufen
app.MapGet("/api/products", (
    [Range(1, 50)] int pageSize = 10,
    [Range(1, int.MaxValue)] int page = 1,
    string? category = null) =>
{
    return Results.Ok(new { page, pageSize, category });
});

// Interner Endpoint ohne Validierung
app.MapPost("/api/products/bulk-import", (List<Product> products) =>
{
    return Results.Ok($"Imported {products.Count} products");
})
.DisableValidation();

app.Run();

// Modelle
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
        // Lebensmittel dürfen nicht mehr als £100 kosten
        if (Category == "Food" && Price > 100)
        {
            yield return new ValidationResult(
                "Food items cannot exceed £100",
                new[] { nameof(Price) });
        }
    }
}
```

## Wann sich FluentValidation stattdessen lohnt

Auch wenn die integrierte Validierung die meisten Szenarien abdeckt, lohnt sich FluentValidation, wenn du folgendes brauchst:

- Komplexe bedingte Validierungsregeln
- Asynchrone Validierung (z. B. Eindeutigkeitsprüfung in der Datenbank)
- Wiederverwendbare Validierungsregeln über mehrere Modelle hinweg
- Eine ausdrucksstärkere Validierungs-DSL
- Validierung, die Dependency Injection erfordert

## Best Practices

### Validierung nahe an den Modellen halten

Definiere Validierungsattribute direkt an deinen Request-Modellen. Das macht die Validierungsregeln leicht auffindbar und hält sie nah an den Daten, die sie validieren.

### Aussagekräftige Fehlermeldungen verwenden

Liefere immer klare, verständliche Fehlermeldungen:

```csharp
// Gut
[Range(1, 100, ErrorMessage = "Quantity must be between 1 and 100 items")]

// Schlecht
[Range(1, 100)]  // Generische Meldung: "The field must be between 1 and 100"
```

### Früh validieren, schnell scheitern

Lass das Framework die Validierung übernehmen, bevor deine Geschäftslogik läuft. Dupliziere keine Validierungsprüfungen innerhalb der Endpoints.

### An Lokalisierung denken

Für mehrsprachige Anwendungen verwende Ressourcendateien für Fehlermeldungen:

```csharp
[Required(ErrorMessageResourceType = typeof(ValidationMessages),
          ErrorMessageResourceName = "NameRequired")]
```

## Fazit

Die integrierte Minimal-API-Validierung in .NET 10 ist eine willkommene Ergänzung, die Funktionsparität mit MVC-Controllern herstellt. Mit nur zwei Zeilen Konfiguration erhältst du automatische Validierung über das bekannte DataAnnotations-System, inklusive standardisierter Fehlerantworten.

Die wichtigsten Punkte:

- Füge `builder.Services.AddValidation()` hinzu, um die Validierung zu aktivieren
- Ergänze die `InterceptorsNamespaces`-Konfiguration in deiner `.csproj`
- Verwende die Standard-DataAnnotations-Attribute an deinen Modellen
- Erstelle eigene Attribute für spezialisierte Validierung
- Implementiere `IValidatableObject` für die Validierung über mehrere Eigenschaften hinweg
- Verwende `DisableValidation()`, wenn nötig

Diese native Unterstützung macht externe Pakete in den meisten Szenarien überflüssig und macht Minimal APIs zu einer noch attraktiveren Wahl für den Bau moderner Webdienste.
