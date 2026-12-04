---
title: "Core-Driven Architecture: Geschäftslogik strukturieren für wartbare und skalierbare .NET-Anwendungen"
summary: "Entdecke Core-Driven Architecture, um deine Geschäftsdomäne isoliert und sauber zu halten. Lerne, wie du wartbare, skalierbare und testbare .NET-Anwendungen baust, indem du dich auf die Geschäftslogik im Kern und eine klare Trennung der Zuständigkeiten konzentrierst."
date: "2025-06-08"
tags: [".NET", "architecture", "Clean Code", "Design Patterns", "Domain-Driven Design", "C#"]
---

---



![Core-Driven in .NET – by Adrián Bailador Panero](CoreDriven.png)

---


# Core-Driven Architecture: Beherrsche deine Domäne

> Ein praktischer und tiefgehender Leitfaden zur Strukturierung von Anwendungen, die auf Geschäftslogik ausgerichtet sind.

---

## 🧠 Was ist Core-Driven Architecture?

**Core-Driven Architecture** basiert auf einer grundlegenden Idee: **das Herz des Systems muss die Geschäftsdomäne sein**, vollständig isoliert von Technologien, Frameworks oder Infrastruktur. Diese Struktur fördert Software, die **wartbarer, skalierbarer und testbarer** ist.

Inspiriert von Ansätzen wie **Clean Architecture**, **Onion** und **Hexagonal** sucht diese Architektur eine Balance zwischen solidem Fundament und praktischer Anwendbarkeit. Ihr Ziel ist es, die Kernlogik sauber und geschützt vor externen Änderungen zu halten.

---

## 🧩 Trennung der Zuständigkeiten

Die Architektur ist in klar definierte Schichten unterteilt. Im Folgenden wird jede Schicht mit Beispielen und Hinweisen zu ihrer Rolle erläutert.

---

### 1️⃣ Einstiegspunkt der Anwendung

> Orchestriert und komponiert, enthält keine Geschäftslogik.

```csharp
// Program.cs - Entry point
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddScoped<ICreateOrderUseCase, CreateOrderUseCase>();
builder.Services.AddScoped<IOrderRepository, SqlOrderRepository>();

var app = builder.Build();

app.MapPost("/orders", async (CreateOrderDto dto, ICreateOrderUseCase useCase) =>
{
    await useCase.Execute(dto);
    return Results.Ok();
});

app.Run();
```

---

### 2️⃣ Use-Case-Schicht

> Enthält die Anwendungslogik, die die Domänen-Entitäten orchestriert.

```csharp
// Application Layer - Core

public interface ICreateOrderUseCase
{
    Task Execute(CreateOrderDto dto);
}

public class CreateOrderUseCase : ICreateOrderUseCase
{
    private readonly IOrderRepository _repo;

    public CreateOrderUseCase(IOrderRepository repo) => _repo = repo;

    public async Task Execute(CreateOrderDto dto)
    {
        var order = Order.Create(dto.ClientId, dto.Products);
        await _repo.Save(order);
    }
}
```

---

### 3️⃣ Externe Elemente (Infrastruktur)

> Adapter wie Datenbanken, externe APIs, Frameworks.

```csharp
// Infrastructure Layer - Persistence adapter

public class SqlOrderRepository : IOrderRepository
{
    private readonly AppDbContext _context;

    public SqlOrderRepository(AppDbContext context) => _context = context;

    public async Task Save(Order order)
    {
        _context.Orders.Add(order);
        await _context.SaveChangesAsync();
    }
}
```

---

## 🧷 Dependency Inversion

Die **Domäne darf nicht von technischen Implementierungen abhängen**, sondern nur von Schnittstellen. Das wird gelöst, indem die Abhängigkeiten beim Start der Anwendung injiziert werden, wie zuvor gezeigt (`Program.cs`).

---

## 🆚 Vergleich mit anderen Architekturen

