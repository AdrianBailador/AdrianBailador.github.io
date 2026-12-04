---
title: "Adapter Pattern explicado con ejemplos reales"
summary: "Aprende el Adapter Pattern a través de ejemplos prácticos en .NET: pasarelas de pago, sistemas de logging e integración de código legado. Entiende cuándo y cómo usar este patrón estructural esencial."
date: "2025-12-07"
tags: ["C#", ".NET", "Design Patterns", "Adapter Pattern", "SOLID", "architecture", "refactoring", "Best Practices", "Gang of Four", "Structural Patterns"]
---

![Adapter Pattern Explained with Real Examples – by Adrian Bailador Panero](AdapterPattern.png)

## Introducción

Estás integrando una pasarela de pago de un tercero en tu aplicación. Todo parece sencillo hasta que descubres que su SDK usa una interfaz completamente distinta de la que espera tu base de código. ¿Te resulta familiar? Ahí es exactamente donde brilla el **Adapter Pattern**.

El Adapter Pattern es uno de los patrones de diseño más prácticos de la Gang of Four. Actúa como puente entre dos interfaces incompatibles, permitiendo que clases que de otro modo no podrían colaborar trabajen juntas. Piénsalo como el adaptador de corriente cuando viajas al extranjero: tu dispositivo funciona igual, pero el adaptador se encarga del enchufe incompatible.

En este artículo recorreremos el Adapter Pattern usando ejemplos reales de .NET con los que realmente te vas a topar en código de producción: pasarelas de pago, sistemas de logging e integración de código legado.

---

## ¿Qué es el Adapter Pattern?

El Adapter Pattern convierte la interfaz de una clase en otra interfaz que los clientes esperan. Permite que colaboren clases que, de otro modo, no podrían hacerlo por tener interfaces incompatibles.

### Componentes clave

- **Target Interface:** la interfaz con la que tu código cliente espera trabajar
- **Adaptee:** la clase existente con una interfaz incompatible
- **Adapter:** la clase que tiende el puente entre Target y Adaptee
- **Client:** el código que usa la interfaz Target

---

## Ejemplo real 1: Integración de una pasarela de pago

Empecemos con un escenario habitual: tu aplicación usa una interfaz de pago propia, pero necesitas integrarte con Stripe, que tiene su propio SDK y sus propias convenciones.

### La Target Interface (lo que tu aplicación espera)

```csharp
// Your application's payment interface
public interface IPaymentProcessor
{
    Task<PaymentResult> ProcessPaymentAsync(
        decimal amount,
        string currency,
        string cardToken);
    Task<RefundResult> RefundAsync(string transactionId, decimal amount);
}

public record PaymentResult(
    bool Success,
    string TransactionId,
    string? ErrorMessage);

public record RefundResult(
    bool Success,
    string RefundId,
    string? ErrorMessage);
```

### El Adaptee (el SDK de Stripe, simplificado)

```csharp
// Stripe's SDK has its own conventions
public class StripeClient
{
    public async Task<StripeCharge> CreateChargeAsync(StripeChargeRequest request)
    {
        // Stripe API call
        await Task.Delay(100); // Simulating API call
        return new StripeCharge
        {
            Id = $"ch_{Guid.NewGuid():N}",
            Status = "succeeded",
            Amount = request.AmountInCents
        };
    }

    public async Task<StripeRefund> CreateRefundAsync(string chargeId, long amountInCents)
    {
        await Task.Delay(100);
        return new StripeRefund
        {
            Id = $"re_{Guid.NewGuid():N}",
            Status = "succeeded"
        };
    }
}

// Stripe uses cents, not decimal amounts!
public class StripeChargeRequest
{
    public long AmountInCents { get; set; }
    public string Currency { get; set; } = "usd";
    public string Source { get; set; } = string.Empty; // Card token
}

public class StripeCharge
{
    public string Id { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public long Amount { get; set; }
}

public class StripeRefund
{
    public string Id { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
}
```

### El Adapter (tendiendo el puente)

