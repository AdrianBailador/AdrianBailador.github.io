---
title: "Vertical Slice Architecture in .NET"
summary: "Wie Vertical Slice Architecture Code nach Features statt nach Schichten organisiert – und so Kopplung reduziert und die Entwicklung in .NET-Anwendungen beschleunigt"
date: "2026-02-13"
tags: ["csharp", "dotnet", "architecture", "design-patterns", "mediatr", "best-practices"]
---

![Vertical Slice Architecture in .NET – von Adrian Bailador Panero](VSA.png)

## Organisiere deinen Code nach dem, was er tut – nicht danach, wo er wohnt

Die meisten .NET-Anwendungen sind in horizontale Schichten gegliedert: Präsentation, Business-Logik und Datenzugriff. Aber was, wenn wir Code stattdessen nach **Business-Features** organisieren würden?

Willkommen bei **Vertical Slice Architecture (VSA)**, einem Pattern, das verändert, wie wir moderne .NET-Anwendungen strukturieren.

> **TL;DR:** Vertical Slice Architecture gruppiert den gesamten Code eines Features an einem Ort (API → Logik → Datenbank). Kein Hin- und Herspringen zwischen 5 Ordnern mehr, um eine Sache zu verstehen.

---

## 🎂 Was ist Vertical Slice Architecture?

Vertical Slice Architecture ist ein Code-Organisationsmuster, das den gesamten Code für ein einzelnes Feature oder einen Use Case zusammenfasst – von der Benutzeroberfläche bis zur Datenbank.

### Das Kernkonzept

Stell dir deine Anwendung als Kuchen vor. Traditionelle Architekturen schneiden den Kuchen **horizontal** in Schichten:

* **Obere Schicht:** Präsentation (Controller, Views)
* **Mittlere Schicht:** Business-Logik (Services, Commands)
* **Untere Schicht:** Datenzugriff (Repositories, DbContext)

**Vertical Slice Architecture** schneidet den Kuchen vertikal. Jede Scheibe (Slice) enthält alles, was für ein bestimmtes Feature nötig ist:

* **Slice 1:** "Produkt erstellen" → Vollständig von der API bis zur Datenbank
* **Slice 2:** "Bestellung versenden" → Vollständig von der API bis zur Datenbank
* **Slice 3:** "Benutzer registrieren" → Vollständig von der API bis zur Datenbank

### Warum "vertikal"?

Ein vertikaler Slice **durchschneidet alle Schichten** für ein einzelnes Feature. Musst du "Produkt erstellen" um ein Feld erweitern, berührst du nur Dateien in `Features/Products/Create/`. Kein Springen zwischen Controllern → Services → Repositories.

---

## 📁 Projektstruktur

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
├── Common/              # Nur wirklich geteilte Infrastruktur
│   ├── Behaviors/       # MediatR Pipeline Behaviors
│   └── Results/
├── Data/
│   ├── AppDbContext.cs
│   └── Entities/
└── Program.cs
```

Alles für "Produkt erstellen" lebt an einem Ort: `Features/Products/Create/`.

---

## ⚖️ Kernprinzipien

### 1. Feature-first-Organisation

Code wird nach **dem, was er tut** (Business-Fähigkeit) organisiert, nicht nach **dem, was er ist** (technische Rolle).

| Traditionell (geschichtet) | Vertical Slice |
| :--- | :--- |
| `Controllers/ProductsController.cs` | `Features/Products/Create/CreateProduct.cs` |
| `Services/ProductService.cs` | `Features/Products/Create/CreateProductEndpoint.cs` |
| `Repositories/ProductRepository.cs` | (Logik & Datenzugriff liegen im Slice) |

Um "Produkt erstellen" zu verstehen, liest du **einen Ordner** statt **drei Dateien in drei verschiedenen Ordnern**.

### 2. Hohe Kohäsion, geringe Kopplung

* **Hohe Kohäsion:** Zusammenhängender Code bleibt zusammen. Command, Validierung und Logik liegen alle in einer Datei oder einem Ordner. Du siehst das vollständige Bild sofort.
* **Geringe Kopplung:** Features hängen nicht voneinander ab. "Produkt erstellen" zu löschen bricht "Bestellung versenden" nicht. Jedes Feature kann sich unabhängig weiterentwickeln.

### 3. Minimale Abstraktionen

Erstelle Abstraktionen nur, wenn tatsächlich gemeinsames Verhalten vorliegt. In VSA nutzt man oft den `DbContext` direkt im Handler.

**Mach das nicht:**
```csharp
// Abstraktion für eine einzige Implementierung
public interface IProductRepository
{
    Task<Product> GetByIdAsync(int id);
}

