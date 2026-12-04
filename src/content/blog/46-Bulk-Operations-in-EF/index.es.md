---
title: "Operaciones masivas en EF Core 10: más allá de SaveChanges()"
summary: "ExecuteUpdate y ExecuteDelete ofrecen mejoras de rendimiento de 300 a 500 veces en operaciones masivas, eliminando la necesidad de cargar miles de entidades en memoria"
date: "2026-02-04"
tags: ["csharp", "dotnet", "efcore", "performance", "sql", "optimization"]
---

![Operaciones masivas en EF Core 10: más allá de SaveChanges() – por Adrian Bailador Panero](Bulk.png)

## Cuando guardar 10.000 registros tarda 30 segundos en lugar de 30 milisegundos

Todo desarrollador se topa con este muro antes o después. Necesitas insertar, actualizar o eliminar miles de registros. Escribes el código LINQ elegante, llamas a SaveChanges(), y ves cómo tu aplicación se arrastra hasta detenerse. Hay una forma mejor.

**TL;DR:** ExecuteUpdate/ExecuteDelete evitan el change tracking para operaciones masivas. Para inserciones, usa AddRange con batching o librerías de terceros.

-----

## El problema: SaveChanges() no escala

Tienes 10.000 productos que actualizar. El enfoque ingenuo:

```csharp
// NO HAGAS ESTO - Tarda 30+ segundos
var products = await context.Products.ToListAsync();
foreach (var product in products)
{
    product.Price *= 1.1m; // Incremento de precio del 10%
}
await context.SaveChangesAsync();
```

¿Qué está pasando por debajo?

1. EF Core carga 10.000 entidades en memoria
2. El change tracker monitoriza cada entidad
3. SaveChanges genera 10.000 instrucciones UPDATE
4. Cada instrucción es un viaje de ida y vuelta independiente a la base de datos

Para 10.000 registros, esto tarda entre 25 y 30 segundos en una configuración típica.

-----

## Las soluciones: elige tu arma

EF Core 10 te ofrece varios enfoques según tu escenario:

| Operación | Método | Ideal para | Rendimiento |
|-----------|--------|----------|-------------|
| Actualización masiva | ExecuteUpdate | Actualizar muchos registros por criterio | ⚡⚡⚡ El más rápido |
| Borrado masivo | ExecuteDelete | Eliminar muchos registros por criterio | ⚡⚡⚡ El más rápido |
| Inserción masiva | AddRange + batching | Insertar registros nuevos | ⚡⚡ Rápido |
| Inserción masiva | EFCore.BulkExtensions | Inserciones de alto volumen (100k+) | ⚡⚡⚡ El más rápido |

-----

## Solución 1: ExecuteUpdate para actualizaciones masivas

Introducido en EF Core 7, perfeccionado en EF Core 10.

### La forma antigua (lenta)

```csharp
// Carga todas las entidades en memoria
var expiredProducts = await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ToListAsync();

foreach (var product in expiredProducts)
{
    product.IsActive = false;
}

await context.SaveChangesAsync();
// Resultado: 5.000 instrucciones UPDATE, ~15 segundos
```

### La forma nueva (rápida)

```csharp
// Una única instrucción UPDATE enviada a la base de datos
await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.IsActive, false));

// Resultado: 1 instrucción UPDATE, ~50ms
```

SQL generado:

```sql
UPDATE Products
SET IsActive = 0
WHERE ExpiryDate < GETUTCDATE()
```

Y ya está. Una instrucción. Sin change tracking. Sin cargar entidades.

### Actualización de múltiples propiedades

```csharp
await context.Products
    .Where(p => p.CategoryId == 5)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.Price, p => p.Price * 1.1m)
        .SetProperty(p => p.LastModified, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, "BulkUpdate"));
```

SQL generado:

```sql
UPDATE Products
SET Price = Price * 1.1,
    LastModified = GETUTCDATE(),
    ModifiedBy = 'BulkUpdate'
WHERE CategoryId = 5
```

### Actualizaciones complejas con valores calculados

```csharp
// Actualizar la cantidad de stock según los artículos reservados
await context.Products
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.AvailableStock, 
            p => p.TotalStock - p.ReservedStock));

// Actualizar con valores de otra tabla
await context.OrderItems
    .Where(oi => oi.Order.Status == OrderStatus.Shipped)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(oi => oi.ShippedQuantity, oi => oi.Quantity));
```

-----

## Solución 2: ExecuteDelete para borrados masivos

### La forma antigua (lenta)

