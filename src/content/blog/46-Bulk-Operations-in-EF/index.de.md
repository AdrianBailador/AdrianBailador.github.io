---
title: "Bulk-Operationen in EF Core 10: jenseits von SaveChanges()"
summary: "ExecuteUpdate und ExecuteDelete liefern 300-500x bessere Performance bei Bulk-Operationen und machen das Laden Tausender Entities in den Speicher überflüssig"
date: "2026-02-04"
tags: ["csharp", "dotnet", "efcore", "performance", "sql", "optimization"]
---

![Bulk-Operationen in EF Core 10: jenseits von SaveChanges() – von Adrian Bailador Panero](Bulk.png)

## Wenn das Speichern von 10.000 Datensätzen 30 Sekunden statt 30 Millisekunden dauert

Jeder Entwickler stößt irgendwann an diese Wand. Du musst Tausende Datensätze einfügen, aktualisieren oder löschen. Du schreibst eleganten LINQ-Code, rufst SaveChanges() auf, und siehst zu, wie deine Anwendung zum Stillstand kriecht. Es gibt einen besseren Weg.

**TL;DR:** ExecuteUpdate/ExecuteDelete umgehen das Change Tracking bei Bulk-Operationen. Für Inserts nutze AddRange mit Batching oder Drittanbieter-Libraries.

-----

## Das Problem: SaveChanges() skaliert nicht

Du hast 10.000 Produkte zu aktualisieren. Der naive Ansatz:

```csharp
// MACH DAS NICHT - Dauert 30+ Sekunden
var products = await context.Products.ToListAsync();
foreach (var product in products)
{
    product.Price *= 1.1m; // 10% Preiserhöhung
}
await context.SaveChangesAsync();
```

Was passiert dabei im Hintergrund?

1. EF Core lädt 10.000 Entities in den Speicher
2. Der Change Tracker überwacht jede Entity
3. SaveChanges erzeugt 10.000 UPDATE-Statements
4. Jedes Statement ist ein eigener Round-Trip zur Datenbank

Bei 10.000 Datensätzen dauert das auf einem typischen Setup 25-30 Sekunden.

-----

## Die Lösungen: Wähle deine Waffe

EF Core 10 bietet mehrere Ansätze, je nach Szenario:

| Operation | Methode | Am besten für | Performance |
|-----------|--------|----------|-------------|
| Bulk-Update | ExecuteUpdate | Viele Datensätze nach Kriterium aktualisieren | ⚡⚡⚡ Am schnellsten |
| Bulk-Delete | ExecuteDelete | Viele Datensätze nach Kriterium löschen | ⚡⚡⚡ Am schnellsten |
| Bulk-Insert | AddRange + Batching | Neue Datensätze einfügen | ⚡⚡ Schnell |
| Bulk-Insert | EFCore.BulkExtensions | Inserts mit hohem Volumen (100k+) | ⚡⚡⚡ Am schnellsten |

-----

## Lösung 1: ExecuteUpdate für Bulk-Updates

Eingeführt in EF Core 7, verfeinert in EF Core 10.

### Der alte Weg (langsam)

```csharp
// Lädt alle Entities in den Speicher
var expiredProducts = await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ToListAsync();

foreach (var product in expiredProducts)
{
    product.IsActive = false;
}

await context.SaveChangesAsync();
// Ergebnis: 5.000 UPDATE-Statements, ~15 Sekunden
```

### Der neue Weg (schnell)

```csharp
// Ein einziges UPDATE-Statement an die Datenbank gesendet
await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.IsActive, false));

// Ergebnis: 1 UPDATE-Statement, ~50ms
```

Generiertes SQL:

```sql
UPDATE Products
SET IsActive = 0
WHERE ExpiryDate < GETUTCDATE()
```

Das ist alles. Ein Statement. Kein Change Tracking. Kein Laden von Entities.

### Mehrere Property-Updates

```csharp
await context.Products
    .Where(p => p.CategoryId == 5)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.Price, p => p.Price * 1.1m)
        .SetProperty(p => p.LastModified, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, "BulkUpdate"));
```