public class ProductRepository : IProductRepository
{
    // Einzige Implementierung, wird nie ausgetauscht
}
```

**Mach das:**
```csharp
// Direkter Datenbankzugriff im Handler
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

Wenn du deine DB morgen nicht gegen eine Textdatei austauschst, brauchst du wahrscheinlich keine Repository-Schicht.

### 4. Duplikation statt falscher Abstraktion

Es ist völlig in Ordnung, ein DTO oder ein kleines Stück Logik zwischen Slices zu duplizieren, wenn das ihre Unabhängigkeit bewahrt.

```csharp
// Products/Create
var product = new Product {
    CreatedAt = DateTime.UtcNow,
    CreatedBy = _currentUser.Id
};

// Orders/Create - Gleicher Code, das ist okay!
var order = new Order {
    CreatedAt = DateTime.UtcNow,
    CreatedBy = _currentUser.Id
};
```

> **Die Rule of Three:** Extrahiere gemeinsamen Code erst, wenn du ihn in 3 oder mehr Features verwendest – nicht vorher.

Warum? Weil diese beiden Features in Zukunft divergieren könnten. Vorzeitige Abstraktion erzeugt Kopplung.

---

## 🛠️ Vollständige Implementierung: "Produkt erstellen"

Bauen wir ein Feature von Grund auf mit **MediatR** und **Minimal APIs**.

### Schritt 1: Der Command und der Handler

```csharp
// Features/Products/Create/CreateProduct.cs

namespace MyApp.Features.Products.Create;

public static class CreateProduct
{
    // Die Anfrage
    public record Command(
        string Name, 
        decimal Price, 
        int CategoryId
    ) : IRequest<Result<int>>;
    
    // Validierungsregeln
    public class Validator : AbstractValidator<Command>
    {
        public Validator()
        {
            RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
            RuleFor(x => x.Price).GreaterThan(0).LessThan(1000000);
            RuleFor(x => x.CategoryId).GreaterThan(0);
        }
    }
    
    // Business-Logik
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
            // Business-Regel: Die Kategorie muss existieren
            var categoryExists = await _db.Categories
                .AnyAsync(c => c.Id == request.CategoryId, ct);
            
            if (!categoryExists)
                return Result<int>.Failure("Category not found");
            
            // Produkt erstellen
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

**Alles in einer Datei:** Request, Validierung und Business-Logik. Du kannst das gesamte Feature verstehen, ohne mehrere Dateien zu öffnen.

### Schritt 2: Der Endpoint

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

Das war's! Ein komplettes Feature in **2 Dateien**.

### Schritt 3: Unterstützende Typen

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

## 🌊 Wie eine Anfrage durchläuft

Verfolgen wir eine Anfrage durch das System:

**Anfrage des Nutzers:** `POST /api/products`
```json
{
  "name": "Laptop",
  "price": 1299.99,
  "categoryId": 5
}
```

**Ablauf:**

1. **Der Endpoint empfängt die Anfrage** → Deserialisiert sie zu `CreateProduct.Command`

2. **Die MediatR-Pipeline beginnt** → `mediator.Send(request)`

3. **Die Validierung läuft automatisch** → `ValidationBehavior` fängt ab und führt `CreateProduct.Validator` aus
   - Schlägt die Validierung fehl → Liefert `400 Bad Request`
   - Besteht die Validierung → Geht weiter zum Handler

4. **Logging (automatisch)** → `LoggingBehavior` protokolliert die Anfrage

5. **Der Handler läuft** → Business-Regeln, Datenbankoperationen

6. **Die Antwort wird zurückgegeben** → `Result<int>` wird in eine HTTP-Antwort umgewandelt
   - Erfolg → `201 Created`
   - Fehler → `400 Bad Request`

**Kernerkenntnis:** Validierung und Logging laufen automatisch über MediatR-Pipeline-Behaviors. Diesen Code schreibst du nicht in jedem Handler erneut.

---

## 🔄 Cross-Cutting Concerns mit MediatR-Behaviors

Gemeinsame Funktionalität wird über Pipeline-Behaviors abgewickelt, nicht über Vererbung oder Basisklassen.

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

### Behaviors in Program.cs registrieren

```csharp
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly);
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
});
```

Jedes Feature bekommt automatisch Validierung und Logging, ohne dass du jeden Handler anfassen musst.

---

## 🧪 Teststrategie

In VSA priorisieren wir **Integrationstests**. Da der Slice in sich geschlossen ist, gibt dir das Testen des API-Endpoints mit einer echten (oder In-Memory-)Datenbank die höchste Sicherheit bei geringstem Aufwand.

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
            price = -10,  // Ungültig
            categoryId = 1 
        };
        
        // Act
        var response = await _client.PostAsJsonAsync("/api/products", command);
        
        // Assert
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }
}
```

