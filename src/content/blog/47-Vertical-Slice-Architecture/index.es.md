---
title: "Vertical Slice Architecture en .NET"
summary: "Descubre cómo Vertical Slice Architecture organiza el código por funcionalidades en lugar de por capas, reduciendo el acoplamiento y acelerando el desarrollo en aplicaciones .NET"
date: "2026-02-13"
tags: ["csharp", "dotnet", "architecture", "design-patterns", "mediatr", "best-practices"]
---

![Vertical Slice Architecture en .NET – por Adrian Bailador Panero](VSA.png)

## Organiza tu código por lo que hace, no por dónde vive

La mayoría de las aplicaciones .NET se organizan en capas horizontales: Presentación, Lógica de Negocio, y Acceso a Datos. ¿Pero qué pasaría si organizáramos el código por **funcionalidades de negocio** en su lugar?

Bienvenido a **Vertical Slice Architecture (VSA)**, un patrón que está cambiando cómo estructuramos las aplicaciones .NET modernas.

> **TL;DR:** Vertical Slice Architecture agrupa todo el código de una funcionalidad en un mismo sitio (API → Lógica → Base de datos). Se acabó saltar entre 5 carpetas para entender una sola cosa.

---

## 🎂 ¿Qué es Vertical Slice Architecture?

Vertical Slice Architecture es un patrón de organización de código que agrupa todo el código de una única funcionalidad o caso de uso, desde la interfaz de usuario hasta la base de datos.

### El concepto central

Piensa en tu aplicación como una tarta. Las arquitecturas tradicionales cortan la tarta **horizontalmente** en capas:

* **Capa superior:** Presentación (Controllers, Views)
* **Capa intermedia:** Lógica de negocio (Services, Commands)
* **Capa inferior:** Acceso a datos (Repositories, DbContext)

**Vertical Slice Architecture** corta la tarta verticalmente. Cada corte (slice) contiene todo lo necesario para una funcionalidad concreta:

* **Slice 1:** "Crear producto" → Completo desde la API hasta la base de datos
* **Slice 2:** "Enviar pedido" → Completo desde la API hasta la base de datos
* **Slice 3:** "Registrar usuario" → Completo desde la API hasta la base de datos

### ¿Por qué "vertical"?

Un slice vertical **atraviesa todas las capas** para una única funcionalidad. Cuando necesitas añadir un campo a "Crear producto", solo tocas archivos dentro de `Features/Products/Create/`. Sin saltar entre Controllers → Services → Repositories.

---

## 📁 Estructura del proyecto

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
├── Common/              # Solo infraestructura realmente compartida
│   ├── Behaviors/       # Pipeline behaviors de MediatR
│   └── Results/
├── Data/
│   ├── AppDbContext.cs
│   └── Entities/
└── Program.cs
```

Todo lo relativo a "Crear producto" vive en un único sitio: `Features/Products/Create/`.

---

## ⚖️ Principios fundamentales

### 1. Organización orientada a funcionalidades (feature-first)

El código se organiza por **lo que hace** (capacidad de negocio), no por **lo que es** (rol técnico).

| Tradicional (por capas) | Vertical Slice |
| :--- | :--- |
| `Controllers/ProductsController.cs` | `Features/Products/Create/CreateProduct.cs` |
| `Services/ProductService.cs` | `Features/Products/Create/CreateProductEndpoint.cs` |
| `Repositories/ProductRepository.cs` | (La lógica y el acceso a datos están dentro del slice) |

Para entender "Crear producto", lees **una carpeta** en lugar de **tres archivos en tres carpetas distintas**.

### 2. Alta cohesión, bajo acoplamiento

* **Alta cohesión:** el código relacionado permanece junto. El comando, la validación y la lógica están todos en un mismo archivo o carpeta. Ves el panorama completo de inmediato.
* **Bajo acoplamiento:** las funcionalidades no dependen unas de otras. Eliminar "Crear producto" no rompe "Enviar pedido". Cada funcionalidad puede evolucionar de forma independiente.

### 3. Abstracciones mínimas

Crea abstracciones solo cuando tengas comportamiento compartido real. En VSA, suele usarse el `DbContext` directamente dentro del handler.

**No hagas esto:**
```csharp
// Abstracción para una única implementación
public interface IProductRepository
{
    Task<Product> GetByIdAsync(int id);
}

public class ProductRepository : IProductRepository
{
    // Única implementación, nunca se va a sustituir
}
```

**Haz esto:**
```csharp
// Acceso directo a la base de datos en el handler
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

