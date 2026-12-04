---
title: "Datenbankperformance mit Dapper optimieren"
summary: "Dapper ist ein schlankes Micro-ORM für .NET, das schnellen Datenzugriff bietet und dabei einfach bleibt. Anders als vollwertige ORMs wie Entity Framework setzt Dapper auf die Ausführung von rohem SQL mit minimalem Overhead. Wenn du an einer Anwendung arbeitest, bei der Performance zählt, kann Dapper die richtige Wahl sein."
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


In diesem Artikel gehen wir praktische Wege durch, mit denen du mit Dapper die beste Performance herausholst.



## 1. Schreibe effiziente Queries
Da Dapper rohes SQL ausführt, können schlecht geschriebene Queries alles ausbremsen. Hier ein paar Best Practices:
- Wähle nur die Spalten aus, die du tatsächlich brauchst (`SELECT column1, column2 FROM Table` statt `SELECT *`).
- Nutze Indizes auf häufig abgefragten Spalten.
- Halte Joins einfach und denormalisiere, wo es nötig ist.
- Nutze Stored Procedures für wiederkehrende Queries.
- Prüfe die Performance mit Execution Plans (`EXPLAIN` in MySQL/PostgreSQL, `SHOW EXECUTION PLAN` in SQL Server).

### Beispiel:
```csharp
var sql = "SELECT Id, Name FROM Customers WHERE IsActive = @IsActive";
var customers = connection.Query<Customer>(sql, new { IsActive = true }).ToList();
```



## 2. Verwende parametrisierte Queries
Nutze immer parametrisierte Queries, um SQL-Injection zu verhindern und die Effizienz zu steigern:

```csharp
var sql = "SELECT * FROM Orders WHERE CustomerId = @CustomerId";
var orders = connection.Query<Order>(sql, new { CustomerId = 1 }).ToList();
```

Dapper übernimmt die Parameter automatisch, was deine Queries sicherer und schneller macht.



## 3. Reduziere Datenbankaufrufe mit `QueryMultiple`
Wenn du mehrere Queries gleichzeitig ausführen musst, hilft dir `QueryMultiple`, die Round Trips zur Datenbank zu reduzieren:

```csharp
var sql = "SELECT * FROM Customers; SELECT * FROM Orders";
using (var multi = connection.QueryMultiple(sql))
{
    var customers = multi.Read<Customer>().ToList();
    var orders = multi.Read<Order>().ToList();
}
```

Dieser Ansatz steigert die Effizienz, indem mehrere Result Sets in einer einzigen Anfrage abgerufen werden.


## 4. Nutze Verbindungen effizient wieder
Dapper setzt intern auf ADO.NET, das von Connection Pooling profitiert. Um das Beste daraus zu holen:
- Wiederverwende `IDbConnection`-Instanzen, wo immer möglich.
- Öffne und schließe Verbindungen effizient, um unnötigen Ressourcenverbrauch zu vermeiden.

Beispiel:
```csharp
using (var connection = new SqlConnection(connectionString))
{
    var customers = connection.Query<Customer>("SELECT * FROM Customers").ToList();
}
```

Die Verwendung von `using` stellt sicher, dass Verbindungen korrekt freigegeben werden, wenn sie nicht mehr benötigt werden.



## 5. Optimiere Bulk-Inserts
Dapper ist nicht für Bulk-Inserts gebaut, aber du kannst die Sache mit `SqlBulkCopy` für große Datenmengen beschleunigen:

```csharp
using (var bulkCopy = new SqlBulkCopy(connectionString))
{
    bulkCopy.DestinationTableName = "Customers";
    bulkCopy.WriteToServer(dataTable);
}
```

Für kleinere Inserts kannst du mehrere `INSERT`-Anweisungen in einer einzigen Query zusammenfassen. Wenn du SQL Server verwendest, können **Table-Valued Parameters (TVPs)** helfen:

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


## 6. Verwende asynchrone Queries
Die asynchronen Methoden von Dapper (`QueryAsync`, `ExecuteAsync`) verhindern Blockierungen und machen deine Anwendung skalierbarer:

```csharp
var sql = "SELECT * FROM Customers WHERE IsActive = @IsActive";
var customers = await connection.QueryAsync<Customer>(sql, new { IsActive = true });
```

Asynchrone Methoden sind besonders nützlich in Webanwendungen, die viele Datenbankanfragen gleichzeitig verarbeiten.



## 7. Vereinfache CRUD-Operationen mit Dapper.Contrib
Dapper.Contrib bietet Hilfsmethoden für gängige CRUD-Operationen. Praktisch, allerdings mit etwas mehr Overhead im Vergleich zu rohem SQL:

```csharp
using Dapper.Contrib.Extensions;
var customer = new Customer { Name = "John Doe" };
connection.Insert(customer);
```

Wenn Performance entscheidend ist, sind direkte SQL-Queries in der Regel schneller.



## 8. Dapper vs. Entity Framework
Dapper und Entity Framework verfolgen unterschiedliche Zwecke:

| Merkmal        | Dapper  | Entity Framework |
|----------------|---------|----------------|
| Performance    | ⚡ Schnell  | 🐢 Langsamer durch Abstraktion |
| Benutzerfreundlichkeit | Mittel  | Hoch (automatische Migrationen, LINQ) |
| Flexibilität   | Hoch (volle SQL-Kontrolle) | Mittel (ORM mit etwas SQL-Unterstützung) |
| Am besten für  | Hochperformante Anwendungen, Microservices | Komplexe Datenmodelle, schnelle Entwicklung |

Wenn rohe Performance deine oberste Priorität ist, greif zu Dapper. Wenn du erweiterte Funktionen zur Datenmodellierung brauchst, ist Entity Framework vielleicht die bessere Wahl.



## Fazit
Dapper bewegt sich mit Leichtigkeit zwischen Geschwindigkeit und Einfachheit. Präzise Queries schreiben, Connection Pooling nutzen, asynchrone Operationen einsetzen und Bulk-Prozesse feinjustieren: All das führt zu Spitzenperformance in deinen .NET-Anwendungen. Wer diese Best Practices beherzigt, baut ein dynamisches, flexibles und schnelles System, ohne dabei Einfachheit und Wartbarkeit aufzugeben.
