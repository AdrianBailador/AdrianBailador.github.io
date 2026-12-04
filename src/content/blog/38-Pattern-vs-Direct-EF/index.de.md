---
title: "Repository Pattern vs. direktes EF Core: Die große Debatte"
summary: "Solltest du das Repository Pattern verwenden oder direkt mit dem DbContext arbeiten? Entdecke beide Ansätze mit praktischen Beispielen, Performance-Benchmarks und realen Szenarien, um die richtige Wahl für deine .NET-Projekte zu treffen."
date: "2025-11-29"
tags: ["C#", ".NET", "Entity Framework Core", "Repository Pattern", "DbContext", "Design Patterns", "architecture", "performance", "testing", "Best Practices", "ASP.NET Core", "database", "CRUD", "Domain-Driven Design"]
---

![Repository Pattern vs. direktes EF Core: Die große Debatte – von Adrian Bailador Panero](PatternvsDirect.png)

## Einleitung

Die Arbeit mit .NET und Entity Framework Core führt unweigerlich zu einem der meistdiskutierten Themen der Community: Solltest du das Repository Pattern verwenden oder direkt mit dem DbContext arbeiten? Die Meinungen gehen stark auseinander, und es kann schwierig sein, den richtigen Ansatz für deine Anwendung zu wählen.

In diesem Artikel führe ich dich durch beide Optionen mit praktischen Beispielen, klaren Erklärungen und realem Kontext. Wir untersuchen ihre Vorteile, Nachteile, Performance-Unterschiede und die Fälle, in denen jeder Ansatz wirklich glänzt. Am Ende kannst du eine fundierte, pragmatische Entscheidung treffen, die zu den Anforderungen deiner .NET-Projekte passt – ohne unnötige Komplexität oder Over-Engineering.

⸻


## Inhaltsverzeichnis

- Das Repository Pattern verstehen
- Der direkte EF-Core-Ansatz
- Die Argumente FÜR das Repository Pattern
- Die Argumente GEGEN das Repository Pattern
- Performance-Vergleich
- Praxisszenarien
- Meine Empfehlung
- Best Practices

## Das Repository Pattern Verstehen

Das Repository Pattern ist ein Entwurfsmuster, das eine Abstraktionsschicht zwischen deiner Geschäftslogik und der Datenzugriffslogik schafft. Es kapselt die Logik, die für den Zugriff auf Datenquellen erforderlich ist.

### Einfache Repository-Implementierung

```csharp
// Generische Repository-Schnittstelle
public interface IRepository<T> where T : class
{
    Task<T?> GetByIdAsync(int id);
    Task<IEnumerable<T>> GetAllAsync();
    Task<T> AddAsync(T entity);
    Task UpdateAsync(T entity);
    Task DeleteAsync(int id);
    Task<IEnumerable<T>> FindAsync(Expression<Func<T, bool>> predicate);
}

// Generische Repository-Implementierung
public class Repository<T> : IRepository<T> where T : class
{
    private readonly ApplicationDbContext _context;
    private readonly DbSet<T> _dbSet;

    public Repository(ApplicationDbContext context)
    {
        _context = context;
        _dbSet = context.Set<T>();
    }

    public async Task<T?> GetByIdAsync(int id)
    {
        return await _dbSet.FindAsync(id);
    }

    public async Task<IEnumerable<T>> GetAllAsync()
    {
        return await _dbSet.ToListAsync();
    }

    public async Task<T> AddAsync(T entity)
    {
        await _dbSet.AddAsync(entity);
        await _context.SaveChangesAsync();
        return entity;
    }

    public async Task UpdateAsync(T entity)
    {
        _dbSet.Update(entity);
        await _context.SaveChangesAsync();
    }

    public async Task DeleteAsync(int id)
    {
        var entity = await GetByIdAsync(id);
        if (entity != null)
        {
            _dbSet.Remove(entity);
            await _context.SaveChangesAsync();
        }
    }

    public async Task<IEnumerable<T>> FindAsync(Expression<Func<T, bool>> predicate)
    {
        return await _dbSet.Where(predicate).ToListAsync();
    }
}
```

### Spezifisches Repository für Komplexe Abfragen

