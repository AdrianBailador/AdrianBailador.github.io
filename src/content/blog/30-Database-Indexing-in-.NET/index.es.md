---
title: "Database Indexing en .NET con EF Core – Mejora el Rendimiento de tus Consultas"
summary: "Aprende a mejorar el rendimiento de las consultas en tus aplicaciones .NET usando database indexing con Entity Framework Core. Incluye ejemplos con Fluent API, Data Annotations, migraciones y un benchmark."
date: "2025-08-18"
tags: [".NET", "EF Core", "database", "Indexing", "performance", "C#", "SQLite"]
---

![Implementando Database Indexing en EF Core – por Adrián Bailador Panero](DatabaseIndexing.png)

---

Imagina esto: tu API tarda **500 ms** en recuperar un único registro de usuario.
Con un simple índice, esa misma consulta puede bajar a **5 ms**.

Ese es el poder del **database indexing**: una de las formas más sencillas y, a la vez, más efectivas de acelerar tus consultas.

En esta guía exploraremos **cómo crear y gestionar índices en Entity Framework Core**, cuándo usarlos, cuándo no, la diferencia entre índices clustered y non-clustered, y ejecutaremos un par de benchmarks para ver el impacto en acción.

---

## 🔍 ¿Qué es un Índice de Base de Datos?

Un índice de base de datos es como una “tabla de búsqueda rápida” para tus datos.
En lugar de recorrer fila por fila, la base de datos puede saltar directamente a los registros que coinciden.

**Beneficios:**

* Búsquedas más rápidas (`WHERE`, `JOIN`, `ORDER BY`)
* Consultas más eficientes bajo carga elevada

**Contrapartidas:**

* Inserciones/actualizaciones más lentas debido al mantenimiento del índice
* Uso adicional de almacenamiento

---

## 📑 Índices Clustered vs Non-Clustered

En SQL Server (y en muchas bases de datos relacionales) encontrarás dos tipos principales de índices:

* **Índice clustered** – define el **orden físico de los datos** en la tabla. Cada tabla puede tener solo un índice clustered (normalmente sobre la clave primaria).
* **Índice non-clustered** – una estructura independiente que apunta de vuelta a los datos. Puedes tener varios índices non-clustered por tabla.

👉 En la mayoría de los casos, EF Core creará automáticamente un índice clustered sobre la clave primaria.
Los índices que defines con Fluent API o Data Annotations suelen ser **non-clustered**.

---

## 🖼 Cómo Funciona un Índice – Vista General

```
Tabla: Users
+----+----------+----------+
| Id | Email    | Name     |
+----+----------+----------+
| 1  | a@ex.com | Alice    |
| 2  | b@ex.com | Bob      |
| 3  | c@ex.com | Charlie  |
+----+----------+----------+

Índice en Email:
a@ex.com --> Row 1
b@ex.com --> Row 2
c@ex.com --> Row 3
```

En lugar de recorrer toda la tabla `Users`, la base de datos salta directamente a la fila usando el puntero del índice.

---

## 📦 Configuración de EF Core

```bash
dotnet add package Microsoft.EntityFrameworkCore
dotnet add package Microsoft.EntityFrameworkCore.Design
```

---

## 🛠 Creando Índices en EF Core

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

## 🚀 Aplicando el Índice

```bash
dotnet ef migrations add AddIndexes
dotnet ef database update
```

---

## ⚡ Benchmark 1 – Consulta de Búsqueda

Vamos a medir el rendimiento de una consulta con y sin índice sobre `Email`.

```csharp
var emailToFind = "user50000@example.com";

var sw = Stopwatch.StartNew();
var user = await context.Users
    .AsNoTracking()
    .FirstOrDefaultAsync(u => u.Email == emailToFind);
sw.Stop();

Console.WriteLine($"Query time: {sw.ElapsedMilliseconds} ms");
```

**Resultados de ejemplo:**

| Escenario      | Tiempo (ms) |
| ------------- | --------- |
| Sin índice | 180–220   |
| Con índice    | 2–5       |

---

## ⚡ Benchmark 2 – Consulta con ORDER BY

Los índices también pueden acelerar drásticamente las operaciones de ordenación:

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

**Resultados de ejemplo:**

| Escenario      | Tiempo (ms) |
| ------------- | --------- |
| Sin índice | 400–500   |
| Con índice    | 10–20     |

---

## 📌 Nota Especial sobre SQLite

Esta guía usa **SQLite** por simplicidad, y sí soporta índices.
Sin embargo, ten en cuenta:

* No admite **índices filtrados**
* No admite **columnas incluidas**
* Estrategias de indexación avanzadas limitadas comparado con SQL Server o PostgreSQL

👉 Lo básico (índices únicos, multi-columna, normales) funciona perfectamente.

---

## 🚫 Cuándo NO Indexar

Aunque los índices mejoran las lecturas, no siempre son una buena idea.

Evita indexar:

* Columnas con **baja selectividad** (por ejemplo, un booleano `IsActive`).
* Columnas que se **actualizan con frecuencia** (el mantenimiento del índice puede ralentizar las escrituras).
* Tablas con un **número de filas muy pequeño** (el overhead del índice puede superar los beneficios).

---

## ✅ Conclusión

Los índices son una herramienta imprescindible para mejorar el rendimiento de las consultas, pero requieren un uso cuidadoso.
Con EF Core, puedes definirlos fácilmente en código y mantenerlos sincronizados mediante migraciones.

**Puntos clave:**

* Usa índices en columnas consultadas con frecuencia.
* Comprende la diferencia entre índices clustered y non-clustered.
* Evita el sobreindexado.
* Mide siempre el impacto en el rendimiento.

---

📖 **Para profundizar más:**

* [EF Core – Indexes](https://learn.microsoft.com/ef/core/modeling/indexes)
* [SQL Server Index Design Guide](https://learn.microsoft.com/sql/relational-databases/sql-server-index-design-guide)

---
