---
title: "Das Result Pattern in C#"
summary: "Lerne, wie du das Result Pattern für sauberere Fehlerbehandlung ohne Exceptions implementierst. Erfahre, wann es sinnvoll ist, wie man es von Grund auf baut und wie man es mit ASP.NET Core Minimal APIs integriert."
date: "2026-1-18"
tags: ["csharp", "dotnet", "patterns", "error-handling", "functional-programming", "clean-code", "aspnetcore"]
---

![Result Pattern in C# – von Adrian Bailador Panero](ResultPattern.png)

Fehlerbehandlung kann über die Klarheit und Zuverlässigkeit deines Codes entscheiden. Exceptions sind mächtig, aber wenn man sie für erwartete fachliche Fehlerfälle einsetzt, entsteht unübersichtlicher Code, versteckter Kontrollfluss und zusätzlicher Performance-Overhead. Das Result Pattern bietet eine sauberere Alternative: Erfolg und Fehler werden direkt in der Methodensignatur explizit gemacht.

## Das Problem mit Exceptions als Kontrollfluss

Betrachte diesen gängigen Ansatz:

```csharp
public User GetUserById(int id)
{
    var user = _repository.Find(id);
    if (user is null)
        throw new UserNotFoundException($"User {id} not found");
    return user;
}
```

Der Aufrufer muss irgendwie wissen, dass `UserNotFoundException` geworfen werden kann. Diese Information ist in der Methodensignatur nicht sichtbar, was zu Folgendem führt:

- **Versteckter Kontrollfluss**: Der Aufrufer muss die Implementierungsdetails lesen, um zu wissen, was abgefangen werden muss
- **Performance-Overhead**: Das Erzeugen einer Exception erfasst den Stacktrace, was teuer ist
- **Unklare Absicht**: Handelt es sich um einen Programmierfehler oder einen erwarteten fachlichen Fall?

## Was ist das Result Pattern?

Das Result Pattern kapselt das Ergebnis einer Operation in einem einzigen Objekt, das entweder Erfolg (mit Daten) oder Fehlschlag (mit Fehlerdetails) repräsentiert. Statt Exceptions zu werfen, geben Methoden ein `Result` zurück, das der Aufrufer explizit behandeln muss.

```csharp
public Result<User> GetUserById(int id)
{
    var user = _repository.Find(id);
    if (user is null)
        return Result<User>.Failure(Error.NotFound("User.NotFound", $"User {id} not found"));
    return Result<User>.Success(user);
}
```

Jetzt sagt die Methodensignatur: "Diese Operation kann fehlschlagen, und so wird damit umgegangen."

## Wann welchen Ansatz verwenden

| Szenario | Ansatz |
|----------|----------|
| Datenbankverbindung verloren | Exception |
| Dateisystemfehler | Exception |
| Speicher erschöpft | Exception |
| Benutzer nicht gefunden | Result |
| Validierungsfehler | Result |
| Verstöße gegen Geschäftsregeln | Result |
| Unzureichende Berechtigungen | Result |
| Ungültige Eingabe | Result |

**Faustregel**: Verwende Exceptions für wirklich außergewöhnliche Situationen, mit denen du nicht umzugehen weißt. Verwende Result für erwartete Fehlschläge, die Teil der normalen Geschäftslogik sind.

## Das Result Pattern von Grund auf bauen

Implementieren wir Schritt für Schritt ein robustes Result Pattern.

### Die Error-Klasse

Zunächst brauchen wir eine Möglichkeit, Fehler darzustellen:

```csharp
public sealed record Error(string Code, string Description)
{
    public static readonly Error None = new(string.Empty, string.Empty);

    // Factory-Methoden für gängige Fehlertypen
    public static Error NotFound(string code, string description) =>
        new NotFoundError(code, description);

    public static Error Validation(string code, string description) =>
        new ValidationError(code, description);

    public static Error Conflict(string code, string description) =>
        new ConflictError(code, description);

    public static Error Unauthorized(string code, string description) =>
        new UnauthorizedError(code, description);

    public static Error Failure(string code, string description) =>
        new(code, description);
}

// Typisierte Fehler für eine bessere Kategorisierung
public sealed record NotFoundError(string Code, string Description) 
    : Error(Code, Description);

public sealed record ValidationError(string Code, string Description) 
    : Error(Code, Description);

public sealed record ConflictError(string Code, string Description) 
    : Error(Code, Description);

public sealed record UnauthorizedError(string Code, string Description) 
    : Error(Code, Description);
```

### Die Result-Klasse (ohne Wert)

Für Operationen, die keine Daten zurückgeben:

```csharp
public class Result
{
    public bool IsSuccess { get; }
    public bool IsFailure => !IsSuccess;
    public Error Error { get; }

    protected Result(bool isSuccess, Error error)
    {
        if (isSuccess && error != Error.None)
            throw new ArgumentException("Success result cannot have an error", nameof(error));
        if (!isSuccess && error == Error.None)
            throw new ArgumentException("Failure result must have an error", nameof(error));

        IsSuccess = isSuccess;
        Error = error;
    }

    public static Result Success() => new(true, Error.None);
    public static Result Failure(Error error) => new(false, error);

    // Implizite Konvertierung von Error zu Result
    public static implicit operator Result(Error error) => Failure(error);
}
```

### Die generische Result-Klasse (mit Wert)

Für Operationen, die bei Erfolg Daten zurückgeben:

```csharp
public class Result<TValue> : Result
{
    private readonly TValue? _value;

    public TValue Value => IsSuccess
        ? _value!
        : throw new InvalidOperationException("Cannot access value of a failed result");

    private Result(TValue value) : base(true, Error.None)
    {
        _value = value;
    }

    private Result(Error error) : base(false, error)
    {
        _value = default;
    }

    public static Result<TValue> Success(TValue value) => new(value);
    public new static Result<TValue> Failure(Error error) => new(error);

    // Implizite Konvertierungen für eine sauberere Syntax
    public static implicit operator Result<TValue>(TValue value) => Success(value);
    public static implicit operator Result<TValue>(Error error) => Failure(error);
}
```

## Funktionale Erweiterungsmethoden

Um verschachtelte `if`-Anweisungen zu vermeiden, fügst du funktionale Extensions hinzu:

```csharp
public static class ResultExtensions
{
    // Transformiert den Wert bei Erfolg
    public static Result<TOut> Map<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, TOut> mapper)
    {
        return result.IsSuccess
            ? Result<TOut>.Success(mapper(result.Value))
            : Result<TOut>.Failure(result.Error);
    }

    // Verkettet Operationen, die Results zurückgeben
    public static Result<TOut> Bind<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, Result<TOut>> binder)
    {
        return result.IsSuccess
            ? binder(result.Value)
            : Result<TOut>.Failure(result.Error);
    }

    // Behandelt sowohl den Erfolgs- als auch den Fehlerfall
    public static TOut Match<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, TOut> onSuccess,
        Func<Error, TOut> onFailure)
    {
        return result.IsSuccess
            ? onSuccess(result.Value)
            : onFailure(result.Error);
    }

    // Führt bei Erfolg eine Aktion aus
    public static Result<T> Tap<T>(
        this Result<T> result,
        Action<T> action)
    {
        if (result.IsSuccess)
            action(result.Value);
        return result;
    }

    // Konvertiert Result in Result<T>
    public static Result<T> ToResult<T>(this Result result, T value)
    {
        return result.IsSuccess
            ? Result<T>.Success(value)
            : Result<T>.Failure(result.Error);
    }
}
```

## Das Result Pattern verwenden

### Grundlegende Verwendung

```csharp
public class UserService
{
    private readonly IUserRepository _repository;

    public Result<User> GetById(int id)
    {
        var user = _repository.Find(id);
        
        if (user is null)
            return Error.NotFound("User.NotFound", $"User with ID {id} was not found");

        return user; // Implizite Konvertierung zu Result<User>.Success
    }

    public Result<User> Create(CreateUserRequest request)
    {
        // Validierung
        if (string.IsNullOrWhiteSpace(request.Email))
            return Error.Validation("User.EmailRequired", "Email is required");

        if (_repository.ExistsByEmail(request.Email))
            return Error.Conflict("User.EmailExists", "A user with this email already exists");

        // Benutzer anlegen
        var user = new User(request.Name, request.Email);
        _repository.Add(user);

        return user;
    }
}
```

### Operationen mit Bind verketten

```csharp
public Result<OrderConfirmation> ProcessOrder(CreateOrderRequest request)
{
    return ValidateOrder(request)
        .Bind(order => CheckInventory(order))
        .Bind(order => ProcessPayment(order))
        .Bind(order => CreateShipment(order))
        .Map(shipment => new OrderConfirmation(shipment.TrackingNumber));
}

private Result<Order> ValidateOrder(CreateOrderRequest request)
{
    if (request.Items.Count == 0)
        return Error.Validation("Order.NoItems", "Order must contain at least one item");
    
    return new Order(request.CustomerId, request.Items);
}

private Result<Order> CheckInventory(Order order)
{
    foreach (var item in order.Items)
    {
        if (!_inventory.IsAvailable(item.ProductId, item.Quantity))
            return Error.Conflict("Order.OutOfStock", $"Product {item.ProductId} is out of stock");
    }
    return order;
}
```

### Match für eine saubere Behandlung verwenden

```csharp
var message = userService.GetById(userId).Match(
    onSuccess: user => $"Welcome, {user.Name}!",
    onFailure: error => $"Error: {error.Description}"
);
```

## Integration mit ASP.NET Core Minimal APIs

Das Result Pattern lässt sich hervorragend mit Minimal APIs und ProblemDetails kombinieren:

### Erweiterungsmethode für API-Antworten

```csharp
public static class ResultApiExtensions
{
    public static IResult ToApiResult<T>(this Result<T> result)
    {
        if (result.IsSuccess)
            return Results.Ok(result.Value);

        return result.Error switch
        {
            NotFoundError => Results.NotFound(CreateProblemDetails(result.Error, 404)),
            ValidationError => Results.BadRequest(CreateProblemDetails(result.Error, 400)),
            ConflictError => Results.Conflict(CreateProblemDetails(result.Error, 409)),
            UnauthorizedError => Results.Json(
                CreateProblemDetails(result.Error, 401),
                statusCode: 401),
            _ => Results.BadRequest(CreateProblemDetails(result.Error, 400))
        };
    }

    public static IResult ToApiResult(this Result result, object? successValue = null)
    {
        if (result.IsSuccess)
            return successValue is not null 
                ? Results.Ok(successValue) 
                : Results.Ok();

        return result.Error switch
        {
            NotFoundError => Results.NotFound(CreateProblemDetails(result.Error, 404)),
            ValidationError => Results.BadRequest(CreateProblemDetails(result.Error, 400)),
            ConflictError => Results.Conflict(CreateProblemDetails(result.Error, 409)),
            _ => Results.BadRequest(CreateProblemDetails(result.Error, 400))
        };
    }

    public static IResult ToCreatedResult<T>(
        this Result<T> result,
        string location)
    {
        if (result.IsSuccess)
            return Results.Created(location, result.Value);

        return result.ToApiResult();
    }

    private static ProblemDetails CreateProblemDetails(Error error, int statusCode) =>
        new()
        {
            Status = statusCode,
            Title = error.Code,
            Detail = error.Description,
            Type = $"https://httpstatuses.com/{statusCode}"
        };
}
```

### Verwendung in Endpoints

```csharp
var app = builder.Build();

app.MapGet("/api/users/{id}", (int id, UserService userService) =>
{
    return userService.GetById(id).ToApiResult();
});

app.MapPost("/api/users", (CreateUserRequest request, UserService userService) =>
{
    return userService.Create(request)
        .ToCreatedResult($"/api/users/{request.Email}");
});

app.MapPost("/api/orders", (CreateOrderRequest request, OrderService orderService) =>
{
    return orderService.ProcessOrder(request).Match(
        onSuccess: confirmation => Results.Ok(confirmation),
        onFailure: error => error switch
        {
            ValidationError => Results.BadRequest(new { error.Code, error.Description }),
            ConflictError => Results.Conflict(new { error.Code, error.Description }),
            _ => Results.Problem(error.Description)
        }
    );
});
```

## Domänenfehler zentralisieren

Halte alle Domänenfehler an einem Ort, um Konsistenz zu gewährleisten:

```csharp
public static class DomainErrors
{
    public static class User
    {
        public static Error NotFound(int id) =>
            Error.NotFound("User.NotFound", $"User with ID {id} was not found");

        public static Error EmailAlreadyExists(string email) =>
            Error.Conflict("User.EmailExists", $"Email {email} is already registered");

        public static Error InvalidEmail =>
            Error.Validation("User.InvalidEmail", "The email format is invalid");

        public static Error PasswordTooWeak =>
            Error.Validation("User.PasswordTooWeak", 
                "Password must be at least 8 characters with uppercase, lowercase, and digits");
    }

    public static class Order
    {
        public static Error NotFound(Guid id) =>
            Error.NotFound("Order.NotFound", $"Order {id} was not found");

        public static Error EmptyCart =>
            Error.Validation("Order.EmptyCart", "Cannot create order with empty cart");

        public static Error InsufficientStock(string productId) =>
            Error.Conflict("Order.InsufficientStock", $"Insufficient stock for product {productId}");

        public static Error PaymentFailed(string reason) =>
            Error.Failure("Order.PaymentFailed", $"Payment failed: {reason}");
    }
}
```

Die Verwendung wird dadurch sehr aufgeräumt:

```csharp
public Result<User> GetById(int id)
{
    var user = _repository.Find(id);
    return user is null 
        ? DomainErrors.User.NotFound(id) 
        : user;
}
```

## Third-Party-Bibliotheken

Wer keine eigene Implementierung bauen möchte, kann folgende Bibliotheken in Betracht ziehen:

### FluentResults

```csharp
// Installieren: dotnet add package FluentResults

Result<User> result = Result.Ok(user);
Result<User> failure = Result.Fail<User>("User not found");

// Verkettung
var final = await Result.Try(async () => await GetUserAsync())
    .Bind(user => ValidateUser(user))
    .Map(user => new UserDto(user));
```

### CSharpFunctionalExtensions

```csharp
// Installieren: dotnet add package CSharpFunctionalExtensions

Result<User> result = Result.Success(user);
Result<User> failure = Result.Failure<User>("User not found");

// Exceptions automatisch einwickeln
var result = await Result.Try(async () => await _api.CallAsync());
```

## Best Practices

### In der Business-Schicht belassen

Verwende das Result Pattern in deiner Service-/Domänenschicht. Setze es nicht in Repositories ein (dort sollen Exceptions für Datenbankfehler geworfen werden) und auch nicht in Controllern (dort wird in HTTP-Antworten konvertiert).

```
Repository (wirft Exceptions) 
    → Service (gibt Results zurück) 
        → Controller/Endpoint (konvertiert zu HTTP)
```

### Nicht übertreiben

Nicht jede Methode muss ein Result zurückgeben. Einfache Abfragen, die eigentlich nicht fehlschlagen sollten, können Werte direkt zurückgeben:

```csharp
// Das ist in Ordnung - kein Result nötig
public string GetUserDisplayName(User user) => $"{user.FirstName} {user.LastName}";
```

### Fail Fast in der Entwicklung

Ziehe in Betracht, einen Helper für Entwicklungsszenarien hinzuzufügen:

```csharp
public static T GetValueOrThrow<T>(this Result<T> result)
{
    if (result.IsFailure)
        throw new InvalidOperationException($"Result failed: {result.Error.Description}");
    return result.Value;
}
```

### Mehrere Felder validieren

Für Validierungen mit mehreren Fehlern:

```csharp
public class ValidationResult : Result
{
    public IReadOnlyList<Error> Errors { get; }

    private ValidationResult(IReadOnlyList<Error> errors) 
        : base(errors.Count == 0, errors.FirstOrDefault() ?? Error.None)
    {
        Errors = errors;
    }

    public static ValidationResult WithErrors(params Error[] errors) =>
        new(errors);

    public static ValidationResult Ok() => new(Array.Empty<Error>());
}
```

## Fazit

Das Result Pattern bringt Klarheit in die Fehlerbehandlung, indem Fehlschläge direkt in der Methodensignatur explizit gemacht werden. Es ersetzt Exceptions nicht - es ergänzt sie, um erwartete fachliche Fehlschläge elegant zu behandeln.

Die wichtigsten Punkte:

- Exceptions für wirklich außergewöhnliche Situationen verwenden (I/O-Fehler, korrupter Zustand)
- Result für erwartete Fehlschläge verwenden (Validierung, nicht gefunden, Geschäftsregeln)
- Fehlerdefinitionen zentral halten, für mehr Konsistenz
- Erweiterungsmethoden (Map, Bind, Match) für saubere Verkettungen nutzen
- Mit ASP.NET Core über ProblemDetails für API-Antworten integrieren

Das Result Pattern bringt etwas zusätzlichen Aufwand mit sich, aber die Vorteile - explizite Fehlerbehandlung, selbstdokumentierender Code und ein saubererer Kontrollfluss - machen es für jede ernstzunehmende Anwendung lohnenswert.
