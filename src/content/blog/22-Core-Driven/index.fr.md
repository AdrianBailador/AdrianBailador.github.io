---
title: "Core-Driven Architecture : structurer la logique métier pour des applications .NET maintenables et scalables"
summary: "Découvrez la Core-Driven Architecture pour garder votre domaine métier isolé et propre. Apprenez à construire des applications .NET maintenables, scalables et testables en vous concentrant sur la logique métier du cœur et une séparation claire des responsabilités."
date: "2025-06-08"
tags: [".NET", "architecture", "Clean Code", "Design Patterns", "Domain-Driven Design", "C#"]
---

---



![Core-Driven in .NET – by Adrián Bailador Panero](CoreDriven.png)

---


# Core-Driven Architecture : maîtrisez votre domaine

> Un guide pratique et approfondi pour structurer des applications centrées sur la logique métier.

---

## 🧠 Qu'est-ce que la Core-Driven Architecture ?

La **Core-Driven Architecture** repose sur une idée fondamentale : **le cœur du système doit être le domaine métier**, totalement isolé des technologies, des frameworks ou de l'infrastructure. Cette structure favorise un logiciel plus **maintenable, scalable et testable**.

Inspirée d'approches comme **Clean Architecture**, **Onion** et **Hexagonal**, cette architecture recherche un équilibre entre des principes solides et une applicabilité concrète. Son objectif est de garder la logique du cœur propre et protégée des changements externes.

---

## 🧩 Séparation des responsabilités

L'architecture est divisée en couches bien définies. Chaque couche est présentée ci-dessous avec des exemples et des notes sur son rôle.

---

### 1️⃣ Point d'entrée de l'application

> Orchestre et compose, ne contient aucune logique métier.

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

### 2️⃣ Couche des cas d'usage

> Contient la logique applicative qui orchestre les entités de domaine.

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

### 3️⃣ Éléments externes (infrastructure)

> Des adaptateurs tels que les bases de données, les API externes, les frameworks.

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

## 🧷 Inversion des dépendances

Le **domaine ne doit pas dépendre d'implémentations techniques**, uniquement d'interfaces. Cela se résout en injectant les dépendances au démarrage de l'application, comme illustré précédemment (`Program.cs`).

---

## 🆚 Comparaison avec d'autres architectures

| Architecture              | Indépendance du domaine | Orientée cas d'usage | Complexité | Idéal pour…                 |
| -------------------------- | ------------------------- | ----------------------- | ----------- | ----------------------------- |
| **Core-Driven**            | ✅ Élevée                  | ✅ Explicite             | ⚠️ Moyenne  | Systèmes évolutifs            |
| **Clean Architecture**     | ✅ Très élevée             | ✅ Très structurée       | ⚠️ Élevée   | Équipes expérimentées         |
| **Hexagonal**              | ✅ Élevée                  | ⚠️ Variable             | ⚠️ Moyenne  | Intégrations complexes        |
| **Architecture en couches traditionnelle** | ❌ Faible | ❌ Implicite | ✅ Faible | MVP rapides ou applications legacy |

---

## 🛠️ Comment migrer vers Core-Driven ?

> La migration n'a pas besoin d'être totale ni immédiate. Elle peut se faire module par module.

1. **Identifiez** la logique métier dispersée (dans les contrôleurs, les services).
2. **Extrayez les entités et les règles** vers un projet `Core`.
3. **Créez des interfaces** dans le Core pour les services externes.
4. **Orchestrez les cas d'usage** depuis une nouvelle couche applicative.
5. **Déplacez l'infrastructure** vers des projets externes.
6. **Ajustez le point d'entrée** pour injecter correctement les dépendances.

---

## 🧱 Diagramme conceptuel

![Diagram](Diagram.png)

---

## 🧪 Tester efficacement en Core-Driven

Un des grands avantages : **vous pouvez tester sans dépendances externes**.

### ✅ Test de domaine

```csharp
[Fact]
public void CreateOrder_Succeeds()
{
    var order = Order.Create("client123", new[] { "product1", "product2" });

    Assert.NotNull(order);
    Assert.Equal(2, order.Products.Count);
}
```

### ✅ Test du cas d'usage avec mock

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

## ⚠️ Points importants à considérer

Bien que puissante, cette architecture ne convient pas à tous les contextes :

* **Courbe d'apprentissage** : elle peut être difficile pour des équipes juniors.
* **Surcharge structurelle** : davantage de fichiers et de couches à maintenir.
* **Temps de développement initial** : pas idéale pour des MVP ou des prototypes rapides.
* **Discipline architecturale** : si la séparation des couches est rompue, la valeur de l'approche disparaît.

---

## ❓ FAQ et erreurs courantes

### ❓ Puis-je utiliser Entity Framework à l'intérieur du Core ?

Non. Vous devez utiliser des interfaces comme `IOrderRepository`, en laissant EF à l'adaptateur d'infrastructure.

---

### ❓ Quand vaut-il la peine d'utiliser Core-Driven ?

Lorsque votre système comporte une logique complexe, croît rapidement, ou exige une forte maintenabilité. Pour des applications CRUD simples et de courte durée de vie, cela peut être superflu.

---

### ⚠️ Erreur courante : coupler le Core à l'infrastructure

N'utilisez pas `DbContext`, `HttpClient` ni de classes EF à l'intérieur du Core. Cela rompt l'indépendance.

---

### ⚠️ Erreur courante : placer la logique métier dans les contrôleurs

Les contrôleurs doivent orchestrer, pas décider. Déléguez la logique aux cas d'usage.

---

## 🏁 Conclusion

La Core-Driven Architecture vous oblige à penser **métier d'abord, technologie ensuite**. Cela permet de construire des applications qui :

* Scalent mieux
* S'adaptent plus facilement au changement
* Sont plus faciles à tester
* Restent propres avec le temps

Ce n'est pas l'architecture la plus rapide à mettre en œuvre, mais c'est l'une des plus **résilientes au changement**. Si votre système doit vivre pendant de nombreuses années, c'est un excellent investissement technique.

---