**Warum Integrationstests?**
- Testen den gesamten Slice End-to-End
- Validieren, dass alle Teile zusammenarbeiten
- Finden Integrationsprobleme frühzeitig
- Kommen näher an das heran, wie Nutzer das System tatsächlich verwenden

---

## 🔧 Grundlegendes Setup

### Benötigte NuGet-Pakete

```bash
# MediatR für das Request/Response-Pattern
dotnet add package MediatR

# FluentValidation für Validierung
dotnet add package FluentValidation
dotnet add package FluentValidation.DependencyInjectionExtensions

# Carter zur Organisation der Minimal APIs (optional)
dotnet add package Carter

# Entity Framework Core
dotnet add package Microsoft.EntityFrameworkCore
dotnet add package Microsoft.EntityFrameworkCore.SqlServer
```

### Konfiguration von Program.cs

```csharp
var builder = WebApplication.CreateBuilder(args);

// Datenbank
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

// MediatR mit Behaviors
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly);
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
    cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
});

// FluentValidation
builder.Services.AddValidatorsFromAssemblyContaining<Program>();

// Carter (falls verwendet)
builder.Services.AddCarter();

var app = builder.Build();

app.UseHttpsRedirection();
app.MapCarter();  // Registriert alle Endpoints

app.Run();
```

---

## 📚 Gängige Patterns

### Pattern 1: Query-Features (nur Lesen)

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

**Wichtige Punkte:**
- Nutze `Select`, um nur benötigte Daten zu projizieren
- Gib DTOs zurück, keine Entities
- Eine Query, optimiert für genau diesen Use Case

### Pattern 2: List-/Search-Features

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
            
            // Filter anwenden
            if (!string.IsNullOrWhiteSpace(request.SearchTerm))
                query = query.Where(p => p.Name.Contains(request.SearchTerm));
            
            if (request.CategoryId.HasValue)
                query = query.Where(p => p.CategoryId == request.CategoryId.Value);
            
            // Gesamtanzahl ermitteln
            var totalCount = await query.CountAsync(ct);
            
            // Paginierung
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

### Pattern 3: Features mit Domain Events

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
            
            // Event veröffentlichen - andere Features können reagieren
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
        // Inventar innerhalb seines eigenen Features aktualisieren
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

**Kernerkenntnis:** Features bleiben entkoppelt, können aber über MediatR-Notifications auf die Events der anderen reagieren.

---

## 🚀 Kann ich das in einer bestehenden App einsetzen?

**Ja!** Die Superkraft von VSA ist, dass du HEUTE anfangen kannst, ohne irgendetwas neu zu schreiben.

### Strategie für inkrementelle Einführung