```csharp
public interface IOrderRepository : IRepository<Order>
{
    Task<IEnumerable<Order>> GetOrdersByCustomerIdAsync(int customerId);
    Task<IEnumerable<Order>> GetPendingOrdersAsync();
    Task<decimal> GetTotalRevenueByDateRangeAsync(DateTime start, DateTime end);
}

public class OrderRepository : Repository<Order>, IOrderRepository
{
    private readonly ApplicationDbContext _context;

    public OrderRepository(ApplicationDbContext context) : base(context)
    {
        _context = context;
    }

    public async Task<IEnumerable<Order>> GetOrdersByCustomerIdAsync(int customerId)
    {
        return await _context.Orders
            .Include(o => o.OrderItems)
            .ThenInclude(oi => oi.Product)
            .Where(o => o.CustomerId == customerId)
            .OrderByDescending(o => o.OrderDate)
            .ToListAsync();
    }

    public async Task<IEnumerable<Order>> GetPendingOrdersAsync()
    {
        return await _context.Orders
            .Include(o => o.Customer)
            .Where(o => o.Status == OrderStatus.Pending)
            .ToListAsync();
    }

    public async Task<decimal> GetTotalRevenueByDateRangeAsync(DateTime start, DateTime end)
    {
        return await _context.Orders
            .Where(o => o.OrderDate >= start && o.OrderDate <= end)
            .SumAsync(o => o.TotalAmount);
    }
}
```

### Verwendung in der Service-Schicht

```csharp
public class OrderService
{
    private readonly IOrderRepository _orderRepository;

    public OrderService(IOrderRepository orderRepository)
    {
        _orderRepository = orderRepository;
    }

    public async Task<OrderDto> CreateOrderAsync(CreateOrderDto dto)
    {
        var order = new Order
        {
            CustomerId = dto.CustomerId,
            OrderDate = DateTime.UtcNow,
            Status = OrderStatus.Pending,
            TotalAmount = dto.TotalAmount
        };

        var createdOrder = await _orderRepository.AddAsync(order);
        return MapToDto(createdOrder);
    }

    public async Task<IEnumerable<OrderDto>> GetCustomerOrdersAsync(int customerId)
    {
        var orders = await _orderRepository.GetOrdersByCustomerIdAsync(customerId);
        return orders.Select(MapToDto);
    }
}
```

## Der Direkte EF-Core-Ansatz

Der direkte Ansatz bedeutet, den DbContext direkt in deinen Services zu verwenden, ohne Abstraktionsschicht.

### Service mit Direktem DbContext

```csharp
public class OrderService
{
    private readonly ApplicationDbContext _context;

    public OrderService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<OrderDto> CreateOrderAsync(CreateOrderDto dto)
    {
        var order = new Order
        {
            CustomerId = dto.CustomerId,
            OrderDate = DateTime.UtcNow,
            Status = OrderStatus.Pending,
            TotalAmount = dto.TotalAmount
        };

        _context.Orders.Add(order);
        await _context.SaveChangesAsync();
        
        return MapToDto(order);
    }

    public async Task<IEnumerable<OrderDto>> GetCustomerOrdersAsync(int customerId)
    {
        var orders = await _context.Orders
            .Include(o => o.OrderItems)
            .ThenInclude(oi => oi.Product)
            .Where(o => o.CustomerId == customerId)
            .OrderByDescending(o => o.OrderDate)
            .ToListAsync();

        return orders.Select(MapToDto);
    }

    public async Task<IEnumerable<OrderDto>> GetPendingOrdersAsync()
    {
        return await _context.Orders
            .Include(o => o.Customer)
            .Where(o => o.Status == OrderStatus.Pending)
            .Select(o => new OrderDto
            {
                Id = o.Id,
                CustomerName = o.Customer.Name,
                OrderDate = o.OrderDate,
                Status = o.Status.ToString(),
                TotalAmount = o.TotalAmount
            })
            .ToListAsync();
    }

    public async Task<decimal> GetTotalRevenueByDateRangeAsync(DateTime start, DateTime end)
    {
        return await _context.Orders
            .Where(o => o.OrderDate >= start && o.OrderDate <= end)
            .SumAsync(o => o.TotalAmount);
    }
}
```

