---
title: "Anti-Corruption Layer en .NET : protéger son domaine des API externes"
summary: "Chaque API externe que vous consommez est une bombe à retardement. Un changement de modèle, un champ renommé, un endpoint déprécié — et soudain votre logique de domaine est truffée des concepts de quelqu'un d'autre. Voici comment le pattern Anti-Corruption Layer garde votre domaine propre."
date: "2026-04-26"
tags: ["dotnet", "csharp", "ddd", "architecture", "aspnetcore", "patterns", "production"]
---

![Anti-Corruption Layer in .NET: Protecting Your Domain from External APIs – by Adrian Bailador Panero](anti-corruption-layer-dotnet.png)

Nous avions un domaine propre. Orders, customers, payments — tout modélisé avec soin, tout parlant le même langage. Puis nous avons intégré un prestataire de paiement.

Six mois plus tard, l'enum `PaymentStatus` contenait des valeurs comme `PSPCONFIRMED`, `PSPREJECTED_RETRY` et `AUTHORISED_3DS`. Notre entité `Order` avait un champ `StripeChargeId`. Notre couche service appelait `MapFromStripeWebhookPayload()`. Et chaque développeur qui touchait aux paiements devait comprendre le modèle d'objets de Stripe avant de pouvoir comprendre le nôtre.

Le domaine n'avait pas changé. Mais il avait été contaminé.

L'Anti-Corruption Layer est le pattern qui empêche cela. Voici comment il fonctionne et comment l'implémenter en .NET.

## Qu'est-ce que l'Anti-Corruption Layer ?

Le terme vient de *Domain-Driven Design* d'Eric Evans. Quand deux systèmes doivent communiquer, la frontière entre eux est dangereuse. Le système externe a son propre modèle, son propre vocabulaire, ses propres hypothèses sur le monde — et si vous laissez ces concepts s'infiltrer dans votre domaine, vous finissez par modéliser *leur* monde au lieu du vôtre.

L'Anti-Corruption Layer (ACL) est une frontière de traduction. Elle se place entre votre domaine et le système externe, convertissant le modèle externe en modèle de domaine — et inversement. Votre domaine ne voit jamais les types externes. Le système externe ne voit jamais les types de votre domaine.

![Flowchart of the Anti-Corruption Layer](diagram.png)

Ce n'est pas qu'un simple mapper. C'est une frontière architecturale qui affirme : *tout de ce côté parle notre langage, tout de l'autre côté parle le leur, et cette couche traduit entre les deux.*

## La différence entre l'ACL et l'Adapter Pattern

Vous connaissez déjà l'Adapter Pattern — il enveloppe une interface incompatible pour la rendre compatible. L'ACL fait quelque chose de plus profond : il traduit entre deux *modèles conceptuels* différents, pas seulement entre deux interfaces différentes.

Un Adapter change la forme d'un appel. Un ACL change le sens.

| | Adapter Pattern | Anti-Corruption Layer |
|---|---|---|
| **Objectif** | Compatibilité d'interface | Traduction de modèle conceptuel |
| **Opère au niveau** | Infrastructure | Frontière de domaine |
| **Gère** | Signatures de méthodes | Concepts et langage du domaine |
| **Complexité** | Faible | Moyenne à élevée |

En pratique, un ACL utilise souvent des adapters en interne — mais son intention est la traduction de modèle, pas l'adaptation d'interface.

## Le problème sans ACL

Commençons par la contamination. Vous construisez une plateforme e-commerce et intégrez un prestataire de paiement. Sans ACL, voici ce qui se passe :

```csharp
// ❌ Domain entity contaminated by external concepts
public class Order
{
    public Guid Id { get; private set; }
    public decimal Total { get; private set; }

    // Stripe concepts leaking into the domain
    public string? StripePaymentIntentId { get; set; }
    public string? StripeCustomerId { get; set; }
    public string? StripeStatus { get; set; }  // "requires_payment_method", "succeeded", etc.
}
```