Generiertes SQL:

```sql
UPDATE Products
SET Price = Price * 1.1,
    LastModified = GETUTCDATE(),
    ModifiedBy = 'BulkUpdate'
WHERE CategoryId = 5
```

### Komplexe Updates mit berechneten Werten

```csharp
// Lagerbestand basierend auf reservierten Artikeln aktualisieren
await context.Products
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.AvailableStock, 
            p => p.TotalStock - p.ReservedStock));

// Update mit Werten aus einer anderen Tabelle
await context.OrderItems
    .Where(oi => oi.Order.Status == OrderStatus.Shipped)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(oi => oi.ShippedQuantity, oi => oi.Quantity));
```

-----

## Lösung 2: ExecuteDelete für Bulk-Deletes

### Der alte Weg (langsam)

```csharp
// Lädt alle Entities, erzeugt ein DELETE pro Zeile
var oldLogs = await context.AuditLogs
    .Where(log => log.CreatedAt < DateTime.UtcNow.AddMonths(-6))
    .ToListAsync();

context.AuditLogs.RemoveRange(oldLogs);
await context.SaveChangesAsync();
// Ergebnis: 50.000 DELETE-Statements, ~90 Sekunden
```

### Der neue Weg (schnell)

```csharp
// Ein einziges DELETE-Statement
await context.AuditLogs
    .Where(log => log.CreatedAt < DateTime.UtcNow.AddMonths(-6))
    .ExecuteDeleteAsync();

// Ergebnis: 1 DELETE-Statement, ~200ms
```

Generiertes SQL:

```sql
DELETE FROM AuditLogs
WHERE CreatedAt < DATEADD(month, -6, GETUTCDATE())
```

### Bedingte Löschungen

```csharp
// Alle unverifizierten Nutzer löschen, die älter als 30 Tage sind
await context.Users
    .Where(u => !u.IsVerified && u.CreatedAt < DateTime.UtcNow.AddDays(-30))
    .ExecuteDeleteAsync();

// Löschen mit Join-Bedingungen
await context.OrderItems
    .Where(oi => oi.Order.IsCancelled && oi.Order.CancelledAt < DateTime.UtcNow.AddYears(-1))
    .ExecuteDeleteAsync();
```

-----

## Lösung 3: effiziente Bulk-Inserts

Das Einfügen von Datensätzen ist trickier, da es kein ExecuteInsert gibt. Hier sind deine Optionen:

### Option A: AddRange mit Batching (eingebaut)

```csharp
var products = GenerateProducts(10000); // Deine Datenquelle

// EF Core bündelt Inserts automatisch
context.Products.AddRange(products);
await context.SaveChangesAsync();

// EF Core 10 generiert:
// INSERT INTO Products (Name, Price, ...) VALUES
// (@p0, @p1, ...), (@p2, @p3, ...), ... -- bis zu 1000 Zeilen pro Batch
```

Verbesserungen in EF Core 10:

- Automatisches Batching (bis zu 1.000 Zeilen pro Statement)
- Konfigurierbare Batch-Größe
- Die Rückgabe von Identity-Werten funktioniert weiterhin

Batch-Größe konfigurieren:

```csharp
protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
{
    optionsBuilder.UseSqlServer(connectionString, options =>
    {
        options.MaxBatchSize(100); // Standard ist 1000
    });
}
```

### Performance-Eigenschaften

```csharp
// 10.000 Inserts mit AddRange: ~3-5 Sekunden
var stopwatch = Stopwatch.StartNew();
context.Products.AddRange(products);
await context.SaveChangesAsync();
stopwatch.Stop();
// Typisch: 3,2 Sekunden
```

### Option B: EFCore.BulkExtensions (Drittanbieter)

Für wirklich massive Inserts (100k+ Zeilen) nutze BulkExtensions:

```csharp
// Install-Package EFCore.BulkExtensions
using EFCore.BulkExtensions;

var products = GenerateProducts(100000);

// Nutzt unter der Haube SQL Server BULK INSERT
await context.BulkInsertAsync(products);

// 100.000 Inserts: ~2 Sekunden (vs. 60+ Sekunden mit AddRange)
```

Features:

- BulkInsert: rohe Geschwindigkeit für neue Datensätze
- BulkUpdate: schneller als ExecuteUpdate bei komplexen Szenarien
- BulkDelete: Alternative zu ExecuteDelete
- BulkInsertOrUpdate: Upsert-Operationen
- BulkRead: schnelles Laden von Daten

```csharp
// Upsert-Beispiel - fügt neue ein, aktualisiert bestehende
await context.BulkInsertOrUpdateAsync(products, options =>
{
    options.UpdateByProperties = new List<string> { nameof(Product.Sku) };
});
```

### Option C: SqlBulkCopy (rohe Performance)

Wenn du maximale Geschwindigkeit brauchst und Entity-Tracking egal ist:

```csharp
using Microsoft.Data.SqlClient;

var dataTable = new DataTable();
dataTable.Columns.Add("Name", typeof(string));
dataTable.Columns.Add("Price", typeof(decimal));
// ... weitere Spalten hinzufügen

foreach (var product in products)
{
    dataTable.Rows.Add(product.Name, product.Price, /* ... */);
}

using var bulkCopy = new SqlBulkCopy(connectionString);
bulkCopy.DestinationTableName = "Products";
bulkCopy.BatchSize = 10000;
await bulkCopy.WriteToServerAsync(dataTable);

// 100.000 Inserts: ~1 Sekunde
```

Nachteile:

- Umgeht EF Core vollständig
- Keine Navigation Properties
- Keine Rückgabe von Identity-Werten
- Manuelles Spalten-Mapping

-----

## Performance-Benchmarks

Ich habe verschiedene Ansätze mit 10.000 Datensätzen auf SQL Server gemessen:

### Update-Operationen

| Methode | Zeit | Speicher | SQL-Statements |
|--------|------|--------|----------------|
| SaveChanges (naiv) | 28.450 ms | 45 MB | 10.000 UPDATEs |
| SaveChanges (getrackt) | 26.200 ms | 42 MB | 10.000 UPDATEs |
| ExecuteUpdate | 52 ms | 1,2 KB | 1 UPDATE |
| BulkUpdate (Extensions) | 180 ms | 8 MB | 1 MERGE |

**Gewinner:** ExecuteUpdate ist **547x schneller** als SaveChanges.

### Delete-Operationen

| Methode | Zeit | Speicher | SQL-Statements |
|--------|------|--------|----------------|
| RemoveRange | 35.200 ms | 52 MB | 10.000 DELETEs |
| ExecuteDelete | 98 ms | 1,1 KB | 1 DELETE |
| BulkDelete (Extensions) | 145 ms | 6 MB | 1 DELETE mit CTE |

**Gewinner:** ExecuteDelete ist **359x schneller** als RemoveRange.

### Insert-Operationen

| Methode | Zeit | Speicher | SQL-Statements |
|--------|------|--------|----------------|
| Add (einzeln) | 42.100 ms | 38 MB | 10.000 INSERTs |
| AddRange (gebatcht) | 3.200 ms | 28 MB | 10 gebatchte INSERTs |
| BulkInsert (Extensions) | 620 ms | 18 MB | 1 BULK INSERT |
| SqlBulkCopy | 380 ms | 14 MB | Rohes BULK INSERT |

**Gewinner:** SqlBulkCopy ist am schnellsten, aber BulkInsert bietet den besten Kompromiss aus Geschwindigkeit und Nutzbarkeit.

### Benchmark-Code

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

## Wann welchen Ansatz verwenden

### Nutze ExecuteUpdate, wenn:

✅ Du viele Datensätze nach Kriterium aktualisierst  
✅ Du die aktualisierten Entities nicht im Speicher brauchst  
✅ Es sich um einfache Property-Updates handelt  
✅ Performance kritisch ist  

