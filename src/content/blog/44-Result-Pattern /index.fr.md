---
title: "Le Result Pattern en C#"
summary: "Apprenez à implémenter le Result Pattern pour une gestion des erreurs plus propre, sans exceptions. Découvrez quand l'utiliser, comment le construire de zéro, et comment l'intégrer avec les Minimal API d'ASP.NET Core."
date: "2026-1-18"
tags: ["csharp", "dotnet", "patterns", "error-handling", "functional-programming", "clean-code", "aspnetcore"]
---

![Result Pattern in C# – par Adrian Bailador Panero](ResultPattern.png)

La gestion des erreurs peut faire ou défaire la clarté et la fiabilité de votre code. Les exceptions sont puissantes, mais les utiliser pour des échecs métier attendus produit du code encombré, un flux de contrôle caché et un surcoût de performance. Le Result Pattern propose une alternative plus propre : rendre le succès et l'échec explicites directement dans la signature de vos méthodes.

## Le problème des exceptions comme contrôle de flux

Prenons cette approche courante :

```csharp
public User GetUserById(int id)
{
    var user = _repository.Find(id);
    if (user is null)
        throw new UserNotFoundException($"User {id} not found");
    return user;
}
```

L'appelant doit savoir d'une manière ou d'une autre que `UserNotFoundException` peut être levée. Cette information n'apparaît pas dans la signature de la méthode, ce qui entraîne :

- **Un flux de contrôle caché** : l'appelant doit lire les détails d'implémentation pour savoir quoi intercepter
- **Un surcoût de performance** : la création d'une exception capture la pile d'appels, ce qui est coûteux
- **Une intention ambiguë** : s'agit-il d'une erreur de programmation ou d'un cas métier attendu ?

## Qu'est-ce que le Result Pattern ?

Le Result Pattern encapsule le résultat d'une opération dans un objet unique représentant soit un succès (avec des données), soit un échec (avec le détail de l'erreur). Plutôt que de lever des exceptions, les méthodes renvoient un `Result` que l'appelant doit traiter explicitement.

```csharp
public Result<User> GetUserById(int id)
{
    var user = _repository.Find(id);
    if (user is null)
        return Result<User>.Failure(Error.NotFound("User.NotFound", $"User {id} not found"));
    return Result<User>.Success(user);
}
```

Désormais, la signature de la méthode vous dit : « cette opération peut échouer, et voici comment le gérer ».

## Quand utiliser chaque approche

| Scénario | Approche |
|----------|----------|
| Perte de connexion à la base de données | Exception |
| Erreurs du système de fichiers | Exception |
| Mémoire insuffisante | Exception |
| Utilisateur non trouvé | Result |
| Échecs de validation | Result |
| Violations de règles métier | Result |
| Permissions insuffisantes | Result |
| Entrée invalide | Result |

**Règle générale** : utilisez les exceptions pour les situations vraiment exceptionnelles que vous ne savez pas gérer. Utilisez Result pour les échecs attendus qui font partie de la logique métier normale.

## Construire le Result Pattern de zéro

Implémentons un Result Pattern robuste, étape par étape.

### La classe Error

Commençons par représenter les erreurs :

```csharp
public sealed record Error(string Code, string Description)
{
    public static readonly Error None = new(string.Empty, string.Empty);

    // Méthodes factory pour les types d'erreurs courants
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

// Erreurs typées pour une meilleure catégorisation
public sealed record NotFoundError(string Code, string Description) 
    : Error(Code, Description);

public sealed record ValidationError(string Code, string Description) 
    : Error(Code, Description);

public sealed record ConflictError(string Code, string Description) 
    : Error(Code, Description);

public sealed record UnauthorizedError(string Code, string Description) 
    : Error(Code, Description);
```

### La classe Result (sans valeur)

Pour les opérations qui ne renvoient pas de données :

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

    // Conversion implicite de Error vers Result
    public static implicit operator Result(Error error) => Failure(error);
}
```

### La classe Result générique (avec valeur)

Pour les opérations qui renvoient des données en cas de succès :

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

    // Conversions implicites pour une syntaxe plus propre
    public static implicit operator Result<TValue>(TValue value) => Success(value);
    public static implicit operator Result<TValue>(Error error) => Failure(error);
}
```

## Méthodes d'extension fonctionnelles

Pour éviter les `if` imbriqués, ajoutez des extensions fonctionnelles :

```csharp
public static class ResultExtensions
{
    // Transforme la valeur en cas de succès
    public static Result<TOut> Map<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, TOut> mapper)
    {
        return result.IsSuccess
            ? Result<TOut>.Success(mapper(result.Value))
            : Result<TOut>.Failure(result.Error);
    }

    // Enchaîne des opérations qui renvoient des Results
    public static Result<TOut> Bind<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, Result<TOut>> binder)
    {
        return result.IsSuccess
            ? binder(result.Value)
            : Result<TOut>.Failure(result.Error);
    }

    // Gère à la fois le cas de succès et d'échec
    public static TOut Match<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, TOut> onSuccess,
        Func<Error, TOut> onFailure)
    {
        return result.IsSuccess
            ? onSuccess(result.Value)
            : onFailure(result.Error);
    }

    // Exécute une action en cas de succès
    public static Result<T> Tap<T>(
        this Result<T> result,
        Action<T> action)
    {
        if (result.IsSuccess)
            action(result.Value);
        return result;
    }

    // Convertit Result en Result<T>
    public static Result<T> ToResult<T>(this Result result, T value)
    {
        return result.IsSuccess
            ? Result<T>.Success(value)
            : Result<T>.Failure(result.Error);
    }
}
```