```csharp
// ❌ Service layer that understands Stripe better than your own domain
public class OrderService
{
    private readonly StripeClient _stripe;

    public async Task ProcessPaymentAsync(Guid orderId, string paymentMethodId)
    {
        var order = await _repository.GetByIdAsync(orderId);

        // Stripe-specific logic inside domain service
        var paymentIntent = await _stripe.PaymentIntents.CreateAsync(new PaymentIntentCreateOptions
        {
            Amount = (long)(order.Total * 100), // Stripe uses cents
            Currency = "gbp",
            PaymentMethod = paymentMethodId,
            Confirm = true,
        });

        // Mapping Stripe statuses directly in domain logic
        order.StripePaymentIntentId = paymentIntent.Id;
        order.StripeStatus = paymentIntent.Status;

        if (paymentIntent.Status == "succeeded")
            order.MarkAsPaid();
        else if (paymentIntent.Status == "requires_action")
            order.MarkAsAwaitingAction();
    }
}
```

Les problèmes :

- Votre domaine sait ce qu'est un `PaymentIntent`. Il ne devrait pas.
- Chaque développeur doit connaître les chaînes de statut de Stripe pour comprendre votre logique de commandes.
- Si vous changez de prestataire de paiement, vous réécrivez le domaine.
- Si Stripe renomme un statut, vous devez traquer les références dans tout le code de domaine.

## Construire l'Anti-Corruption Layer

L'ACL a trois responsabilités :

1. **Traduire** les modèles externes en modèles de domaine
2. **Isoler** le code de domaine des contrats de l'API externe
3. **Absorber** les changements — quand l'API externe change, seul l'ACL change

### Étape 1 : définir votre modèle de domaine

Commencez par définir ce dont *votre* domaine a besoin, dans votre propre langage :

```csharp
// Your domain concepts — no external dependencies
public record Payment
{
    public PaymentId Id { get; init; }
    public Money Amount { get; init; }
    public PaymentStatus Status { get; init; }
    public PaymentProvider Provider { get; init; }
    public string ExternalReference { get; init; } = string.Empty;
    public DateTimeOffset ProcessedAt { get; init; }
}

public enum PaymentStatus
{
    Pending,
    Authorised,
    Captured,
    Declined,
    RequiresAction,
    Refunded
}

public enum PaymentProvider
{
    Stripe,
    PayPal
}

public record Money(decimal Amount, string Currency)
{
    public static Money GBP(decimal amount) => new(amount, "GBP");
    public static Money USD(decimal amount) => new(amount, "USD");
}

public record PaymentId(string Value)
{
    public static PaymentId New() => new(Guid.NewGuid().ToString());
}
```

### Étape 2 : définir le port du domaine

Le domaine déclare ses besoins via une interface — peu lui importe comment elle est implémentée :

```csharp
// The domain's view of payment processing — no external types
public interface IPaymentGateway
{
    Task<PaymentResult> ChargeAsync(PaymentRequest request, CancellationToken ct = default);
    Task<PaymentResult> RefundAsync(string externalReference, Money amount, CancellationToken ct = default);
    Task<Payment?> GetPaymentAsync(string externalReference, CancellationToken ct = default);
}

public record PaymentRequest(
    Money Amount,
    string PaymentMethodToken,
    string OrderReference,
    string CustomerEmail);

public record PaymentResult(
    bool Success,
    Payment? Payment,
    string? ErrorMessage,
    bool RequiresAction,
    string? ActionUrl);
```

### Étape 3 : implémenter le traducteur de l'ACL

C'est le cœur du pattern. L'implémentation de l'ACL connaît Stripe — mais votre domaine ne le saura jamais :