Si no vas a cambiar tu base de datos por un archivo de texto mañana, probablemente no necesitas una capa de Repository.

### 4. Duplicación antes que una abstracción equivocada

Está bien duplicar un DTO o un pequeño fragmento de lógica entre slices si eso los mantiene independientes.

```csharp
// Products/Create
var product = new Product {
    CreatedAt = DateTime.UtcNow,
    CreatedBy = _currentUser.Id
};

// Orders/Create - ¡El mismo código, y está bien!
var order = new Order {
    CreatedAt = DateTime.UtcNow,
    CreatedBy = _currentUser.Id
};
```

> **La regla de tres:** extrae código común solo cuando lo uses en 3 o más funcionalidades, no antes.

¿Por qué? Porque esas dos funcionalidades podrían diverger en el futuro. La abstracción prematura crea acoplamiento.

---

## 🛠️ Implementación completa: "Crear producto"

Construyamos una funcionalidad desde cero usando **MediatR** y **Minimal APIs**.

### Paso 1: el comando y el handler

```csharp
// Features/Products/Create/CreateProduct.cs

namespace MyApp.Features.Products.Create;

public static class CreateProduct
{
    // La petición
    public record Command(
        string Name, 
        decimal Price, 
        int CategoryId
    ) : IRequest<Result<int>>;
    
    // Reglas de validación
    public class Validator : AbstractValidator<Command>
    {
        public Validator()
        {
            RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
            RuleFor(x => x.Price).GreaterThan(0).LessThan(1000000);
            RuleFor(x => x.CategoryId).GreaterThan(0);
        }
    }
    
    // Lógica de negocio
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
            // Regla de negocio: la categoría debe existir
            var categoryExists = await _db.Categories
                .AnyAsync(c => c.Id == request.CategoryId, ct);
            
            if (!categoryExists)
                return Result<int>.Failure("Category not found");
            
            // Crear el producto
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

**Todo en un solo archivo:** petición, validación y lógica de negocio. Puedes entender toda la funcionalidad sin abrir varios archivos.

### Paso 2: el endpoint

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

¡Eso es todo! Una funcionalidad completa en **2 archivos**.

### Paso 3: tipos de soporte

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

## 🌊 Cómo fluye una petición

Sigamos el rastro de una petición a través del sistema:

**Petición del usuario:** `POST /api/products`
```json
{
  "name": "Laptop",
  "price": 1299.99,
  "categoryId": 5
}
```

**Flujo:**

1. **El endpoint recibe la petición** → La deserializa en `CreateProduct.Command`

2. **Comienza el pipeline de MediatR** → `mediator.Send(request)`

3. **La validación se ejecuta automáticamente** → `ValidationBehavior` intercepta y ejecuta `CreateProduct.Validator`
   - Si la validación falla → Devuelve `400 Bad Request`
   - Si la validación pasa → Continúa hacia el handler

4. **Logging (automático)** → `LoggingBehavior` registra la petición

5. **El handler se ejecuta** → Reglas de negocio, operaciones de base de datos

6. **Se devuelve la respuesta** → `Result<int>` se convierte en respuesta HTTP
   - Éxito → `201 Created`
   - Fallo → `400 Bad Request`

**Observación clave:** la validación y el logging ocurren automáticamente mediante pipeline behaviors de MediatR. No escribes ese código en cada handler.

---

## 🔄 Cross-cutting concerns con behaviors de MediatR

La funcionalidad común se gestiona mediante pipeline behaviors, no mediante herencia ni clases base.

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

### Registrar los behaviors en Program.cs

```csharp
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly);
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
});
```

Cada funcionalidad obtiene automáticamente validación y logging sin tocar cada handler.

---

## 🧪 Estrategia de testing

En VSA, priorizamos los **tests de integración**. Como el slice es autocontenido, probar el endpoint de la API con una base de datos real (o en memoria) te da la mayor confianza con el menor esfuerzo.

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
            price = -10,  // Inválido
            categoryId = 1 
        };
        
        // Act
        var response = await _client.PostAsJsonAsync("/api/products", command);
        
        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }
}
```

**¿Por qué tests de integración?**
- Prueban el slice completo de extremo a extremo
- Validan que todas las piezas funcionan juntas
- Detectan problemas de integración pronto
- Se acercan más a cómo los usuarios realmente usan el sistema

---

## 🔧 Configuración esencial