**Phase 1: Koexistenz (Monat 1–2)**

Behalte deinen geschichteten Code. Baue neue Features als Slices. Beide können koexistieren:

```
MyApp/
├── Controllers/          # Alter geschichteter Code - funktioniert noch
│   ├── ProductsController.cs
│   └── OrdersController.cs
├── Services/             # Alter geschichteter Code - funktioniert noch
│   ├── ProductService.cs
│   └── OrderService.cs
├── Repositories/         # Alter geschichteter Code - funktioniert noch
│   └── ProductRepository.cs
├── Features/             # Neue Slices - hier anfangen!
│   ├── Shipping/
│   │   ├── CalculateRate/
│   │   └── TrackPackage/
│   └── Notifications/
│       └── SendEmail/
```

**Vorteile:**
✅ Null Risiko für bestehende Funktionalität  
✅ Das Team lernt VSA schrittweise  
✅ Neue Features werden schneller ausgeliefert  
✅ Leicht zurückzurollen, falls nötig  

**Phase 2: Strategische Migration (Monat 3–6)**

Migriere ein Feature nach dem anderen. Starte mit einfachem CRUD:

```csharp

// Schritt 1: Ein einfaches Feature auswählen
// Gute Kandidaten:
// - Kürzlich hinzugefügte Features (weniger Legacy-Ballast)
// - Features, die sich häufig ändern
// - Einfaches CRUD mit wenigen Abhängigkeiten

// Schritt 2: Slice erstellen
Features/Products/Archive/ArchiveProduct.cs

// Schritt 3: Gründlich testen

// Schritt 4: Alten Code ERST löschen, nachdem der neue Code in Produktion ist
```

**Phase 3: Beide leben nebeneinander (fortlaufend)**

Nach 6 Monaten:
- 70–80 % slice-basiert
- 20–30 % noch geschichtet
- **Das ist völlig in Ordnung!**

Erzwinge keine Migration, wenn der alte Code funktioniert. Konzentriere dich darauf, dass neue Entwicklung in Slices stattfindet.

**Beispiel für einen echten Zeitplan:**

```
Monat 1:  3 neue Features als Slices bauen
Monat 2:  5 einfache CRUD-Operationen migrieren
Monat 3:  3 mittlere Features migrieren
Monat 4:  Alle neuen Features als Slices bauen
Monat 5:  2 komplexe Features migrieren
Monat 6:  Migration stoppen, Fokus auf neue Entwicklung
Ergebnis: ~75% slice-basiert, Team-Velocity +40%
```

**Wann man die Migration stoppen sollte:**
- Das Feature ist komplex und funktioniert einwandfrei
- Migrationskosten > Nutzen
- Das Feature ändert sich selten
- Das Team ist noch nicht bereit

---

## ⚠️ Häufige Fallstricke (und wie man sie vermeidet)

Trotz ihrer Einfachheit verliert man leicht den "vertikalen" Geist. Hier die häufigsten Fehler:

### 1. Die "Shared"-Ordner-Falle

**Die Frage Nummer 1 beim Einstieg in VSA:** *"Wohin kommt Code, der von mehreren Features genutzt wird? Lande ich nicht am Ende bei einem riesigen Shared-Ordner?"*

**Das Problem:**

Du siehst zwei Features, die beide E-Mails versenden, und erstellst sofort:

```
Common/
├── Services/
│   └── EmailService.cs
├── DTOs/
│   ├── ProductDto.cs         # Feature-spezifisch!
│   └── OrderDto.cs           # Feature-spezifisch!
├── Validators/
│   └── CreateOrderValidator.cs  # Feature-spezifisch!
└── Helpers/
    └── (Alles andere)
```

Bevor du dich versiehst, ist `Common` eine Abladehalde und Features sind eng gekoppelt.

**Die Lösung: eine einfache Regel**

> **Infrastruktur teilen, Business-Logik duplizieren.**

**✅ Teilen ist okay bei:**