```csharp
// Infrastructure layer — the only place that knows about Stripe
public class StripePaymentGateway : IPaymentGateway
{
    private readonly PaymentIntentService _paymentIntentService;
    private readonly RefundService _refundService;
    private readonly ILogger<StripePaymentGateway> _logger;

    public StripePaymentGateway(
        PaymentIntentService paymentIntentService,
        RefundService refundService,
        ILogger<StripePaymentGateway> logger)
    {
        _paymentIntentService = paymentIntentService;
        _refundService = refundService;
        _logger = logger;
    }

    public async Task<PaymentResult> ChargeAsync(
        PaymentRequest request,
        CancellationToken ct = default)
    {
        try
        {
            // Translate domain request → Stripe request
            var options = TranslateToStripeOptions(request);
            var intent = await _paymentIntentService.CreateAsync(options, cancellationToken: ct);

            // Translate Stripe response → domain Payment
            var payment = TranslateFromStripe(intent);
            var requiresAction = intent.Status == "requires_action";

            return new PaymentResult(
                Success: intent.Status is "succeeded" or "requires_action",
                Payment: payment,
                ErrorMessage: null,
                RequiresAction: requiresAction,
                ActionUrl: intent.NextAction?.RedirectToUrl?.Url);
        }
        catch (StripeException ex)
        {
            _logger.LogWarning(ex, "Stripe charge failed for order {OrderReference}", request.OrderReference);

            // Translate Stripe error → domain result
            return new PaymentResult(
                Success: false,
                Payment: null,
                ErrorMessage: TranslateStripeError(ex.StripeError),
                RequiresAction: false,
                ActionUrl: null);
        }
    }

    public async Task<PaymentResult> RefundAsync(
        string externalReference,
        Money amount,
        CancellationToken ct = default)
    {
        try
        {
            var refund = await _refundService.CreateAsync(new RefundCreateOptions
            {
                PaymentIntent = externalReference,
                Amount = ToStripeCents(amount),
            }, cancellationToken: ct);

            return new PaymentResult(
                Success: refund.Status == "succeeded",
                Payment: null,
                ErrorMessage: null,
                RequiresAction: false,
                ActionUrl: null);
        }
        catch (StripeException ex)
        {
            _logger.LogError(ex, "Stripe refund failed for {ExternalReference}", externalReference);
            return new PaymentResult(false, null, TranslateStripeError(ex.StripeError), false, null);
        }
    }

    public async Task<Payment?> GetPaymentAsync(
        string externalReference,
        CancellationToken ct = default)
    {
        try
        {
            var intent = await _paymentIntentService.GetAsync(externalReference, cancellationToken: ct);
            return TranslateFromStripe(intent);
        }
        catch (StripeException ex) when (ex.HttpStatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    // ── Translation methods ───────────────────────────────────────────────────
    // These are the core of the ACL. All Stripe-specific knowledge lives here.

    private static PaymentIntentCreateOptions TranslateToStripeOptions(PaymentRequest request) =>
        new()
        {
            Amount = ToStripeCents(request.Amount),
            Currency = request.Amount.Currency.ToLowerInvariant(),
            PaymentMethod = request.PaymentMethodToken,
            Confirm = true,
            ReceiptEmail = request.CustomerEmail,
            Metadata = new Dictionary<string, string>
            {
                ["order_reference"] = request.OrderReference
            }
        };

    private static Payment TranslateFromStripe(PaymentIntent intent) =>
        new()
        {
            Id = new PaymentId(intent.Id),
            Amount = new Money(intent.Amount / 100m, intent.Currency.ToUpperInvariant()),
            Status = TranslateStripeStatus(intent.Status),
            Provider = PaymentProvider.Stripe,
            ExternalReference = intent.Id,
            ProcessedAt = intent.Created
        };

    private static PaymentStatus TranslateStripeStatus(string stripeStatus) =>
        stripeStatus switch
        {
            "requires_payment_method" => PaymentStatus.Pending,
            "requires_confirmation"   => PaymentStatus.Pending,
            "requires_action"         => PaymentStatus.RequiresAction,
            "processing"              => PaymentStatus.Pending,
            "succeeded"               => PaymentStatus.Captured,
            "canceled"                => PaymentStatus.Declined,
            _ => PaymentStatus.Pending
        };

    private static string TranslateStripeError(StripeError? error) =>
        error?.Code switch
        {
            "card_declined"           => "Your card was declined.",
            "insufficient_funds"      => "Insufficient funds on your card.",
            "incorrect_cvc"           => "The security code is incorrect.",
            "expired_card"            => "Your card has expired.",
            "processing_error"        => "A processing error occurred. Please try again.",
            _ => "Payment could not be processed. Please try again."
        };

    private static long ToStripeCents(Money money) => (long)(money.Amount * 100);
}
```