### Paquetes NuGet necesarios

```bash
# MediatR para el patrón request/response
dotnet add package MediatR

# FluentValidation para validación
dotnet add package FluentValidation
dotnet add package FluentValidation.DependencyInjectionExtensions

# Carter para organizar minimal APIs (opcional)
dotnet add package Carter

# Entity Framework Core
dotnet add package Microsoft.EntityFrameworkCore
dotnet add package Microsoft.EntityFrameworkCore.SqlServer
```

### Configuración de Program.cs

```csharp
var builder = WebApplication.CreateBuilder(args);

// Base de datos
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

// MediatR con behaviors
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly);
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
});

// FluentValidation
builder.Services.AddValidatorsFromAssemblyContaining<Program>();

// Carter (si lo usas)
builder.Services.AddCarter();

var app = builder.Build();

app.UseHttpsRedirection();
app.MapCarter();  // Registra todos los endpoints

app.Run();
```

---

## 📚 Patrones habituales

### Patrón 1: funcionalidades de consulta (solo lectura)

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

**Puntos clave:**
- Usa `Select` para proyectar solo los datos necesarios
- Devuelve DTOs, no entidades
- Una consulta, optimizada para este caso de uso concreto

### Patrón 2: funcionalidades de listado/búsqueda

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
            
            // Aplicar filtros
            if (!string.IsNullOrWhiteSpace(request.SearchTerm))
                query = query.Where(p => p.Name.Contains(request.SearchTerm));
            
            if (request.CategoryId.HasValue)
                query = query.Where(p => p.CategoryId == request.CategoryId.Value);
            
            // Obtener el total
            var totalCount = await query.CountAsync(ct);
            
            // Paginación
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

### Patrón 3: funcionalidades con eventos de dominio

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
            
            // Publicar el evento - otras funcionalidades pueden reaccionar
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
        // Actualizar el inventario dentro de su propia funcionalidad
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

**Observación clave:** las funcionalidades permanecen desacopladas, pero pueden reaccionar a los eventos de las demás a través de las notificaciones de MediatR.

---

## 🚀 ¿Puedo usar esto en una app existente?

**¡Sí!** El superpoder de VSA es que puedes empezar HOY sin reescribir nada.

### Estrategia de adopción incremental

**Fase 1: coexistencia (mes 1-2)**

Mantén tu código por capas. Construye las funcionalidades nuevas como slices. Pueden coexistir:

```
MyApp/
├── Controllers/          # Código antiguo por capas - sigue funcionando
│   ├── ProductsController.cs
│   └── OrdersController.cs
├── Services/             # Código antiguo por capas - sigue funcionando
│   ├── ProductService.cs
│   └── OrderService.cs
├── Repositories/         # Código antiguo por capas - sigue funcionando
│   └── ProductRepository.cs
├── Features/             # Nuevos slices - ¡empieza aquí!
│   ├── Shipping/
│   │   ├── CalculateRate/
│   │   └── TrackPackage/
│   └── Notifications/
│       └── SendEmail/
```

**Beneficios:**
✅ Riesgo cero para la funcionalidad existente  
✅ El equipo aprende VSA de forma gradual  
✅ Las nuevas funcionalidades salen más rápido  
✅ Fácil de revertir si es necesario  

**Fase 2: migración estratégica (mes 3-6)**

Migra una funcionalidad a la vez. Empieza por CRUD sencillos:

```csharp

// Paso 1: elige una funcionalidad sencilla
// Buenos candidatos:
// - Funcionalidades añadidas recientemente (menos lastre legacy)
// - Funcionalidades que cambian con frecuencia
// - CRUD simple con pocas dependencias

// Paso 2: crea el slice
Features/Products/Archive/ArchiveProduct.cs

// Paso 3: prueba a fondo

// Paso 4: elimina el código antiguo SOLO después de que el nuevo esté en producción
```

**Fase 3: convivencia de ambos (continuo)**

Después de 6 meses:
- 70-80% basado en slices
- 20-30% todavía por capas
- **¡Y eso está perfectamente bien!**

No fuerces la migración si el código antiguo funciona. Céntrate en que el desarrollo nuevo vaya en slices.

**Ejemplo de cronograma real:**

```
Mes 1:  Construir 3 funcionalidades nuevas como slices
Mes 2:  Migrar 5 operaciones CRUD sencillas
Mes 3:  Migrar 3 funcionalidades medianas
Mes 4:  Construir todas las funcionalidades nuevas como slices
Mes 5:  Migrar 2 funcionalidades complejas
Mes 6:  Dejar de migrar, centrarse en desarrollo nuevo
Resultado: ~75% basado en slices, velocidad del equipo +40%
```