| Architektur                    | Unabhängigkeit der Domäne | Use-Case-orientiert | Komplexität | Ideal für…                   |
| ------------------------------- | --------------------------- | ---------------------- | ------------- | ------------------------------ |
| **Core-Driven**                 | ✅ Hoch                      | ✅ Explizit             | ⚠️ Mittel     | Sich entwickelnde Systeme      |
| **Clean Architecture**          | ✅ Sehr hoch                 | ✅ Sehr strukturiert    | ⚠️ Hoch       | Erfahrene Teams                |
| **Hexagonal**                   | ✅ Hoch                      | ⚠️ Variabel            | ⚠️ Mittel     | Komplexe Integrationen         |
| **Traditionell geschichtet**    | ❌ Niedrig                   | ❌ Implizit             | ✅ Niedrig     | Schnelle MVPs oder Legacy-Apps |

---

## 🛠️ Wie migriert man zu Core-Driven?

> Die Migration muss nicht vollständig oder sofort erfolgen. Sie kann modulweise durchgeführt werden.

1. **Identifiziere** verstreute Geschäftslogik (in Controllern, Services).
2. **Extrahiere Entitäten und Regeln** in ein `Core`-Projekt.
3. **Erstelle Schnittstellen** im Core für externe Services.
4. **Orchestriere Use Cases** aus einer neuen Anwendungsschicht.
5. **Verlagere die Infrastruktur** in externe Projekte.
6. **Passe den Einstiegspunkt an**, um die Abhängigkeiten korrekt zu injizieren.

---

## 🧱 Konzeptionelles Diagramm

![Diagram](Diagram.png)

---

## 🧪 Effektives Testen in Core-Driven

Einer der großen Vorteile: **man kann ohne externe Abhängigkeiten testen**.

### ✅ Domain Test

```csharp
[Fact]
public void CreateOrder_Succeeds()
{
    var order = Order.Create("client123", new[] { "product1", "product2" });

    Assert.NotNull(order);
    Assert.Equal(2, order.Products.Count);
}
```

### ✅ Use-Case-Test mit Mock

```csharp
[Fact]
public async Task Execute_CallsRepository()
{
    var repo = new Mock<IOrderRepository>();
    var useCase = new CreateOrderUseCase(repo.Object);

    await useCase.Execute(new CreateOrderDto { ClientId = "123", Products = new[] { "p1" } });

    repo.Verify(r => r.Save(It.IsAny<Order>()), Times.Once);
}
```

---

## ⚠️ Wichtige Überlegungen

Obwohl mächtig, ist diese Architektur nicht für jeden Kontext geeignet:

* **Lernkurve**: kann für Junior-Teams anspruchsvoll sein.
* **Struktureller Overhead**: mehr Dateien und Schichten, die gepflegt werden müssen.
* **Initiale Entwicklungszeit**: nicht ideal für MVPs oder schnelle Prototypen.
* **Architektonische Disziplin**: Wenn die Schichtentrennung aufgegeben wird, geht der Nutzen verloren.

---

## ❓ FAQs und häufige Fehler

### ❓ Kann ich Entity Framework innerhalb des Core verwenden?

Nein. Du musst Schnittstellen wie `IOrderRepository` verwenden und EF dem Infrastruktur-Adapter überlassen.

---

### ❓ Wann lohnt sich Core-Driven?

Wenn dein System komplexe Logik hat, schnell wächst oder hohe Wartbarkeit erfordert. Für einfache, kurzlebige CRUD-Anwendungen kann es überdimensioniert sein.

---

### ⚠️ Häufiger Fehler: Core an die Infrastruktur koppeln

Verwende innerhalb des Core kein `DbContext`, `HttpClient` oder EF-Klassen. Das bricht die Unabhängigkeit.

---

### ⚠️ Häufiger Fehler: Geschäftslogik in Controllern platzieren

Controller sollen orchestrieren, nicht entscheiden. Delegiere die Logik an die Use Cases.

---

## 🏁 Fazit

Core-Driven Architecture zwingt dich dazu, **zuerst ans Geschäft, dann an die Technologie** zu denken. Das ermöglicht Anwendungen, die:

* besser skalieren
* sich leichter an Veränderungen anpassen
* einfacher zu testen sind
* über die Zeit sauber bleiben

Es ist nicht die schnellste Architektur in der Umsetzung, aber eine der **widerstandsfähigsten gegenüber Veränderungen**. Wenn dein System über viele Jahre bestehen muss, ist es eine lohnende technische Investition.

---