### Étape 4 : le service de domaine propre

Regardez maintenant à quel point votre service de domaine devient propre :

```csharp
// ✅ Domain service that knows nothing about Stripe
public class OrderPaymentService
{
    private readonly IOrderRepository _orders;
    private readonly IPaymentGateway _paymentGateway;  // domain interface, not Stripe
    private readonly ILogger<OrderPaymentService> _logger;

    public OrderPaymentService(
        IOrderRepository orders,
        IPaymentGateway paymentGateway,
        ILogger<OrderPaymentService> logger)
    {
        _orders = orders;
        _paymentGateway = paymentGateway;
        _logger = logger;
    }

    public async Task<PaymentOutcome> ProcessPaymentAsync(
        Guid orderId,
        string paymentMethodToken,
        CancellationToken ct = default)
    {
        var order = await _orders.GetByIdAsync(orderId, ct)
            ?? throw new OrderNotFoundException(orderId);

        var request = new PaymentRequest(
            Amount: Money.GBP(order.Total),
            PaymentMethodToken: paymentMethodToken,
            OrderReference: order.Reference,
            CustomerEmail: order.CustomerEmail);

        var result = await _paymentGateway.ChargeAsync(request, ct);

        if (!result.Success)
        {
            _logger.LogWarning("Payment failed for order {OrderId}: {Error}", orderId, result.ErrorMessage);
            return PaymentOutcome.Failed(result.ErrorMessage!);
        }

        if (result.RequiresAction)
        {
            order.AwaitCustomerAction(result.Payment!);
            await _orders.SaveAsync(order, ct);
            return PaymentOutcome.RequiresAction(result.ActionUrl!);
        }

        order.MarkAsPaid(result.Payment!);
        await _orders.SaveAsync(order, ct);

        return PaymentOutcome.Succeeded(result.Payment!);
    }
}

public record PaymentOutcome
{
    public bool IsSuccess { get; init; }
    public bool NeedsAction { get; init; }
    public string? ActionUrl { get; init; }
    public string? Error { get; init; }
    public Payment? Payment { get; init; }

    public static PaymentOutcome Succeeded(Payment payment) =>
        new() { IsSuccess = true, Payment = payment };

    public static PaymentOutcome RequiresAction(string actionUrl) =>
        new() { IsSuccess = true, NeedsAction = true, ActionUrl = actionUrl };

    public static PaymentOutcome Failed(string error) =>
        new() { IsSuccess = false, Error = error };
}
```

Plus de `PaymentIntent`. Plus de `StripeException`. Plus de `requires_payment_method`. Le service de domaine est lisible par quiconque comprend le métier, pas seulement par les développeurs qui connaissent Stripe.

### Étape 5 : la connexion

```csharp
// Program.cs
builder.Services.AddScoped<IPaymentGateway, StripePaymentGateway>();

// If you want to swap providers without touching the domain:
// builder.Services.AddScoped<IPaymentGateway, PayPalPaymentGateway>();

builder.Services.AddScoped<OrderPaymentService>();

// Stripe SDK services
builder.Services.AddSingleton<PaymentIntentService>();
builder.Services.AddSingleton<RefundService>();

StripeConfiguration.ApiKey = builder.Configuration["Stripe:SecretKey"];
```

## Gérer les webhooks via l'ACL

