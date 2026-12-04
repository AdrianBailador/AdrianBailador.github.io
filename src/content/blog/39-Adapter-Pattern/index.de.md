---
title: "Das Adapter Pattern anhand realer Beispiele erklärt"
summary: "Lernen Sie das Adapter Pattern anhand praktischer .NET-Beispiele: Payment-Gateways, Logging-Systeme und die Integration von Legacy-Code. Verstehen Sie, wann und wie Sie dieses essenzielle strukturelle Design Pattern einsetzen."
date: "2025-12-07"
tags: ["C#", ".NET", "Design Patterns", "Adapter Pattern", "SOLID", "architecture", "refactoring", "Best Practices", "Gang of Four", "Structural Patterns"]
---

![Adapter Pattern Explained with Real Examples – by Adrian Bailador Panero](AdapterPattern.png)

## Einleitung

Sie integrieren ein Payment-Gateway eines Drittanbieters in Ihre Anwendung. Alles wirkt unkompliziert, bis Sie merken, dass dessen SDK eine völlig andere Schnittstelle verwendet als die, die Ihre Codebasis erwartet. Kommt Ihnen das bekannt vor? Genau hier glänzt das **Adapter Pattern**.

Das Adapter Pattern ist eines der praktischsten Design Patterns der Gang of Four. Es dient als Brücke zwischen zwei inkompatiblen Schnittstellen und ermöglicht es Klassen, zusammenzuarbeiten, die das sonst nicht könnten. Stellen Sie sich einen Steckdosenadapter auf Reisen vor: Ihr Gerät funktioniert genauso wie immer, aber der Adapter löst das Problem der inkompatiblen Steckdose.

In diesem Artikel führe ich Sie durch das Adapter Pattern anhand realer .NET-Beispiele, wie Sie ihnen tatsächlich in Produktionscode begegnen werden: Payment-Gateways, Logging-Systeme und die Integration von Legacy-Code.

---

## Was ist das Adapter Pattern?

Das Adapter Pattern wandelt die Schnittstelle einer Klasse in eine andere Schnittstelle um, die Clients erwarten. Es ermöglicht Klassen zusammenzuarbeiten, die das wegen inkompatibler Schnittstellen sonst nicht könnten.

### Zentrale Bestandteile

- **Target Interface:** die Schnittstelle, mit der Ihr Client-Code arbeiten möchte
- **Adaptee:** die bestehende Klasse mit einer inkompatiblen Schnittstelle
- **Adapter:** die Klasse, die die Lücke zwischen Target und Adaptee schließt
- **Client:** der Code, der die Target Interface verwendet

---

## Praxisbeispiel 1: Integration eines Payment-Gateways

Beginnen wir mit einem typischen Szenario: Ihre Anwendung verwendet eine eigene Payment-Schnittstelle, Sie müssen sich aber mit Stripe integrieren, das sein eigenes SDK und eigene Konventionen hat.

### Die Target Interface (was Ihre Anwendung erwartet)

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

### Der Adaptee (Stripes SDK, vereinfacht)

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

### Der Adapter (der die Lücke schließt)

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

## Praxisbeispiel 2: Adapter für ein Logging-System

Ein weiteres häufiges Szenario: der Wechsel von einem Logging-Framework zu einem anderen, oder die gleichzeitige Unterstützung mehrerer Logging-Backends.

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

### Adaptees (unterschiedliche Logging-Bibliotheken)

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

## Praxisbeispiel 3: Integration von Legacy-Code

Das ist vielleicht der wertvollste Anwendungsfall: Sie müssen ein Legacy-System, das nicht verändert werden kann, in Ihre moderne Codebasis integrieren.

### Legacy-Kundendatenbank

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

### Moderne Schnittstelle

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

### Der Adapter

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

## Einrichtung der Dependency Injection

So würden Sie alles in ASP.NET Core verdrahten:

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

## Wann sollte man das Adapter Pattern einsetzen?

### Einsetzen, wenn

1. **Sie Drittanbieter-Bibliotheken integrieren**, die andere Schnittstellen haben, als Ihre Codebasis erwartet
2. **Sie mit Legacy-Systemen arbeiten**, die nicht verändert werden können
3. **Sie zwischen Services migrieren** (zum Beispiel beim Wechsel des Payment-Anbieters)
4. **Sie mehrere Implementierungen** ähnlicher Funktionalität unterstützen müssen
5. **Sie externe Abhängigkeiten isolieren**, um Tests zu vereinfachen

### Vermeiden, wenn

1. **Sie beide Schnittstellen kontrollieren** — refaktorisieren Sie stattdessen
2. **Es sich um einfache Mappings handelt** — eine Extension-Methode oder AutoMapper könnte ausreichen
3. **Es sich um einmalige Integrationen handelt** — der Mehraufwand lohnt sich womöglich nicht

---

## Adapter im Vergleich zu anderen Patterns

| Pattern | Zweck | Wichtigster Unterschied |
|---------|---------|----------------|
| **Adapter** | Lässt inkompatible Schnittstellen zusammenarbeiten | Wandelt eine Schnittstelle in eine andere um |
| **Facade** | Vereinfacht ein komplexes Subsystem | Bietet eine einfachere Schnittstelle |
| **Decorator** | Fügt Objekten Verhalten hinzu | Behält dieselbe Schnittstelle |
| **Bridge** | Trennt Abstraktion von Implementierung | Von Anfang an auf Flexibilität ausgelegt |

---

## Best Practices

1. **Halten Sie Adapter fokussiert:** ein Adapter pro Adaptee. Bauen Sie keine Schweizer-Taschenmesser-Adapter.
2. **Behandeln Sie Fehler sauber:** übersetzen Sie Exceptions des Adaptee in für Ihre Domäne aussagekräftige Exceptions.
3. **Fügen Sie Logging hinzu:** Adapter sind ein guter Ort, um Logging für die Fehlersuche bei Integrationsproblemen einzubauen.
4. **Testen Sie gründlich:** schreiben Sie Unit-Tests für den Adapter und Integrationstests für den gesamten Ablauf.
5. **Dokumentieren Sie das Mapping:** machen Sie deutlich, wie Konzepte des Adaptee auf Ihre Domäne abgebildet werden.

---

## Fazit

Das Adapter Pattern ist eines jener Patterns, die Sie im Laufe Ihrer Karriere immer wieder einsetzen werden. Ob Sie Payment-Gateways integrieren, Logging-Frameworks migrieren oder Legacy-Systemen neues Leben einhauchen — Adapter bieten einen sauberen Weg, inkompatible Schnittstellen zu verbinden, ohne Ihre Codebasis zu verschmutzen.

Die zentrale Erkenntnis lautet: **Adapter sollten für den Rest Ihrer Anwendung unsichtbar sein**. Ihre Geschäftslogik sollte mit Ihren eigenen Schnittstellen arbeiten, völlig ahnungslos davon, dass ein Adapter im Hintergrund Aufrufe an ein Drittanbieter-SDK oder ein Legacy-System übersetzt.

Wenn Sie das nächste Mal Wrapper-Code schreiben, um zwei Dinge zum Zusammenspielen zu bringen, greifen Sie zum Adapter Pattern. Ihr zukünftiges Ich wird es Ihnen danken.

---

## Weiterführende Links

- [Gang of Four - Design Patterns](https://www.amazon.com/Design-Patterns-Elements-Reusable-Object-Oriented/dp/0201633612)
- [Refactoring Guru - Adapter Pattern](https://refactoring.guru/design-patterns/adapter)
