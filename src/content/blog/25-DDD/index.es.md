---

title: "DDD en .NET: modelando dominios ricos y significativos"
summary: "Aprende a aplicar Domain-Driven Design en .NET para crear modelos de dominio expresivos, mantenibles y centrados en el negocio. Incluye ejemplos prácticos con Value Objects, Aggregates, Repositories y tests."
date: "2025-06-28"
tags: [".NET", "ddd", "architecture", "Software Design", "Clean Code", "Domain-Driven Design"]
---

![DDD in .NET – by Adrián Bailador Panero](DDD.png)

Domain-Driven Design (DDD) es una estrategia de diseño de software centrada en el núcleo de una aplicación: su **modelo de dominio**. Al separar explícitamente "qué hace el sistema" de "cómo lo hace", DDD permite construir soluciones mantenibles y evolutivas, alineadas con el negocio.

Este artículo explica cómo aplicar DDD en .NET con ejemplos prácticos y consejos claros para modelar dominios ricos y coherentes.

---

## ⚖️ Principios de DDD aplicados en .NET

1. **Modela con significado**: las clases de dominio deben representar conceptos de negocio, no simples estructuras técnicas.
2. **Lenguaje ubicuo**: los nombres deben reflejar el vocabulario de los expertos del dominio.
3. **Aislamiento del dominio**: la lógica de negocio debe vivir en su propia capa, libre de dependencias de frameworks o de la base de datos.

---

## 🤝 Value Objects: datos definidos por su valor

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

Este Value Object encapsula validación y significado. No necesita un ID, ya que dos instancias con el mismo valor se consideran iguales.

---

## 🏛️ Aggregates: agrupando consistencia y reglas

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

El aggregate `Order` controla su propia consistencia interna y expone únicamente operaciones válidas. El constructor protegido simplifica la persistencia con EF.

---

## 🚫 Anti-patrones habituales en DDD

### ❌ Usar EF directamente como modelo de dominio

Evita colocar lógica de negocio en el `DbContext` o en las entidades de EF. En su lugar, crea un modelo de dominio independiente.

### ❌ Lógica en controladores o servicios de infraestructura

Los controladores deben orquestar, no decidir. Todas las decisiones de negocio deben vivir en el dominio o en los casos de uso.

### ❌ Inyección de dependencias dentro de entidades de dominio

Las entidades no deben depender de servicios externos como `DbContext`, `HttpClient`, etc.

---

## ✅ Testing del dominio: comportamiento sobre datos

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

Estos tests son rápidos, deterministas y no requieren base de datos. Validan el comportamiento del modelo.

---

## ⚖️ Caso de uso: creación de un pedido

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

El caso de uso orquesta entidades, pero no contiene reglas de negocio: estas residen en el aggregate.

---

## 📄 Repositorio de dominio

```csharp
public interface IOrderRepository
{
    Task Save(Order order);
    Task<Order?> GetById(Guid id);
}
```

Este contrato pertenece al núcleo; su implementación vive en la capa de infraestructura.

---

## 📚 Referencias recomendadas

* *Domain-Driven Design*, Eric Evans
* *Implementing Domain-Driven Design*, Vaughn Vernon
* [Microsoft Docs on DDD](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/ddd-oriented-microservice)

---

## 📋 Conclusión

Aplicar DDD en .NET permite construir aplicaciones centradas en el negocio, capaces de evolucionar de forma coherente y resistentes al cambio.

Aunque exige más disciplina y aprendizaje inicial, los beneficios en mantenibilidad, claridad y expresividad compensan sobradamente el coste.

Para ir más allá, puedes:

* Extender este modelo con Specifications, Domain Events o Bounded Contexts
* Automatizar el testing del dominio
* Combinarlo con un enfoque Core-Driven para aislar aún más el núcleo del sistema

Tu dominio no es un detalle técnico: es la razón de existir de tu software.