Les webhooks sont l'endroit où la contamination est la plus dangereuse — vous recevez un payload externe brut et devez décider de ce qu'il signifie pour votre domaine.

```csharp
// ❌ Without ACL — Stripe webhook logic inside domain
[HttpPost("webhooks/stripe")]
public async Task<IActionResult> StripeWebhook()
{
    var payload = await new StreamReader(Request.Body).ReadToEndAsync();
    var stripeEvent = EventUtility.ConstructEvent(payload, Request.Headers["Stripe-Signature"], _secret);

    if (stripeEvent.Type == "payment_intent.succeeded")
    {
        var intent = stripeEvent.Data.Object as PaymentIntent;
        // Now you're writing domain logic inside a Stripe webhook handler
    }
}
```

```csharp
// ✅ With ACL — the domain sees a domain event
public interface IPaymentWebhookTranslator
{
    Task<DomainPaymentEvent?> TranslateAsync(string payload, string signature, CancellationToken ct = default);
}

public record DomainPaymentEvent(
    DomainPaymentEventType Type,
    string ExternalReference,
    Money? Amount);

public enum DomainPaymentEventType
{
    PaymentSucceeded,
    PaymentFailed,
    PaymentRefunded,
    DisputeOpened
}

// ACL implementation — knows about Stripe
public class StripeWebhookTranslator : IPaymentWebhookTranslator
{
    private readonly string _webhookSecret;

    public StripeWebhookTranslator(IConfiguration config)
    {
        _webhookSecret = config["Stripe:WebhookSecret"]!;
    }

    public Task<DomainPaymentEvent?> TranslateAsync(
        string payload,
        string signature,
        CancellationToken ct = default)
    {
        Event stripeEvent;

        try
        {
            stripeEvent = EventUtility.ConstructEvent(payload, signature, _webhookSecret);
        }
        catch (StripeException)
        {
            return Task.FromResult<DomainPaymentEvent?>(null);
        }

        var domainEvent = stripeEvent.Type switch
        {
            "payment_intent.succeeded" => TranslateSucceeded(stripeEvent),
            "payment_intent.payment_failed" => TranslateFailed(stripeEvent),
            "charge.refunded" => TranslateRefunded(stripeEvent),
            "charge.dispute.created" => TranslateDispute(stripeEvent),
            _ => null
        };

        return Task.FromResult(domainEvent);
    }

    private static DomainPaymentEvent? TranslateSucceeded(Event e)
    {
        if (e.Data.Object is not PaymentIntent intent) return null;

        return new DomainPaymentEvent(
            Type: DomainPaymentEventType.PaymentSucceeded,
            ExternalReference: intent.Id,
            Amount: new Money(intent.Amount / 100m, intent.Currency.ToUpperInvariant()));
    }

    private static DomainPaymentEvent? TranslateFailed(Event e)
    {
        if (e.Data.Object is not PaymentIntent intent) return null;

        return new DomainPaymentEvent(
            Type: DomainPaymentEventType.PaymentFailed,
            ExternalReference: intent.Id,
            Amount: null);
    }

    private static DomainPaymentEvent? TranslateRefunded(Event e)
    {
        if (e.Data.Object is not Charge charge) return null;

        return new DomainPaymentEvent(
            Type: DomainPaymentEventType.PaymentRefunded,
            ExternalReference: charge.PaymentIntentId,
            Amount: new Money(charge.AmountRefunded / 100m, charge.Currency.ToUpperInvariant()));
    }

    private static DomainPaymentEvent? TranslateDispute(Event e)
    {
        if (e.Data.Object is not Dispute dispute) return null;

        return new DomainPaymentEvent(
            Type: DomainPaymentEventType.DisputeOpened,
            ExternalReference: dispute.ChargeId,
            Amount: new Money(dispute.Amount / 100m, dispute.Currency.ToUpperInvariant()));
    }
}

// Clean controller — receives domain events, not Stripe events
[HttpPost("webhooks/payments")]
public async Task<IActionResult> PaymentWebhook()
{
    var payload = await new StreamReader(Request.Body).ReadToEndAsync();
    var signature = Request.Headers["Stripe-Signature"].ToString();

    var domainEvent = await _webhookTranslator.TranslateAsync(payload, signature);

    if (domainEvent is null)
        return BadRequest();

    await _paymentEventHandler.HandleAsync(domainEvent);
    return Ok();
}
```

