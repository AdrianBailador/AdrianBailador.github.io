---
title: "Types de Unit Tests en C# – Maîtrisez le Testing comme un Pro"
summary: "Guide complet du unit testing en C#. Découvrez tous les types de tests : unit tests basiques, mocks, tests paramétrés, testing asynchrone, property-based testing et bonnes pratiques. Avec des exemples pratiques utilisant xUnit, NUnit, Moq et des techniques avancées."
date: "2025-09-21"
tags: ["C#", ".NET", "Unit Testing", "tdd", "xUnit", "NUnit", "Moq", "testing", "Software Quality", "Best Practices"]
---

![Types de Unit Tests en C# – par Adrián Bailador Panero](test.png)

---

Si vous êtes développeur C# et que vous souhaitez améliorer la qualité de votre code, les unit tests sont votre meilleur allié. Dans ce guide, je passe en revue tous les types que vous devez connaître, avec des exemples pratiques directement réutilisables.

## Qu'est-ce qu'un Unit Test ?

Les unit tests sont de petits programmes qui vérifient qu'une partie spécifique de votre code (une fonction, une méthode) fonctionne correctement. Voyez-les comme un système de contrôle qualité automatisé qui s'exécute à chaque modification.

**Pourquoi sont-ils importants ?**
- Ils détectent les bugs tôt
- Ils vous donnent confiance pour refactoriser
- Ils documentent le comportement attendu de votre code
- Ils réduisent le temps de débogage

## 1. Unit Tests Basiques

Commençons par les fondamentaux. Un unit test basique suit le pattern **AAA** (Arrange-Act-Assert) :

```csharp
using NUnit.Framework;

[TestFixture]
public class CalculatorTests
{
    [Test]
    public void Add_TwoPositiveNumbers_ReturnsCorrectSum()
    {
        // Arrange : Préparer les données
        var calculator = new Calculator();
        int a = 5, b = 3;
        
        // Act : Exécuter l'action
        int result = calculator.Add(a, b);
        
        // Assert : Vérifier le résultat
        Assert.AreEqual(8, result);
    }
}
```

**Frameworks populaires en C# :**
- **xUnit** : Le plus moderne et recommandé
- **NUnit** : Très complet et flexible
- **MSTest** : Intégré à Visual Studio

## 2. Tests avec Mocks et Stubs

Lorsque votre code dépend de services externes (bases de données, APIs, fichiers), vous devez "simuler" ces dépendances pour isoler ce que vous voulez réellement tester.

```csharp
using Moq;
using NUnit.Framework;

public class OrderServiceTests
{
    [Test]
    public void ProcessOrder_ValidOrder_CallsPaymentService()
    {
        // Arrange
        var mockPaymentService = new Mock<IPaymentService>();
        var mockEmailService = new Mock<IEmailService>();
        var orderService = new OrderService(mockPaymentService.Object, mockEmailService.Object);
        
        var order = new Order { Amount = 100, CustomerEmail = "test@email.com" };
        
        // Act
        orderService.ProcessOrder(order);
        
        // Assert
        mockPaymentService.Verify(x => x.ProcessPayment(100), Times.Once);
        mockEmailService.Verify(x => x.SendConfirmation("test@email.com"), Times.Once);
    }
}
```

**Quand utiliser les Mocks :**
- Pour les dépendances externes (APIs, bases de données)
- Pour les services coûteux à créer
- Pour contrôler le comportement dans des scénarios spécifiques

## 3. Tests Paramétrés

Pourquoi écrire 10 tests similaires quand vous pouvez n'en écrire qu'un ? Les tests paramétrés vous permettent d'exécuter la même logique avec des données différentes :

```csharp
[TestCase(0, 0, 0)]
[TestCase(1, 1, 2)]
[TestCase(-1, 1, 0)]
[TestCase(100, -50, 50)]
public void Add_DifferentInputs_ReturnsExpectedResult(int a, int b, int expected)
{
    var calculator = new Calculator();
    var result = calculator.Add(a, b);
    Assert.AreEqual(expected, result);
}

// Vous pouvez aussi utiliser TestCaseSource pour des cas plus complexes
[TestCaseSource(nameof(DivisionTestCases))]
public void Divide_VariousInputs_ReturnsCorrectResult(decimal dividend, decimal divisor, decimal expected)
{
    var calculator = new Calculator();
    var result = calculator.Divide(dividend, divisor);
    Assert.AreEqual(expected, result, 0.001m);
}

private static IEnumerable<TestCaseData> DivisionTestCases()
{
    yield return new TestCaseData(10m, 2m, 5m);
    yield return new TestCaseData(7m, 3m, 2.333m);
    yield return new TestCaseData(-6m, 2m, -3m);
}
```

## 4. Tests d'Exceptions

Votre code doit gérer les erreurs correctement. Ces tests vérifient que les exceptions sont levées quand elles le doivent :

```csharp
[Test]
public void Divide_ByZero_ThrowsArgumentException()
{
    var calculator = new Calculator();
    
    var exception = Assert.Throws<ArgumentException>(
        () => calculator.Divide(10, 0)
    );
    
    Assert.That(exception.Message, Contains.Substring("divisor cannot be zero"));
}

[Test]
public void CreateUser_NullEmail_ThrowsArgumentNullException()
{
    var userService = new UserService();
    
    Assert.Throws<ArgumentNullException>(
        () => userService.CreateUser(null, "password")
    );
}
```

## 5. Tests Asynchrones

Avec `async/await` devenu si courant, vous devez savoir comment tester du code asynchrone :

```csharp
[Test]
public async Task GetUserAsync_ValidId_ReturnsUser()
{
    // Arrange
    var mockRepository = new Mock<IUserRepository>();
    mockRepository.Setup(x => x.GetByIdAsync(1))
              .ReturnsAsync(new User { Id = 1, Name = "John" });
    
    var userService = new UserService(mockRepository.Object);
    
    // Act
    var user = await userService.GetUserAsync(1);
    
    // Assert
    Assert.IsNotNull(user);
    Assert.AreEqual(1, user.Id);
    Assert.AreEqual("John", user.Name);
}

[Test]
public async Task SaveDataAsync_DatabaseTimeout_ThrowsTimeoutException()
{
    var mockRepository = new Mock<IDataRepository>();
    mockRepository.Setup(x => x.SaveAsync(It.IsAny<Data>()))
              .ThrowsAsync(new TimeoutException());
    
    var service = new DataService(mockRepository.Object);
    
    await Assert.ThrowsAsync<TimeoutException>(
        () => service.SaveDataAsync(new Data())
    );
}
```

## 6. Tests d'État vs Comportement

**Tests d'État** : Vérifient l'état final de l'objet
```csharp
[Test]
public void AddItem_ToCart_IncreasesItemCount()
{
    var cart = new ShoppingCart();
    cart.AddItem(new Item("Laptop", 1000));
    
    Assert.AreEqual(1, cart.ItemCount);
    Assert.AreEqual(1000, cart.TotalAmount);
}
```

**Tests de Comportement** : Vérifient que les bonnes méthodes ont été appelées
```csharp
[Test]
public void ProcessOrder_ValidOrder_CallsRequiredServices()
{
    var mockInventory = new Mock<IInventoryService>();
    var mockPayment = new Mock<IPaymentService>();
    var processor = new OrderProcessor(mockInventory.Object, mockPayment.Object);
    
    processor.ProcessOrder(new Order());
    
    mockInventory.Verify(x => x.ReserveItems(It.IsAny<Order>()), Times.Once);
    mockPayment.Verify(x => x.ProcessPayment(It.IsAny<Order>()), Times.Once);
}
```

## 7. Property-Based Testing

Une technique avancée où vous générez automatiquement des cas de test :

```csharp
using FsCheck;
using FsCheck.NUnit;

[Property]
public bool Add_IsCommutative(int a, int b)
{
    var calculator = new Calculator();
    return calculator.Add(a, b) == calculator.Add(b, a);
}

[Property]
public bool Sort_ListIsOrdered(int[] input)
{
    var sorted = input.OrderBy(x => x).ToArray();
    
    for (int i = 0; i < sorted.Length - 1; i++)
    {
        if (sorted[i] > sorted[i + 1])
            return false;
    }
    return true;
}
```

## 8. Tests d'Intégration "Légers"

Même s'ils ne sont techniquement pas des unit tests, il est parfois nécessaire de tester comment plusieurs composants interagissent entre eux :

```csharp
[Test]
public void UserRegistration_EndToEndFlow_WorksCorrectly()
{
    // Utilise une base de données en mémoire
    var options = new DbContextOptionsBuilder<UserContext>()
        .UseInMemoryDatabase(databaseName: "TestDb")
        .Options;
    
    using var context = new UserContext(options);
    var repository = new UserRepository(context);
    var emailService = new Mock<IEmailService>();
    var userService = new UserService(repository, emailService.Object);
    
    // Act
    var result = userService.RegisterUser("john@email.com", "password123");
    
    // Assert
    Assert.IsTrue(result.Success);
    Assert.AreEqual(1, context.Users.Count());
    emailService.Verify(x => x.SendWelcomeEmail("john@email.com"), Times.Once);
}
```

## Bonnes Pratiques pour des Tests Réussis

### 1. Noms Descriptifs
```csharp
// ❌ Mauvais
[Test]
public void Test1() { }

// ✅ Bon
[Test]
public void CalculateDiscount_CustomerIsVIP_Returns20PercentDiscount() { }
```

### 2. Responsabilité Unique par Test
```csharp
// ❌ Mauvais - teste plusieurs choses
[Test]
public void UserService_Tests()
{
    // Teste la création, la mise à jour, la suppression...
}

// ✅ Bon - chaque test a un objectif précis
[Test]
public void CreateUser_ValidInput_ReturnsSuccessResult() { }

[Test]
public void CreateUser_DuplicateEmail_ReturnsErrorResult() { }
```

### 3. Données de Test Claires
```csharp
// ❌ Mauvais - nombres magiques
[Test]
public void CalculateTotal_ReturnsCorrectAmount()
{
    var result = calculator.Calculate(100, 0.15, 5);
    Assert.AreEqual(120, result);
}

// ✅ Bon - valeurs explicites
[Test]
public void CalculateTotal_WithTaxAndShipping_ReturnsCorrectAmount()
{
    const decimal baseAmount = 100m;
    const decimal taxRate = 0.15m;
    const decimal shipping = 5m;
    const decimal expected = 120m;
    
    var result = calculator.Calculate(baseAmount, taxRate, shipping);
    Assert.AreEqual(expected, result);
}
```

### 4. Setup et Cleanup
```csharp
[TestFixture]
public class DatabaseTests
{
    private TestDatabase _database;
    
    [SetUp]
    public void Setup()
    {
        _database = new TestDatabase();
        _database.Initialise();
    }
    
    [TearDown]
    public void Cleanup()
    {
        _database.Cleanup();
        _database.Dispose();
    }
}
```

## Outils et Extensions Utiles

### Frameworks de Testing
- **xUnit.net** : Moderne et extensible
- **NUnit** : Mature et riche en fonctionnalités
- **MSTest** : Intégration native avec Visual Studio

### Mocking
- **Moq** : Le plus populaire
- **NSubstitute** : Syntaxe plus propre
- **FakeItEasy** : Facile à utiliser

### Mesure de Couverture
- **Coverlet** : Pour .NET Core
- **dotCover** : De JetBrains
- **Visual Studio** : Outils intégrés

### Test Runners
- **Visual Studio Test Explorer**
- **ReSharper Unit Test Runner**
- **Rider** : IDE complet de JetBrains

## Conclusion

Les unit tests ne sont pas qu'une "bonne pratique" : ils sont essentiels pour développer un logiciel fiable et maintenable. Commencez par des tests basiques puis intégrez progressivement des techniques plus avancées.

**Rappelez-vous :**
- Les tests doivent être rapides et fiables
- Un nom descriptif vaut mille commentaires
- Chaque test doit avoir un seul objectif
- Les mocks sont vos amis pour isoler les dépendances
- 100 % de couverture ne garantit pas la qualité, mais des tests bien écrits si

**Votre prochaine étape ?** Prenez un projet existant et ajoutez des tests à une petite classe. Vous en verrez immédiatement les bénéfices et voudrez continuer à en écrire davantage.


---
