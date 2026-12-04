---
title: "Opérations en masse dans EF Core 10 : au-delà de SaveChanges()"
summary: "ExecuteUpdate et ExecuteDelete apportent des gains de performance de 300 à 500x sur les opérations en masse, en évitant de charger des milliers d'entités en mémoire"
date: "2026-02-04"
tags: ["csharp", "dotnet", "efcore", "performance", "sql", "optimization"]
---

![Opérations en masse dans EF Core 10 : au-delà de SaveChanges() – par Adrian Bailador Panero](Bulk.png)

## Quand enregistrer 10 000 lignes prend 30 secondes au lieu de 30 millisecondes

Tout développeur finit par se heurter à ce mur. Vous devez insérer, mettre à jour ou supprimer des milliers de lignes. Vous écrivez un LINQ élégant, appelez SaveChanges(), et regardez votre application ralentir jusqu'à l'arrêt. Il existe une meilleure façon de faire.

**TL;DR :** ExecuteUpdate/ExecuteDelete contournent le change tracking pour les opérations en masse. Pour les insertions, utilisez AddRange avec batching, ou des librairies tierces.

-----

## Le problème : SaveChanges() ne scale pas

Vous avez 10 000 produits à mettre à jour. L'approche naïve :

```csharp
// NE FAITES PAS ÇA - Prend 30+ secondes
var products = await context.Products.ToListAsync();
foreach (var product in products)
{
    product.Price *= 1.1m; // Augmentation de prix de 10%
}
await context.SaveChangesAsync();
```

Que se passe-t-il en coulisses ?

1. EF Core charge 10 000 entités en mémoire
2. Le change tracker surveille chaque entité
3. SaveChanges génère 10 000 instructions UPDATE
4. Chaque instruction est un aller-retour séparé vers la base de données

Pour 10 000 lignes, cela prend 25 à 30 secondes sur une configuration classique.

-----

## Les solutions : choisissez votre arme

EF Core 10 propose plusieurs approches selon votre scénario :

| Opération | Méthode | Idéal pour | Performance |
|-----------|--------|----------|-------------|
| Mise à jour en masse | ExecuteUpdate | Mettre à jour de nombreuses lignes par critère | ⚡⚡⚡ Le plus rapide |
| Suppression en masse | ExecuteDelete | Supprimer de nombreuses lignes par critère | ⚡⚡⚡ Le plus rapide |
| Insertion en masse | AddRange + batching | Insérer de nouvelles lignes | ⚡⚡ Rapide |
| Insertion en masse | EFCore.BulkExtensions | Insertions à fort volume (100k+) | ⚡⚡⚡ Le plus rapide |

-----

## Solution 1 : ExecuteUpdate pour les mises à jour en masse

Introduit dans EF Core 7, perfectionné dans EF Core 10.

### L'ancienne méthode (lente)

```csharp
// Charge toutes les entités en mémoire
var expiredProducts = await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ToListAsync();

foreach (var product in expiredProducts)
{
    product.IsActive = false;
}

await context.SaveChangesAsync();
// Résultat : 5 000 instructions UPDATE, ~15 secondes
```

### La nouvelle méthode (rapide)

```csharp
// Une seule instruction UPDATE envoyée à la base de données
await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.IsActive, false));

// Résultat : 1 instruction UPDATE, ~50ms
```

SQL généré :

```sql
UPDATE Products
SET IsActive = 0
WHERE ExpiryDate < GETUTCDATE()
```

Voilà. Une seule instruction. Pas de change tracking. Pas de chargement d'entités.

### Mise à jour de plusieurs propriétés

```csharp
await context.Products
    .Where(p => p.CategoryId == 5)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.Price, p => p.Price * 1.1m)
        .SetProperty(p => p.LastModified, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, "BulkUpdate"));
```

SQL généré :

```sql
UPDATE Products
SET Price = Price * 1.1,
    LastModified = GETUTCDATE(),
    ModifiedBy = 'BulkUpdate'
WHERE CategoryId = 5
```

### Mises à jour complexes avec valeurs calculées

```csharp
// Mettre à jour la quantité disponible en fonction des articles réservés
await context.Products
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(p => p.AvailableStock, 
            p => p.TotalStock - p.ReservedStock));

// Mise à jour avec des valeurs issues d'une autre table
await context.OrderItems
    .Where(oi => oi.Order.Status == OrderStatus.Shipped)
    .ExecuteUpdateAsync(setters => setters
        .SetProperty(oi => oi.ShippedQuantity, oi => oi.Quantity));
```

-----

## Solution 2 : ExecuteDelete pour les suppressions en masse

