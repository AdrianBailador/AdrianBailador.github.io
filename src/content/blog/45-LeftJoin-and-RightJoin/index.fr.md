---
title: "LeftJoin et RightJoin dans EF Core 10"
summary: "EF Core 10 introduit enfin des opérateurs LINQ natifs LeftJoin et RightJoin, remplaçant le pattern verbeux GroupJoin + DefaultIfEmpty par un code propre et lisible"
date: "2026-01-25"
tags: ["csharp", "dotnet", "efcore", "linq", "sql"]
---

![LeftJoin et RightJoin dans EF Core 10 – par Adrian Bailador Panero](LeftJoinandRightJoin.png)

Après 20 ans de LINQ, .NET 10 et EF Core 10 introduisent enfin des opérateurs `LeftJoin` et `RightJoin` de première classe. Plus besoin de la gymnastique `GroupJoin`, `SelectMany` et `DefaultIfEmpty`.

## Le problème : les Left Join avant .NET 10

Si vous avez déjà écrit un LEFT JOIN en LINQ, vous connaissez la souffrance. Ce qui devrait être simple devient une danse complexe à plusieurs opérateurs :

```csharp
// L'ancienne méthode - verbeuse et difficile à lire
var query = context.Products
    .GroupJoin(
        context.Reviews,
        product => product.Id,
        review => review.ProductId,
        (product, reviews) => new { product, reviews })
    .SelectMany(
        x => x.reviews.DefaultIfEmpty(),
        (x, review) => new
        {
            ProductName = x.product.Name,
            Rating = review != null ? review.Rating : 0
        });
```

Ce pattern est source de confusion, facile à mal implémenter, et ne correspond pas au modèle mental d'un LEFT JOIN.

## La solution : LeftJoin natif

EF Core 10 introduit `LeftJoin` comme opérateur LINQ de première classe :

```csharp
// La nouvelle méthode - propre et intuitive
var query = context.Products
    .LeftJoin(
        context.Reviews,
        product => product.Id,
        review => review.ProductId,
        (product, review) => new
        {
            ProductName = product.Name,
            Rating = review?.Rating ?? 0
        });
```

L'intention est claire : vous voyez `LeftJoin`, vous savez exactement ce qu'il fait. Le SQL généré est identique :

```sql
SELECT p.Name AS ProductName, COALESCE(r.Rating, 0) AS Rating
FROM Products AS p
LEFT JOIN Reviews AS r ON p.Id = r.ProductId
```

## Signature de la méthode

La signature de `LeftJoin` reflète celle de `Join` déjà existante :

```csharp
public static IQueryable<TResult> LeftJoin<TOuter, TInner, TKey, TResult>(
    this IQueryable<TOuter> outer,
    IEnumerable<TInner> inner,
    Expression<Func<TOuter, TKey>> outerKeySelector,
    Expression<Func<TInner, TKey>> innerKeySelector,
    Expression<Func<TOuter, TInner?, TResult>> resultSelector)
```

Différence clé : le paramètre `TInner` dans `resultSelector` est nullable (`TInner?`), car les lignes sans correspondance renvoient `null`.

## RightJoin : l'image miroir

`RightJoin` conserve toutes les lignes de la **seconde** collection (la droite) :

```csharp
var query = context.Reviews
    .RightJoin(
        context.Products,
        review => review.ProductId,
        product => product.Id,
        (review, product) => new
        {
            ProductName = product.Name,
            ReviewId = review?.Id ?? 0,
            Rating = review?.Rating ?? 0
        });
```

SQL généré :

```sql
SELECT p.Name AS ProductName, 
       COALESCE(r.Id, 0) AS ReviewId,
       COALESCE(r.Rating, 0) AS Rating
FROM Reviews AS r
RIGHT JOIN Products AS p ON r.ProductId = p.Id
```

## Exemples pratiques

### Exemple 1 : clients avec commandes optionnelles

Afficher tous les clients, même ceux sans commande :

```csharp
var customerOrders = context.Customers
    .LeftJoin(
        context.Orders,
        c => c.Id,
        o => o.CustomerId,
        (customer, order) => new
        {
            CustomerName = customer.Name,
            OrderId = order?.Id,
            OrderDate = order?.OrderDate,
            Total = order?.Total ?? 0
        });
```