## Changer de prestataire sans toucher au domaine

C'est ici que l'investissement porte ses fruits. Si vous devez passer de Stripe à PayPal :

```csharp
// New ACL implementation — everything Stripe is gone from this file
public class PayPalPaymentGateway : IPaymentGateway
{
    private readonly PayPalHttpClient _client;

    public async Task<PaymentResult> ChargeAsync(
        PaymentRequest request,
        CancellationToken ct = default)
    {
        // Translate domain request → PayPal request
        var paypalOrder = TranslateToPayPalOrder(request);
        var response = await _client.Execute(new OrdersCreateRequest().RequestBody(paypalOrder));

        // Translate PayPal response → domain result
        return TranslateFromPayPal(response.Result<Order>());
    }

    private static PaymentResult TranslateFromPayPal(Order order) =>
        new(
            Success: order.Status == "COMPLETED",
            Payment: new Payment
            {
                Id = new PaymentId(order.Id),
                Status: TranslatePayPalStatus(order.Status),
                Provider = PaymentProvider.PayPal,
                ExternalReference = order.Id,
                // ...
            },
            ErrorMessage: null,
            RequiresAction: order.Status == "PAYER_ACTION_REQUIRED",
            ActionUrl: order.Links?.FirstOrDefault(l => l.Rel == "payer-action")?.Href);

    private static PaymentStatus TranslatePayPalStatus(string status) =>
        status switch
        {
            "CREATED"  => PaymentStatus.Pending,
            "SAVED"    => PaymentStatus.Pending,
            "APPROVED" => PaymentStatus.Authorised,
            "COMPLETED" => PaymentStatus.Captured,
            "VOIDED"   => PaymentStatus.Declined,
            _ => PaymentStatus.Pending
        };
}
```

Changez une ligne dans `Program.cs` :

```csharp
// Before
builder.Services.AddScoped<IPaymentGateway, StripePaymentGateway>();

// After
builder.Services.AddScoped<IPaymentGateway, PayPalPaymentGateway>();
```

Le domaine, la couche service, les controllers — inchangés. L'ACL a absorbé la migration.

## Erreurs courantes

### Erreur 1 : placer la logique de traduction dans le domaine

```csharp
// ❌ Domain entity knows how to parse Stripe responses
public class Order
{
    public void ApplyStripeWebhook(StripeEvent e)
    {
        if (e.Type == "payment_intent.succeeded")
            Status = OrderStatus.Paid;
    }
}
```

Le domaine ne devrait jamais importer de types du SDK externe. Si vous voyez `using Stripe;` dans une classe de domaine, l'ACL est manquant.

### Erreur 2 : laisser fuiter des IDs à travers la frontière

```csharp
// ❌ External ID stored as a first-class domain concept
public class Order
{
    public string StripePaymentIntentId { get; set; }  // Stripe concept in domain
}

// ✅ Store as an opaque external reference
public class Order
{
    public string? ExternalPaymentReference { get; private set; }  // domain concept
}
```

Le domaine ne sait ni ne se soucie que `ExternalPaymentReference` soit un PaymentIntent ID de Stripe. C'est juste une référence vers quelque chose d'externe.

### Erreur 3 : faire de l'ACL un simple pass-through

```csharp
// ❌ No translation — just wrapping the call
public class StripePaymentGateway : IPaymentGateway
{
    public async Task<PaymentIntent> ChargeAsync(PaymentIntentCreateOptions options)
    {
        return await _stripe.PaymentIntents.CreateAsync(options);
    }
}
```