### L'ancienne méthode (lente)

```csharp
// Charge toutes les entités, génère un DELETE par ligne
var oldLogs = await context.AuditLogs
    .Where(log => log.CreatedAt < DateTime.UtcNow.AddMonths(-6))
    .ToListAsync();

context.AuditLogs.RemoveRange(oldLogs);
await context.SaveChangesAsync();
// Résultat : 50 000 instructions DELETE, ~90 secondes
```

### La nouvelle méthode (rapide)

```csharp
// Une seule instruction DELETE
await context.AuditLogs
    .Where(log => log.CreatedAt < DateTime.UtcNow.AddMonths(-6))
    .ExecuteDeleteAsync();

// Résultat : 1 instruction DELETE, ~200ms
```

SQL généré :

```sql
DELETE FROM AuditLogs
WHERE CreatedAt < DATEADD(month, -6, GETUTCDATE())
```

### Suppressions conditionnelles

```csharp
// Supprimer tous les utilisateurs non vérifiés depuis plus de 30 jours
await context.Users
    .Where(u => !u.IsVerified && u.CreatedAt < DateTime.UtcNow.AddDays(-30))
    .ExecuteDeleteAsync();

// Suppression avec conditions de jointure
await context.OrderItems
    .Where(oi => oi.Order.IsCancelled && oi.Order.CancelledAt < DateTime.UtcNow.AddYears(-1))
    .ExecuteDeleteAsync();
```

-----

## Solution 3 : des insertions en masse efficaces

Insérer des lignes est plus délicat, car ExecuteInsert n'existe pas. Voici vos options :

### Option A : AddRange avec batching (intégré)

```csharp
var products = GenerateProducts(10000); // Votre source de données

// EF Core regroupe automatiquement les insertions
context.Products.AddRange(products);
await context.SaveChangesAsync();

// EF Core 10 génère :
// INSERT INTO Products (Name, Price, ...) VALUES
// (@p0, @p1, ...), (@p2, @p3, ...), ... -- jusqu'à 1000 lignes par batch
```

Améliorations d'EF Core 10 :