## Utiliser le Result Pattern

### Utilisation basique

```csharp
public class UserService
{
    private readonly IUserRepository _repository;

    public Result<User> GetById(int id)
    {
        var user = _repository.Find(id);
        
        if (user is null)
            return Error.NotFound("User.NotFound", $"User with ID {id} was not found");

        return user; // Conversion implicite vers Result<User>.Success
    }

    public Result<User> Create(CreateUserRequest request)
    {
        // Validation
        if (string.IsNullOrWhiteSpace(request.Email))
            return Error.Validation("User.EmailRequired", "Email is required");

        if (_repository.ExistsByEmail(request.Email))
            return Error.Conflict("User.EmailExists", "A user with this email already exists");

        // Créer l'utilisateur
        var user = new User(request.Name, request.Email);
        _repository.Add(user);

        return user;
    }
}
```

### Enchaîner des opérations avec Bind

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

### Utiliser Match pour une gestion propre

```csharp
var message = userService.GetById(userId).Match(
    onSuccess: user => $"Welcome, {user.Name}!",
    onFailure: error => $"Error: {error.Description}"
);
```

## Intégration avec les Minimal API d'ASP.NET Core

Le Result Pattern s'intègre remarquablement bien avec les Minimal API et ProblemDetails :

### Méthode d'extension pour les réponses d'API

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

### Utilisation dans les endpoints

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

## Centraliser les erreurs de domaine

Regroupez toutes vos erreurs de domaine dans un seul endroit pour plus de cohérence :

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

L'usage devient très propre :

```csharp
public Result<User> GetById(int id)
{
    var user = _repository.Find(id);
    return user is null 
        ? DomainErrors.User.NotFound(id) 
        : user;
}
```

## Bibliothèques tierces

Si vous préférez ne pas construire votre propre implémentation, envisagez ces bibliothèques :

### FluentResults

```csharp
// Installer : dotnet add package FluentResults

Result<User> result = Result.Ok(user);
Result<User> failure = Result.Fail<User>("User not found");

// Enchaînement
var final = await Result.Try(async () => await GetUserAsync())
    .Bind(user => ValidateUser(user))
    .Map(user => new UserDto(user));
```

### CSharpFunctionalExtensions

```csharp
// Installer : dotnet add package CSharpFunctionalExtensions

Result<User> result = Result.Success(user);
Result<User> failure = Result.Failure<User>("User not found");

// Encapsule automatiquement les exceptions
var result = await Result.Try(async () => await _api.CallAsync());
```

## Bonnes pratiques

### Gardez-le dans la couche métier

Utilisez le Result Pattern dans votre couche service/domaine. Ne l'utilisez pas dans les repositories (laissez-les lever des exceptions pour les erreurs de base de données) ni dans les contrôleurs (convertissez-le en réponses HTTP).

```
Repository (lève des exceptions) 
    → Service (renvoie des Results) 
        → Controller/Endpoint (convertit en HTTP)
```

### Ne l'utilisez pas à outrance

Toutes les méthodes n'ont pas besoin de renvoyer un Result. Les requêtes simples qui ne devraient pas échouer peuvent renvoyer directement des valeurs :

```csharp
// C'est correct - pas besoin de Result
public string GetUserDisplayName(User user) => $"{user.FirstName} {user.LastName}";
```

### Échouer rapidement en développement

Envisagez d'ajouter un helper pour les scénarios de développement :

```csharp
public static T GetValueOrThrow<T>(this Result<T> result)
{
    if (result.IsFailure)
        throw new InvalidOperationException($"Result failed: {result.Error.Description}");
    return result.Value;
}
```

### Valider plusieurs champs

Pour une validation avec plusieurs erreurs :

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

## Conclusion

Le Result Pattern apporte de la clarté à la gestion des erreurs en rendant les échecs explicites dans la signature des méthodes. Il ne remplace pas les exceptions : il les complète pour gérer avec élégance les échecs métier attendus.

Points clés à retenir :

- Utilisez les exceptions pour les situations vraiment exceptionnelles (échecs d'I/O, état corrompu)
- Utilisez Result pour les échecs attendus (validation, non trouvé, règles métier)
- Centralisez les définitions d'erreurs pour plus de cohérence
- Utilisez des méthodes d'extension (Map, Bind, Match) pour un enchaînement propre
- Intégrez avec ASP.NET Core en utilisant ProblemDetails pour les réponses d'API

Le Result Pattern ajoute un peu de cérémonie, mais ses bénéfices — gestion d'erreurs explicite, code auto-documenté et flux de contrôle plus propre — en font un choix pertinent pour toute application sérieuse.