❌ Vermeide es, wenn du brauchst:
- Komplexe Business-Logik pro Entity
- Updates von Navigation Properties
- Audit-Trail der alten Werte (nutze Interceptors)

### Nutze ExecuteDelete, wenn:

✅ Du viele Datensätze nach Kriterium löschst  
✅ Es sich um Datenbereinigung handelt  
✅ Cascade Deletes konfiguriert sind  
✅ Performance kritisch ist  

❌ Vermeide es, wenn du brauchst:
- Soft Deletes (nutze stattdessen ExecuteUpdate)
- Komplexe Löschlogik pro Entity
- Das Auslösen von Domain Events

### Nutze AddRange, wenn:

✅ Es sich um moderate Inserts handelt (< 50k Datensätze)  
✅ Du Identity-Werte zurückbekommen musst  
✅ Navigation Properties aufgelöst werden müssen  
✅ Du die Konventionen von EF Core nutzt  

❌ Vermeide es, wenn:
- Du 100k+ Datensätze einfügst (nutze BulkInsert)
- Maximale Performance erforderlich ist

### Nutze BulkExtensions, wenn:

✅ Es sich um sehr große Datenimporte handelt (100k+ Datensätze)  
✅ Es ETL-Operationen sind  
✅ Maximale Performance benötigt wird  
✅ Es sich um Upsert-Szenarien handelt  

❌ Vermeide es, wenn:
- Die Operationen klein sind (der Overhead lohnt sich nicht)
- Du feingranulare Kontrolle über das SQL brauchst

-----

## Wichtige Einschränkungen und Fallstricke

### Einschränkungen von ExecuteUpdate/ExecuteDelete

**1. Umgeht das Change Tracking**

```csharp
// Das funktioniert NICHT wie erwartet
var product = await context.Products.FindAsync(1);
product.Price = 100m; // Getrackte Änderung

await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 200m));

// product.Price ist im Speicher immer noch 100m!
// Die Datenbank hat 200m
```

Lösung: Mische Change Tracking nicht mit ExecuteUpdate.

**2. Keine Navigation Properties**

```csharp
// Das funktioniert NICHT
await context.Orders
    .ExecuteUpdateAsync(s => s
        .SetProperty(o => o.Customer.Name, "UpdatedName")); // ❌ Fehler

// Workaround: Die verknüpfte Entity direkt aktualisieren
await context.Customers
    .Where(c => c.Orders.Any(o => o.Id == orderId))
    .ExecuteUpdateAsync(s => s.SetProperty(c => c.Name, "UpdatedName"));
```

**3. Kein Audit-Trail**

ExecuteUpdate umgeht EF-Core-Interceptors und SaveChanges-Events:

```csharp
public override Task<int> SaveChangesAsync(CancellationToken ct = default)
{
    // Dies erfasst Änderungen aus SaveChanges
    var entries = ChangeTracker.Entries()
        .Where(e => e.State == EntityState.Modified);
    
    // Aber NICHT aus ExecuteUpdate!
}
```

Lösung: Nutze Datenbank-Trigger oder manuelles Audit-Logging:

```csharp
await context.Products
    .Where(p => p.CategoryId == categoryId)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, newPrice)
        .SetProperty(p => p.ModifiedAt, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, currentUser));

// Separater Audit-Log-Eintrag
context.AuditLogs.Add(new AuditLog
{
    Action = "BulkPriceUpdate",
    EntityType = "Product",
    Details = $"Updated CategoryId={categoryId} to Price={newPrice}"
});
await context.SaveChangesAsync();
```

**4. Transaktionsverhalten**

```csharp
using var transaction = await context.Database.BeginTransactionAsync();

// ExecuteUpdate committet standardmäßig sofort
await context.Products
    .Where(p => p.IsActive)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, p => p.Price * 1.1m));

// Tritt hier ein Fehler auf, wird das obige Update NICHT zurückgerollt!
await context.SaveChangesAsync(); // Weitere Änderungen

await transaction.CommitAsync(); // Beide gelingen oder beide scheitern
```