## Die Argumente FÜR das Repository Pattern

### 1. **Testbarkeit**

Das Repository Pattern vereinfacht Unit-Tests, da es das Mocken des Repositorys ermöglicht:

```csharp
public class OrderServiceTests
{
    [Fact]
    public async Task CreateOrder_ShouldReturnOrderDto()
    {
        // Arrange
        var mockRepository = new Mock<IOrderRepository>();
        var expectedOrder = new Order { Id = 1, CustomerId = 1 };
        
        mockRepository
            .Setup(r => r.AddAsync(It.IsAny<Order>()))
            .ReturnsAsync(expectedOrder);

        var service = new OrderService(mockRepository.Object);
        var dto = new CreateOrderDto { CustomerId = 1, TotalAmount = 100 };

        // Act
        var result = await service.CreateOrderAsync(dto);

        // Assert
        Assert.NotNull(result);
        mockRepository.Verify(r => r.AddAsync(It.IsAny<Order>()), Times.Once);
    }
}
```

### 2. **Trennung der Zuständigkeiten**

Klare Trennung zwischen Geschäftslogik und Datenzugriff:

```csharp
// Geschäftslogik-Schicht
public class OrderProcessingService
{
    private readonly IOrderRepository _orderRepository;
    private readonly IPaymentService _paymentService;
    private readonly IEmailService _emailService;

    public OrderProcessingService(
        IOrderRepository orderRepository,
        IPaymentService paymentService,
        IEmailService emailService)
    {
        _orderRepository = orderRepository;
        _paymentService = paymentService;
        _emailService = emailService;
    }

    public async Task<bool> ProcessOrderAsync(int orderId)
    {
        // Geschäftslogik hier - klar und fokussiert
        var order = await _orderRepository.GetByIdAsync(orderId);
        if (order == null) return false;

        var paymentResult = await _paymentService.ProcessPaymentAsync(order);
        if (!paymentResult.Success) return false;

        order.Status = OrderStatus.Paid;
        await _orderRepository.UpdateAsync(order);

        await _emailService.SendOrderConfirmationAsync(order);
        return true;
    }
}
```

### 3. **Zentralisierte Datenzugriffslogik**

Alle Datenbankabfragen an einem Ort, was die Wartung erleichtert:

```csharp
public class ProductRepository : Repository<Product>, IProductRepository
{
    private readonly ApplicationDbContext _context;

    public ProductRepository(ApplicationDbContext context) : base(context)
    {
        _context = context;
    }

    // Zentralisierte komplexe Abfrage
    public async Task<IEnumerable<Product>> GetActiveProductsWithStockAsync()
    {
        return await _context.Products
            .Include(p => p.Category)
            .Include(p => p.Supplier)
            .Where(p => p.IsActive && p.Stock > 0)
            .OrderBy(p => p.Name)
            .ToListAsync();
    }

    // Wenn sich die Abfragelogik ändert, aktualisierst du sie nur hier
    public async Task<IEnumerable<Product>> GetLowStockProductsAsync(int threshold = 10)
    {
        return await _context.Products
            .Where(p => p.IsActive && p.Stock <= threshold)
            .Include(p => p.Supplier)
            .ToListAsync();
    }
}
```

### 4. **Unabhängigkeit vom Datenbankanbieter**

Einfacherer Wechsel zwischen verschiedenen Datenquellen:

```csharp
// Die Schnittstelle bleibt gleich
public interface ICustomerRepository
{
    Task<Customer?> GetByEmailAsync(string email);
    Task<IEnumerable<Customer>> GetActiveCustomersAsync();
}

// SQL-Server-Implementierung
public class SqlServerCustomerRepository : ICustomerRepository
{
    private readonly ApplicationDbContext _context;
    
    public async Task<Customer?> GetByEmailAsync(string email)
    {
        return await _context.Customers
            .FirstOrDefaultAsync(c => c.Email == email);
    }
    
    public async Task<IEnumerable<Customer>> GetActiveCustomersAsync()
    {
        return await _context.Customers
            .Where(c => c.IsActive)
            .ToListAsync();
    }
}

// MongoDB-Implementierung (hypothetisch)
public class MongoCustomerRepository : ICustomerRepository
{
    private readonly IMongoCollection<Customer> _collection;
    
    public async Task<Customer?> GetByEmailAsync(string email)
    {
        return await _collection
            .Find(c => c.Email == email)
            .FirstOrDefaultAsync();
    }
    
    public async Task<IEnumerable<Customer>> GetActiveCustomersAsync()
    {
        return await _collection
            .Find(c => c.IsActive)
            .ToListAsync();
    }
}
```

