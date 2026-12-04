---
title: "Optimiser les performances de base de données avec Dapper"
summary: "Dapper est un micro-ORM léger pour .NET qui offre un accès aux données à haute vitesse tout en restant simple. Contrairement aux ORM complets comme Entity Framework, Dapper se concentre sur l'exécution de SQL brut avec un minimum de surcharge. Si vous travaillez sur une application où la performance compte, Dapper peut être un excellent choix."
date: "March 27 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
- sql
- dapper
- database



---


Dans cet article, nous allons passer en revue des moyens pratiques d'obtenir les meilleures performances avec Dapper.



## 1. Écrivez des requêtes efficaces
Comme Dapper exécute du SQL brut, des requêtes mal écrites peuvent tout ralentir. Voici quelques bonnes pratiques :
- Sélectionnez uniquement les colonnes dont vous avez besoin (`SELECT column1, column2 FROM Table` plutôt que `SELECT *`).
- Utilisez des index sur les colonnes fréquemment recherchées.
- Gardez les joins simples et dénormalisez si nécessaire.
- Utilisez des procédures stockées pour les requêtes répétitives.
- Vérifiez les performances avec des plans d'exécution (`EXPLAIN` sous MySQL/PostgreSQL, `SHOW EXECUTION PLAN` sous SQL Server).

### Exemple :
```csharp
var sql = "SELECT Id, Name FROM Customers WHERE IsActive = @IsActive";
var customers = connection.Query<Customer>(sql, new { IsActive = true }).ToList();
```



## 2. Utilisez des requêtes paramétrées
Utilisez toujours des requêtes paramétrées pour prévenir les injections SQL et gagner en efficacité :

```csharp
var sql = "SELECT * FROM Orders WHERE CustomerId = @CustomerId";
var orders = connection.Query<Order>(sql, new { CustomerId = 1 }).ToList();
```

Dapper gère automatiquement les paramètres, ce qui rend vos requêtes plus sûres et plus rapides.



## 3. Réduisez les appels à la base de données avec `QueryMultiple`
Si vous devez exécuter plusieurs requêtes à la fois, `QueryMultiple` permet de réduire les allers-retours vers la base de données :

```csharp
var sql = "SELECT * FROM Customers; SELECT * FROM Orders";
using (var multi = connection.QueryMultiple(sql))
{
    var customers = multi.Read<Customer>().ToList();
    var orders = multi.Read<Order>().ToList();
}
```

Cette approche améliore l'efficacité en récupérant plusieurs result sets en une seule requête.


## 4. Réutilisez les connexions de manière efficace
Dapper repose sur ADO.NET en interne, qui bénéficie du connection pooling. Pour en tirer le meilleur parti :
- Réutilisez les instances d'`IDbConnection` autant que possible.
- Ouvrez et fermez les connexions efficacement pour éviter une utilisation inutile des ressources.

Exemple :
```csharp
using (var connection = new SqlConnection(connectionString))
{
    var customers = connection.Query<Customer>("SELECT * FROM Customers").ToList();
}
```

L'utilisation de `using` garantit que les connexions sont correctement libérées lorsqu'elles ne sont plus nécessaires.



## 5. Optimisez les insertions en masse
Dapper n'est pas conçu pour les insertions en masse, mais vous pouvez accélérer les choses avec `SqlBulkCopy` pour les grands volumes de données :

```csharp
using (var bulkCopy = new SqlBulkCopy(connectionString))
{
    bulkCopy.DestinationTableName = "Customers";
    bulkCopy.WriteToServer(dataTable);
}
```

Pour des insertions plus petites, envisagez d'exécuter plusieurs instructions `INSERT` dans une seule requête. Si vous utilisez SQL Server, les **Table-Valued Parameters (TVPs)** peuvent vous aider :

```csharp
var dt = new DataTable();
dt.Columns.Add("Id", typeof(int));
dt.Columns.Add("Name", typeof(string));


using (var connection = new SqlConnection(connectionString))
{
    var parameters = new { Customers = dt.AsTableValuedParameter("CustomerType") };
    connection.Execute("INSERT INTO Customers (Id, Name) SELECT Id, Name FROM @Customers", parameters);
}
```


## 6. Utilisez des requêtes asynchrones
Utiliser les méthodes asynchrones de Dapper (`QueryAsync`, `ExecuteAsync`) évite les blocages et rend votre application plus scalable :

```csharp
var sql = "SELECT * FROM Customers WHERE IsActive = @IsActive";
var customers = await connection.QueryAsync<Customer>(sql, new { IsActive = true });
```

Les méthodes asynchrones sont particulièrement utiles dans les applications web qui traitent de nombreuses requêtes à la base de données simultanément.



## 7. Simplifiez les opérations CRUD avec Dapper.Contrib
Dapper.Contrib ajoute des méthodes utilitaires pour les opérations CRUD courantes. Pratique, mais cela peut ajouter une certaine surcharge par rapport au SQL brut :

```csharp
using Dapper.Contrib.Extensions;
var customer = new Customer { Name = "John Doe" };
connection.Insert(customer);
```

Si la performance est critique, écrire des requêtes SQL directes est généralement plus rapide.



## 8. Dapper vs. Entity Framework
Dapper et Entity Framework répondent à des besoins différents :

| Caractéristique  | Dapper  | Entity Framework |
|----------------|---------|----------------|
| Performance    | ⚡ Rapide  | 🐢 Plus lent en raison de l'abstraction |
| Facilité d'utilisation | Moyenne  | Élevée (migrations automatiques, LINQ) |
| Flexibilité    | Élevée (contrôle SQL total) | Moyenne (ORM avec un support SQL partiel) |
| Idéal pour     | Applications à haute performance, microservices | Modèles de données complexes, développement rapide |

Si la performance brute est votre priorité absolue, optez pour Dapper. Si vous avez besoin de fonctionnalités avancées de modélisation des données, Entity Framework peut être un meilleur choix.



## Conclusion
Dapper navigue avec aisance entre vitesse et simplicité. Écrire des requêtes précises, exploiter le connection pooling, utiliser des opérations asynchrones et peaufiner les traitements en masse sont les clés pour atteindre des performances optimales dans vos applications .NET. Adopter ces bonnes pratiques vous permet de construire un système dynamique, flexible et rapide, sans sacrifier la simplicité ni la maintenabilité.