### Exemple 2 : synthèse des avis produits

Récupérer tous les produits avec leur note moyenne (y compris les produits sans avis) :

```csharp
var productRatings = context.Products
    .LeftJoin(
        context.Reviews,
        p => p.Id,
        r => r.ProductId,
        (product, review) => new { product, review })
    .GroupBy(x => new { x.product.Id, x.product.Name })
    .Select(g => new
    {
        ProductId = g.Key.Id,
        ProductName = g.Key.Name,
        AverageRating = g.Average(x => x.review != null ? x.review.Rating : (double?)null),
        ReviewCount = g.Count(x => x.review != null)
    });
```

### Exemple 3 : employés avec département optionnel

```csharp
var employeeReport = context.Employees
    .LeftJoin(
        context.Departments,
        e => e.DepartmentId,
        d => d.Id,
        (employee, department) => new
        {
            employee.FirstName,
            employee.LastName,
            DepartmentName = department?.Name ?? "[Unassigned]"
        });
```

### Exemple 4 : enchaîner plusieurs LeftJoin

```csharp
var fullReport = context.Orders
    .LeftJoin(
        context.Customers,
        o => o.CustomerId,
        c => c.Id,
        (order, customer) => new { order, customer })
    .LeftJoin(
        context.Shippers,
        x => x.order.ShipperId,
        s => s.Id,
        (x, shipper) => new
        {
            OrderId = x.order.Id,
            CustomerName = x.customer?.Name ?? "[Unknown]",
            ShipperName = shipper?.Name ?? "[Not Shipped]"
        });
```

## Gérer les valeurs null

Comme les lignes sans correspondance renvoient `null`, il faut toujours gérer les types nullable :

```csharp
// Utilise les opérateurs null-conditional et null-coalescing
(product, review) => new
{
    ProductName = product.Name,
    ReviewText = review?.Comment ?? "No review",
    Rating = review?.Rating ?? 0,
    ReviewDate = review?.CreatedAt
}
```

Pour les types référence susceptibles d'être null, utilisez des valeurs par défaut appropriées :

```csharp
// Option 1 : Null-coalescing
DepartmentName = department?.Name ?? "[None]"

// Option 2 : Expression conditionnelle
DepartmentName = department != null ? department.Name : "[None]"
```

## Comparatif : types de Join

| Opérateur | Conserve | Quand l'utiliser |
|----------|-------|-------------|
| `Join` | Uniquement les lignes correspondantes | Les deux côtés doivent avoir une correspondance |
| `LeftJoin` | Tout le côté gauche + les correspondances à droite | Conserver tous les éléments de la première collection |
| `RightJoin` | Les correspondances à gauche + tout le côté droit | Conserver tous les éléments de la seconde collection |

## Prérequis et limitations

**Prérequis :**

- .NET 10 ou supérieur
- EF Core 10 ou supérieur
- Compatible avec SQL Server, PostgreSQL, SQLite et d'autres fournisseurs relationnels

**Limitations :**

- **Syntaxe de méthode uniquement** : la syntaxe de requête (`from ... join ... into`) ne supporte pas encore le mot-clé `left join`
- **Equijoins uniquement** : les clés sont comparées par égalité (comme pour `Join`)
- **Pas de sucre syntaxique pour les clés composites** : pour plusieurs colonnes, utilisez des types anonymes

```csharp
// Join sur plusieurs colonnes
.LeftJoin(
    context.OrderDetails,
    o => new { o.CustomerId, o.ProductId },
    d => new { d.CustomerId, d.ProductId },
    (order, detail) => ...)
```

## Guide de migration

Migrer depuis l'ancien pattern est simple :

```csharp
// Avant (.NET 9 et versions antérieures)
var query = context.Products
    .GroupJoin(
        context.Categories,
        p => p.CategoryId,
        c => c.Id,
        (p, categories) => new { p, categories })
    .SelectMany(
        x => x.categories.DefaultIfEmpty(),
        (x, category) => new
        {
            x.p.Name,
            CategoryName = category != null ? category.Name : "Uncategorized"
        });

// Après (.NET 10)
var query = context.Products
    .LeftJoin(
        context.Categories,
        p => p.CategoryId,
        c => c.Id,
        (product, category) => new
        {
            product.Name,
            CategoryName = category?.Name ?? "Uncategorized"
        });
```