## Die Argumente GEGEN das Repository Pattern

### 1. **EF Core Ist Bereits ein Repository Pattern**

DbContext und DbSet implementieren bereits die Repository- und Unit-of-Work-Patterns:

```csharp
// Der DbContext IST eine Unit of Work
public class ApplicationDbContext : DbContext
{
    // Das DbSet<T> IST ein Repository
    public DbSet<Order> Orders { get; set; }
    public DbSet<Customer> Customers { get; set; }
    public DbSet<Product> Products { get; set; }

    // SaveChanges verwaltet die Transaktion
    public override async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        return await base.SaveChangesAsync(cancellationToken);
    }
}
```

### 2. **Über-Abstraktion und Unnötige Komplexität**

Eine zusätzliche Repository-Schicht kann unnötige Indirektion erzeugen:

```csharp
// Mit Repository: 3 Indirektionsebenen
Controller -> Service -> Repository -> DbContext

// Direktes EF Core: 2 Ebenen
Controller -> Service (mit DbContext)

// Beispiel für Über-Abstraktion
public class CustomerRepository : ICustomerRepository
{
    private readonly ApplicationDbContext _context;
    
    // Diese Methode umschließt buchstäblich nur den DbContext
    public async Task<Customer?> GetByIdAsync(int id)
    {
        return await _context.Customers.FindAsync(id); // Sinnloser Wrapper
    }
}
```

### 3. **Verlust Mächtiger EF-Core-Funktionen**

Repositories können leistungsstarke EF-Core-Funktionen verbergen:

```csharp
// Direktes EF Core - Die volle Kraft von IQueryable
public async Task<PagedResult<ProductDto>> GetProductsAsync(ProductFilter filter)
{
    IQueryable<Product> query = _context.Products
        .Include(p => p.Category)
        .AsQueryable();

    // Dynamische Filterung
    if (!string.IsNullOrEmpty(filter.CategoryName))
        query = query.Where(p => p.Category.Name == filter.CategoryName);

    if (filter.MinPrice.HasValue)
        query = query.Where(p => p.Price >= filter.MinPrice.Value);

    if (filter.MaxPrice.HasValue)
        query = query.Where(p => p.Price <= filter.MaxPrice.Value);

    // Effiziente Projektion - wählt nur benötigte Spalten aus
    var pagedQuery = query
        .OrderBy(p => p.Name)
        .Skip((filter.Page - 1) * filter.PageSize)
        .Take(filter.PageSize)
        .Select(p => new ProductDto
        {
            Id = p.Id,
            Name = p.Name,
            Price = p.Price,
            CategoryName = p.Category.Name
        });

    var items = await pagedQuery.ToListAsync();
    var totalCount = await query.CountAsync();

    return new PagedResult<ProductDto>
    {
        Items = items,
        TotalCount = totalCount,
        Page = filter.Page,
        PageSize = filter.PageSize
    };
}

// Mit Repository - Du müsstest IQueryable offenlegen oder unzählige Methoden erstellen
public interface IProductRepository
{
    IQueryable<Product> GetQueryable(); // Undichte Abstraktion
    // ODER
    Task<IEnumerable<Product>> GetByCategoryAsync(string category);
    Task<IEnumerable<Product>> GetByPriceRangeAsync(decimal min, decimal max);
    Task<IEnumerable<Product>> GetByCategoryAndPriceAsync(string category, decimal min, decimal max);
    // ... endlose Kombinationen
}
```

### 4. **EF Core zu Testen Ist Einfacher Als Gedacht**

