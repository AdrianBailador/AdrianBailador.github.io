---
title: "Anti-Corruption Layer in .NET: die Domäne vor externen APIs schützen"
summary: "Jede externe API, die Sie konsumieren, ist eine Zeitbombe. Eine Modelländerung, ein umbenanntes Feld, ein deprecated Endpoint — und plötzlich ist Ihre Domänenlogik voller fremder Konzepte. So hält der Anti-Corruption-Layer-Pattern Ihre Domäne sauber."
date: "2026-04-26"
tags: ["dotnet", "csharp", "ddd", "architecture", "aspnetcore", "patterns", "production"]
---

![Anti-Corruption Layer in .NET: Protecting Your Domain from External APIs – by Adrian Bailador Panero](anti-corruption-layer-dotnet.png)

Wir hatten eine saubere Domäne. Orders, Customers, Payments — alles sorgfältig modelliert, alles sprach dieselbe Sprache. Dann integrierten wir einen Zahlungsanbieter.

Sechs Monate später hatte das `PaymentStatus`-Enum Werte wie `PSPCONFIRMED`, `PSPREJECTED_RETRY` und `AUTHORISED_3DS`. Unsere `Order`-Entität hatte ein Feld `StripeChargeId`. Unsere Service-Schicht rief `MapFromStripeWebhookPayload()` auf. Und jeder Entwickler, der mit Payments zu tun hatte, musste Stripes Objektmodell verstehen, bevor er unseres verstehen konnte.

Die Domäne hatte sich nicht verändert. Aber sie war kontaminiert worden.

Der Anti-Corruption Layer ist das Pattern, das genau das verhindert. So funktioniert er, und so implementiert man ihn in .NET.

## Was der Anti-Corruption Layer ist

Der Begriff stammt aus Eric Evans' *Domain-Driven Design*. Wenn zwei Systeme kommunizieren müssen, ist die Grenze zwischen ihnen gefährlich. Das externe System hat sein eigenes Modell, sein eigenes Vokabular, seine eigenen Annahmen über die Welt — und wenn Sie zulassen, dass diese Konzepte in Ihre Domäne durchsickern, modellieren Sie am Ende *deren* Welt statt Ihrer eigenen.

Der Anti-Corruption Layer (ACL) ist eine Übersetzungsgrenze. Er sitzt zwischen Ihrer Domäne und dem externen System und wandelt das externe Modell in Ihr Domänenmodell um — und umgekehrt. Ihre Domäne sieht niemals die externen Typen. Das externe System sieht niemals Ihre Domänentypen.

![Flowchart of the Anti-Corruption Layer](diagram.png)

Es ist nicht nur ein Mapper. Es ist eine architektonische Grenze, die sagt: *Auf dieser Seite sprechen wir unsere Sprache, auf jener Seite sprechen sie ihre, und diese Schicht übersetzt zwischen beiden.*

## Der Unterschied zwischen ACL und Adapter Pattern

Das Adapter Pattern kennen Sie bereits — es umschließt eine inkompatible Schnittstelle, um sie kompatibel zu machen. Der ACL geht tiefer: Er übersetzt zwischen zwei unterschiedlichen *konzeptuellen Modellen*, nicht nur zwischen zwei unterschiedlichen Schnittstellen.

Ein Adapter ändert die Form eines Aufrufs. Ein ACL ändert die Bedeutung.

| | Adapter Pattern | Anti-Corruption Layer |
|---|---|---|
| **Zweck** | Schnittstellen-Kompatibilität | Übersetzung konzeptueller Modelle |
| **Wirkt auf Ebene von** | Infrastruktur | Domänengrenze |
| **Behandelt** | Methodensignaturen | Domänenkonzepte und -sprache |
| **Komplexität** | Niedrig | Mittel bis hoch |

In der Praxis verwendet ein ACL intern oft Adapter — aber seine Absicht ist Modellübersetzung, nicht Schnittstellenanpassung.

## Das Problem ohne ACL

Beginnen wir mit der Kontamination. Sie bauen eine E-Commerce-Plattform und integrieren einen Zahlungsanbieter. Ohne ACL sieht das so aus:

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

Die Probleme:

- Ihre Domäne weiß, was ein `PaymentIntent` ist. Das sollte sie nicht.
- Jeder Entwickler muss Stripes Status-Strings kennen, um Ihre Order-Logik zu verstehen.
- Wechseln Sie den Zahlungsanbieter, schreiben Sie die Domäne neu.
- Benennt Stripe einen Status um, müssen Sie den Domänencode nach den Referenzen durchsuchen.

## Den Anti-Corruption Layer aufbauen

Der ACL hat drei Aufgaben:

1. **Übersetzen** externer Modelle in Domänenmodelle
2. **Isolieren** des Domänencodes von externen API-Verträgen
3. **Absorbieren** von Änderungen — ändert sich die externe API, ändert sich nur der ACL

### Schritt 1: Definieren Sie Ihr Domänenmodell

Definieren Sie zunächst, was *Ihre* Domäne braucht, in Ihrer eigenen Sprache:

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

### Schritt 2: Definieren Sie den Domänen-Port

Die Domäne deklariert ihre Anforderungen über ein Interface — wie es implementiert wird, ist ihr egal:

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

### Schritt 3: Implementieren Sie den ACL-Übersetzer

Das ist das Herz des Patterns. Die ACL-Implementierung kennt Stripe — Ihre Domäne wird es nie tun:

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