- Batching automatique (jusqu'à 1 000 lignes par instruction)
- Taille de batch configurable
- La récupération des valeurs d'identité fonctionne toujours

Configurer la taille du batch :

```csharp
protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
{
    optionsBuilder.UseSqlServer(connectionString, options =>
    {
        options.MaxBatchSize(100); // Par défaut : 1000
    });
}
```

### Caractéristiques de performance

```csharp
// 10 000 insertions avec AddRange : ~3-5 secondes
var stopwatch = Stopwatch.StartNew();
context.Products.AddRange(products);
await context.SaveChangesAsync();
stopwatch.Stop();
// Typique : 3.2 secondes
```

### Option B : EFCore.BulkExtensions (tierce partie)

Pour de véritables insertions massives (100k+ lignes), utilisez BulkExtensions :

```csharp
// Install-Package EFCore.BulkExtensions
using EFCore.BulkExtensions;

var products = GenerateProducts(100000);

// Utilise BULK INSERT de SQL Server sous le capot
await context.BulkInsertAsync(products);

// 100 000 insertions : ~2 secondes (contre 60+ secondes avec AddRange)
```

Fonctionnalités :

- BulkInsert : vitesse brute pour les nouvelles lignes
- BulkUpdate : plus rapide qu'ExecuteUpdate dans des scénarios complexes
- BulkDelete : alternative à ExecuteDelete
- BulkInsertOrUpdate : opérations d'upsert
- BulkRead : chargement rapide des données

```csharp
// Exemple d'upsert - insère les nouveaux, met à jour les existants
await context.BulkInsertOrUpdateAsync(products, options =>
{
    options.UpdateByProperties = new List<string> { nameof(Product.Sku) };
});
```

### Option C : SqlBulkCopy (performance brute)

Quand vous avez besoin du maximum de vitesse et que le tracking d'entités ne vous importe pas :

```csharp
using Microsoft.Data.SqlClient;

var dataTable = new DataTable();
dataTable.Columns.Add("Name", typeof(string));
dataTable.Columns.Add("Price", typeof(decimal));
// ... ajouter les autres colonnes

foreach (var product in products)
{
    dataTable.Rows.Add(product.Name, product.Price, /* ... */);
}

using var bulkCopy = new SqlBulkCopy(connectionString);
bulkCopy.DestinationTableName = "Products";
bulkCopy.BatchSize = 10000;
await bulkCopy.WriteToServerAsync(dataTable);

// 100 000 insertions : ~1 seconde
```

Inconvénients :

- Contourne entièrement EF Core
- Pas de propriétés de navigation
- Pas de récupération des valeurs d'identité
- Mapping manuel des colonnes

-----

## Benchmarks de performance

J'ai mesuré différentes approches avec 10 000 lignes sur SQL Server :

### Opérations de mise à jour

| Méthode | Temps | Mémoire | Instructions SQL |
|--------|------|--------|----------------|
| SaveChanges (naïf) | 28 450 ms | 45 MB | 10 000 UPDATEs |
| SaveChanges (tracké) | 26 200 ms | 42 MB | 10 000 UPDATEs |
| ExecuteUpdate | 52 ms | 1.2 KB | 1 UPDATE |
| BulkUpdate (extensions) | 180 ms | 8 MB | 1 MERGE |

**Vainqueur :** ExecuteUpdate est **547x plus rapide** que SaveChanges.

### Opérations de suppression

| Méthode | Temps | Mémoire | Instructions SQL |
|--------|------|--------|----------------|
| RemoveRange | 35 200 ms | 52 MB | 10 000 DELETEs |
| ExecuteDelete | 98 ms | 1.1 KB | 1 DELETE |
| BulkDelete (extensions) | 145 ms | 6 MB | 1 DELETE avec CTE |

**Vainqueur :** ExecuteDelete est **359x plus rapide** que RemoveRange.

### Opérations d'insertion

| Méthode | Temps | Mémoire | Instructions SQL |
|--------|------|--------|----------------|
| Add (une par une) | 42 100 ms | 38 MB | 10 000 INSERTs |
| AddRange (en batch) | 3 200 ms | 28 MB | 10 INSERTs groupés |
| BulkInsert (extensions) | 620 ms | 18 MB | 1 BULK INSERT |
| SqlBulkCopy | 380 ms | 14 MB | BULK INSERT brut |

**Vainqueur :** SqlBulkCopy est le plus rapide, mais BulkInsert offre le meilleur compromis vitesse/facilité d'usage.

### Code du benchmark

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

## Quand utiliser chaque approche

### Utilisez ExecuteUpdate quand :

✅ Vous mettez à jour de nombreuses lignes par critère  
✅ Vous n'avez pas besoin des entités mises à jour en mémoire  
✅ Les mises à jour de propriétés sont simples  
✅ La performance est critique  

❌ Évitez quand vous avez besoin de :
- Logique métier complexe par entité
- Mises à jour de propriétés de navigation
- Trace d'audit des anciennes valeurs (utilisez des interceptors)

### Utilisez ExecuteDelete quand :

✅ Vous supprimez de nombreuses lignes par critère  
✅ Ce sont des opérations de nettoyage de données  
✅ Les cascade deletes sont configurés  
✅ La performance est critique  

❌ Évitez quand vous avez besoin de :
- Soft deletes (utilisez plutôt ExecuteUpdate)
- Logique de suppression complexe par entité
- Déclencher des événements de domaine

### Utilisez AddRange quand :

✅ Ce sont des insertions modérées (< 50k lignes)  
✅ Vous avez besoin des valeurs d'identité en retour  
✅ Les propriétés de navigation doivent être résolues  
✅ Vous utilisez les conventions EF Core  

❌ Évitez quand :
- Vous insérez 100k+ lignes (utilisez BulkInsert)
- Le maximum de performance est requis

### Utilisez BulkExtensions quand :

✅ Ce sont des imports de données très volumineux (100k+ lignes)  
✅ Ce sont des opérations ETL  
✅ Le maximum de performance est nécessaire  
✅ Ce sont des scénarios d'upsert  

❌ Évitez quand :
- Les opérations sont petites (l'overhead n'en vaut pas la peine)
- Vous avez besoin d'un contrôle fin sur le SQL

-----

## Limitations importantes et pièges à connaître

### Limitations d'ExecuteUpdate/ExecuteDelete

**1. Contourne le change tracking**

```csharp
// Ceci ne fonctionne PAS comme attendu
var product = await context.Products.FindAsync(1);
product.Price = 100m; // Changement tracké

await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 200m));

// product.Price vaut toujours 100m en mémoire !
// La base de données a 200m
```

Solution : ne mélangez pas change tracking et ExecuteUpdate.

**2. Pas de propriétés de navigation**

```csharp
// Ceci ne fonctionne PAS
await context.Orders
    .ExecuteUpdateAsync(s => s
        .SetProperty(o => o.Customer.Name, "UpdatedName")); // ❌ Erreur

// Contournement : mettez à jour l'entité liée directement
await context.Customers
    .Where(c => c.Orders.Any(o => o.Id == orderId))
    .ExecuteUpdateAsync(s => s.SetProperty(c => c.Name, "UpdatedName"));
```

**3. Pas de trace d'audit**

ExecuteUpdate contourne les interceptors EF Core et les événements de SaveChanges :

```csharp
public override Task<int> SaveChangesAsync(CancellationToken ct = default)
{
    // Ceci capture les changements issus de SaveChanges
    var entries = ChangeTracker.Entries()
        .Where(e => e.State == EntityState.Modified);
    
    // Mais PAS ceux d'ExecuteUpdate !
}
```

Solution : utilisez des triggers de base de données ou un logging d'audit manuel :

```csharp
await context.Products
    .Where(p => p.CategoryId == categoryId)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, newPrice)
        .SetProperty(p => p.ModifiedAt, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, currentUser));

// Entrée d'audit séparée
context.AuditLogs.Add(new AuditLog
{
    Action = "BulkPriceUpdate",
    EntityType = "Product",
    Details = $"Updated CategoryId={categoryId} to Price={newPrice}"
});
await context.SaveChangesAsync();
```

**4. Comportement transactionnel**

```csharp
using var transaction = await context.Database.BeginTransactionAsync();

// ExecuteUpdate commit immédiatement par défaut
await context.Products
    .Where(p => p.IsActive)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, p => p.Price * 1.1m));

// En cas d'erreur ici, la mise à jour ci-dessus n'est PAS annulée !
await context.SaveChangesAsync(); // Autres changements

await transaction.CommitAsync(); // Les deux réussissent ou les deux échouent
```

Utilisez toujours des transactions explicites quand vous combinez ExecuteUpdate avec d'autres opérations.

**5. Colonnes calculées et triggers**

```csharp
// Si vous avez une colonne calculée ou un trigger qui met à jour LastModified
await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 100m));

// LastModified ne sera PAS mis à jour par le trigger !
// Parce qu'ExecuteUpdate génère : UPDATE Products SET Price = 100 WHERE Id = 1
```

Solution : définissez explicitement les valeurs calculées :

```csharp
await context.Products
    .Where(p => p.Id == 1)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, 100m)
        .SetProperty(p => p.LastModified, DateTime.UtcNow)); // Manuel
```

-----

## Exemples concrets

### Exemple 1 : job quotidien de mise à jour des prix

```csharp
public class PriceUpdateService
{
    private readonly AppDbContext _context;

    public async Task UpdatePricesFromFeed(List<PriceUpdate> updates)
    {
        // Grouper par pourcentage de variation pour des mises à jour efficaces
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

// Met à jour 10 000 produits en ~500ms au lieu de 25 secondes
```

### Exemple 2 : nettoyage de données avec soft deletes

```csharp
public class DataCleanupService
{
    public async Task ArchiveOldOrders()
    {
        var cutoffDate = DateTime.UtcNow.AddYears(-2);

        // Soft delete des anciennes commandes
        await context.Orders
            .Where(o => o.CompletedAt < cutoffDate && !o.IsArchived)
            .ExecuteUpdateAsync(s => s
                .SetProperty(o => o.IsArchived, true)
                .SetProperty(o => o.ArchivedAt, DateTime.UtcNow));

        // Hard delete des données temporaires très anciennes
        await context.TemporaryData
            .Where(t => t.CreatedAt < DateTime.UtcNow.AddDays(-7))
            .ExecuteDeleteAsync();
    }
}
```

### Exemple 3 : import par lots avec validation

```csharp
public class ProductImportService
{
    public async Task<ImportResult> ImportProducts(List<ProductDto> dtos)
    {
        var result = new ImportResult();

        // Valider d'abord
        var validProducts = new List<Product>();
        foreach (var dto in dtos)
        {
            if (IsValid(dto))
                validProducts.Add(MapToEntity(dto));
            else
                result.Errors.Add($"Invalid: {dto.Sku}");
        }

        // Insérer en masse les produits valides
        if (validProducts.Count < 10000)
        {
            // Utiliser AddRange pour des volumes modérés
            context.Products.AddRange(validProducts);
            await context.SaveChangesAsync();
        }
        else
        {
            // Utiliser BulkInsert pour de gros volumes
            await context.BulkInsertAsync(validProducts);
        }

        result.SuccessCount = validProducts.Count;
        return result;
    }
}
```

### Exemple 4 : mises à jour incrémentales de stock

```csharp
public class InventoryService
{
    public async Task ProcessStockMovements(List<StockMovement> movements)
    {
        // Grouper les mouvements par produit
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

        // Journaliser les mouvements séparément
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

## Guide de migration : de SaveChanges vers ExecuteUpdate

### Étape 1 : identifier les candidats

Repérez des patterns comme celui-ci :

```csharp
// Pattern : Charger → Modifier → Enregistrer
var entities = await context.Entities.Where(predicate).ToListAsync();
foreach (var entity in entities)
{
    entity.Property = newValue;
}
await context.SaveChangesAsync();
```

### Étape 2 : évaluer la complexité

**Bons candidats pour ExecuteUpdate :**
- Mises à jour de propriétés simples
- Pas de logique métier complexe
- Pas de changement de propriétés de navigation
- Pas besoin des entités en mémoire ensuite

**Restez sur SaveChanges pour :**
- Validation complexe par entité
- Logique métier avec de multiples dépendances
- Besoin de travailler avec les entités après la mise à jour
- Déclenchement d'événements de domaine

### Étape 3 : refactoriser

```csharp
// Avant
var expiredProducts = await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ToListAsync();

foreach (var product in expiredProducts)
{
    product.IsActive = false;
    product.DeactivatedAt = DateTime.UtcNow;
}

await context.SaveChangesAsync();

// Après
await context.Products
    .Where(p => p.ExpiryDate < DateTime.UtcNow)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.IsActive, false)
        .SetProperty(p => p.DeactivatedAt, DateTime.UtcNow));