Mit dem InMemory-Provider oder SQLite ist das Testen unkompliziert:

```csharp
public class OrderServiceTests
{
    private ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
            .Options;

        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task GetPendingOrders_ShouldReturnOnlyPendingOrders()
    {
        // Arrange
        await using var context = CreateDbContext();
        context.Orders.AddRange(
            new Order { Id = 1, Status = OrderStatus.Pending },
            new Order { Id = 2, Status = OrderStatus.Completed },
            new Order { Id = 3, Status = OrderStatus.Pending }
        );
        await context.SaveChangesAsync();

        var service = new OrderService(context);

        // Act
        var result = await service.GetPendingOrdersAsync();

        // Assert
        Assert.Equal(2, result.Count());
        Assert.All(result, o => Assert.Equal("Pending", o.Status));
    }
}
```

### 5. **Performance-Overhead**

Jede Abstraktion fügt Overhead hinzu:

```csharp
// Repository-Ansatz - Mehrere Ausführungsebenen
var orders = await _orderRepository.GetOrdersByCustomerIdAsync(customerId);
// Ausführung: Controller -> Service -> Repository -> DbContext -> Datenbank

// Direkter DbContext - Weniger Ebenen
var orders = await _context.Orders
    .Where(o => o.CustomerId == customerId)
    .ToListAsync();
// Ausführung: Controller -> Service (DbContext) -> Datenbank
```

## Performance-Vergleich

Schauen wir uns einen echten Benchmark an, der beide Ansätze vergleicht:

```csharp
[MemoryDiagnoser]
public class RepositoryVsDirectBenchmark
{
    private ApplicationDbContext _context;
    private IOrderRepository _repository;

    [GlobalSetup]
    public void Setup()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase("BenchmarkDb")
            .Options;

        _context = new ApplicationDbContext(options);
        _repository = new OrderRepository(_context);

        // Testdaten (Seed)
        for (int i = 1; i <= 1000; i++)
        {
            _context.Orders.Add(new Order
            {
                Id = i,
                CustomerId = i % 100,
                OrderDate = DateTime.UtcNow.AddDays(-i),
                TotalAmount = i * 10
            });
        }
        _context.SaveChanges();
    }

    [Benchmark]
    public async Task<int> WithRepository()
    {
        var orders = await _repository.FindAsync(o => o.CustomerId == 50);
        return orders.Count();
    }

    [Benchmark]
    public async Task<int> WithDirectDbContext()
    {
        var orders = await _context.Orders
            .Where(o => o.CustomerId == 50)
            .ToListAsync();
        return orders.Count;
    }

    [Benchmark]
    public async Task<int> WithDirectDbContext_Projection()
    {
        // Am effizientesten - wählt nur benötigte Daten aus
        return await _context.Orders
            .Where(o => o.CustomerId == 50)
            .CountAsync();
    }
}

/*
Ergebnisse (typisch):
|                        Method |     Mean |   Error |  StdDev |  Gen 0 | Allocated |
|------------------------------ |---------:|--------:|--------:|-------:|----------:|
|                WithRepository | 125.4 μs | 2.1 μs  | 1.9 μs  | 2.4414 |   15.6 KB |
|          WithDirectDbContext  | 118.2 μs | 1.8 μs  | 1.6 μs  | 2.1973 |   14.2 KB |
| WithDirectDbContext_Projection|  95.3 μs | 1.2 μs  | 1.1 μs  | 0.9766 |    6.1 KB |
*/
```

## Praxisszenarien

### Szenario 1: Einfache CRUD-Anwendung

**Beste Wahl: Direktes EF Core**

```csharp
// Für einen einfachen Blog oder eine Todo-App fügen Repositories unnötige Komplexität hinzu
public class BlogPostService
{
    private readonly ApplicationDbContext _context;

    public BlogPostService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<IEnumerable<BlogPostDto>> GetRecentPostsAsync(int count = 10)
    {
        return await _context.BlogPosts
            .Include(p => p.Author)
            .Include(p => p.Category)
            .Where(p => p.IsPublished)
            .OrderByDescending(p => p.PublishedDate)
            .Take(count)
            .Select(p => new BlogPostDto
            {
                Id = p.Id,
                Title = p.Title,
                Excerpt = p.Content.Substring(0, 200),
                AuthorName = p.Author.Name,
                CategoryName = p.Category.Name,
                PublishedDate = p.PublishedDate
            })
            .ToListAsync();
    }
}
```

