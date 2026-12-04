---

title: "DDD in .NET: reiche und aussagekräftige Domänenmodelle entwerfen"
summary: "Lerne, wie du Domain-Driven Design in .NET anwendest, um ausdrucksstarke, wartbare und fachlich fundierte Domänenmodelle zu entwickeln. Mit praktischen Beispielen zu Value Objects, Aggregates, Repositories und Tests."
date: "2025-06-28"
tags: [".NET", "ddd", "architecture", "Software Design", "Clean Code", "Domain-Driven Design"]
---

![DDD in .NET – by Adrián Bailador Panero](DDD.png)

Domain-Driven Design (DDD) ist eine Design-Strategie, die sich auf den Kern einer Anwendung konzentriert: ihr **Domänenmodell**. Durch die klare Trennung von „was das System tut" und „wie es das tut" ermöglicht DDD wartbare, weiterentwickelbare Lösungen, die eng am Fachbereich ausgerichtet sind.

Dieser Artikel zeigt, wie man DDD in .NET anwendet – mit praktischen Beispielen und klaren Hinweisen zur Modellierung reicher, kohärenter Domänen.

---

## ⚖️ DDD-Prinzipien in .NET

1. **Mit Bedeutung modellieren**: Domänenklassen sollten fachliche Konzepte abbilden, nicht bloß technische Strukturen.
2. **Ubiquitäre Sprache**: Bezeichnungen müssen das Vokabular der Fachexperten widerspiegeln.
3. **Isolation der Domäne**: Geschäftslogik gehört in eine eigene Schicht, frei von Abhängigkeiten zu Frameworks oder der Datenbank.

---

## 🤝 Value Objects: Daten, die durch ihren Wert definiert sind

```csharp
public record Email
{
    public string Value { get; }

    public Email(string value)
    {
        if (!Regex.IsMatch(value, @"^[^@]+@[^@]+\\.[^@]+$"))
            throw new ArgumentException("Invalid email", nameof(value));

        Value = value;
    }

    public override string ToString() => Value;
}
```

Dieses Value Object kapselt Validierung und Bedeutung zugleich. Es benötigt keine ID, da zwei Instanzen mit demselben Wert als gleich gelten.

---

## 🏛️ Aggregates: Konsistenz und Regeln bündeln

```csharp
public class Order
{
    private readonly List<OrderItem> _items = new();

    public Guid Id { get; private set; } = Guid.NewGuid();
    public Email ClientEmail { get; private set; }
    public IReadOnlyCollection<OrderItem> Items => _items.AsReadOnly();

    private Order() { }

    public Order(Email clientEmail)
    {
        ClientEmail = clientEmail ?? throw new ArgumentNullException();
    }

    public void AddItem(string productId, int quantity)
    {
        if (quantity <= 0) throw new InvalidOperationException("Invalid quantity");
        _items.Add(new OrderItem(productId, quantity));
    }
}

public record OrderItem(string ProductId, int Quantity);
```

Das `Order`-Aggregate kontrolliert seine eigene interne Konsistenz und stellt ausschließlich gültige Operationen zur Verfügung. Der geschützte Konstruktor vereinfacht die Persistierung mit EF.

---

## 🚫 Häufige DDD-Anti-Patterns

### ❌ EF direkt als Domänenmodell verwenden

Vermeide es, Geschäftslogik im `DbContext` oder in EF-Entitäten zu platzieren. Erstelle statt dessen ein eigenständiges Domänenmodell.

### ❌ Logik in Controllern oder Infrastruktur-Services

Controller sollen orchestrieren, nicht entscheiden. Sämtliche fachlichen Entscheidungen gehören in die Domäne oder in die Use Cases.

### ❌ Dependency Injection innerhalb von Domänen-Entitäten

Entitäten dürfen nicht von externen Services wie `DbContext`, `HttpClient` usw. abhängen.

---

## ✅ Domain Testing: Verhalten statt Daten

```csharp
[Fact]
public void Order_Should_Add_Item()
{
    var order = new Order(new Email("user@example.com"));

    order.AddItem("product-1", 2);

    Assert.Single(order.Items);
    Assert.Equal(2, order.Items.First().Quantity);
}
```

Diese Tests sind schnell, deterministisch und benötigen keine Datenbank. Sie prüfen das Verhalten des Modells.

---

## ⚖️ Use Case: Eine Bestellung anlegen

```csharp
public interface ICreateOrderUseCase
{
    Task Execute(CreateOrderDto dto);
}

public class CreateOrderUseCase : ICreateOrderUseCase
{
    private readonly IOrderRepository _repository;

    public CreateOrderUseCase(IOrderRepository repository)
    {
        _repository = repository;
    }

    public async Task Execute(CreateOrderDto dto)
    {
        var order = new Order(new Email(dto.Email));

        foreach (var item in dto.Items)
            order.AddItem(item.ProductId, item.Quantity);

        await _repository.Save(order);
    }
}
```

Der Use Case orchestriert Entitäten, enthält aber keine Geschäftsregeln – die liegen im Aggregate.

---

## 📄 Domain Repository

```csharp
public interface IOrderRepository
{
    Task Save(Order order);
    Task<Order?> GetById(Guid id);
}
```

Dieser Vertrag gehört zum Kern; seine Implementierung lebt in der Infrastrukturschicht.

---

## 📚 Empfohlene Referenzen

* *Domain-Driven Design*, Eric Evans
* *Implementing Domain-Driven Design*, Vaughn Vernon
* [Microsoft Docs on DDD](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/ddd-oriented-microservice)

---

## 📋 Fazit

Die Anwendung von DDD in .NET ermöglicht es, Anwendungen zu bauen, die sich am Geschäft orientieren, kohärent weiterentwickeln lassen und widerstandsfähig gegenüber Veränderungen sind.

Zwar erfordert das mehr Disziplin und anfänglichen Lernaufwand, doch die Vorteile bei Wartbarkeit, Klarheit und Ausdrucksstärke überwiegen die Kosten deutlich.

Um noch weiterzugehen, kannst du:

* Dieses Modell um Specifications, Domain Events oder Bounded Contexts erweitern
* Domain Testing automatisieren
* Es mit einem Core-Driven-Ansatz kombinieren, um den Kern des Systems noch stärker zu isolieren

Deine Domäne ist kein technisches Detail – sie ist der Grund, warum deine Software existiert.