```

### Étape 4 : tester en profondeur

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

## Bonnes pratiques

### 1. Utilisez des transactions explicites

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

### 2. Définissez explicitement les champs d'audit

```csharp
var currentUser = _httpContextAccessor.HttpContext.User.Identity.Name;

await context.Products
    .Where(predicate)
    .ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Price, newPrice)
        .SetProperty(p => p.ModifiedAt, DateTime.UtcNow)
        .SetProperty(p => p.ModifiedBy, currentUser));
```

### 3. Journalisez les opérations en masse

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

### 4. Validez avant les opérations en masse

```csharp
// Vérifier les conditions avant d'exécuter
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

### 5. Envisagez de découper en lots les très grandes opérations

```csharp
// Pour des mises à jour touchant des millions de lignes
public async Task BulkUpdateInBatches(int batchSize = 10000)
{
    var hasMore = true;
    while (hasMore)
    {
        var affectedCount = await context.Products
            .Where(p => p.IsActive && p.Price < 0) // Votre critère
            .Take(batchSize)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 0));

        hasMore = affectedCount == batchSize;
        
        // Laisser respirer la base de données
        await Task.Delay(100);
    }
}
```

-----

## Résolution des problèmes courants

### Problème 1 : « ExecuteUpdate returned 0 rows »