### Szenario 2: Komplexe Unternehmensanwendung

**Beste Wahl: Repository Pattern (mit Einschränkungen)**

```csharp
// Mehrere Teams, komplexe Geschäftslogik, Bedarf an Abstraktion
public interface IOrderRepository
{
    Task<Order?> GetOrderWithDetailsAsync(int orderId);
    Task<IEnumerable<Order>> GetOrdersByStatusAsync(OrderStatus status);
    Task<OrderStatistics> GetOrderStatisticsAsync(DateTime from, DateTime to);
}

public class OrderProcessingService
{
    private readonly IOrderRepository _orderRepository;
    private readonly IPaymentRepository _paymentRepository;
    private readonly IInventoryRepository _inventoryRepository;
    private readonly INotificationService _notificationService;

    public OrderProcessingService(
        IOrderRepository orderRepository,
        IPaymentRepository paymentRepository,
        IInventoryRepository inventoryRepository,
        INotificationService notificationService)
    {
        _orderRepository = orderRepository;
        _paymentRepository = paymentRepository;
        _inventoryRepository = inventoryRepository;
        _notificationService = notificationService;
    }

    public async Task<ProcessOrderResult> ProcessOrderAsync(int orderId)
    {
        var order = await _orderRepository.GetOrderWithDetailsAsync(orderId);
        if (order == null)
            return ProcessOrderResult.NotFound();

        // Komplexe Geschäftslogik, die mehrere Repositories koordiniert
        var inventoryCheck = await _inventoryRepository.CheckAvailabilityAsync(order.OrderItems);
        if (!inventoryCheck.AllAvailable)
            return ProcessOrderResult.InsufficientInventory(inventoryCheck.UnavailableItems);

        var payment = await _paymentRepository.ProcessPaymentAsync(order);
        if (!payment.Success)
            return ProcessOrderResult.PaymentFailed(payment.ErrorMessage);

        await _inventoryRepository.ReserveItemsAsync(order.OrderItems);
        order.Status = OrderStatus.Processing;
        await _orderRepository.UpdateAsync(order);

        await _notificationService.SendOrderConfirmationAsync(order);

        return ProcessOrderResult.Success(order);
    }
}
```

### Szenario 3: Microservices-Architektur

**Beste Wahl: Hybrider Ansatz**

```csharp
// Verwende Repositories für Querschnittsbelange, direkten DbContext für einfache Abfragen
public class OrderService
{
    private readonly ApplicationDbContext _context;
    private readonly ICacheRepository _cacheRepository;
    private readonly IAuditRepository _auditRepository;

    public OrderService(
        ApplicationDbContext context,
        ICacheRepository cacheRepository,
        IAuditRepository auditRepository)
    {
        _context = context;
        _cacheRepository = cacheRepository;
        _auditRepository = auditRepository;
    }

    public async Task<OrderDto?> GetOrderAsync(int orderId)
    {
        // Zuerst den Cache prüfen (Repository für Querschnittsbelang)
        var cached = await _cacheRepository.GetAsync<OrderDto>($"order:{orderId}");
        if (cached != null)
            return cached;

        // Direkter DbContext für den Datenzugriff
        var order = await _context.Orders
            .Include(o => o.Customer)
            .Include(o => o.OrderItems)
            .FirstOrDefaultAsync(o => o.Id == orderId);

        if (order == null)
            return null;

        var dto = MapToDto(order);

        // Ergebnis cachen
        await _cacheRepository.SetAsync($"order:{orderId}", dto, TimeSpan.FromMinutes(10));

        return dto;
    }

    public async Task<Order> CreateOrderAsync(CreateOrderDto createDto)
    {
        var order = MapToOrder(createDto);

        _context.Orders.Add(order);
        await _context.SaveChangesAsync();

        // Audit-Protokollierung über das Repository
        await _auditRepository.LogAsync(new AuditEntry
        {
            EntityType = nameof(Order),
            EntityId = order.Id.ToString(),
            Action = "Create",
            Timestamp = DateTime.UtcNow
        });

        return order;
    }
}
```

