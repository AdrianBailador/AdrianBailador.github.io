---
title: "Fehlende Migrationen in EF Core Erkennen: Ein Leitfaden für .NET-Entwickler"
summary: "Vermeiden Sie Datenbank-Drift und böse Überraschungen beim Deployment, indem Sie lernen, fehlende Migrationen in Entity Framework Core zu erkennen und zu verhindern. Mit automatisierten Prüfungen, Runtime Guards und CI-tauglichen Skripten."
date: "2025-07-12"
tags: [".NET", "Entity Framework Core", "Migrations", "database", "architecture", "Clean Code", "devops"]
---

![Fehlende Migrationen in .NET erkennen – von Adrián Bailador Panero](DetectingMissingMigrations.png)

Entity Framework Core hat mit dem **Code-First**-Ansatz die Weiterentwicklung von Datenbanken deutlich vereinfacht. In realen Projekten — besonders bei schnellen Entwicklungszyklen oder mehreren Teammitgliedern — vergisst man jedoch häufig, nach einer Modelländerung eine Migration zu erzeugen.

Dieses stille Versäumnis kann zur Laufzeit oder beim Deployment zu verwirrenden Problemen führen. In diesem Artikel untersuchen wir, wie Sie **fehlende Migrationen in EF Core erkennen**, die Konsistenz zwischen Modell und Datenbank sicherstellen und diese Probleme verhindern, bevor sie eskalieren.

---

## Was Ist Eine "Fehlende Migration"?

Eine **fehlende Migration** liegt vor, wenn Sie Ihr C#-Entity-Modell geändert, aber keine entsprechende Migration über die EF-CLI oder die Package Manager Console hinzugefügt haben.

Das führt zu Situationen wie:

* Ihre Datenbank spiegelt die jüngsten Modelländerungen nicht wider.
* `Update-Database` wendet trotz Codeänderungen keine Updates an.
* Eine neu hinzugefügte Migration enthält plötzlich einen großen Batch unerwarteter Änderungen.
* Produktionsausfälle durch Schema-Inkonsistenzen.

---

## Wie Man Fehlende Migrationen in EF Core Erkennt

Es gibt mehrere Techniken, um zu erkennen, ob Sie das Hinzufügen einer Migration vergessen haben. Gehen wir jede davon mit konkreten Beispielen in .NET und der CLI durch.

---

### 1. Versuchen Sie, Sicher Eine Migration Hinzuzufügen (Die Schnellste Prüfung)

```bash
dotnet ef migrations add DetectChanges --no-build
```

* Erstellt EF Core eine **leere Migration**, stimmt Ihr Modell mit dem aktuellen Snapshot überein.
* Enthält sie Operationen, haben Sie wahrscheinlich zuvor das Generieren einer Migration vergessen.

Danach aufräumen:

```bash
dotnet ef migrations remove
```

---

### 2. Vergleichen Sie das Aktuelle Modell mit dem Snapshot im Code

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

> ⚠️ Dies sind interne Services von EF Core. Beim Upgrade von EF-Versionen mit Vorsicht verwenden. ⚠️

---

### 3. Ausstehende Migrationen zur Laufzeit Prüfen

```csharp
var pending = context.Database.GetPendingMigrations();
if (pending.Any())
{
    Console.WriteLine("⚠️ Pending migrations: " + string.Join(", ", pending));
}
```

> Hinweis: Dies erkennt nur Migrationen, die **noch nicht angewendet** wurden, nicht **fehlende** Migrationen.

---

### 4. Erkennung in CI/CD-Pipelines Automatisieren

Fügen Sie eine temporäre Migration hinzu und prüfen Sie, ob sie Operationen erzeugt.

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

### 5. Die Snapshot-Datei Manuell Prüfen

Öffnen Sie `Migrations/YourDbContextModelSnapshot.cs` und prüfen Sie, ob sie Ihr aktuellstes Modell widerspiegelt.

---

### 6. Start Verhindern, Wenn Migrationen Fehlen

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

Verwenden Sie es in `Program.cs`:

```csharp
MigrationValidator.EnsureUpToDate(app.Services);
```

---

## Unterstützung Mehrerer DbContexts

Wenn Sie mehr als einen `DbContext` verwenden, passen Sie Ihre CLI und Skripte so an:

```bash
dotnet ef migrations add AutoCheck --context OrdersDbContext --no-build
```

Automatisierte PowerShell-Schleife:

```powershell
$contexts = @("AppDbContext", "OrdersDbContext")
foreach ($ctx in $contexts) {
    dotnet ef migrations add __Check__$ctx --context $ctx --no-build
    # Migrationsdatei prüfen...
    dotnet ef migrations remove --context $ctx --no-build
}
```

Validierung zur Laufzeit:

```csharp
public static void EnsureAllDbContextsAreUpToDate(IServiceProvider services)
{
    Validate<AppDbContext>(services);
    Validate<OrdersDbContext>(services);
}
```

---

## Kurzvergleich

| Methode                            | Erkennt Fehlende Migrationen | Erkennt Nicht Angewendete Migrationen | Am Besten Geeignet Für |
| ------------------------------------ | ------------------------------ | ---------------------------------------- | ------------------------- |
| `dotnet ef migrations add`        | ✅                              | ❌                                        | Lokale Entwicklung          |
| `Database.GetPendingMigrations()` | ❌                              | ✅                                        | Validierung zur Laufzeit   |
| Programmatischer Snapshot-Diff     | ✅                              | ❌                                        | Tests, Automatisierung      |
| CI-Skript mit Fake-Migration       | ✅                              | ❌                                        | Pipelines                   |
| Manuelle Snapshot-Prüfung          | ✅                              | ❌                                        | Code Reviews                 |

---

## Abschließende Gedanken

Eine fehlende Migration kann leicht unentdeckt bleiben — bis Ihre App abstürzt, Ihre CI fehlschlägt oder Ihre Produktionsdatenbank aus dem Takt gerät.

Mit den oben beschriebenen Strategien und ihrer Integration in Ihren täglichen Workflow und Ihre Pipelines sorgen Sie dafür, dass Modell, Migrationen und Datenbankschema im Einklang bleiben.

---
