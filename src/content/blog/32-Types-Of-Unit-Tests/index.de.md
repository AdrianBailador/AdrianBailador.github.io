---
title: "Arten von Unit Tests in C# – Testing wie ein Profi meistern"
summary: "Vollständiger Leitfaden zum Unit Testing in C#. Lerne alle Testarten: grundlegende Unit Tests, Mocks, parametrisierte Tests, asynchrones Testing, Property-Based Testing und Best Practices. Mit praktischen Beispielen für xUnit, NUnit, Moq und fortgeschrittenen Techniken."
date: "2025-09-21"
tags: ["C#", ".NET", "Unit Testing", "tdd", "xUnit", "NUnit", "Moq", "testing", "Software Quality", "Best Practices"]
---

![Arten von Unit Tests in C# – von Adrián Bailador Panero](test.png)

---

Wenn du C#-Entwickler bist und die Qualität deines Codes verbessern willst, sind Unit Tests dein bester Freund. In diesem Leitfaden gehe ich alle Arten durch, die du kennen solltest, mit praktischen Beispielen, die du sofort einsetzen kannst.

## Was sind Unit Tests?

Unit Tests sind kleine Programme, die überprüfen, ob ein bestimmter Teil deines Codes (eine Funktion, eine Methode) korrekt funktioniert. Stell sie dir als automatisiertes Qualitätskontrollsystem vor, das bei jeder Änderung läuft.

**Warum sind sie wichtig?**
- Sie finden Bugs frühzeitig
- Sie geben dir Sicherheit beim Refactoring
- Sie dokumentieren, wie sich dein Code verhalten soll
- Sie reduzieren die Debugging-Zeit

## 1. Grundlegende Unit Tests

Fangen wir mit den Grundlagen an. Ein grundlegender Unit Test folgt dem **AAA**-Muster (Arrange-Act-Assert):

```csharp
using NUnit.Framework;

[TestFixture]
public class CalculatorTests
{
    [Test]
    public void Add_TwoPositiveNumbers_ReturnsCorrectSum()
    {
        // Arrange: Daten vorbereiten
        var calculator = new Calculator();
        int a = 5, b = 3;
        
        // Act: Aktion ausführen
        int result = calculator.Add(a, b);
        
        // Assert: Ergebnis prüfen
        Assert.AreEqual(8, result);
    }
}
```

**Beliebte Frameworks in C#:**
- **xUnit**: Das modernste und empfohlene
- **NUnit**: Sehr umfassend und flexibel
- **MSTest**: In Visual Studio integriert

## 2. Tests mit Mocks und Stubs

Wenn dein Code von externen Services abhängt (Datenbanken, APIs, Dateien), musst du diese Abhängigkeiten „simulieren“, um das zu isolieren, was du eigentlich testen willst.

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

**Wann Mocks verwenden:**
- Für externe Abhängigkeiten (APIs, Datenbanken)
- Für Services, die aufwendig zu erstellen sind
- Um das Verhalten in bestimmten Szenarien zu steuern

## 3. Parametrisierte Tests

Warum 10 ähnliche Tests schreiben, wenn einer reicht? Mit parametrisierten Tests führst du dieselbe Logik mit unterschiedlichen Daten aus:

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

// Für komplexere Fälle kannst du auch TestCaseSource verwenden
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

## 4. Exception-Tests

Dein Code sollte Fehler korrekt behandeln. Diese Tests prüfen, dass Exceptions genau dann geworfen werden, wenn sie sollen:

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

## 5. Asynchrone Tests

Da `async/await` so verbreitet ist, solltest du wissen, wie man asynchronen Code testet:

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

## 6. State- vs. Behaviour-Tests

**State Tests**: Prüfen den endgültigen Zustand des Objekts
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

**Behaviour Tests**: Prüfen, dass die richtigen Methoden aufgerufen wurden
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

Eine fortgeschrittene Technik, bei der Testfälle automatisch generiert werden:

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

## 8. „Leichte" Integrationstests

Auch wenn es technisch keine Unit Tests sind, musst du manchmal testen, wie mehrere Komponenten zusammenspielen:

```csharp
[Test]
public void UserRegistration_EndToEndFlow_WorksCorrectly()
{
    // Verwendet eine In-Memory-Datenbank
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

## Best Practices für erfolgreiche Tests

### 1. Aussagekräftige Namen
```csharp
// ❌ Schlecht
[Test]
public void Test1() { }

// ✅ Gut
[Test]
public void CalculateDiscount_CustomerIsVIP_Returns20PercentDiscount() { }
```

### 2. Eine Verantwortlichkeit pro Test
```csharp
// ❌ Schlecht - testet mehrere Dinge
[Test]
public void UserService_Tests()
{
    // Testet Erstellung, Aktualisierung, Löschung...
}

// ✅ Gut - jeder Test hat einen klaren Zweck
[Test]
public void CreateUser_ValidInput_ReturnsSuccessResult() { }

[Test]
public void CreateUser_DuplicateEmail_ReturnsErrorResult() { }
```

### 3. Klare Testdaten
```csharp
// ❌ Schlecht - magische Zahlen
[Test]
public void CalculateTotal_ReturnsCorrectAmount()
{
    var result = calculator.Calculate(100, 0.15, 5);
    Assert.AreEqual(120, result);
}

// ✅ Gut - aussagekräftige Werte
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

### 4. Setup und Cleanup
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

## Nützliche Tools und Erweiterungen

### Testing-Frameworks
- **xUnit.net**: Modern und erweiterbar
- **NUnit**: Ausgereift und funktionsreich
- **MSTest**: Native Integration mit Visual Studio

### Mocking
- **Moq**: Das beliebteste
- **NSubstitute**: Sauberere Syntax
- **FakeItEasy**: Einfach zu verwenden

### Coverage-Messung
- **Coverlet**: Für .NET Core
- **dotCover**: Von JetBrains
- **Visual Studio**: Integrierte Tools

### Test Runner
- **Visual Studio Test Explorer**
- **ReSharper Unit Test Runner**
- **Rider**: Vollständige IDE von JetBrains

## Fazit

Unit Tests sind nicht nur eine „gute Praxis" – sie sind essenziell, um zuverlässige und wartbare Software zu entwickeln. Starte mit grundlegenden Tests und integriere nach und nach fortgeschrittenere Techniken.

**Denk daran:**
- Tests sollten schnell und zuverlässig sein
- Ein aussagekräftiger Name ist mehr wert als tausend Kommentare
- Jeder Test sollte genau einen Zweck haben
- Mocks sind deine Freunde, um Abhängigkeiten zu isolieren
- 100 % Coverage garantiert keine Qualität, gut geschriebene Tests schon

**Dein nächster Schritt?** Nimm ein bestehendes Projekt und füge einer kleinen Klasse Tests hinzu. Du wirst die Vorteile sofort sehen und willst mehr davon schreiben.


---