## Meine Empfehlung: Der Pragmatische Ansatz

Nach Jahren der Arbeit mit beiden Ansätzen, hier meine Einschätzung:

### Verwende Direktes EF Core Wenn:

1. **Einfache Anwendungen** - CRUD-Operationen, kleine Teams
1. **Prototypen oder MVPs** - Entwicklungsgeschwindigkeit zählt mehr
1. **Leseintensive Operationen** - du brauchst die volle Kraft von IQueryable
1. **Performance ist kritisch** - jede Ebene fügt Overhead hinzu
1. **Kleines Team** - alle verstehen EF Core gut

```csharp
// Einfach, sauber, effektiv
public class ProductService
{
    private readonly ApplicationDbContext _context;

    public ProductService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<IEnumerable<ProductDto>> SearchProductsAsync(string searchTerm)
    {
        return await _context.Products
            .Where(p => p.Name.Contains(searchTerm) || p.Description.Contains(searchTerm))
            .Select(p => new ProductDto
            {
                Id = p.Id,
                Name = p.Name,
                Price = p.Price
            })
            .ToListAsync();
    }
}
```

### Verwende das Repository Pattern Wenn:

1. **Komplexe Geschäftslogik** - mehrere Datenquellen, komplexe Transaktionen
1. **Große Teams** - klare Grenzen und Verträge erforderlich
1. **Mehrere Datenquellen** - SQL + NoSQL + externe APIs
1. **Hohe Testanforderungen** - die Datenschicht muss leicht mockbar sein
1. **Domain-Driven Design** - nach DDD-Prinzipien

```csharp
// Klare Abstraktion für komplexe Szenarien
public interface IOrderRepository
{
    Task<Order?> GetByIdWithFullDetailsAsync(int orderId);
    Task<IEnumerable<Order>> GetOrdersRequiringAttentionAsync();
    Task<bool> CanFulfillOrderAsync(Order order);
}

public class OrderRepository : IOrderRepository
{
    private readonly ApplicationDbContext _context;
    private readonly IInventoryService _inventoryService;

    public async Task<bool> CanFulfillOrderAsync(Order order)
    {
        // Komplexe Logik, die Datenbankabfragen und externe Serviceaufrufe kombiniert
        var items = await _context.OrderItems
            .Where(oi => oi.OrderId == order.Id)
            .Include(oi => oi.Product)
            .ToListAsync();

        foreach (var item in items)
        {
            var available = await _inventoryService.CheckStockAsync(item.ProductId, item.Quantity);
            if (!available)
                return false;
        }

        return true;
    }
}
```

### Der Hybride Ansatz (Mein Favorit)

```csharp
// Verwende Repositories NUR, wenn sie Mehrwert bieten
public class OrderService
{
    private readonly ApplicationDbContext _context;
    private readonly ISpecificationEvaluator _specificationEvaluator;

    public OrderService(ApplicationDbContext context, ISpecificationEvaluator specificationEvaluator)
    {
        _context = context;
        _specificationEvaluator = specificationEvaluator;
    }

    // Einfache Abfragen: direkter DbContext
    public async Task<Order?> GetOrderByIdAsync(int id)
    {
        return await _context.Orders
            .Include(o => o.Customer)
            .FirstOrDefaultAsync(o => o.Id == id);
    }

    // Komplexe Abfragen: verwende das Specification Pattern (leichtgewichtige Abstraktion)
    public async Task<IEnumerable<Order>> GetOrdersAsync(ISpecification<Order> specification)
    {
        return await _specificationEvaluator
            .GetQuery(_context.Orders, specification)
            .ToListAsync();
    }
}

// Specification Pattern - wiederverwendbare Abfragelogik ohne vollständiges Repository
public class OrdersWithItemsSpecification : Specification<Order>
{
    public OrdersWithItemsSpecification(int customerId)
    {
        AddInclude(o => o.OrderItems);
        AddInclude("OrderItems.Product");
        AddCriteria(o => o.CustomerId == customerId);
        ApplyOrderByDescending(o => o.OrderDate);
    }
}
```

