---
title: "Optimizar el rendimiento de bases de datos con Dapper"
summary: "Dapper es un micro-ORM ligero para .NET que ofrece acceso a datos de alta velocidad manteniendo las cosas simples. A diferencia de ORMs completos como Entity Framework, Dapper se centra en la ejecución de SQL puro con una sobrecarga mínima. Si trabajas en una aplicación donde el rendimiento importa, Dapper puede ser una gran elección."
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


En este artículo repasaremos formas prácticas de obtener el mejor rendimiento al usar Dapper.



## 1. Escribe consultas eficientes
Como Dapper ejecuta SQL puro, las consultas mal escritas pueden ralentizar las cosas. Aquí van algunas buenas prácticas:
- Selecciona solo las columnas que necesitas (`SELECT column1, column2 FROM Table` en lugar de `SELECT *`).
- Usa índices en las columnas que se consultan con frecuencia.
- Mantén los joins simples y desnormaliza cuando sea necesario.
- Usa procedimientos almacenados para consultas repetitivas.
- Comprueba el rendimiento con planes de ejecución (`EXPLAIN` en MySQL/PostgreSQL, `SHOW EXECUTION PLAN` en SQL Server).

### Ejemplo:
```csharp
var sql = "SELECT Id, Name FROM Customers WHERE IsActive = @IsActive";
var customers = connection.Query<Customer>(sql, new { IsActive = true }).ToList();
```



## 2. Usa consultas parametrizadas
Usa siempre consultas parametrizadas para prevenir inyección SQL y mejorar la eficiencia:

```csharp
var sql = "SELECT * FROM Orders WHERE CustomerId = @CustomerId";
var orders = connection.Query<Order>(sql, new { CustomerId = 1 }).ToList();
```

Dapper gestiona los parámetros automáticamente, haciendo tus consultas más seguras y rápidas.



## 3. Reduce las llamadas a la base de datos con `QueryMultiple`
Si necesitas ejecutar varias consultas a la vez, `QueryMultiple` puede ayudarte a reducir los round trips a la base de datos:

```csharp
var sql = "SELECT * FROM Customers; SELECT * FROM Orders";
using (var multi = connection.QueryMultiple(sql))
{
    var customers = multi.Read<Customer>().ToList();
    var orders = multi.Read<Order>().ToList();
}
```

Este enfoque mejora la eficiencia al recuperar varios result sets en una sola petición.


## 4. Reutiliza las conexiones de forma eficiente
Dapper se basa en ADO.NET por debajo, que se beneficia del connection pooling. Para sacarle el máximo partido:
- Reutiliza las instancias de `IDbConnection` siempre que sea posible.
- Abre y cierra las conexiones de forma eficiente para evitar un uso innecesario de recursos.

Ejemplo:
```csharp
using (var connection = new SqlConnection(connectionString))
{
    var customers = connection.Query<Customer>("SELECT * FROM Customers").ToList();
}
```

Usar `using` garantiza que las conexiones se liberen correctamente cuando ya no se necesiten.



## 5. Optimiza las inserciones masivas
Dapper no está pensado para inserciones masivas, pero puedes acelerar las cosas usando `SqlBulkCopy` para conjuntos de datos grandes:

```csharp
using (var bulkCopy = new SqlBulkCopy(connectionString))
{
    bulkCopy.DestinationTableName = "Customers";
    bulkCopy.WriteToServer(dataTable);
}
```

Para inserciones más pequeñas, considera ejecutar varias instrucciones `INSERT` en una sola consulta. Si usas SQL Server, los **Table-Valued Parameters (TVPs)** pueden ayudarte:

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


## 6. Usa consultas asíncronas
Usar los métodos asíncronos de Dapper (`QueryAsync`, `ExecuteAsync`) evita los bloqueos, haciendo tu aplicación más escalable:

```csharp
var sql = "SELECT * FROM Customers WHERE IsActive = @IsActive";
var customers = await connection.QueryAsync<Customer>(sql, new { IsActive = true });
```

Los métodos asíncronos son especialmente útiles en aplicaciones web que gestionan muchas peticiones a la base de datos de forma simultánea.



## 7. Simplifica las operaciones CRUD con Dapper.Contrib
Dapper.Contrib añade métodos auxiliares para las operaciones CRUD más comunes. Aunque resulta cómodo, puede añadir algo de sobrecarga en comparación con SQL puro:

```csharp
using Dapper.Contrib.Extensions;
var customer = new Customer { Name = "John Doe" };
connection.Insert(customer);
```

Si el rendimiento es crítico, escribir consultas SQL directas suele ser más rápido.



## 8. Dapper vs. Entity Framework
Dapper y Entity Framework tienen propósitos distintos:

| Característica  | Dapper  | Entity Framework |
|----------------|---------|----------------|
| Rendimiento    | ⚡ Rápido  | 🐢 Más lento debido a la abstracción |
| Facilidad de uso | Media  | Alta (migraciones automáticas, LINQ) |
| Flexibilidad   | Alta (control total de SQL) | Media (ORM con cierto soporte de SQL) |
| Ideal para     | Aplicaciones de alto rendimiento, microservicios | Modelos de datos complejos, desarrollo rápido |

Si el rendimiento puro es tu prioridad número uno, elige Dapper. Si necesitas funciones avanzadas de modelado de datos, Entity Framework puede ser una mejor opción.



## Conclusión
Dapper se mueve con soltura entre la velocidad y la simplicidad. Escribir consultas precisas, aprovechar el connection pooling, usar operaciones asíncronas y afinar las inserciones masivas son las claves para alcanzar el máximo rendimiento en tus aplicaciones .NET. Adoptar estas buenas prácticas te permite construir un sistema dinámico, flexible y rápido, sin renunciar a la simplicidad ni a la mantenibilidad.
