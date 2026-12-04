---
title: "Détecter les Migrations Manquantes dans EF Core : Un Guide pour les Développeurs .NET"
summary: "Évitez le drift de base de données et les mauvaises surprises en déploiement en apprenant à détecter et prévenir les migrations manquantes dans Entity Framework Core. Comprend des vérifications automatisées, des garde-fous à l'exécution et des scripts adaptés à la CI."
date: "2025-07-12"
tags: [".NET", "Entity Framework Core", "Migrations", "database", "architecture", "Clean Code", "devops"]
---

![Détecter les migrations manquantes en .NET – par Adrián Bailador Panero](DetectingMissingMigrations.png)

Entity Framework Core a considérablement simplifié la manière de faire évoluer les bases de données grâce à l'approche **Code-First**. Mais dans des projets réels — en particulier avec des cycles de développement rapides ou plusieurs membres dans l'équipe — il est fréquent d'oublier de générer une migration après avoir modifié le modèle.

Cet oubli silencieux peut provoquer des problèmes déroutants à l'exécution ou lors du déploiement. Dans cet article, nous allons voir comment **détecter les migrations manquantes dans EF Core**, garantir la cohérence entre votre modèle et votre base de données, et prévenir ces problèmes avant qu'ils ne s'aggravent.

---

## Qu'est-ce qu'une "Migration Manquante" ?

Une **migration manquante** se produit lorsque vous avez modifié votre modèle d'entités C# sans avoir ajouté la migration correspondante via la CLI EF ou la Package Manager Console.

Cela conduit à des situations comme :

* Votre base de données ne reflète pas les changements récents du modèle.
* `Update-Database` n'applique aucune mise à jour malgré des changements de code.
* Une migration nouvellement ajoutée contient un gros lot de changements inattendus.
* Des plantages en production dus à des incohérences de schéma.

---

## Comment Détecter les Migrations Manquantes dans EF Core

Il existe plusieurs techniques pour détecter si vous avez oublié d'ajouter une migration. Voyons chacune d'elles avec des exemples concrets en .NET et en CLI.

---

### 1. Essayez d'Ajouter une Migration en Toute Sécurité (La Vérification la Plus Rapide)

```bash
dotnet ef migrations add DetectChanges --no-build
```

* Si EF Core crée une **migration vide**, votre modèle correspond au snapshot actuel.
* Si elle contient des opérations, vous avez probablement oublié de générer une migration précédemment.

Nettoyez ensuite :

```bash
dotnet ef migrations remove
```

---

### 2. Comparez le Modèle Actuel avec le Snapshot dans le Code

```csharp
using var context = new AppDbContext();
var services = context.GetInfrastructure();

var modelDiffer = services.GetRequiredService<IMigrationsModelDiffer>();
var migrationsAssembly = services.GetRequiredService<IMigrationsAssembly>();

var currentModel = services.GetRequiredService<IModel>();
var snapshotModel = migrationsAssembly.ModelSnapshot?.Model;

var diffs = modelDiffer.GetDifferences(
    snapshotModel?.GetRelationalModel(),
    currentModel.GetRelationalModel());

if (diffs.Any())
{
    Console.WriteLine("⚠️ Model changes not captured in a migration.");
}
else
{
    Console.WriteLine("✅ Your model matches the last migration snapshot.");
}
```

> ⚠️ Ce sont des services internes à EF Core. À utiliser avec précaution lors d'une montée de version d'EF. ⚠️

---

### 3. Vérifiez les Migrations en Attente à l'Exécution

```csharp
var pending = context.Database.GetPendingMigrations();
if (pending.Any())
{
    Console.WriteLine("⚠️ Pending migrations: " + string.Join(", ", pending));
}
```

> Remarque : cela détecte uniquement les migrations **pas encore appliquées**, pas les migrations **manquantes**.

---

### 4. Automatisez la Détection dans les Pipelines CI/CD

Ajoutez une migration temporaire et vérifiez si elle génère des opérations.

```powershell
$migrationName = "__AutoCheck"
dotnet ef migrations add $migrationName --no-build

$hasChanges = Select-String -Path ".\Migrations\$migrationName.cs" -Pattern "migrationBuilder\."

if ($hasChanges) {
    Write-Host "Uncommitted model changes detected."
    dotnet ef migrations remove
    exit 1
} else {
    dotnet ef migrations remove
    Write-Host "No missing migrations."
}
```

---

### 5. Inspectez Manuellement le Fichier de Snapshot

Ouvrez `Migrations/YourDbContextModelSnapshot.cs` et vérifiez qu'il reflète bien votre modèle le plus récent.

---

### 6. Empêchez le Démarrage en Cas de Migrations Manquantes

```csharp
public static class MigrationValidator
{
    public static void EnsureUpToDate(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var pending = context.Database.GetPendingMigrations();
        if (pending.Any())
        {
            throw new InvalidOperationException("⚠️ Pending migrations: " + string.Join(", ", pending));
        }
    }
}
```

Utilisez-le dans `Program.cs` :

```csharp
MigrationValidator.EnsureUpToDate(app.Services);
```

---

## Prendre en Charge Plusieurs DbContext

Si vous utilisez plusieurs `DbContext`, adaptez votre CLI et vos scripts ainsi :

```bash
dotnet ef migrations add AutoCheck --context OrdersDbContext --no-build
```

Boucle PowerShell automatisée :

```powershell
$contexts = @("AppDbContext", "OrdersDbContext")
foreach ($ctx in $contexts) {
    dotnet ef migrations add __Check__$ctx --context $ctx --no-build
    # inspecter le fichier de migration...
    dotnet ef migrations remove --context $ctx --no-build
}
```

Validation à l'exécution :

```csharp
public static void EnsureAllDbContextsAreUpToDate(IServiceProvider services)
{
    Validate<AppDbContext>(services);
    Validate<OrdersDbContext>(services);
}
```

---

## Comparatif Rapide

| Méthode                            | Détecte les Migrations Manquantes | Détecte les Migrations Non Appliquées | Idéal Pour              |
| ------------------------------------ | ----------------------------------- | ---------------------------------------- | -------------------------- |
| `dotnet ef migrations add`        | ✅                                   | ❌                                        | Développement local        |
| `Database.GetPendingMigrations()` | ❌                                   | ✅                                        | Validation à l'exécution   |
| Diff programmatique du snapshot    | ✅                                   | ❌                                        | Tests, automatisation      |
| Script CI avec migration factice  | ✅                                   | ❌                                        | Pipelines                  |
| Inspection manuelle du snapshot    | ✅                                   | ❌                                        | Revues de code              |

---

## Pour Conclure

Une migration manquante peut facilement passer inaperçue — jusqu'à ce que votre application plante, que votre CI échoue, ou que votre base de données de production se désynchronise.

En utilisant les stratégies ci-dessus et en les intégrant à votre workflow quotidien et à vos pipelines, vous pouvez garder votre modèle, vos migrations et le schéma de votre base de données en parfaite harmonie.

---