## Best Practices

### 1. **Lass IQueryable Nicht aus Repositories Entweichen**

```csharp
// SCHLECHT - Undichte Abstraktion
public interface IProductRepository
{
    IQueryable<Product> GetAll();
}

// GUT - Eingekapselte Abfrage
public interface IProductRepository
{
    Task<IEnumerable<Product>> GetActiveProductsAsync();
    Task<IEnumerable<Product>> SearchAsync(string searchTerm);
}
```

### 2. **Verwende Specifications für Komplexe Abfragen**

```csharp
public interface ISpecification<T>
{
    Expression<Func<T, bool>>? Criteria { get; }
    List<Expression<Func<T, object>>> Includes { get; }
    List<string> IncludeStrings { get; }
}

public class ActiveProductsWithCategorySpecification : ISpecification<Product>
{
    public Expression<Func<Product, bool>> Criteria => p => p.IsActive;

    public List<Expression<Func<Product, object>>> Includes { get; } = new()
    {
        p => p.Category
    };

    public List<string> IncludeStrings { get; } = new();
}
```

### 3. **Vermeide Generische Repositories für Alles**

```csharp
// SCHLECHT - Generisches Repository, das versucht, alles zu tun
public class Repository<T> : IRepository<T> where T : class
{
    // Über 50 Methoden, die versuchen, alle möglichen Szenarien abzudecken
}

// GUT - Spezifische Repositories für spezifische Bedürfnisse
public interface IOrderRepository
{
    Task<Order?> GetByIdAsync(int id);
    Task<IEnumerable<Order>> GetPendingOrdersAsync();
    Task<OrderStatistics> GetStatisticsAsync(DateTime from, DateTime to);
    // Nur die Methoden, die du tatsächlich brauchst
}
```

### 4. **Erwäge MediatR für Komplexe Operationen**

```csharp
// Saubere Trennung ohne schwere Repository-Schicht
public class GetOrderByIdQuery : IRequest<OrderDto?>
{
    public int OrderId { get; set; }
}

public class GetOrderByIdQueryHandler : IRequestHandler<GetOrderByIdQuery, OrderDto?>
{
    private readonly ApplicationDbContext _context;

    public GetOrderByIdQueryHandler(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<OrderDto?> Handle(GetOrderByIdQuery request, CancellationToken cancellationToken)
    {
        return await _context.Orders
            .Include(o => o.Customer)
            .Where(o => o.Id == request.OrderId)
            .Select(o => new OrderDto
            {
                Id = o.Id,
                CustomerName = o.Customer.Name,
                TotalAmount = o.TotalAmount
            })
            .FirstOrDefaultAsync(cancellationToken);
    }
}
```

## Fazit

Es gibt keine universelle Antwort auf die Repository-vs-direktes-EF-Core-Debatte. Der beste Ansatz hängt von deinem konkreten Szenario ab:

- **Kleine Projekte, einfaches CRUD**: Direktes EF Core ist sauberer und schneller
- **Große Unternehmensanwendungen**: Das Repository Pattern bietet Struktur
- **Die meisten realen Anwendungen**: Ein hybrider Ansatz funktioniert am besten

**Mein Rat**: Fang einfach mit dem direkten DbContext an. Füge Repositories nur hinzu, wenn du die Abstraktion wirklich brauchst. Over-Engineere nicht vorzeitig, aber habe keine Angst, zu refaktorisieren, wenn die Komplexität es verlangt.

Denk daran: **EF Core ist bereits gut durchdacht. Respektiere seine Patterns und abstrahiere nur, wenn du echten Mehrwert schaffst, nicht nur zusätzliche Ebenen.**

Welchen Ansatz bevorzugst du? Schreib es mir in die Kommentare!

-----

**Weiterführende Links:**

- [EF-Core-Dokumentation](https://learn.microsoft.com/en-us/ef/core/)
- [Specification Pattern in .NET](https://ardalis.com/specification-pattern/)
- [CQRS Pattern](https://martinfowler.com/bliki/CQRS.html)