```csharp
public class StripePaymentAdapter : IPaymentProcessor
{
    private readonly StripeClient _stripeClient;
    private readonly ILogger<StripePaymentAdapter> _logger;

    public StripePaymentAdapter(
        StripeClient stripeClient,
        ILogger<StripePaymentAdapter> logger)
    {
        _stripeClient = stripeClient;
        _logger = logger;
    }

    public async Task<PaymentResult> ProcessPaymentAsync(
        decimal amount,
        string currency,
        string cardToken)
    {
        try
        {
            // Adapt: Convert decimal to cents (Stripe's format)
            var request = new StripeChargeRequest
            {
                AmountInCents = (long)(amount * 100),
                Currency = currency.ToLowerInvariant(),
                Source = cardToken
            };

            var charge = await _stripeClient.CreateChargeAsync(request);

            // Adapt: Convert Stripe response to our format
            return new PaymentResult(
                Success: charge.Status == "succeeded",
                TransactionId: charge.Id,
                ErrorMessage: null);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Stripe payment failed");
            return new PaymentResult(
                Success: false,
                TransactionId: string.Empty,
                ErrorMessage: ex.Message);
        }
    }

    public async Task<RefundResult> RefundAsync(string transactionId, decimal amount)
    {
        try
        {
            var amountInCents = (long)(amount * 100);
            var refund = await _stripeClient.CreateRefundAsync(transactionId, amountInCents);

            return new RefundResult(
                Success: refund.Status == "succeeded",
                RefundId: refund.Id,
                ErrorMessage: null);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Stripe refund failed");
            return new RefundResult(false, string.Empty, ex.Message);
        }
    }
}
```

---

## Ejemplo real 2: Adapter para un sistema de logging

Otro escenario habitual: migrar de un framework de logging a otro, o soportar varios backends de logging al mismo tiempo.

### Target Interface

```csharp
public interface IAppLogger
{
    void LogInfo(string message, params object[] args);
    void LogWarning(string message, params object[] args);
    void LogError(Exception ex, string message, params object[] args);
    void LogDebug(string message, params object[] args);
}
```

### Adaptees (distintas librerías de logging)

```csharp
// Serilog-style logger
public class SerilogLogger
{
    public void Write(LogLevel level, string template, params object[] values) { }
    public void Write(LogLevel level, Exception ex, string template, params object[] values) { }
}

// Legacy logging library
public class LegacyLogger
{
    public void WriteToLog(string category, string message, int severity) { }
    public void WriteException(string category, Exception ex) { }
}
```

### Adapters

```csharp
public class SerilogAdapter : IAppLogger
{
    private readonly SerilogLogger _logger;

    public SerilogAdapter(SerilogLogger logger) => _logger = logger;

    public void LogInfo(string message, params object[] args)
        => _logger.Write(LogLevel.Information, message, args);

    public void LogWarning(string message, params object[] args)
        => _logger.Write(LogLevel.Warning, message, args);

    public void LogError(Exception ex, string message, params object[] args)
        => _logger.Write(LogLevel.Error, ex, message, args);

    public void LogDebug(string message, params object[] args)
        => _logger.Write(LogLevel.Debug, message, args);
}

public class LegacyLoggerAdapter : IAppLogger
{
    private readonly LegacyLogger _logger;
    private readonly string _category;

    public LegacyLoggerAdapter(LegacyLogger logger, string category)
    {
        _logger = logger;
        _category = category;
    }

    public void LogInfo(string message, params object[] args)
        => _logger.WriteToLog(_category, Format(message, args), severity: 1);

    public void LogWarning(string message, params object[] args)
        => _logger.WriteToLog(_category, Format(message, args), severity: 2);

    public void LogError(Exception ex, string message, params object[] args)
    {
        _logger.WriteToLog(_category, Format(message, args), severity: 3);
        _logger.WriteException(_category, ex);
    }

    public void LogDebug(string message, params object[] args)
        => _logger.WriteToLog(_category, Format(message, args), severity: 0);

    private static string Format(string message, object[] args)
        => args.Length > 0 ? string.Format(message, args) : message;
}
```

---

## Ejemplo real 3: Integración de código legado

Este es quizá el caso de uso más valioso: necesitas integrar un sistema legado que no se puede modificar con tu base de código moderna.

### Base de datos de clientes legada

```csharp
// Legacy system - can't be modified
public class LegacyCustomerDatabase
{
    // Uses old naming conventions and synchronous operations
    public DataTable GetCustByID(int custID)
    {
        var dt = new DataTable();
        dt.Columns.Add("CustID", typeof(int));
        dt.Columns.Add("CustName", typeof(string));
        dt.Columns.Add("CustEmail", typeof(string));
        dt.Columns.Add("CustPhone", typeof(string));
        dt.Columns.Add("IsActive", typeof(int)); // 1 or 0
        dt.Rows.Add(custID, "John Doe", "john@example.com", "555-1234", 1);
        return dt;
    }

    public int UpdateCust(int custID, string name, string email, string phone)
    {
        // Simulates database update, returns affected rows
        return 1;
    }
}
```

### Interfaz moderna

```csharp
public interface ICustomerRepository
{
    Task<Customer?> GetByIdAsync(int id);
    Task<bool> UpdateAsync(Customer customer);
}

public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public bool IsActive { get; set; }
}
```

### El Adapter