**Cuándo dejar de migrar:**
- La funcionalidad es compleja y funciona bien
- El coste de migrar > el beneficio
- La funcionalidad cambia poco
- El equipo todavía no se siente cómodo

---

## ⚠️ Errores habituales (y cómo evitarlos)

Incluso con su simplicidad, es fácil perder el espíritu "vertical". Estos son los errores más comunes:

### 1. La trampa de la carpeta "Shared"

**La pregunta #1 al empezar con VSA:** *"¿Dónde pongo el código que usan varias funcionalidades? ¿No voy a terminar con una enorme carpeta Shared?"*

**El problema:**

Ves dos funcionalidades que envían correos y de inmediato creas:

```
Common/
├── Services/
│   └── EmailService.cs
├── DTOs/
│   ├── ProductDto.cs         # ¡Específico de una funcionalidad!
│   └── OrderDto.cs           # ¡Específico de una funcionalidad!
├── Validators/
│   └── CreateOrderValidator.cs  # ¡Específico de una funcionalidad!
└── Helpers/
    └── (Todo lo demás)
```

Antes de que te des cuenta, `Common` es un vertedero y las funcionalidades están fuertemente acopladas.

**La solución: una regla sencilla**

> **Comparte infraestructura, duplica lógica de negocio.**

**✅ Está bien compartir:**

```
Common/
├── Behaviors/              # Pipeline de MediatR (logging, validación)
├── Results/               # Tipo genérico Result<T>
├── Interfaces/
│   ├── IEmailSender.cs    # Servicios externos
│   └── IFileStorage.cs
└── Extensions/
    └── ValidationExtensions.cs  # Reglas sencillas y reutilizables
```

**Por qué:** son cross-cutting concerns que se aplican de forma uniforme a TODAS las funcionalidades.

**❌ No compartas:**

- DTOs entre funcionalidades (cada funcionalidad tiene los suyos)
- Lógica de negocio entre funcionalidades (duplica en su lugar)
- Validadores específicos de una funcionalidad
- Carpetas de "Helpers" o "Utilities"

**La idea clave:**

Que varias funcionalidades compartan la misma entidad de base de datos no significa que deban compartir DTOs:

```csharp
// Data/Entities/Product.cs - Entidad de base de datos compartida
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; }
    public decimal Price { get; set; }
}

// Features/Products/Create/CreateProduct.cs
public record Command(string Name, decimal Price); // Solo lo que necesita Create

// Features/Products/List/ListProducts.cs  
public record ProductDto(int Id, string Name, decimal Price); // ¡Diferente!

// Features/Products/GetDetails/GetProductDetails.cs
public record DetailedProductDto(
    int Id, 
    string Name, 
    decimal Price, 
    string Description,
    List<ReviewDto> Reviews
); // ¡Completamente distinto!
```

**El chequeo de salud:**

Tu carpeta `Common` está sana si:

✅ < 10 archivos en total  
✅ Sin lógica de negocio  
✅ Sin código específico de una funcionalidad  
✅ Podría publicarse como un paquete NuGet  

Tu carpeta `Common` tiene problemas si:

❌ > 20 archivos  
❌ Tiene una carpeta "Helpers"  
❌ Tiene DTOs  
❌ Las funcionalidades dependen muchísimo de ella  

**Cuando tengas dudas:**

Pregúntate: **"¿Esto es infraestructura o lógica de negocio?"**
- Infraestructura → Common (quizá)
- Lógica de negocio → Feature (sin duda)

**Recuerda:** tres archivos en Common es mejor que treinta.

### 2. Lógica filtrándose a los endpoints

**El error:** meter reglas de negocio `if/else` dentro de la minimal API o del Controller.

```csharp
// ❌ NO HAGAS ESTO
app.MapPost("/api/products", async (CreateProductRequest request, AppDbContext db) =>
{
    // ¡Lógica de negocio en el endpoint!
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

**La solución:** el endpoint debe ser un envoltorio fino. Su único trabajo es recibir la petición y llamar a `mediator.Send()`.

```csharp
// ✅ HAZ ESTO
app.MapPost("/api/products", async (CreateProduct.Command request, IMediator mediator) =>
{
    var result = await mediator.Send(request);
    return result.IsSuccess ? Results.Created(...) : Results.BadRequest(result.Error);
});
```

Toda la lógica de negocio y la validación permanecen en el handler y en el validator.

### 3. Crear slices "Dios"

**El error:** crear un único slice llamado `ProductManagement` que gestiona Create, Update, Delete, List, Search, Export, Import.

```
Features/
└── Products/
    └── ProductManagement/     # ❌ Slice "Dios"
        └── ProductManager.cs   # 2000 líneas de código