### Schritt 4: der saubere Domänen-Service

Sehen Sie sich nun an, wie sauber Ihr Domänen-Service dadurch wird:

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

Kein `PaymentIntent`. Keine `StripeException`. Kein `requires_payment_method`. Der Domänen-Service ist für jeden lesbar, der das Geschäft versteht — nicht nur für Entwickler, die Stripe kennen.

### Schritt 5: Verdrahtung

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

## Webhooks über den ACL verarbeiten

Webhooks sind der Ort, an dem Kontamination am gefährlichsten ist — Sie erhalten einen rohen externen Payload und müssen entscheiden, was er für Ihre Domäne bedeutet.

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

## Anbieter wechseln, ohne die Domäne zu berühren

Hier zahlt sich die Investition aus. Wenn Sie von Stripe zu PayPal wechseln müssen:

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

Ändern Sie eine Zeile in `Program.cs`:

```csharp
// Before
builder.Services.AddScoped<IPaymentGateway, StripePaymentGateway>();

// After
builder.Services.AddScoped<IPaymentGateway, PayPalPaymentGateway>();
```

Die Domäne, die Service-Schicht, die Controller — unverändert. Der ACL hat die Migration absorbiert.

## Häufige Fehler

### Fehler 1: Übersetzungslogik in die Domäne legen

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

Die Domäne sollte niemals Typen aus dem externen SDK importieren. Wenn Sie `using Stripe;` in einer Domänenklasse sehen, fehlt der ACL.

### Fehler 2: IDs über die Grenze durchsickern lassen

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

Die Domäne weiß nicht und interessiert sich nicht dafür, dass `ExternalPaymentReference` eine Stripe-PaymentIntent-ID ist. Es ist nur eine Referenz auf etwas Externes.

### Fehler 3: den ACL zu einem reinen Pass-Through machen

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

Wenn Ihr ACL externe Typen in Rückgabewerten oder Parametern offenlegt, ist er kein ACL. Er ist nur eine Fassade, die ein falsches Gefühl von Schutz vermittelt.

### Fehler 4: ein einziger ACL für alles

Integriert Ihr System einen Zahlungsanbieter, eine Versand-API, ein CRM und einen E-Mail-Dienst, verdient jeder seinen eigenen ACL. Sie zu mischen erzeugt genau das Kopplungsproblem, das Sie eigentlich lösen wollten.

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

## Best Practices

**Halten Sie externe Typen aus den Domänen-Interfaces fern.** Wenn `IPaymentGateway` eine Methode hat, die einen Stripe-Typ annimmt oder zurückgibt, hat der ACL versagt. Domänen-Interfaces verwenden ausschließlich Domänentypen.

**Bündeln Sie die gesamte Übersetzung an einer Stelle.** Das Mapping von Stripe-Statuswerten auf `PaymentStatus` sollte in genau einer Methode liegen. Fügt Stripe einen neuen Status hinzu, ändern Sie einen einzigen Switch-Ausdruck.

**Benennen Sie den ACL nach dem, was er bietet, nicht nach dem, was er umschließt.** `IPaymentGateway` ist besser als `IStripeAdapter`. Ihre Domäne weiß nicht, dass sie mit Stripe spricht.

**Schreiben Sie Tests für die Übersetzungslogik.** Im ACL verstecken sich die subtilen Bugs — ein fehlendes Status-Mapping, eine falsche Währungsumrechnung, ein falsch interpretierter Fehlercode. Testen Sie die Übersetzungsmethoden direkt als Unit-Tests.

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

**Lassen Sie den ACL auch Fehler absorbieren.** Lassen Sie `StripeException` nicht in die Domäne durchsickern. Fangen Sie sie im ACL ab und übersetzen Sie sie in ein Domänenergebnis. Die Domäne sollte niemals Ausnahmen des Zahlungsanbieters behandeln müssen.

## Fazit

Die am Anfang beschriebene Kontamination — `StripeChargeId` auf `Order`, `PSPCONFIRMED` im Status-Enum, `MapFromStripeWebhookPayload()` in der Service-Schicht — war nicht unvermeidlich. Sie entstand schrittweise, ein Shortcut nach dem anderen, jeder für sich genommen vernünftig.

Der Anti-Corruption Layer ist die strukturelle Entscheidung, die solche Shortcuts unmöglich macht. Er sagt: *Das ist die Grenze. Auf dieser Seite sprechen wir unsere Sprache. Auf jener Seite sprechen sie ihre. Hier findet die Übersetzung statt.*

Der Nutzen summiert sich langsam und zahlt sich dann auf einmal aus: Wenn Stripe einen Endpoint deprecated, ändert sich nur der ACL. Wenn Sie einen zweiten Zahlungsanbieter hinzufügen, fügen Sie einen zweiten ACL hinzu. Wenn ein neuer Entwickler ins Team kommt, kann er den Payment-Flow verstehen, ohne Stripes Objektmodell zu kennen.

Die Domäne bleibt sauber. Das externe System bleibt extern. Die Übersetzungsschicht absorbiert das Chaos, damit es sonst niemand tun muss.

---

*Vollständiger Quellcode: [github.com/AdrianBailador/anti-corruption-layer-dotnet](https://github.com/AdrianBailador/anti-corruption-layer-dotnet)*

*Fragen oder Anmerkungen? Eröffnen Sie ein Issue auf [GitHub](https://github.com/AdrianBailador/anti-corruption-layer-dotnet/issues).*