```csharp
// Carga todas las entidades, genera un DELETE por fila
var oldLogs = await context.AuditLogs
    .Where(log => log.CreatedAt < DateTime.UtcNow.AddMonths(-6))
    .ToListAsync();

context.AuditLogs.RemoveRange(oldLogs);
await context.SaveChangesAsync();
// Resultado: 50.000 instrucciones DELETE, ~90 segundos
```

### La forma nueva (rápida)

```csharp
// Una única instrucción DELETE
await context.AuditLogs
    .Where(log => log.CreatedAt < DateTime.UtcNow.AddMonths(-6))
    .ExecuteDeleteAsync();

// Resultado: 1 instrucción DELETE, ~200ms
```

SQL generado:

```sql
DELETE FROM AuditLogs
WHERE CreatedAt < DATEADD(month, -6, GETUTCDATE())
```

### Borrados condicionales

```csharp
// Eliminar todos los usuarios no verificados con más de 30 días
await context.Users
    .Where(u => !u.IsVerified && u.CreatedAt < DateTime.UtcNow.AddDays(-30))
    .ExecuteDeleteAsync();

// Eliminar con condiciones de join
await context.OrderItems
    .Where(oi => oi.Order.IsCancelled && oi.Order.CancelledAt < DateTime.UtcNow.AddYears(-1))
    .ExecuteDeleteAsync();
```

-----

## Solución 3: inserciones masivas eficientes

Insertar registros es más complicado porque ExecuteInsert no existe. Estas son tus opciones:

### Opción A: AddRange con batching (incorporado)

```csharp
var products = GenerateProducts(10000); // Tu fuente de datos

// EF Core agrupa las inserciones automáticamente
context.Products.AddRange(products);
await context.SaveChangesAsync();

// EF Core 10 genera:
// INSERT INTO Products (Name, Price, ...) VALUES
// (@p0, @p1, ...), (@p2, @p3, ...), ... -- hasta 1000 filas por batch
```

Mejoras de EF Core 10:

- Batching automático (hasta 1.000 filas por instrucción)
- Tamaño de batch configurable
- La recuperación de valores de identidad sigue funcionando

Configurar el tamaño del batch:

```csharp
protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
{
    optionsBuilder.UseSqlServer(connectionString, options =>
    {
        options.MaxBatchSize(100); // Por defecto es 1000
    });
}
```

### Características de rendimiento

```csharp
// 10.000 inserciones con AddRange: ~3-5 segundos
var stopwatch = Stopwatch.StartNew();
context.Products.AddRange(products);
await context.SaveChangesAsync();
stopwatch.Stop();
// Típico: 3.2 segundos
```

### Opción B: EFCore.BulkExtensions (de terceros)

Para inserciones realmente masivas (100k+ filas), usa BulkExtensions:

```csharp
// Install-Package EFCore.BulkExtensions
using EFCore.BulkExtensions;

var products = GenerateProducts(100000);

// Usa BULK INSERT de SQL Server por debajo
await context.BulkInsertAsync(products);

// 100.000 inserciones: ~2 segundos (frente a 60+ segundos con AddRange)
```

Características:

- BulkInsert: velocidad bruta para registros nuevos
- BulkUpdate: más rápido que ExecuteUpdate en escenarios complejos
- BulkDelete: alternativa a ExecuteDelete
- BulkInsertOrUpdate: operaciones de upsert
- BulkRead: carga de datos rápida

```csharp
// Ejemplo de upsert - inserta nuevos, actualiza existentes
await context.BulkInsertOrUpdateAsync(products, options =>
{
    options.UpdateByProperties = new List<string> { nameof(Product.Sku) };
});
```

### Opción C: SqlBulkCopy (rendimiento en crudo)

Cuando necesitas la máxima velocidad y no te importa el tracking de entidades:

```csharp
using Microsoft.Data.SqlClient;

var dataTable = new DataTable();
dataTable.Columns.Add("Name", typeof(string));
dataTable.Columns.Add("Price", typeof(decimal));
// ... añadir el resto de columnas

foreach (var product in products)
{
    dataTable.Rows.Add(product.Name, product.Price, /* ... */);
}

using var bulkCopy = new SqlBulkCopy(connectionString);
bulkCopy.DestinationTableName = "Products";
bulkCopy.BatchSize = 10000;
await bulkCopy.WriteToServerAsync(dataTable);

// 100.000 inserciones: ~1 segundo
```

Desventajas:

- Se salta EF Core por completo
- Sin propiedades de navegación
- Sin recuperación de valores de identidad
- Mapeo manual de columnas

-----

## Benchmarks de rendimiento

He medido distintos enfoques con 10.000 registros en SQL Server:

### Operaciones de actualización

| Método | Tiempo | Memoria | Instrucciones SQL |
|--------|------|--------|----------------|
| SaveChanges (ingenuo) | 28.450 ms | 45 MB | 10.000 UPDATEs |
| SaveChanges (con tracking) | 26.200 ms | 42 MB | 10.000 UPDATEs |
| ExecuteUpdate | 52 ms | 1.2 KB | 1 UPDATE |
| BulkUpdate (extensions) | 180 ms | 8 MB | 1 MERGE |

**Ganador:** ExecuteUpdate es **547 veces más rápido** que SaveChanges.

### Operaciones de borrado

| Método | Tiempo | Memoria | Instrucciones SQL |
|--------|------|--------|----------------|
| RemoveRange | 35.200 ms | 52 MB | 10.000 DELETEs |
| ExecuteDelete | 98 ms | 1.1 KB | 1 DELETE |
| BulkDelete (extensions) | 145 ms | 6 MB | 1 DELETE con CTE |

**Ganador:** ExecuteDelete es **359 veces más rápido** que RemoveRange.

### Operaciones de inserción

| Método | Tiempo | Memoria | Instrucciones SQL |
|--------|------|--------|----------------|
| Add (una a una) | 42.100 ms | 38 MB | 10.000 INSERTs |
| AddRange (en batch) | 3.200 ms | 28 MB | 10 INSERTs agrupados |
| BulkInsert (extensions) | 620 ms | 18 MB | 1 BULK INSERT |
| SqlBulkCopy | 380 ms | 14 MB | BULK INSERT en crudo |

**Ganador:** SqlBulkCopy es el más rápido, pero BulkInsert ofrece el mejor equilibrio entre velocidad y facilidad de uso.

### Código del benchmark

```csharp
[MemoryDiagnoser]
public class BulkOperationBenchmarks
{
    private AppDbContext _context;
    private List<Product> _products;

    [GlobalSetup]
    public void Setup()
    {
        _context = new AppDbContext();
        _products = GenerateProducts(10000);
    }

    [Benchmark(Baseline = true)]
    public async Task SaveChanges_Update()
    {
        var products = await _context.Products.Take(10000).ToListAsync();
        foreach (var p in products)
            p.Price *= 1.1m;
        await _context.SaveChangesAsync();
    }

    [Benchmark]
    public async Task ExecuteUpdate()
    {
        await _context.Products
            .Take(10000)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, p => p.Price * 1.1m));
    }

    [Benchmark]
    public async Task AddRange_Insert()
    {
        _context.Products.AddRange(_products);
        await _context.SaveChangesAsync();
    }

    [Benchmark]
    public async Task BulkInsert()
    {
        await _context.BulkInsertAsync(_products);
    }
}
```

-----

## Cuándo usar cada enfoque

### Usa ExecuteUpdate cuando:

✅ Actualizas muchos registros por criterio  
✅ No necesitas las entidades actualizadas en memoria  
✅ Son actualizaciones de propiedades sencillas  
✅ El rendimiento es crítico  

❌ Evítalo cuando necesites:
- Lógica de negocio compleja por entidad
- Actualizaciones de propiedades de navegación
- Rastro de auditoría de valores antiguos (usa interceptors)

### Usa ExecuteDelete cuando:

✅ Eliminas muchos registros por criterio  
✅ Son operaciones de limpieza de datos  
✅ Los cascade deletes están configurados  
✅ El rendimiento es crítico  

❌ Evítalo cuando necesites:
- Soft deletes (usa ExecuteUpdate en su lugar)
- Lógica de eliminación compleja por entidad
- Disparar eventos de dominio

### Usa AddRange cuando:

✅ Son inserciones moderadas (< 50k registros)  
✅ Necesitas los valores de identidad de vuelta  
✅ Las propiedades de navegación deben resolverse  
✅ Usas las convenciones de EF Core  

❌ Evítalo cuando:
- Insertes 100k+ registros (usa BulkInsert)
- Se requiera el máximo rendimiento

### Usa BulkExtensions cuando:

✅ Son importaciones de datos muy grandes (100k+ registros)  
✅ Son operaciones ETL  
✅ Se necesita el máximo rendimiento  
✅ Son escenarios de upsert  