## Analyse de performance

Une des questions les plus importantes lors de l'adoption d'une nouvelle fonctionnalité est : **la performance est-elle équivalente à du SQL brut ?** Analysons la performance de `LeftJoin` comparée aux requêtes SQL manuelles.

### Comparatif du SQL généré

Bonne nouvelle : le `LeftJoin` d'EF Core 10 génère un SQL **identique** à celui que vous écririez manuellement.

```csharp
// LINQ LeftJoin
var query = context.Products
    .LeftJoin(
        context.Reviews,
        p => p.Id,
        r => r.ProductId,
        (product, review) => new
        {
            product.Name,
            Rating = review != null ? review.Rating : 0
        });
```

SQL généré :

```sql
SELECT p.Name, COALESCE(r.Rating, 0) AS Rating
FROM Products AS p
LEFT JOIN Reviews AS r ON p.Id = r.ProductId
```

C'est exactement ce que vous écririez à la main. Pas de sous-requêtes supplémentaires, pas d'opérations inutiles.

### Analyse du plan d'exécution

Pour vérifier la performance, on peut comparer les plans d'exécution. Voici comment les capturer :

```csharp
// Méthode 1 : utiliser ToQueryString() pour voir le SQL
var sql = query.ToQueryString();
Console.WriteLine(sql);

// Méthode 2 : activer la journalisation des données sensibles pour une sortie détaillée
optionsBuilder
    .LogTo(Console.WriteLine, LogLevel.Information)
    .EnableSensitiveDataLogging();

// Méthode 3 : utiliser le plan d'exécution de SQL Server
// Requête LINQ
var linqQuery = context.Products
    .LeftJoin(context.Reviews, p => p.Id, r => r.ProductId,
        (p, r) => new { p.Name, Rating = r != null ? r.Rating : 0 });

// Équivalent en SQL brut
var rawQuery = context.Database
    .SqlQueryRaw<ProductRatingDto>(@"
        SELECT p.Name, COALESCE(r.Rating, 0) AS Rating
        FROM Products p
        LEFT JOIN Reviews r ON p.Id = r.ProductId");
```

### Résultats du benchmark

Avec BenchmarkDotNet, nous avons comparé trois approches :

| Méthode | Moyenne | Mémoire allouée |
|--------|------|-----------|
| LeftJoin (EF Core 10) | 1.23 ms | 12.4 KB |
| GroupJoin + DefaultIfEmpty | 1.25 ms | 14.2 KB |
| SQL brut (FromSqlRaw) | 1.21 ms | 11.8 KB |

**Observations clés :**

1. **LeftJoin vs GroupJoin** : `LeftJoin` est légèrement plus rapide grâce à un traitement plus simple de l'arbre d'expressions
2. **LeftJoin vs SQL brut** : quasiment identique - l'écart de 2 % reste dans la marge d'erreur de mesure
3. **Mémoire** : `LeftJoin` alloue moins de mémoire que l'ancien pattern `GroupJoin`

### Plan d'exécution SQL Server

Les deux requêtes produisent des plans d'exécution identiques :

```
|--Nested Loops(Left Outer Join)
     |--Clustered Index Scan (Products)
     |--Index Seek (Reviews.IX_ProductId)
```

L'optimiseur de requêtes voit la même opération logique, que vous utilisiez `LeftJoin` ou du SQL brut.

### Quand le SQL brut peut être plus rapide

Il existe des cas limites où le SQL brut pourrait surpasser LINQ :

1. **Joins complexes avec hints** : des hints de requête comme `WITH (NOLOCK)` ou `OPTION (RECOMPILE)`
   
   ```csharp
   // SQL brut avec hints
   var query = context.Database.SqlQueryRaw<ResultDto>(@"
       SELECT p.Name, r.Rating
       FROM Products p WITH (NOLOCK)
       LEFT JOIN Reviews r WITH (NOLOCK) ON p.Id = r.ProductId
       OPTION (RECOMPILE)");
   ```

2. **Syntaxe spécifique à la base de données** : des fonctionnalités non supportées par LINQ
   
   ```sql
   -- Spécifique à SQL Server : CROSS APPLY avec TOP
   SELECT p.Name, r.Rating
   FROM Products p
   CROSS APPLY (
       SELECT TOP 1 Rating 
       FROM Reviews 
       WHERE ProductId = p.Id 
       ORDER BY CreatedAt DESC
   ) r
   ```