```
Common/
├── Behaviors/              # MediatR-Pipeline (Logging, Validierung)
├── Results/               # Generischer Result<T>-Typ
├── Interfaces/
│   ├── IEmailSender.cs    # Externe Services
│   └── IFileStorage.cs
└── Extensions/
    └── ValidationExtensions.cs  # Einfache, wiederverwendbare Regeln
```

**Warum:** Das sind Cross-Cutting Concerns, die einheitlich für ALLE Features gelten.

**❌ Nicht teilen:**

- DTOs zwischen Features (jedes Feature hat seine eigenen)
- Business-Logik zwischen Features (lieber duplizieren)
- Feature-spezifische Validatoren
- "Helpers"- oder "Utilities"-Ordner

**Die zentrale Erkenntnis:**

Nur weil Features dieselbe Datenbank-Entity teilen, heißt das nicht, dass sie auch DTOs teilen müssen:

```csharp
// Data/Entities/Product.cs - Geteilte Datenbank-Entity
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; }
    public decimal Price { get; set; }
}

// Features/Products/Create/CreateProduct.cs
public record Command(string Name, decimal Price); // Nur was Create braucht

// Features/Products/List/ListProducts.cs  
public record ProductDto(int Id, string Name, decimal Price); // Anders!

// Features/Products/GetDetails/GetProductDetails.cs
public record DetailedProductDto(
    int Id, 
    string Name, 
    decimal Price, 
    string Description,
    List<ReviewDto> Reviews
); // Völlig anders!
```

**Der Gesundheitscheck:**

Dein `Common`-Ordner ist gesund, wenn:

✅ < 10 Dateien insgesamt  
✅ Keine Business-Logik  
✅ Kein feature-spezifischer Code  
✅ Er könnte als NuGet-Paket veröffentlicht werden  

Dein `Common`-Ordner hat Probleme, wenn:

❌ > 20 Dateien  
❌ Er einen "Helpers"-Ordner hat  
❌ Er DTOs enthält  
❌ Features stark von ihm abhängen  

**Im Zweifelsfall:**

Frage dich: **"Ist das Infrastruktur oder Business-Logik?"**
- Infrastruktur → Common (vielleicht)
- Business-Logik → Feature (definitiv)

**Merke dir:** Drei Dateien in Common sind besser als dreißig.

### 2. Logik, die in Endpoints durchsickert

**Der Fehler:** `if/else`-Business-Regeln direkt in die Minimal API oder den Controller zu packen.

```csharp
// ❌ MACH DAS NICHT
app.MapPost("/api/products", async (CreateProductRequest request, AppDbContext db) =>
{
    // Business-Logik im Endpoint!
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

**Die Lösung:** Der Endpoint sollte ein dünner Wrapper sein. Seine einzige Aufgabe ist es, die Anfrage zu empfangen und `mediator.Send()` aufzurufen.

```csharp
// ✅ MACH DAS
app.MapPost("/api/products", async (CreateProduct.Command request, IMediator mediator) =>
{
    var result = await mediator.Send(request);
    return result.IsSuccess ? Results.Created(...) : Results.BadRequest(result.Error);
});
```

Die gesamte Business-Logik und Validierung verbleibt im Handler und im Validator.

### 3. "Gott"-Slices erstellen

**Der Fehler:** einen einzigen Slice namens `ProductManagement` zu erstellen, der Create, Update, Delete, List, Search, Export, Import übernimmt.

```
Features/
└── Products/
    └── ProductManagement/     # ❌ Gott-Slice
        └── ProductManager.cs   # 2000 Zeilen Code
```

**Die Lösung:** Teile sie auf! Jeder Use Case ist sein eigener Slice.

```
Features/
└── Products/
    ├── Create/               # ✅ Eine Verantwortlichkeit
    ├── Update/               # ✅ Eine Verantwortlichkeit
    ├── Delete/               # ✅ Eine Verantwortlichkeit
    ├── List/                 # ✅ Eine Verantwortlichkeit
    └── Search/               # ✅ Eine Verantwortlichkeit
