---
title: "Database Indexing in .NET mit EF Core – So steigerst du die Performance deiner Queries"
summary: "Lerne, wie du die Query-Performance deiner .NET-Anwendungen mit Database Indexing in Entity Framework Core verbesserst. Mit Beispielen zu Fluent API, Data Annotations, Migrationen und einem Benchmark."
date: "2025-08-18"
tags: [".NET", "EF Core", "database", "Indexing", "performance", "C#", "SQLite"]
---

![Database Indexing in EF Core implementieren – von Adrián Bailador Panero](DatabaseIndexing.png)

---

Stell dir vor: Deine API braucht **500 ms**, um einen einzelnen Benutzerdatensatz abzurufen.
Mit einem einfachen Index kann dieselbe Abfrage auf **5 ms** sinken.

Das ist die Stärke von **Database Indexing** – eine der einfachsten und zugleich wirkungsvollsten Methoden, um deine Queries zu beschleunigen.

In diesem Leitfaden zeigen wir, **wie man Indizes in Entity Framework Core erstellt und verwaltet**, wann man sie einsetzt, wann nicht, den Unterschied zwischen Clustered und Non-Clustered Indizes, und wir führen ein paar Benchmarks durch, um die Auswirkungen in der Praxis zu sehen.

---

## 🔍 Was ist ein Datenbankindex?

Ein Datenbankindex ist wie eine „Schnellsuchtabelle“ für deine Daten.
Anstatt jede Zeile zu durchsuchen, kann die Datenbank direkt zu den passenden Datensätzen springen.

**Vorteile:**

* Schnellere Lookups (`WHERE`, `JOIN`, `ORDER BY`)
* Effizientere Queries unter hoher Last

**Kompromisse:**

* Langsamere Inserts/Updates durch die Wartung des Index
* Zusätzlicher Speicherbedarf

---

## 📑 Clustered vs. Non-Clustered Indizes

In SQL Server (und vielen relationalen Datenbanken) gibt es zwei Haupttypen von Indizes:

* **Clustered Index** – legt die **physische Reihenfolge der Daten** in der Tabelle fest. Jede Tabelle kann nur einen Clustered Index haben (meist auf dem Primärschlüssel).
* **Non-Clustered Index** – eine separate Struktur, die auf die Daten zurückverweist. Pro Tabelle sind mehrere Non-Clustered Indizes möglich.

👉 In den meisten Fällen erstellt EF Core automatisch einen Clustered Index auf dem Primärschlüssel.
Die Indizes, die du mit der Fluent API oder Data Annotations definierst, sind in der Regel **non-clustered**.

---

## 🖼 Wie ein Index funktioniert – Visueller Überblick

```
Tabelle: Users
+----+----------+----------+
| Id | Email    | Name     |
+----+----------+----------+
| 1  | a@ex.com | Alice    |
| 2  | b@ex.com | Bob      |
| 3  | c@ex.com | Charlie  |
+----+----------+----------+

Index auf Email:
a@ex.com --> Row 1
b@ex.com --> Row 2
c@ex.com --> Row 3
```

Statt die gesamte `Users`-Tabelle zu durchsuchen, springt die Datenbank über den Index-Zeiger direkt zur passenden Zeile.

---

## 📦 EF Core Einrichten

```bash
dotnet add package Microsoft.EntityFrameworkCore
dotnet add package Microsoft.EntityFrameworkCore.Design
```

---

## 🛠 Indizes in EF Core Erstellen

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

## 🚀 Den Index Anwenden

```bash
dotnet ef migrations add AddIndexes
dotnet ef database update
```

---

## ⚡ Benchmark 1 – Lookup-Query

Messen wir die Query-Performance mit und ohne Index auf `Email`.

```csharp
var emailToFind = "user50000@example.com";

var sw = Stopwatch.StartNew();
var user = await context.Users
    .AsNoTracking()
    .FirstOrDefaultAsync(u => u.Email == emailToFind);
sw.Stop();

Console.WriteLine($"Query time: {sw.ElapsedMilliseconds} ms");
```

**Beispielergebnisse:**

| Szenario      | Zeit (ms) |
| ------------- | --------- |
| Ohne Index | 180–220   |
| Mit Index    | 2–5       |

---

## ⚡ Benchmark 2 – ORDER BY Query

Indizes können auch Sortieroperationen drastisch beschleunigen:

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

**Beispielergebnisse:**

| Szenario      | Zeit (ms) |
| ------------- | --------- |
| Ohne Index | 400–500   |
| Mit Index    | 10–20     |

---

## 📌 Besonderheit bei SQLite

Dieser Leitfaden verwendet aus Gründen der Einfachheit **SQLite**, das Indizes durchaus unterstützt.
Beachte dabei jedoch:

* Keine **gefilterten Indizes**
* Keine **Include-Spalten**
* Eingeschränkte fortgeschrittene Indexierungsstrategien im Vergleich zu SQL Server oder PostgreSQL

👉 Die Grundlagen (eindeutige, mehrspaltige, normale Indizes) funktionieren einwandfrei.

---

## 🚫 Wann man NICHT indexieren sollte

Obwohl Indizes Lesevorgänge verbessern, sind sie nicht immer eine gute Idee.

Vermeide Indizes bei:

* Spalten mit **geringer Selektivität** (z. B. einem booleschen `IsActive`).
* Spalten, die **häufig aktualisiert** werden (die Indexwartung kann Schreibvorgänge verlangsamen).
* Tabellen mit **sehr wenigen Zeilen** (der Overhead des Index kann den Nutzen übersteigen).

---

## ✅ Fazit

Indizes sind ein unverzichtbares Werkzeug zur Verbesserung der Query-Performance, erfordern aber einen durchdachten Einsatz.
Mit EF Core kannst du sie bequem im Code definieren und über Migrationen synchron halten.

**Die wichtigsten Punkte:**

* Nutze Indizes für häufig abgefragte Spalten.
* Verstehe den Unterschied zwischen Clustered und Non-Clustered Indizes.
* Vermeide übermäßiges Indexieren.
* Miss immer die Auswirkungen auf die Performance.

---

📖 **Weiterführende Links:**

* [EF Core – Indexes](https://learn.microsoft.com/ef/core/modeling/indexes)
* [SQL Server Index Design Guide](https://learn.microsoft.com/sql/relational-databases/sql-server-index-design-guide)

---