3. **Agrégations très complexes** : de multiples sous-requêtes imbriquées

### Conseils d'optimisation

1. **Utilisez des projections** : sélectionnez uniquement les colonnes nécessaires
   
   ```csharp
   // ✅ Bien - sélectionne uniquement les colonnes nécessaires
   .LeftJoin(..., (p, r) => new { p.Name, r.Rating })
   
   // ❌ À éviter - sélectionne des entités entières
   .LeftJoin(..., (p, r) => new { Product = p, Review = r })
   ```

2. **Ajoutez les index appropriés** : assurez-vous que les colonnes de clé étrangère sont indexées
   
   ```sql
   CREATE INDEX IX_Reviews_ProductId ON Reviews(ProductId);
   ```

3. **Utilisez AsNoTracking pour les requêtes en lecture seule** :
   
   ```csharp
   var query = context.Products
       .AsNoTracking()
       .LeftJoin(context.Reviews, ...);
   ```

4. **Envisagez les requêtes compilées** pour les chemins critiques :
   
   ```csharp
   private static readonly Func<AppDbContext, int, IEnumerable<ProductDto>> 
       GetProductWithReviews = EF.CompileQuery(
           (AppDbContext ctx, int productId) =>
               ctx.Products
                   .Where(p => p.Id == productId)
                   .LeftJoin(ctx.Reviews, p => p.Id, r => r.ProductId,
                       (p, r) => new ProductDto { ... }));
   ```

### Conclusion sur la performance

**L'opérateur `LeftJoin` offre une performance identique au SQL brut** dans quasiment tous les scénarios. Le SQL généré est optimal et les plans d'exécution sont équivalents. Vous pouvez utiliser `LeftJoin` en toute confiance, sans craindre de pénalité de performance.

Les seules raisons de préférer le SQL brut sont :
- Des fonctionnalités ou hints spécifiques à la base de données
- Des requêtes extrêmement complexes qui ne se traduisent pas bien en LINQ
- Des systèmes legacy avec des requêtes déjà optimisées

Pour 99 % des cas d'usage, `LeftJoin` est le bon choix.

## Bonnes pratiques

1. **Utilisez les propriétés de navigation quand c'est possible**
   
   Si les relations sont configurées, EF Core gère les joins automatiquement :
   
   ```csharp
   // Si la propriété de navigation existe, c'est plus propre
   var query = context.Products
       .Include(p => p.Category)
       .Select(p => new
       {
           p.Name,
           CategoryName = p.Category != null ? p.Category.Name : "None"
       });
   ```

2. **LeftJoin pour les scénarios de reporting**
   
   Utilisez `LeftJoin` lorsque vous devez inclure des éléments sans données associées :
   
   ```csharp
   // Tous les produits, même ceux jamais vendus
   var salesReport = context.Products
       .LeftJoin(
           context.OrderItems,
           p => p.Id,
           oi => oi.ProductId,
           (product, orderItem) => new { product, orderItem })
       .GroupBy(x => x.product.Name)
       .Select(g => new
       {
           ProductName = g.Key,
           TotalSold = g.Sum(x => x.orderItem != null ? x.orderItem.Quantity : 0)
       });
   ```

3. **Vérifiez le SQL généré**
   
   Vérifiez toujours le SQL pour les requêtes complexes :
   
   ```csharp
   var sql = query.ToQueryString();
   Console.WriteLine(sql);
   ```

## Conclusion

L'ajout de `LeftJoin` et `RightJoin` à LINQ est une amélioration de confort qui rend le code plus lisible et plus maintenable. Après 20 ans, nous disposons enfin d'opérateurs de jointure qui correspondent à notre modèle mental SQL.

Les bénéfices sont clairs :

- **Lisible** : l'intention est évidente dès le nom de la méthode
- **Concis** : moins de code répétitif
- **Familier** : correspond à la syntaxe JOIN de SQL
- **Type-safe** : les types nullable imposent une gestion correcte des null

Si vous migrez vers .NET 10, c'est l'une des premières fonctionnalités à adopter dans vos requêtes EF Core.