Nutze bei der Kombination von ExecuteUpdate mit anderen Operationen immer explizite Transaktionen.

**5. Berechnete Spalten und Trigger**

```csharp
// Wenn du eine berechnete Spalte oder einen Trigger hast, der LastModified aktualisiert
await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 100m));

// LastModified wird vom Trigger NICHT aktualisiert!
// Weil ExecuteUpdate Folgendes generiert: UPDATE Products SET Price = 100 WHERE Id = 1
```

Lösung: Berechnete Werte explizit setzen:

```csharp
await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, 100m)
        .SetProperty(p => p.LastModified, DateTime.UtcNow)); // Manuell
```

-----

## Beispiele aus der Praxis

### Beispiel 1: täglicher Preisaktualisierungs-Job

```csharp
public class PriceUpdateService
{
    private readonly AppDbContext _context;

    public async Task UpdatePricesFromFeed(List<PriceUpdate> updates)
    {
        // Nach Preisänderungsprozentsatz gruppieren für effiziente Updates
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

// Aktualisiert 10.000 Produkte in ~500ms statt 25 Sekunden
```

### Beispiel 2: Datenbereinigung mit Soft Deletes

```csharp
public class DataCleanupService
{
    public async Task ArchiveOldOrders()
    {
        var cutoffDate = DateTime.UtcNow.AddYears(-2);

        // Soft Delete alter Bestellungen
        await context.Orders
            .Where(o => o.CompletedAt < cutoffDate && !o.IsArchived)
            .ExecuteUpdateAsync(s => s
                .SetProperty(o => o.IsArchived, true)
                .SetProperty(o => o.ArchivedAt, DateTime.UtcNow));

        // Hard Delete sehr alter temporärer Daten
        await context.TemporaryData
            .Where(t => t.CreatedAt < DateTime.UtcNow.AddDays(-7))
            .ExecuteDeleteAsync();
    }
}
```

### Beispiel 3: Batch-Import mit Validierung

```csharp
public class ProductImportService
{
    public async Task<ImportResult> ImportProducts(List<ProductDto> dtos)
    {
        var result = new ImportResult();

        // Zuerst validieren
        var validProducts = new List<Product>();
        foreach (var dto in dtos)
        {
            if (IsValid(dto))
                validProducts.Add(MapToEntity(dto));
            else
                result.Errors.Add($"Invalid: {dto.Sku}");
        }

        // Gültige Produkte in großer Zahl einfügen
        if (validProducts.Count < 10000)
        {
            // AddRange für moderate Volumina nutzen
            context.Products.AddRange(validProducts);
            await context.SaveChangesAsync();
        }
        else
        {
            // BulkInsert für große Volumina nutzen
            await context.BulkInsertAsync(validProducts);
        }

        result.SuccessCount = validProducts.Count;
        return result;
    }
}
```

### Beispiel 4: inkrementelle Lagerbestand-Updates

```csharp
public class InventoryService
{
    public async Task ProcessStockMovements(List<StockMovement> movements)
    {
        // Bewegungen nach Produkt gruppieren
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

        // Bewegungen separat protokollieren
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

## Migrationsleitfaden: von SaveChanges zu ExecuteUpdate

### Schritt 1: Kandidaten identifizieren

Suche nach Mustern wie diesem:

```csharp
// Muster: Laden → Ändern → Speichern
var entities = await context.Entities.Where(predicate).ToListAsync();
foreach (var entity in entities)
{
    entity.Property = newValue;
}
await context.SaveChangesAsync();
```

### Schritt 2: Komplexität einschätzen

**Gute Kandidaten für ExecuteUpdate:**
- Einfache Property-Updates
- Keine komplexe Business-Logik
- Keine Änderungen an Navigation Properties
- Entities werden danach nicht im Speicher benötigt

**Bleib bei SaveChanges für:**
- Komplexe Validierung pro Entity
- Business-Logik mit mehreren Abhängigkeiten
- Du musst nach dem Update mit den Entities weiterarbeiten
- Auslösen von Domain Events

### Schritt 3: Refactoring

```csharp
// Vorher
var expiredProducts = await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ToListAsync();