```

**La solución:** ¡Divídelos! Cada caso de uso es su propio slice.

```
Features/
└── Products/
    ├── Create/               # ✅ Una responsabilidad
    ├── Update/               # ✅ Una responsabilidad
    ├── Delete/               # ✅ Una responsabilidad
    ├── List/                 # ✅ Una responsabilidad
    └── Search/               # ✅ Una responsabilidad
```

**Por qué:** mantenerlos separados hace que el código sea más fácil de:
- Encontrar (sabes exactamente dónde vive "Crear producto")
- Probar (tests más pequeños y enfocados)
- Modificar (los cambios no afectan a otras operaciones)
- Eliminar (elimina toda la carpeta si la funcionalidad queda obsoleta)

### 4. Extracción prematura a Common

**El error:** ver código similar dos veces y extraerlo de inmediato a Common.

```csharp
// Dos funcionalidades tienen validación similar
// Features/Products/Create - valida el precio
// Features/Orders/Create - valida el total

// NO crees de inmediato:
// Common/Validators/MoneyValidator.cs
```

**La solución:** espera al tercer uso (la regla de tres). El código podría diverger:
- Products podría necesitar reglas de precio distintas por categoría
- Orders podría necesitar reglas distintas para mayorista frente a minorista

**Copia y pega dos veces. Extrae al tercer uso.**

---

## ✅ Cuándo usar Vertical Slice Architecture

**Ideal para:**

✅ **Aplicaciones con mucho CRUD** - e-commerce, CMS, dashboards  
✅ **Microservicios** - cada servicio organizado de forma natural por funcionalidades  
✅ **APIs con muchos endpoints** - fácil encontrar y modificar operaciones concretas  
✅ **Equipos que valoran la velocidad** - menos ceremonia = desarrollo más rápido  
✅ **Sistemas evolutivos** - cuando no sabes cómo crecerá el sistema  

**Considera alternativas cuando:**

❌ **Lógica de dominio compartida y compleja** - modelado de dominio pesado con agregados  
❌ **Necesitas cambiar de infraestructura con frecuencia** - múltiples proveedores de base de datos  
❌ **Estás construyendo frameworks o librerías** - la reutilización importa más que la velocidad de desarrollo  

---

## 🎯 Puntos clave

1. **Organiza por funcionalidad, no por capa** - todo lo de "Crear producto" en un mismo sitio

2. **Alta cohesión, bajo acoplamiento** - las funcionalidades son autocontenidas e independientes

3. **Abstracciones mínimas** - créalas solo cuando tengas comportamiento compartido real

4. **Adopción incremental** - empieza hoy con las funcionalidades nuevas, migra de forma gradual

5. **Comparte infraestructura, duplica lógica de negocio** - mantén la carpeta Common pequeña

6. **Los behaviors de MediatR gestionan los cross-cutting concerns** - validación y logging son automáticos

7. **Los tests de integración dan la mayor confianza** - prueba slices completos de extremo a extremo

---

## 💬 ¿Qué sigue?

Ahora que entiendes Vertical Slice Architecture, aquí van algunas preguntas que podrías tener:

**"¿Cómo gestiono los Domain Events para comunicar slices sin acoplarlos?"**

Los domain events con notificaciones de MediatR permiten que las funcionalidades reaccionen entre sí sin dejar de ser independientes. Un evento `OrderCreated` puede disparar actualizaciones de inventario, notificaciones por correo, y tracking de analítica, todo en handlers separados.

**"¿Y las reglas de negocio complejas compartidas entre funcionalidades?"**

Si realmente tienes lógica de dominio compartida (no solo código similar), puedes crear una pequeña capa de dominio con esa lógica central. Las funcionalidades la invocan, pero siguen siendo slices independientes.

**"¿Puedo combinar esto con DDD?"**

¡Por supuesto! Usa Vertical Slices para la mayoría de las funcionalidades, y una capa de dominio para tus agregados de negocio principales. Se complementan muy bien.

---
