---
title: "Database Indexing en .NET avec EF Core – Boostez les Performances de vos Requêtes"
summary: "Apprenez à améliorer les performances des requêtes dans vos applications .NET grâce au database indexing avec Entity Framework Core. Avec des exemples utilisant la Fluent API, les Data Annotations, les migrations et un benchmark."
date: "2025-08-18"
tags: [".NET", "EF Core", "database", "Indexing", "performance", "C#", "SQLite"]
---

![Implémenter le Database Indexing avec EF Core – par Adrián Bailador Panero](DatabaseIndexing.png)

---

Imaginez : votre API prend **500 ms** pour récupérer un seul enregistrement utilisateur.
Avec un simple index, cette même requête peut descendre à **5 ms**.

C'est tout le pouvoir du **database indexing** : l'un des moyens les plus simples et pourtant les plus efficaces pour accélérer vos requêtes.

Dans ce guide, nous verrons **comment créer et gérer des index dans Entity Framework Core**, quand les utiliser, quand ne pas les utiliser, la différence entre index clustered et non-clustered, et nous exécuterons quelques benchmarks pour observer leur impact en pratique.

---

## 🔍 Qu'est-ce qu'un Index de Base de Données ?

Un index de base de données est comme une « table de recherche rapide » pour vos données.
Plutôt que de parcourir chaque ligne, la base de données peut accéder directement aux enregistrements correspondants.

**Avantages :**

* Recherches plus rapides (`WHERE`, `JOIN`, `ORDER BY`)
* Requêtes plus efficaces sous forte charge

**Contreparties :**

* Insertions/mises à jour plus lentes en raison de la maintenance de l'index
* Utilisation supplémentaire de stockage

---

## 📑 Index Clustered vs Non-Clustered

Dans SQL Server (et de nombreuses bases de données relationnelles), vous trouverez deux types principaux d'index :

* **Index clustered** – définit **l'ordre physique des données** dans la table. Chaque table ne peut avoir qu'un seul index clustered (souvent sur la clé primaire).
* **Index non-clustered** – une structure séparée qui pointe vers les données. Vous pouvez avoir plusieurs index non-clustered par table.

👉 Dans la plupart des cas, EF Core crée automatiquement un index clustered sur la clé primaire.
Les index que vous définissez avec la Fluent API ou les Data Annotations sont généralement **non-clustered**.

---

## 🖼 Comment Fonctionne un Index – Vue d'Ensemble

```
Table : Users
+----+----------+----------+
| Id | Email    | Name     |
+----+----------+----------+
| 1  | a@ex.com | Alice    |
| 2  | b@ex.com | Bob      |
| 3  | c@ex.com | Charlie  |
+----+----------+----------+

Index sur Email :
a@ex.com --> Row 1
b@ex.com --> Row 2
c@ex.com --> Row 3
```

Plutôt que de parcourir toute la table `Users`, la base de données accède directement à la ligne grâce au pointeur de l'index.

---

## 📦 Mise en Place d'EF Core

```bash
dotnet add package Microsoft.EntityFrameworkCore
dotnet add package Microsoft.EntityFrameworkCore.Design
```

---

## 🛠 Créer des Index avec EF Core

### Fluent API

```csharp
using Microsoft.EntityFrameworkCore;

class AppDbContext : DbContext
{
    public DbSet<User> Users { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>()
            .HasIndex(u => u.Email)
            .IsUnique();

        modelBuilder.Entity<User>()
            .HasIndex(u => new { u.LastName, u.FirstName });
    }
}

class User
{
    public int Id { get; set; }
    public string Email { get; set; }
    public string FirstName { get; set; }
    public string LastName { get; set; }
}
```

---

### Data Annotations

```csharp
using Microsoft.EntityFrameworkCore;

[Index(nameof(Email), IsUnique = true)]
[Index(nameof(LastName), nameof(FirstName))]
class User
{
    public int Id { get; set; }
    public string Email { get; set; }
    public string FirstName { get; set; }
    public string LastName { get; set; }
}
```

---

## 🚀 Appliquer l'Index

```bash
dotnet ef migrations add AddIndexes
dotnet ef database update
```

---

## ⚡ Benchmark 1 – Requête de Recherche

Mesurons les performances d'une requête avec et sans index sur `Email`.

```csharp
var emailToFind = "user50000@example.com";

var sw = Stopwatch.StartNew();
var user = await context.Users
    .AsNoTracking()
    .FirstOrDefaultAsync(u => u.Email == emailToFind);
sw.Stop();

Console.WriteLine($"Query time: {sw.ElapsedMilliseconds} ms");
```

**Exemples de résultats :**

| Scénario      | Temps (ms) |
| ------------- | --------- |
| Sans index | 180–220   |
| Avec index    | 2–5       |

---

## ⚡ Benchmark 2 – Requête avec ORDER BY

Les index peuvent aussi considérablement accélérer les opérations de tri :

```csharp
var sw = Stopwatch.StartNew();
var users = await context.Users
    .AsNoTracking()
    .OrderBy(u => u.Email)
    .Take(10)
    .ToListAsync();
sw.Stop();

Console.WriteLine($"OrderBy query time: {sw.ElapsedMilliseconds} ms");
```

**Exemples de résultats :**

| Scénario      | Temps (ms) |
| ------------- | --------- |
| Sans index | 400–500   |
| Avec index    | 10–20     |

---

## 📌 Remarque Particulière sur SQLite

Ce guide utilise **SQLite** par souci de simplicité, et il prend bien en charge les index.
Cependant, gardez à l'esprit :

* Pas d'**index filtrés**
* Pas de **colonnes incluses**
* Stratégies d'indexation avancées limitées par rapport à SQL Server ou PostgreSQL

👉 Les fonctionnalités de base (index uniques, multi-colonnes, classiques) fonctionnent parfaitement.

---

## 🚫 Quand NE PAS Indexer

Si les index améliorent les lectures, ce n'est pas toujours une bonne idée de les utiliser.

Évitez d'indexer :

* Les colonnes à **faible sélectivité** (par exemple, un booléen `IsActive`).
* Les colonnes **fréquemment mises à jour** (la maintenance de l'index peut ralentir les écritures).
* Les tables avec un **nombre de lignes très faible** (le surcoût de l'index peut dépasser les bénéfices).

---

## ✅ Conclusion

Les index sont un outil indispensable pour améliorer les performances des requêtes, mais ils demandent une utilisation réfléchie.
Avec EF Core, vous pouvez facilement les définir dans le code et les maintenir synchronisés via les migrations.

**Points clés à retenir :**

* Utilisez des index sur les colonnes fréquemment interrogées.
* Comprenez la différence entre index clustered et non-clustered.
* Évitez le sur-indexage.
* Mesurez toujours l'impact sur les performances.

---

📖 **Pour aller plus loin :**

* [EF Core – Indexes](https://learn.microsoft.com/ef/core/modeling/indexes)
* [SQL Server Index Design Guide](https://learn.microsoft.com/sql/relational-databases/sql-server-index-design-guide)

---