❌ Evítalo cuando:
- Sean operaciones pequeñas (el overhead no compensa)
- Necesites control fino sobre el SQL

-----

## Limitaciones importantes y trampas habituales

### Limitaciones de ExecuteUpdate/ExecuteDelete

**1. Se salta el change tracking**

```csharp
// Esto NO funciona como se espera
var product = await context.Products.FindAsync(1);
product.Price = 100m; // Cambio rastreado

await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 200m));

// ¡product.Price sigue siendo 100m en memoria!
// La base de datos tiene 200m
```

Solución: no mezcles change tracking con ExecuteUpdate.

**2. Sin propiedades de navegación**

```csharp
// Esto NO funciona
await context.Orders
    .ExecuteUpdateAsync(s => s
        .SetProperty(o => o.Customer.Name, "UpdatedName")); // ❌ Error

// Alternativa: actualiza la entidad relacionada directamente
await context.Customers
    .Where(c => c.Orders.Any(o => o.Id == orderId))
    .ExecuteUpdateAsync(s => s.SetProperty(c => c.Name, "UpdatedName"));
```

**3. Sin rastro de auditoría**

ExecuteUpdate se salta los interceptors de EF Core y los eventos de SaveChanges:

```csharp
public override Task<int> SaveChangesAsync(CancellationToken ct = default)
{
    // Esto captura cambios de SaveChanges
    var entries = ChangeTracker.Entries()
        .Where(e => e.State == EntityState.Modified);
    
    // ¡Pero NO de ExecuteUpdate!
}
```

Solución: usa triggers de base de datos o registro de auditoría manual:

```csharp
await context.Products
    .Where(p => p.CategoryId == categoryId)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, newPrice)
        .SetProperty(p => p.ModifiedAt, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, currentUser));

// Entrada de auditoría independiente
context.AuditLogs.Add(new AuditLog
{
    Action = "BulkPriceUpdate",
    EntityType = "Product",
    Details = $"Updated CategoryId={categoryId} to Price={newPrice}"
});
await context.SaveChangesAsync();
```

**4. Comportamiento transaccional**

```csharp
using var transaction = await context.Database.BeginTransactionAsync();

// ExecuteUpdate confirma inmediatamente por defecto
await context.Products
    .Where(p => p.IsActive)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, p => p.Price * 1.1m));

// Si hay un error aquí, ¡la actualización anterior NO se revierte!
await context.SaveChangesAsync(); // Otros cambios

await transaction.CommitAsync(); // Ambos tienen éxito o ambos fallan
```

Usa siempre transacciones explícitas al combinar ExecuteUpdate con otras operaciones.

**5. Columnas calculadas y triggers**

```csharp
// Si tienes una columna calculada o un trigger que actualiza LastModified
await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 100m));

// ¡LastModified no se actualizará por el trigger!
// Porque ExecuteUpdate genera: UPDATE Products SET Price = 100 WHERE Id = 1
```

Solución: establece explícitamente los valores calculados:

```csharp
await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, 100m)
        .SetProperty(p => p.LastModified, DateTime.UtcNow)); // Manual
```

-----

## Ejemplos del mundo real

### Ejemplo 1: job diario de actualización de precios

```csharp
public class PriceUpdateService
{
    private readonly AppDbContext _context;

    public async Task UpdatePricesFromFeed(List<PriceUpdate> updates)
    {
        // Agrupar por porcentaje de cambio de precio para actualizaciones eficientes
        var grouped = updates.GroupBy(u => u.PercentageChange);

        foreach (var group in grouped)
        {
            var skus = group.Select(u => u.Sku).ToList();
            var multiplier = 1 + (group.Key / 100m);

            await _context.Products
                .Where(p => skus.Contains(p.Sku))
                .ExecuteUpdateAsync(s => s
                    .SetProperty(p => p.Price, p => p.Price * multiplier)
                    .SetProperty(p => p.LastPriceUpdate, DateTime.UtcNow));
        }
    }
}

// Actualiza 10.000 productos en ~500ms en lugar de 25 segundos
```

### Ejemplo 2: limpieza de datos con soft deletes

```csharp
public class DataCleanupService
{
    public async Task ArchiveOldOrders()
    {
        var cutoffDate = DateTime.UtcNow.AddYears(-2);

        // Soft delete de pedidos antiguos
        await context.Orders
            .Where(o => o.CompletedAt < cutoffDate && !o.IsArchived)
            .ExecuteUpdateAsync(s => s
                .SetProperty(o => o.IsArchived, true)
                .SetProperty(o => o.ArchivedAt, DateTime.UtcNow));

        // Hard delete de datos temporales muy antiguos
        await context.TemporaryData
            .Where(t => t.CreatedAt < DateTime.UtcNow.AddDays(-7))
            .ExecuteDeleteAsync();
    }
}
```

