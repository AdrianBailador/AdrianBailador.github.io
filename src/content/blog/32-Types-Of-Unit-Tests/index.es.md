---
title: "Tipos de Unit Tests en C# – Domina el Testing como un Profesional"
summary: "Guía completa de unit testing en C#. Aprende todos los tipos de tests: unit tests básicos, mocks, tests parametrizados, testing asíncrono, property-based testing y buenas prácticas. Incluye ejemplos prácticos con xUnit, NUnit, Moq y técnicas avanzadas."
date: "2025-09-21"
tags: ["C#", ".NET", "Unit Testing", "tdd", "xUnit", "NUnit", "Moq", "testing", "Software Quality", "Best Practices"]
---

![Tipos de Unit Tests en C# – por Adrián Bailador Panero](test.png)

---

Si eres desarrollador C# y quieres mejorar la calidad de tu código, los unit tests son tu mejor aliado. En esta guía repaso todos los tipos que necesitas conocer, con ejemplos prácticos que puedes usar directamente.

## ¿Qué son los Unit Tests?

Los unit tests son pequeños programas que verifican que una parte concreta de tu código (una función, un método) funciona correctamente. Piensa en ellos como un sistema de control de calidad automatizado que se ejecuta cada vez que cambias algo.

**¿Por qué son importantes?**
- Detectan bugs de forma temprana
- Te dan confianza para refactorizar
- Documentan cómo debería comportarse tu código
- Reducen el tiempo de depuración

## 1. Unit Tests Básicos

Empecemos por lo fundamental. Un unit test básico sigue el patrón **AAA** (Arrange-Act-Assert):

```csharp
using NUnit.Framework;

[TestFixture]
public class CalculatorTests
{
    [Test]
    public void Add_TwoPositiveNumbers_ReturnsCorrectSum()
    {
        // Arrange: Prepara los datos
        var calculator = new Calculator();
        int a = 5, b = 3;
        
        // Act: Ejecuta la acción
        int result = calculator.Add(a, b);
        
        // Assert: Verifica el resultado
        Assert.AreEqual(8, result);
    }
}
```

**Frameworks populares en C#:**
- **xUnit**: El más moderno y recomendado
- **NUnit**: Muy completo y flexible
- **MSTest**: Integrado con Visual Studio

## 2. Tests con Mocks y Stubs

Cuando tu código depende de servicios externos (bases de datos, APIs, archivos), necesitas "simular" esas dependencias para aislar lo que realmente quieres testear.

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

**Cuándo usar Mocks:**
- Para dependencias externas (APIs, bases de datos)
- Para servicios costosos de crear
- Para controlar el comportamiento en escenarios específicos

## 3. Tests Parametrizados

¿Por qué escribir 10 tests similares cuando puedes escribir 1? Los tests parametrizados te permiten ejecutar la misma lógica con datos diferentes:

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

// También puedes usar TestCaseSource para casos más complejos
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

## 4. Tests de Excepciones

Tu código debe manejar los errores correctamente. Estos tests verifican que se lancen excepciones cuando corresponde:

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

## 5. Tests Asíncronos

Con `async/await` siendo tan habitual, necesitas saber cómo testear código asíncrono:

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

## 6. Tests de Estado vs Comportamiento

**Tests de Estado**: Verifican el estado final del objeto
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

**Tests de Comportamiento**: Verifican que se hayan llamado los métodos correctos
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

Una técnica avanzada en la que generas casos de prueba automáticamente:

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

## 8. Tests de Integración "Ligeros"

Aunque técnicamente no son unit tests, a veces necesitas testear cómo interactúan varios componentes:

```csharp
[Test]
public void UserRegistration_EndToEndFlow_WorksCorrectly()
{
    // Usa una base de datos en memoria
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

## Buenas Prácticas para Tests Exitosos

### 1. Nombres Descriptivos
```csharp
// ❌ Mal
[Test]
public void Test1() { }

// ✅ Bien
[Test]
public void CalculateDiscount_CustomerIsVIP_Returns20PercentDiscount() { }
```

### 2. Responsabilidad Única por Test
```csharp
// ❌ Mal - testea muchas cosas
[Test]
public void UserService_Tests()
{
    // Testea creación, actualización, eliminación...
}

// ✅ Bien - cada test tiene un propósito específico
[Test]
public void CreateUser_ValidInput_ReturnsSuccessResult() { }

[Test]
public void CreateUser_DuplicateEmail_ReturnsErrorResult() { }
```

### 3. Datos de Test Claros
```csharp
// ❌ Mal - números mágicos
[Test]
public void CalculateTotal_ReturnsCorrectAmount()
{
    var result = calculator.Calculate(100, 0.15, 5);
    Assert.AreEqual(120, result);
}

// ✅ Bien - valores con significado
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

### 4. Setup y Cleanup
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

## Herramientas y Extensiones Útiles

### Frameworks de Testing
- **xUnit.net**: Moderno y extensible
- **NUnit**: Maduro y con muchas funcionalidades
- **MSTest**: Integración nativa con Visual Studio

### Mocking
- **Moq**: El más popular
- **NSubstitute**: Sintaxis más limpia
- **FakeItEasy**: Fácil de usar

### Medición de Cobertura
- **Coverlet**: Para .NET Core
- **dotCover**: De JetBrains
- **Visual Studio**: Herramientas integradas

### Test Runners
- **Visual Studio Test Explorer**
- **ReSharper Unit Test Runner**
- **Rider**: IDE completo de JetBrains

## Conclusión

Los unit tests no son solo una "buena práctica": son esenciales para desarrollar software fiable y mantenible. Empieza con tests básicos e incorpora progresivamente técnicas más avanzadas.

**Recuerda:**
- Los tests deben ser rápidos y fiables
- Un nombre descriptivo vale más que mil comentarios
- Cada test debe tener un único propósito
- Los mocks son tus amigos para aislar dependencias
- El 100% de cobertura no garantiza calidad, pero unos tests bien escritos sí

**¿Tu próximo paso?** Coge un proyecto existente y añade tests a una clase pequeña. Verás los beneficios de inmediato y querrás seguir escribiendo más.


---