foreach (var product in expiredProducts)
{
    product.IsActive = false;
    product.DeactivatedAt = DateTime.UtcNow;
}

await context.SaveChangesAsync();

// Nachher
await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.IsActive, false)
        .SetProperty(p => p.DeactivatedAt, DateTime.UtcNow));
```

### Schritt 4: gründlich testen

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

## Best Practices

### 1. Nutze explizite Transaktionen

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

### 2. Setze Audit-Felder explizit

```csharp
var currentUser = _httpContextAccessor.HttpContext.User.Identity.Name;

await context.Products
    .Where(predicate)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, newPrice)
        .SetProperty(p => p.ModifiedAt, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, currentUser));
```

### 3. Protokolliere Bulk-Operationen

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

### 4. Validiere vor Bulk-Operationen

```csharp
// Bedingungen vor der Ausführung prüfen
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

### 5. Ziehe Batching für sehr große Operationen in Betracht

```csharp
// Für Updates, die Millionen von Zeilen betreffen
public async Task BulkUpdateInBatches(int batchSize = 10000)
{
    var hasMore = true;
    while (hasMore)
    {
        var affectedCount = await context.Products
            .Where(p => p.IsActive && p.Price < 0) // Dein Kriterium
            .Take(batchSize)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 0));

        hasMore = affectedCount == batchSize;
        
        // Der Datenbank eine Verschnaufpause geben
        await Task.Delay(100);
    }
}
```

-----

## Häufige Probleme beheben

### Problem 1: „ExecuteUpdate returned 0 rows"

```csharp
var count = await context.Products
    .Where(p => p.Id == productId)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, newPrice));

if (count == 0)
{
    throw new NotFoundException($"Product {productId} not found");
}
```

### Problem 2: Speicherverbrauch bleibt nach ExecuteUpdate hoch

```csharp
// Problem: Entities werden noch aus einer früheren Query getrackt
var products = await context.Products.ToListAsync(); // Getrackt!

await context.Products
    .Where(p => p.IsActive)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 100));

// Lösung 1: AsNoTracking nutzen
var products = await context.Products.AsNoTracking().ToListAsync();

// Lösung 2: Change Tracker leeren
context.ChangeTracker.Clear();
```

### Problem 3: Concurrency-Konflikte

```csharp
// Retry-Logik für Szenarien mit hoher Nebenläufigkeit hinzufügen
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
            await Task.Delay(100 * (i + 1)); // Exponentielles Backoff
        }
    }
    return false;
}
```

-----

## Fazit

Die Bulk-Operation-Fähigkeiten von EF Core sind deutlich ausgereift. Die Kombination aus ExecuteUpdate, ExecuteDelete und dem verbesserten AddRange-Batching deckt die meisten Szenarien ohne Drittanbieter-Libraries ab.

**Die wichtigsten Erkenntnisse:**

- **ExecuteUpdate/ExecuteDelete:** für einfache, kriteriumsbasierte Bulk-Operationen nutzen. 300-500x schneller als SaveChanges.
- **AddRange:** eine solide Wahl für moderate Inserts (<50k). Batching erfolgt automatisch.
- **BulkExtensions:** lohnt sich für sehr große Operationen (100k+ Datensätze) oder komplexe Upserts.
- **Trade-offs:** Bulk-Operationen umgehen Change Tracking, Interceptors und Navigation Properties.

Die 80/20-Regel gilt: ExecuteUpdate und ExecuteDelete lösen 80% der Bulk-Operation-Anforderungen ohne jede externe Abhängigkeit. Für die restlichen 20% solltest du abwägen, ob die zusätzliche Komplexität von Drittanbieter-Libraries gerechtfertigt ist.

Starte mit den eingebauten Methoden. Optimiere mit Libraries erst, wenn Profiling zeigt, dass es nötig ist.

-----
