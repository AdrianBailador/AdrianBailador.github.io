---
title: "Detectando Migraciones Faltantes en EF Core: Una Guía para Desarrolladores .NET"
summary: "Evita el drift de base de datos y las sorpresas en despliegue aprendiendo a detectar y prevenir migraciones faltantes en Entity Framework Core. Incluye comprobaciones automatizadas, guardas en tiempo de ejecución y scripts aptos para CI."
date: "2025-07-12"
tags: [".NET", "Entity Framework Core", "Migrations", "database", "architecture", "Clean Code", "devops"]
---

![Detectando Migraciones Faltantes en .NET – por Adrián Bailador Panero](DetectingMissingMigrations.png)

Entity Framework Core ha simplificado enormemente cómo evolucionamos las bases de datos con el enfoque **Code-First**. Pero en proyectos reales — especialmente con ciclos de desarrollo rápidos o varios miembros en el equipo — es habitual olvidarse de generar una migración después de modificar el modelo.

Este descuido silencioso puede provocar problemas confusos en tiempo de ejecución o durante el despliegue. En este artículo exploraremos cómo **detectar migraciones faltantes en EF Core**, garantizar la coherencia entre tu modelo y tu base de datos, y prevenir estos problemas antes de que escalen.

---

## ¿Qué Es una "Migración Faltante"?

Una **migración faltante** ocurre cuando has cambiado tu modelo de entidades en C# pero no has añadido la migración correspondiente usando la CLI de EF o la Package Manager Console.

Esto lleva a situaciones como:

* Tu base de datos no refleja los cambios recientes del modelo.
* `Update-Database` no aplica ninguna actualización a pesar de los cambios en el código.
* Una migración recién añadida incluye un gran lote de cambios inesperados.
* Caídas en producción debido a discrepancias de esquema.

---

## Cómo Detectar Migraciones Faltantes en EF Core

Existen varias técnicas para detectar si te has olvidado de añadir una migración. Vamos a repasarlas con ejemplos concretos en .NET y en la CLI.

---

### 1. Intenta Añadir una Migración de Forma Segura (La Comprobación Más Rápida)

```bash
dotnet ef migrations add DetectChanges --no-build
```

* Si EF Core crea una **migración vacía**, tu modelo coincide con el snapshot actual.
* Si incluye operaciones, probablemente olvidaste generar una migración anteriormente.

Limpia después:

```bash
dotnet ef migrations remove
```

---

### 2. Compara el Modelo Actual con el Snapshot en Código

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

> ⚠️ Estos son servicios internos de EF Core. Úsalos con precaución al actualizar de versión de EF. ⚠️

---

### 3. Comprueba Migraciones Pendientes en Tiempo de Ejecución

```csharp
var pending = context.Database.GetPendingMigrations();
if (pending.Any())
{
    Console.WriteLine("⚠️ Pending migrations: " + string.Join(", ", pending));
}
```

> Nota: Esto solo detecta migraciones **aún no aplicadas**, no migraciones **faltantes**.

---

### 4. Automatiza la Detección en Pipelines de CI/CD

Añade una migración temporal y comprueba si genera operaciones.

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

### 5. Inspecciona Manualmente el Fichero de Snapshot

Abre `Migrations/YourDbContextModelSnapshot.cs` y comprueba si refleja tu modelo más reciente.

---

### 6. Evita el Arranque Si Faltan Migraciones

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

Úsalo en `Program.cs`:

```csharp
MigrationValidator.EnsureUpToDate(app.Services);
```

---

## Soportando Múltiples DbContext

Si usas más de un `DbContext`, actualiza tu CLI y tus scripts así:

```bash
dotnet ef migrations add AutoCheck --context OrdersDbContext --no-build
```

Bucle automatizado en PowerShell:

```powershell
$contexts = @("AppDbContext", "OrdersDbContext")
foreach ($ctx in $contexts) {
    dotnet ef migrations add __Check__$ctx --context $ctx --no-build
    # inspecciona el fichero de migración...
    dotnet ef migrations remove --context $ctx --no-build
}
```

Validación en tiempo de ejecución:

```csharp
public static void EnsureAllDbContextsAreUpToDate(IServiceProvider services)
{
    Validate<AppDbContext>(services);
    Validate<OrdersDbContext>(services);
}
```

---

## Comparativa Rápida

| Método                            | Detecta Migraciones Faltantes | Detecta Migraciones No Aplicadas | Mejor Para          |
| ---------------------------------- | ------------------------------ | --------------------------------- | -------------------- |
| `dotnet ef migrations add`        | ✅                              | ❌                                 | Desarrollo local     |
| `Database.GetPendingMigrations()` | ❌                              | ✅                                 | Validación en runtime|
| Diff programático del snapshot     | ✅                              | ❌                                 | Tests, automatización|
| Script de CI con migración falsa  | ✅                              | ❌                                 | Pipelines             |
| Revisión manual del snapshot       | ✅                              | ❌                                 | Code reviews          |

---

## Reflexión Final

Una migración faltante puede pasar fácilmente desapercibida — hasta que tu aplicación falla, tu CI falla, o tu base de datos de producción queda desincronizada.

Usando las estrategias anteriores e integrándolas en tu flujo de trabajo diario y en tus pipelines, puedes asegurarte de que tu modelo, tus migraciones y el esquema de tu base de datos permanezcan en armonía.

---