```csharp
var count = await context.Products
    .Where(p => p.Id == productId)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, newPrice));

if (count == 0)
{
    throw new NotFoundException($"Product {productId} not found");
}
```

### Problème 2 : la mémoire reste élevée après ExecuteUpdate

```csharp
// Problème : des entités sont encore trackées depuis une requête précédente
var products = await context.Products.ToListAsync(); // Tracké !

await context.Products
    .Where(p => p.IsActive)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, 100));

// Solution 1 : utiliser AsNoTracking
var products = await context.Products.AsNoTracking().ToListAsync();

// Solution 2 : vider le change tracker
context.ChangeTracker.Clear();
```

### Problème 3 : conflits de concurrence

```csharp
// Ajouter une logique de retry pour les scénarios à forte concurrence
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
            await Task.Delay(100 * (i + 1)); // Backoff exponentiel
        }
    }
    return false;
}
```

-----

## Conclusion

Les capacités d'opérations en masse d'EF Core ont considérablement mûri. La combinaison d'ExecuteUpdate, ExecuteDelete, et du batching amélioré d'AddRange couvre la plupart des scénarios sans librairies tierces.

**Points clés à retenir :**

- **ExecuteUpdate/ExecuteDelete :** à utiliser pour les opérations en masse simples, basées sur des critères. 300 à 500x plus rapides que SaveChanges.
- **AddRange :** un choix solide pour des insertions modérées (<50k). Le batching est automatique.
- **BulkExtensions :** intéressant pour de très grosses opérations (100k+ lignes) ou des upserts complexes.
- **Compromis :** les opérations en masse contournent le change tracking, les interceptors, et les propriétés de navigation.

La règle des 80/20 s'applique : ExecuteUpdate et ExecuteDelete résolvent 80% des besoins en opérations en masse sans aucune dépendance externe. Pour les 20% restants, évaluez si la complexité ajoutée des librairies tierces est justifiée.

Commencez par les méthodes intégrées. Optimisez avec des librairies seulement quand le profiling en démontre la nécessité.

-----