Si votre ACL expose des types externes dans ses valeurs de retour ou ses paramètres, ce n'est pas un ACL. C'est juste une façade qui donne un faux sentiment de protection.

### Erreur 4 : un seul ACL pour tout

Si votre système s'intègre avec un prestataire de paiement, une API de livraison, un CRM et un service d'emailing, chacun mérite son propre ACL. Les mélanger recrée le même problème de couplage que vous essayiez de résoudre.

```
Domain
├── Payments/
│   ├── IPaymentGateway.cs           ← domain port
│   └── Infrastructure/
│       └── StripePaymentGateway.cs  ← ACL for Stripe
├── Shipping/
│   ├── IShippingProvider.cs         ← domain port
│   └── Infrastructure/
│       └── DhlShippingProvider.cs   ← ACL for DHL
└── Notifications/
    ├── IEmailSender.cs              ← domain port
    └── Infrastructure/
        └── SendGridEmailSender.cs   ← ACL for SendGrid
```

## Bonnes pratiques

**Gardez les types externes hors des interfaces de domaine.** Si `IPaymentGateway` a une méthode qui accepte ou retourne un type Stripe, l'ACL a échoué. Les interfaces de domaine n'utilisent que des types de domaine.

**Centralisez toute la traduction en un seul endroit.** Le mapping des statuts Stripe vers `PaymentStatus` devrait vivre dans exactement une méthode. Quand Stripe ajoute un nouveau statut, vous modifiez une seule expression switch.

**Nommez l'ACL selon ce qu'il fournit, pas selon ce qu'il enveloppe.** `IPaymentGateway` est préférable à `IStripeAdapter`. Votre domaine ne sait pas qu'il parle à Stripe.

**Écrivez des tests pour la logique de traduction.** C'est dans l'ACL que se cachent les bugs subtils — un mapping de statut manquant, une conversion de devise erronée, un code d'erreur mal interprété. Testez unitairement les méthodes de traduction directement.

```csharp
[Theory]
[InlineData("succeeded", PaymentStatus.Captured)]
[InlineData("requires_action", PaymentStatus.RequiresAction)]
[InlineData("canceled", PaymentStatus.Declined)]
[InlineData("processing", PaymentStatus.Pending)]
public void TranslateStripeStatus_MapsCorrectly(string stripeStatus, PaymentStatus expected)
{
    var result = StripeStatusTranslator.Translate(stripeStatus);
    Assert.Equal(expected, result);
}
```

**Laissez l'ACL absorber aussi les erreurs.** Ne laissez pas `StripeException` se propager jusqu'au domaine. Interceptez-la dans l'ACL et traduisez-la en un résultat de domaine. Le domaine ne devrait jamais gérer les exceptions du prestataire de paiement.

## Conclusion

La contamination décrite au début — `StripeChargeId` sur `Order`, `PSPCONFIRMED` dans l'enum de statut, `MapFromStripeWebhookPayload()` dans la couche service — n'était pas inévitable. Elle s'est produite graduellement, un raccourci à la fois, chacun raisonnable pris isolément.

L'Anti-Corruption Layer est la décision structurelle qui rend ces raccourcis impossibles. Elle affirme : *voici la frontière. De ce côté, nous parlons notre langage. De l'autre, ils parlent le leur. C'est ici que se fait la traduction.*

Les bénéfices s'accumulent lentement puis se révèlent d'un coup : quand Stripe déprécie un endpoint, seul l'ACL change. Quand vous ajoutez un second prestataire de paiement, vous ajoutez un second ACL. Quand un nouveau développeur rejoint l'équipe, il peut comprendre le flux de paiement sans connaître le modèle d'objets de Stripe.

Le domaine reste propre. Le système externe reste externe. La couche de traduction absorbe le chaos pour que rien d'autre n'ait à le faire.

---

*Code source complet : [github.com/AdrianBailador/anti-corruption-layer-dotnet](https://github.com/AdrianBailador/anti-corruption-layer-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/anti-corruption-layer-dotnet/issues).*
