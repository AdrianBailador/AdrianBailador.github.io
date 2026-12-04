---
title: "Validación de Minimal API en .NET 10"
summary: "Descubre el nuevo soporte de validación integrado para Minimal APIs en .NET 10. Aprende a usar DataAnnotations, atributos de validación personalizados e IValidatableObject sin paquetes externos."
date: "2026-1-12"
tags: ["csharp", "dotnet", "dotnet10", "aspnetcore", "minimalapi", "validation", "dataannotations", "webapi"]
---


![CMinimal API Validation in .NET 10 – por Adrian Bailador Panero](API-Validation.png)

Las Minimal APIs han sido una de las mejores incorporaciones a ASP.NET Core en los últimos años. Son ligeras, rápidas y perfectas para microservicios y APIs sencillas. Sin embargo, les faltaba una pieza clave desde su introducción: soporte de validación integrado.

Con .NET 10 esto cambia por fin. Microsoft ha introducido soporte de validación nativo para Minimal APIs usando los ya conocidos atributos de DataAnnotations, eliminando la necesidad de paquetes externos como FluentValidation o MiniValidation para los escenarios habituales.

## El problema antes de .NET 10

Antes de .NET 10, si querías validar modelos de petición en Minimal APIs, tenías varias opciones, ninguna ideal:

- **Validación manual**: escribir la lógica de validación dentro de cada endpoint
- **MiniValidation**: una librería ligera de Damian Edwards
- **FluentValidation**: una dependencia externa potente pero más pesada
- **MinimalApis.Extensions**: paquete de la comunidad con filtros de validación

Todos estos enfoques requerían código, paquetes o configuración adicionales. Mientras tanto, los controladores MVC ya traían validación de modelos integrada de fábrica.

## Habilitar la validación en .NET 10

Configurar la validación en .NET 10 es sencillo. Primero, registra los servicios de validación:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddValidation();

var app = builder.Build();
```

También necesitas añadir una línea de configuración a tu archivo `.csproj` para habilitar los interceptores de validación generados por el source generator:

```xml
<PropertyGroup>
    <InterceptorsNamespaces>$(InterceptorsNamespaces);Microsoft.AspNetCore.Http.Validation.Generated</InterceptorsNamespaces>
</PropertyGroup>
```

Este paso extra habilita el ingenioso enfoque de source generator de Microsoft, que ofrece descubrimiento de validación en tiempo de compilación sin sobrecoste de reflexión en tiempo de ejecución.

## Validación básica con DataAnnotations

Una vez habilitado, ASP.NET Core valida automáticamente los parámetros de las Minimal API usando los atributos estándar de DataAnnotations. Aquí tienes un ejemplo sencillo:

```csharp
using System.ComponentModel.DataAnnotations;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddValidation();
var app = builder.Build();

app.MapPost("/products", (CreateProductRequest request) =>
{
    // Este código solo se ejecuta si la validación pasa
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

Cuando la validación falla, ASP.NET Core devuelve automáticamente una respuesta `ProblemDetails` estandarizada:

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

## Atributos de DataAnnotations habituales

.NET ofrece un amplio conjunto de atributos de validación en el espacio de nombres `System.ComponentModel.DataAnnotations`:

| Atributo | Propósito |
|-----------|---------|
| `[Required]` | El campo debe tener un valor |
| `[StringLength]` | Limita la longitud de la cadena (min/max) |
| `[Range]` | Valor numérico dentro de un rango |
| `[EmailAddress]` | Formato de email válido |
| `[Phone]` | Formato de teléfono válido |
| `[Url]` | Formato de URL válido |
| `[CreditCard]` | Número de tarjeta de crédito válido |
| `[RegularExpression]` | Coincide con un patrón regex |
| `[Compare]` | Compara dos propiedades |
| `[MinLength]` / `[MaxLength]` | Longitud de colección o cadena |
| `[Length]` | Longitud mínima y máxima en un solo atributo |

## Validando distintos tipos de parámetros

El nuevo sistema de validación funciona en todas las fuentes de enlace de parámetros:

### Cuerpo de la petición

```csharp
app.MapPost("/orders", (OrderRequest order) => 
    Results.Created($"/orders/{order.Id}", order));
```

### Parámetros de consulta

```csharp
app.MapGet("/products", (
    [Range(1, 100)] int pageSize,
    [Range(1, int.MaxValue)] int page) =>
    Results.Ok($"Page {page}, Size {pageSize}"));
```

### Parámetros de ruta

```csharp
app.MapGet("/users/{id}", (
    [Range(1, int.MaxValue, ErrorMessage = "Invalid user ID")] int id) =>
    Results.Ok($"User {id}"));
```

### Cabeceras

```csharp
app.MapGet("/secure", (
    [Required][FromHeader(Name = "X-Api-Key")] string apiKey) =>
    Results.Ok("Authenticated"));
```

## Creando atributos de validación personalizados

Para lógica de validación que va más allá de los atributos integrados, puedes crear validadores personalizados extendiendo `ValidationAttribute`:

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

Otro ejemplo solo para días laborables:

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

## Validación compleja con IValidatableObject

Cuando las reglas de validación dependen de varias propiedades o requieren acceso a servicios, implementa la interfaz `IValidatableObject`:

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
        // Validación cruzada entre propiedades: límite del total del pedido
        var total = Quantity * UnitPrice;
        if (total > 10_000m)
        {
            yield return new ValidationResult(
                "Order total cannot exceed £10,000. Please contact sales for large orders.",
                new[] { nameof(Quantity), nameof(UnitPrice) });
        }

        // Validación condicional: formato del código de descuento
        if (!string.IsNullOrEmpty(DiscountCode) && !DiscountCode.StartsWith("PROMO-"))
        {
            yield return new ValidationResult(
                "Discount code must start with 'PROMO-'",
                new[] { nameof(DiscountCode) });
        }
    }
}
```

## Deshabilitar la validación en endpoints concretos

A veces necesitas evitar la validación en ciertos endpoints, como APIs internas o actualizaciones parciales. Usa `DisableValidation()`:

```csharp
app.MapPost("/internal/import", (RawDataRequest request) =>
{
    // La validación se omite para este endpoint
    return Results.Ok("Data imported");
})
.DisableValidation();
```

## Personalizando las respuestas de error

Puedes personalizar cómo se formatean los errores de validación implementando `IProblemDetailsService`:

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

## Ejemplo completo: API de productos

Aquí tienes un ejemplo completo que reúne todas las características de validación:

```csharp
using System.ComponentModel.DataAnnotations;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddValidation();
var app = builder.Build();