```csharp
public class LegacyCustomerAdapter : ICustomerRepository
{
    private readonly LegacyCustomerDatabase _legacyDb;

    public LegacyCustomerAdapter(LegacyCustomerDatabase legacyDb)
    {
        _legacyDb = legacyDb;
    }

    public Task<Customer?> GetByIdAsync(int id)
    {
        // Wrap synchronous call in Task for async interface
        return Task.Run(() =>
        {
            var dataTable = _legacyDb.GetCustByID(id);

            if (dataTable.Rows.Count == 0)
                return null;

            var row = dataTable.Rows[0];

            // Adapt DataTable to Customer object
            return new Customer
            {
                Id = (int)row["CustID"],
                Name = row["CustName"].ToString() ?? string.Empty,
                Email = row["CustEmail"].ToString() ?? string.Empty,
                Phone = row["CustPhone"].ToString() ?? string.Empty,
                IsActive = (int)row["IsActive"] == 1
            };
        });
    }

    public Task<bool> UpdateAsync(Customer customer)
    {
        return Task.Run(() =>
        {
            var affectedRows = _legacyDb.UpdateCust(
                customer.Id,
                customer.Name,
                customer.Email,
                customer.Phone);

            return affectedRows > 0;
        });
    }
}
```

---

## Configuración de la inyección de dependencias

Así es como conectarías todo en ASP.NET Core:

```csharp
// Program.cs or Startup.cs
public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddPaymentServices(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        // Register the Stripe client
        services.AddSingleton<StripeClient>();

        // Register the adapter as the implementation of IPaymentProcessor
        services.AddScoped<IPaymentProcessor, StripePaymentAdapter>();

        return services;
    }

    public static IServiceCollection AddLegacyCustomerSupport(
        this IServiceCollection services)
    {
        services.AddSingleton<LegacyCustomerDatabase>();
        services.AddScoped<ICustomerRepository, LegacyCustomerAdapter>();

        return services;
    }
}
```

---

## Cuándo usar el Adapter Pattern

### Úsalo cuando

1. **Integras librerías de terceros** con interfaces distintas a las que espera tu base de código
2. **Trabajas con sistemas legados** que no se pueden modificar
3. **Migras entre servicios** (por ejemplo, cambiando de proveedor de pagos)
4. **Necesitas soportar múltiples implementaciones** de una funcionalidad similar
5. **Aíslas dependencias externas** para facilitar las pruebas

### Evítalo cuando

1. **Controlas ambas interfaces** — refactoriza en su lugar
2. **Son mapeos simples** — un método de extensión o AutoMapper puede ser suficiente
3. **Son integraciones puntuales** — el sobrecoste puede no merecer la pena

---

## Adapter frente a otros patrones

| Pattern | Propósito | Diferencia clave |
|---------|---------|----------------|
| **Adapter** | Hace que interfaces incompatibles trabajen juntas | Convierte una interfaz en otra |
| **Facade** | Simplifica un subsistema complejo | Ofrece una interfaz más simple |
| **Decorator** | Añade comportamiento a los objetos | Mantiene la misma interfaz |
| **Bridge** | Separa la abstracción de la implementación | Diseñado desde el principio para la flexibilidad |

---

## Buenas prácticas

1. **Mantén los adapters enfocados:** un adapter por adaptee. No crees adapters navaja suiza.
2. **Gestiona los errores con elegancia:** traduce las excepciones del adaptee en excepciones significativas para tu dominio.
3. **Añade logging:** los adapters son un buen sitio para añadir logging con el que depurar problemas de integración.
4. **Prueba a fondo:** escribe pruebas unitarias para el adapter y pruebas de integración para el flujo completo.
5. **Documenta el mapeo:** deja claro cómo se corresponden los conceptos del adaptee con tu dominio.

---

## Conclusión

El Adapter Pattern es uno de esos patrones que acabarás usando repetidamente a lo largo de tu carrera. Tanto si estás integrando pasarelas de pago, migrando frameworks de logging o dándole nueva vida a sistemas legados, los adapters ofrecen una forma limpia de tender el puente entre interfaces incompatibles sin contaminar tu base de código.

La idea clave es esta: **los adapters deberían ser invisibles para el resto de tu aplicación**. Tu lógica de negocio debería trabajar con tus interfaces, completamente ajena a que un adapter está traduciendo llamadas a un SDK de terceros o a un sistema legado por debajo.

La próxima vez que te encuentres escribiendo código envoltorio para que dos cosas funcionen juntas, recurre al Adapter Pattern. Tu futuro yo te lo agradecerá.

---

## Lecturas adicionales

- [Gang of Four - Design Patterns](https://www.amazon.com/Design-Patterns-Elements-Reusable-Object-Oriented/dp/0201633612)
- [Refactoring Guru - Adapter Pattern](https://refactoring.guru/design-patterns/adapter)