### Ejemplo 3: importación por lotes con validación

```csharp
public class ProductImportService
{
    public async Task<ImportResult> ImportProducts(List<ProductDto> dtos)
    {
        var result = new ImportResult();

        // Validar primero
        var validProducts = new List<Product>();
        foreach (var dto in dtos)
        {
            if (IsValid(dto))
                validProducts.Add(MapToEntity(dto));
            else
                result.Errors.Add($"Invalid: {dto.Sku}");
        }

        // Insertar en masa los productos válidos
        if (validProducts.Count < 10000)
        {
            // Usa AddRange para volúmenes moderados
            context.Products.AddRange(validProducts);
            await context.SaveChangesAsync();
        }
        else
        {
            // Usa BulkInsert para volúmenes grandes
            await context.BulkInsertAsync(validProducts);
        }

        result.SuccessCount = validProducts.Count;
        return result;
    }
}
```

### Ejemplo 4: actualizaciones incrementales de stock

```csharp
public class InventoryService
{
    public async Task ProcessStockMovements(List<StockMovement> movements)
    {
        // Agrupar movimientos por producto
        var grouped = movements.GroupBy(m => m.ProductId);

        foreach (var group in grouped)
        {
            var totalChange = group.Sum(m => m.Quantity);

            await context.Products
                .Where(p => p.Id == group.Key)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(p => p.StockLevel, p => p.StockLevel + totalChange)
                    .SetProperty(p => p.LastStockUpdate, DateTime.UtcNow));
        }

        // Registrar los movimientos por separado
        context.StockMovementLogs.AddRange(movements.Select(m => new StockMovementLog
        {
            ProductId = m.ProductId,
            Quantity = m.Quantity,
            Timestamp = DateTime.UtcNow
        }));
        await context.SaveChangesAsync();
    }
}
```

-----

## Guía de migración: de SaveChanges a ExecuteUpdate

### Paso 1: identifica candidatos

Busca patrones como este:

```csharp
// Patrón: Cargar → Modificar → Guardar
var entities = await context.Entities.Where(predicate).ToListAsync();
foreach (var entity in entities)
{
    entity.Property = newValue;
}
await context.SaveChangesAsync();
```

### Paso 2: evalúa la complejidad

**Buenos candidatos para ExecuteUpdate:**
- Actualizaciones simples de propiedades
- Sin lógica de negocio compleja
- Sin cambios en propiedades de navegación
- No necesitas las entidades en memoria después

**Mantente con SaveChanges para:**
- Validación compleja por entidad
- Lógica de negocio con múltiples dependencias
- Necesitas trabajar con las entidades después de actualizar
- Disparar eventos de dominio

### Paso 3: refactoriza

```csharp
// Antes
var expiredProducts = await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ToListAsync();

foreach (var product in expiredProducts)
{
    product.IsActive = false;
    product.DeactivatedAt = DateTime.UtcNow;
}

await context.SaveChangesAsync();

// Después
await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.IsActive, false)
        .SetProperty(p => p.DeactivatedAt, DateTime.UtcNow));
```

### Paso 4: prueba a fondo

```csharp
[Fact]
public async Task BulkDeactivation_UpdatesCorrectProducts()
{
    // Arrange
    var expiredProduct = new Product { ExpiryDate = DateTime.UtcNow.AddDays(-1) };
    var activeProduct = new Product { ExpiryDate = DateTime.UtcNow.AddDays(1) };
    context.Products.AddRange(expiredProduct, activeProduct);
    await context.SaveChangesAsync();

    // Act
    await context.Products
        .Where(p => p.ExpiryDate < DateTime.UtcNow)
        .ExecuteUpdateAsync(s => s.SetProperty(p => p.IsActive, false));

    // Assert
    await context.Entry(expiredProduct).ReloadAsync();
    await context.Entry(activeProduct).ReloadAsync();
    
    Assert.False(expiredProduct.IsActive);
    Assert.True(activeProduct.IsActive);
}
```

-----

## Buenas prácticas

### 1. Usa transacciones explícitas