// Crear producto con validación completa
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

// Obtener productos con parámetros de consulta validados
app.MapGet("/api/products", (
    [Range(1, 50)] int pageSize = 10,
    [Range(1, int.MaxValue)] int page = 1,
    string? category = null) =>
{
    return Results.Ok(new { page, pageSize, category });
});

// Endpoint interno sin validación
app.MapPost("/api/products/bulk-import", (List<Product> products) =>
{
    return Results.Ok($"Imported {products.Count} products");
})
.DisableValidation();

app.Run();

// Modelos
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
        // Los artículos de comida deben costar menos de £100
        if (Category == "Food" && Price > 100)
        {
            yield return new ValidationResult(
                "Food items cannot exceed £100",
                new[] { nameof(Price) });
        }
    }
}
```

## Cuándo usar FluentValidation en su lugar

Aunque la validación integrada cubre la mayoría de escenarios, considera FluentValidation cuando necesites:

- Reglas de validación condicionales complejas
- Validación asíncrona (por ejemplo, comprobar unicidad en base de datos)
- Reglas de validación reutilizables entre varios modelos
- Un DSL de validación más expresivo
- Validación que requiera inyección de dependencias

## Buenas prácticas

### Mantén la validación cerca de los modelos

Define los atributos de validación directamente en tus modelos de petición. Esto hace que las reglas de validación sean fáciles de descubrir y las mantiene junto a los datos que validan.

### Usa mensajes de error con sentido

Proporciona siempre mensajes de error claros y comprensibles para el usuario:

```csharp
// Bien
[Range(1, 100, ErrorMessage = "Quantity must be between 1 and 100 items")]

// Mal
[Range(1, 100)]  // Mensaje genérico: "The field must be between 1 and 100"
```

### Valida pronto, falla rápido

Deja que el framework gestione la validación antes de que se ejecute tu lógica de negocio. No dupliques comprobaciones de validación dentro de los endpoints.

### Considera la localización

Para aplicaciones multilingües, usa archivos de recursos para los mensajes de error:

```csharp
[Required(ErrorMessageResourceType = typeof(ValidationMessages),
          ErrorMessageResourceName = "NameRequired")]
```

## Conclusión

La validación integrada de Minimal API en .NET 10 es una incorporación muy bienvenida que aporta paridad de funcionalidades con los controladores MVC. Con solo dos líneas de configuración, obtienes validación automática usando el conocido sistema de DataAnnotations, con respuestas de error estandarizadas incluidas.

Puntos clave:

- Añade `builder.Services.AddValidation()` para habilitar la validación
- Añade la configuración `InterceptorsNamespaces` a tu `.csproj`
- Usa los atributos estándar de DataAnnotations en tus modelos
- Crea atributos personalizados para validaciones especializadas
- Implementa `IValidatableObject` para la validación entre propiedades
- Usa `DisableValidation()` cuando lo necesites

Este soporte nativo elimina la necesidad de paquetes externos en la mayoría de escenarios, haciendo que las Minimal APIs sean una opción todavía más atractiva para construir servicios web modernos.
