---

title: "DDD en .NET : modéliser des domaines riches et porteurs de sens"
summary: "Apprenez à appliquer le Domain-Driven Design en .NET pour créer des modèles de domaine expressifs, maintenables et centrés sur le métier. Avec des exemples concrets autour des Value Objects, Aggregates, Repositories et tests."
date: "2025-06-28"
tags: [".NET", "ddd", "architecture", "Software Design", "Clean Code", "Domain-Driven Design"]
---

![DDD in .NET – by Adrián Bailador Panero](DDD.png)

Le Domain-Driven Design (DDD) est une stratégie de conception logicielle centrée sur le cœur même d'une application : son **modèle de domaine**. En séparant explicitement « ce que fait le système » de « comment il le fait », le DDD permet de construire des solutions maintenables, capables d'évoluer en restant alignées sur le métier.

Cet article explique comment appliquer le DDD en .NET à travers des exemples concrets et des conseils clairs pour modéliser des domaines riches et cohérents.

---

## ⚖️ Principes DDD appliqués en .NET

1. **Modéliser avec du sens** : les classes de domaine doivent représenter des concepts métier, pas de simples structures techniques.
2. **Langage ubiquitaire** : les noms doivent refléter le vocabulaire des experts du domaine.
3. **Isolation du domaine** : la logique métier doit vivre dans sa propre couche, sans dépendance aux frameworks ni à la base de données.

---

## 🤝 Value Objects : des données définies par leur valeur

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

Ce Value Object encapsule à la fois la validation et le sens. Il n'a pas besoin d'identifiant, puisque deux instances portant la même valeur sont considérées comme égales.

---

## 🏛️ Aggregates : regrouper cohérence et règles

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

L'aggregate `Order` contrôle sa propre cohérence interne et n'expose que des opérations valides. Le constructeur protégé simplifie la persistance avec EF.

---

## 🚫 Anti-patterns courants en DDD

### ❌ Utiliser EF directement comme modèle de domaine

Évitez de placer de la logique métier dans le `DbContext` ou dans les entités EF. Créez plutôt un modèle de domaine distinct.

### ❌ Logique dans les contrôleurs ou les services d'infrastructure

Les contrôleurs doivent orchestrer, pas décider. Toute décision métier doit vivre dans le domaine ou dans les cas d'usage.

### ❌ Injection de dépendances dans les entités de domaine

Les entités ne doivent dépendre d'aucun service externe tel que `DbContext`, `HttpClient`, etc.

---

## ✅ Tests du domaine : le comportement avant les données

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

Ces tests sont rapides, déterministes et ne nécessitent aucune base de données. Ils valident le comportement du modèle.

---

## ⚖️ Cas d'usage : création d'une commande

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

Le cas d'usage orchestre les entités, mais ne contient aucune règle métier : celles-ci résident dans l'aggregate.

---

## 📄 Repository de domaine

```csharp
public interface IOrderRepository
{
    Task Save(Order order);
    Task<Order?> GetById(Guid id);
}
```

Ce contrat appartient au cœur du système ; son implémentation vit dans la couche d'infrastructure.

---

## 📚 Références recommandées

* *Domain-Driven Design*, Eric Evans
* *Implementing Domain-Driven Design*, Vaughn Vernon
* [Microsoft Docs on DDD](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/ddd-oriented-microservice)

---

## 📋 Conclusion

Appliquer le DDD en .NET permet de construire des applications centrées sur le métier, capables d'évoluer de façon cohérente et résilientes au changement.

Cela exige certes plus de discipline et d'investissement initial, mais les bénéfices en maintenabilité, en clarté et en expressivité compensent largement ce coût.

Pour aller plus loin, vous pouvez :

* Étendre ce modèle avec des Specifications, des Domain Events ou des Bounded Contexts
* Automatiser les tests du domaine
* Le combiner avec une approche Core-Driven pour isoler encore davantage le cœur du système

Votre domaine n'est pas un détail technique : c'est la raison d'être de votre logiciel.