```csharp
await using var transaction = await context.Database.BeginTransactionAsync();

try
{
    await context.Products
        .Where(p => p.CategoryId == oldCategoryId)
        .ExecuteUpdateAsync(s => s.SetProperty(p => p.CategoryId, newCategoryId));

    await context.Categories
        .Where(c => c.Id == oldCategoryId)
        .ExecuteDeleteAsync();

    await transaction.CommitAsync();
}
catch
{
    await transaction.RollbackAsync();
    throw;
}
```

### 2. Establece explícitamente los campos de auditoría

```csharp
var currentUser = _httpContextAccessor.HttpContext.User.Identity.Name;

await context.Products
    .Where(predicate)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, newPrice)
        .SetProperty(p => p.ModifiedAt, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, currentUser));
```

### 3. Registra las operaciones masivas

```csharp
public async Task BulkUpdatePrices(decimal multiplier)
{
    var affectedCount = await context.Products
        .Where(p => p.IsActive)
        .ExecuteUpdateAsync(s => s
            .SetProperty(p => p.Price, p => p.Price * multiplier));

    _logger.LogInformation(
        "Bulk price update: {Count} products updated with multiplier {Multiplier}",
        affectedCount, multiplier);
}
```

### 4. Valida antes de las operaciones masivas

```csharp
// Comprueba las condiciones antes de ejecutar
var count = await context.Products
    .Where(p => p.CategoryId == categoryId)
    .CountAsync();

if (count > 10000)
{
    throw new InvalidOperationException(
        $"Bulk operation would affect {count} records. Please narrow the criteria.");
}

await context.Products
    .Where(p => p.CategoryId == categoryId)
    .ExecuteUpdateAsync(...);
```

### 5. Considera dividir en lotes las operaciones muy grandes

```csharp
// Para actualizaciones que afectan a millones de filas
public async Task BulkUpdateInBatches(int batchSize = 10000)
{
    var hasMore = true;
    while (hasMore)
    {
        var affectedCount = await context.Products
            .Where(p => p.IsActive && p.Price < 0) // Tu criterio
            .Take(batchSize)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 0));

        hasMore = affectedCount == batchSize;
        
        // Dale un respiro a la base de datos
        await Task.Delay(100);
    }
}
```

-----

## Resolución de problemas habituales

### Problema 1: "ExecuteUpdate returned 0 rows"

```csharp
var count = await context.Products
    .Where(p => p.Id == productId)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, newPrice));

if (count == 0)
{
    throw new NotFoundException($"Product {productId} not found");
}
```

### Problema 2: memoria sigue alta después de ExecuteUpdate

```csharp
// Problema: entidades todavía rastreadas de una consulta previa
var products = await context.Products.ToListAsync(); // ¡Con tracking!

await context.Products
    .Where(p => p.IsActive)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 100));

// Solución 1: usa AsNoTracking
var products = await context.Products.AsNoTracking().ToListAsync();

// Solución 2: limpia el change tracker
context.ChangeTracker.Clear();
```

### Problema 3: conflictos de concurrencia

```csharp
// Añade lógica de reintento para escenarios de alta concurrencia
public async Task<bool> TryUpdateWithRetry(int maxAttempts = 3)
{
    for (int i = 0; i < maxAttempts; i++)
    {
        try
        {
            await context.Products
                .Where(p => p.Id == productId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, newPrice));
            
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            if (i == maxAttempts - 1) throw;
            await Task.Delay(100 * (i + 1)); // Backoff exponencial
        }
    }
    return false;
}
```

-----

## Conclusión

Las capacidades de operaciones masivas de EF Core han madurado de forma notable. La combinación de ExecuteUpdate, ExecuteDelete, y el batching mejorado de AddRange cubre la mayoría de escenarios sin necesidad de librerías de terceros.

**Puntos clave:**

- **ExecuteUpdate/ExecuteDelete:** úsalos para operaciones masivas sencillas basadas en criterios. 300-500 veces más rápidos que SaveChanges.
- **AddRange:** una opción sólida para inserciones moderadas (<50k). El batching es automático.
- **BulkExtensions:** merece la pena para operaciones muy grandes (100k+ registros) o upserts complejos.
- **Trade-offs:** las operaciones masivas se saltan el change tracking, los interceptors y las propiedades de navegación.

Se aplica la regla del 80/20: ExecuteUpdate y ExecuteDelete resuelven el 80% de las necesidades de operaciones masivas sin dependencias externas. Para el 20% restante, evalúa si la complejidad añadida de las librerías de terceros está justificada.

Empieza con los métodos integrados. Optimiza con librerías solo cuando el profiling demuestre que es necesario.

-----