```

**Warum:** Sie getrennt zu halten macht Code leichter zu:
- Finden (man weiß genau, wo "Produkt erstellen" wohnt)
- Testen (kleinere, fokussierte Tests)
- Ändern (Änderungen betreffen keine anderen Operationen)
- Löschen (ganzen Ordner entfernen, wenn das Feature veraltet ist)

### 4. Vorzeitige Extraktion nach Common

**Der Fehler:** ähnlichen Code zweimal zu sehen und ihn sofort nach Common zu extrahieren.

```csharp
// Zwei Features haben ähnliche Validierung
// Features/Products/Create - validiert den Preis
// Features/Orders/Create - validiert den Gesamtbetrag

// Erstelle NICHT sofort:
// Common/Validators/MoneyValidator.cs
```

**Die Lösung:** Warte auf die dritte Verwendung (Rule of Three). Der Code könnte divergieren:
- Products könnte unterschiedliche Preisregeln pro Kategorie brauchen
- Orders könnte unterschiedliche Regeln für Großhandel vs. Einzelhandel brauchen

**Zweimal kopieren und einfügen. Bei der dritten Verwendung extrahieren.**

---

## ✅ Wann Vertical Slice Architecture einsetzen

**Perfekt für:**

✅ **CRUD-intensive Anwendungen** - E-Commerce, CMS, Dashboards  
✅ **Microservices** - jeder Service naturgemäß nach Features organisiert  
✅ **APIs mit vielen Endpoints** - einfach, bestimmte Operationen zu finden und zu ändern  
✅ **Teams, die Geschwindigkeit schätzen** - weniger Zeremonie = schnellere Entwicklung  
✅ **Sich entwickelnde Systeme** - wenn du nicht weißt, wie das System wachsen wird  

**Alternativen in Betracht ziehen bei:**

❌ **Komplexer, geteilter Domänenlogik** - umfangreiche Domänenmodellierung mit Aggregaten  
❌ **Häufigem Austausch der Infrastruktur** - mehrere Datenbankanbieter  
❌ **Dem Bau von Frameworks oder Libraries** - Wiederverwendbarkeit > Feature-Velocity  

---

## 🎯 Die wichtigsten Erkenntnisse

1. **Nach Feature organisieren, nicht nach Schicht** - alles für "Produkt erstellen" an einem Ort

2. **Hohe Kohäsion, geringe Kopplung** - Features sind in sich geschlossen und unabhängig

3. **Minimale Abstraktionen** - erst erstellen, wenn tatsächlich gemeinsames Verhalten vorliegt

4. **Inkrementelle Einführung** - heute mit neuen Features starten, schrittweise migrieren

5. **Infrastruktur teilen, Business-Logik duplizieren** - den Common-Ordner klein halten

6. **MediatR-Behaviors übernehmen Cross-Cutting Concerns** - Validierung und Logging sind automatisch

7. **Integrationstests geben die höchste Sicherheit** - komplette Slices End-to-End testen

---

## 💬 Wie geht es weiter?

Jetzt, wo du Vertical Slice Architecture verstehst, hier ein paar Fragen, die du vielleicht hast:

**"Wie handhabe ich Domain Events, um zwischen Slices zu kommunizieren, ohne sie zu koppeln?"**

Domain Events mit MediatR-Notifications lassen Features aufeinander reagieren, ohne ihre Unabhängigkeit zu verlieren. Ein `OrderCreated`-Event kann Inventar-Updates, E-Mail-Benachrichtigungen und Analytics-Tracking auslösen - jeweils in separaten Handlern.

**"Was ist mit komplexen Business-Regeln, die über Features hinweg geteilt werden?"**

Wenn du wirklich geteilte Domänenlogik hast (nicht nur ähnlichen Code), kannst du eine kleine Domain-Schicht mit dieser Kernlogik erstellen. Features rufen sie auf, bleiben aber unabhängige Slices.

**"Kann ich das mit DDD kombinieren?"**

Auf jeden Fall! Nutze Vertical Slices für die meisten Features und eine Domain-Schicht für deine zentralen Business-Aggregate. Sie ergänzen sich sehr gut.

---
