---
title: "Le Adapter Pattern expliqué avec des exemples concrets"
summary: "Apprenez le Adapter Pattern à travers des exemples .NET concrets : passerelles de paiement, systèmes de logging et intégration de code legacy. Comprenez quand et comment utiliser ce pattern structurel essentiel."
date: "2025-12-07"
tags: ["C#", ".NET", "Design Patterns", "Adapter Pattern", "SOLID", "architecture", "refactoring", "Best Practices", "Gang of Four", "Structural Patterns"]
---

![Adapter Pattern Explained with Real Examples – by Adrian Bailador Panero](AdapterPattern.png)

## Introduction

Vous intégrez une passerelle de paiement tierce dans votre application. Tout semble simple jusqu'à ce que vous réalisiez que leur SDK utilise une interface complètement différente de celle attendue par votre codebase. Ça vous rappelle quelque chose ? C'est exactement là que le **Adapter Pattern** fait toute la différence.

Le Adapter Pattern est l'un des design patterns les plus pragmatiques du Gang of Four. Il agit comme un pont entre deux interfaces incompatibles, permettant à des classes qui ne pourraient pas collaborer autrement de fonctionner ensemble. Pensez-y comme à un adaptateur électrique en voyage à l'étranger : votre appareil fonctionne de la même façon, mais l'adaptateur gère la prise incompatible.

Dans cet article, je vais vous présenter le Adapter Pattern à travers des exemples .NET bien réels, de ceux que vous rencontrerez vraiment en production : passerelles de paiement, systèmes de logging et intégration de code legacy.

---

## Qu'est-ce que le Adapter Pattern ?

Le Adapter Pattern convertit l'interface d'une classe en une autre interface attendue par les clients. Il permet à des classes de collaborer alors qu'elles ne le pourraient pas autrement, à cause d'interfaces incompatibles.

### Composants clés

- **Target Interface :** l'interface avec laquelle votre code client s'attend à travailler
- **Adaptee :** la classe existante avec une interface incompatible
- **Adapter :** la classe qui fait le pont entre Target et Adaptee
- **Client :** le code qui utilise l'interface Target

---

## Exemple concret 1 : intégration d'une passerelle de paiement

Commençons par un scénario courant : votre application utilise une interface de paiement qui lui est propre, mais vous devez vous intégrer avec Stripe, qui a son propre SDK et ses propres conventions.

### La Target Interface (ce que votre application attend)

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

### L'Adaptee (le SDK de Stripe, simplifié)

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

### L'Adapter (qui fait le pont)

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

## Exemple concret 2 : adapter pour un système de logging

Autre scénario courant : migrer d'un framework de logging à un autre, ou prendre en charge plusieurs backends de logging simultanément.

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

### Adaptees (différentes librairies de logging)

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

## Exemple concret 3 : intégration de code legacy

C'est peut-être le cas d'usage le plus précieux : vous devez intégrer un système legacy qui ne peut pas être modifié avec votre codebase moderne.

### Base de données clients legacy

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

### Interface moderne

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

### L'Adapter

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

## Configuration de l'injection de dépendances

Voici comment on câblerait tout cela dans ASP.NET Core :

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

## Quand utiliser le Adapter Pattern

### Utilisez-le quand

1. **Vous intégrez des librairies tierces** avec des interfaces différentes de celles attendues par votre codebase
2. **Vous travaillez avec des systèmes legacy** qui ne peuvent pas être modifiés
3. **Vous migrez entre services** (par exemple, changer de fournisseur de paiement)
4. **Vous devez supporter plusieurs implémentations** d'une fonctionnalité similaire
5. **Vous isolez des dépendances externes** pour faciliter les tests

### Évitez-le quand

1. **Vous contrôlez les deux interfaces** — préférez le refactoring
2. **Ce sont des mappings simples** — une méthode d'extension ou AutoMapper peut suffire
3. **Ce sont des intégrations ponctuelles** — la surcharge peut ne pas en valoir la peine

---

## Adapter vs autres patterns

| Pattern | Objectif | Différence clé |
|---------|---------|----------------|
| **Adapter** | Fait fonctionner ensemble des interfaces incompatibles | Convertit une interface en une autre |
| **Facade** | Simplifie un sous-système complexe | Fournit une interface plus simple |
| **Decorator** | Ajoute du comportement aux objets | Conserve la même interface |
| **Bridge** | Sépare l'abstraction de l'implémentation | Conçu dès le départ pour la flexibilité |

---

## Bonnes pratiques

1. **Gardez les adapters ciblés :** un adapter par adaptee. Ne créez pas d'adapters couteau suisse.
2. **Gérez les erreurs avec soin :** traduisez les exceptions de l'adaptee en exceptions pertinentes pour votre domaine.
3. **Ajoutez du logging :** les adapters sont un excellent endroit pour ajouter du logging qui aide à déboguer les problèmes d'intégration.
4. **Testez en profondeur :** écrivez des tests unitaires pour l'adapter et des tests d'intégration pour le flux complet.
5. **Documentez le mapping :** clarifiez comment les concepts de l'adaptee correspondent à votre domaine.

---

## Conclusion

Le Adapter Pattern est l'un de ces patterns que vous utiliserez encore et encore tout au long de votre carrière. Que vous intégriez des passerelles de paiement, migriez des frameworks de logging, ou redonniez vie à des systèmes legacy, les adapters offrent une façon propre de faire le pont entre interfaces incompatibles sans polluer votre codebase.

Le point essentiel à retenir : **les adapters devraient être invisibles pour le reste de votre application**. Votre logique métier devrait travailler avec vos interfaces, sans jamais savoir qu'un adapter traduit en coulisses les appels vers un SDK tiers ou un système legacy.

La prochaine fois que vous vous retrouverez à écrire du code wrapper pour faire fonctionner deux choses ensemble, pensez au Adapter Pattern. Votre futur vous vous en remerciera.

---

## Pour aller plus loin

- [Gang of Four - Design Patterns](https://www.amazon.com/Design-Patterns-Elements-Reusable-Object-Oriented/dp/0201633612)
- [Refactoring Guru - Adapter Pattern](https://refactoring.guru/design-patterns/adapter)
