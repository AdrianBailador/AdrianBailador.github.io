---
title: "El Result Pattern en C#"
summary: "Aprende a implementar el Result Pattern para un manejo de errores más limpio sin excepciones. Descubre cuándo usarlo, cómo construirlo desde cero e integrarlo con las Minimal APIs de ASP.NET Core."
date: "2026-1-18"
tags: ["csharp", "dotnet", "patterns", "error-handling", "functional-programming", "clean-code", "aspnetcore"]
---

![Result Pattern in C# – por Adrian Bailador Panero](ResultPattern.png)

El manejo de errores puede marcar la diferencia entre código claro y código frágil. Las excepciones son potentes, pero usarlas para fallos de negocio esperados genera código desordenado, flujo de control oculto y sobrecoste de rendimiento. El Result Pattern ofrece una alternativa más limpia: hacer explícito el éxito y el fallo directamente en la firma de tus métodos.

## El problema de usar excepciones como control de flujo

Considera este enfoque habitual:

```csharp
public User GetUserById(int id)
{
    var user = _repository.Find(id);
    if (user is null)
        throw new UserNotFoundException($"User {id} not found");
    return user;
}
```

La persona que llama debe saber de alguna forma que `UserNotFoundException` podría lanzarse. Esta información no es visible en la firma del método, lo que provoca:

- **Flujo de control oculto**: quien llama debe leer los detalles de implementación para saber qué capturar
- **Sobrecoste de rendimiento**: crear una excepción captura el stack trace, lo cual es costoso
- **Intención poco clara**: ¿es un error de programación o un caso de negocio esperado?

## ¿Qué es el Result Pattern?

El Result Pattern encapsula el resultado de una operación en un único objeto que representa éxito (con datos) o fallo (con detalles del error). En lugar de lanzar excepciones, los métodos devuelven un `Result` que quien llama debe gestionar explícitamente.

```csharp
public Result<User> GetUserById(int id)
{
    var user = _repository.Find(id);
    if (user is null)
        return Result<User>.Failure(Error.NotFound("User.NotFound", $"User {id} not found"));
    return Result<User>.Success(user);
}
```

Ahora la firma del método te dice: "esta operación puede fallar, y así es como se gestiona".

## Cuándo usar cada enfoque

| Escenario | Enfoque |
|----------|----------|
| Se pierde la conexión a la base de datos | Excepción |
| Errores del sistema de archivos | Excepción |
| Falta de memoria | Excepción |
| Usuario no encontrado | Result |
| Fallos de validación | Result |
| Violaciones de reglas de negocio | Result |
| Permisos insuficientes | Result |
| Entrada inválida | Result |

**Regla general**: usa excepciones para situaciones verdaderamente excepcionales que no sabes cómo gestionar. Usa Result para fallos esperados que forman parte de la lógica de negocio normal.

## Construyendo el Result Pattern desde cero

Vamos a implementar un Result Pattern robusto paso a paso.

### La clase Error

Primero necesitamos una forma de representar los errores:

```csharp
public sealed record Error(string Code, string Description)
{
    public static readonly Error None = new(string.Empty, string.Empty);

    // Métodos factory para los tipos de error habituales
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

// Errores tipados para una mejor categorización
public sealed record NotFoundError(string Code, string Description) 
    : Error(Code, Description);

public sealed record ValidationError(string Code, string Description) 
    : Error(Code, Description);

public sealed record ConflictError(string Code, string Description) 
    : Error(Code, Description);

public sealed record UnauthorizedError(string Code, string Description) 
    : Error(Code, Description);
```

### La clase Result (sin valor)

Para operaciones que no devuelven datos:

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

    // Conversión implícita de Error a Result
    public static implicit operator Result(Error error) => Failure(error);
}
```

### La clase Result genérica (con valor)

Para operaciones que devuelven datos cuando tienen éxito:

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

    // Conversiones implícitas para una sintaxis más limpia
    public static implicit operator Result<TValue>(TValue value) => Success(value);
    public static implicit operator Result<TValue>(Error error) => Failure(error);
}
```

## Métodos de extensión funcionales

Para evitar `if` anidados, añade extensiones funcionales:

```csharp
public static class ResultExtensions
{
    // Transforma el valor si tiene éxito
    public static Result<TOut> Map<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, TOut> mapper)
    {
        return result.IsSuccess
            ? Result<TOut>.Success(mapper(result.Value))
            : Result<TOut>.Failure(result.Error);
    }

    // Encadena operaciones que devuelven Results
    public static Result<TOut> Bind<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, Result<TOut>> binder)
    {
        return result.IsSuccess
            ? binder(result.Value)
            : Result<TOut>.Failure(result.Error);
    }

    // Gestiona tanto el caso de éxito como el de fallo
    public static TOut Match<TIn, TOut>(
        this Result<TIn> result,
        Func<TIn, TOut> onSuccess,
        Func<Error, TOut> onFailure)
    {
        return result.IsSuccess
            ? onSuccess(result.Value)
            : onFailure(result.Error);
    }

    // Ejecuta una acción en caso de éxito
    public static Result<T> Tap<T>(
        this Result<T> result,
        Action<T> action)
    {
        if (result.IsSuccess)
            action(result.Value);
        return result;
    }

    // Convierte Result en Result<T>
    public static Result<T> ToResult<T>(this Result result, T value)
    {
        return result.IsSuccess
            ? Result<T>.Success(value)
            : Result<T>.Failure(result.Error);
    }
}
```

## Usando el Result Pattern

### Uso básico

```csharp
public class UserService
{
    private readonly IUserRepository _repository;

    public Result<User> GetById(int id)
    {
        var user = _repository.Find(id);
        
        if (user is null)
            return Error.NotFound("User.NotFound", $"User with ID {id} was not found");

        return user; // Conversión implícita a Result<User>.Success
    }

    public Result<User> Create(CreateUserRequest request)
    {
        // Validación
        if (string.IsNullOrWhiteSpace(request.Email))
            return Error.Validation("User.EmailRequired", "Email is required");

        if (_repository.ExistsByEmail(request.Email))
            return Error.Conflict("User.EmailExists", "A user with this email already exists");

        // Crear usuario
        var user = new User(request.Name, request.Email);
        _repository.Add(user);

        return user;
    }
}
```

### Encadenando operaciones con Bind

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

### Usando Match para una gestión limpia

```csharp
var message = userService.GetById(userId).Match(
    onSuccess: user => $"Welcome, {user.Name}!",
    onFailure: error => $"Error: {error.Description}"
);
```

## Integración con las Minimal APIs de ASP.NET Core

El Result Pattern se integra de maravilla con las Minimal APIs y ProblemDetails:

### Método de extensión para respuestas de API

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

### Uso en endpoints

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

## Centralizando los errores de dominio

Mantén todos los errores de dominio en un único lugar para mayor consistencia:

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

El uso queda muy limpio:

```csharp
public Result<User> GetById(int id)
{
    var user = _repository.Find(id);
    return user is null 
        ? DomainErrors.User.NotFound(id) 
        : user;
}
```

## Librerías de terceros

Si prefieres no construir tu propia implementación, considera estas librerías:

### FluentResults

```csharp
// Instalar: dotnet add package FluentResults

Result<User> result = Result.Ok(user);
Result<User> failure = Result.Fail<User>("User not found");

// Encadenado
var final = await Result.Try(async () => await GetUserAsync())
    .Bind(user => ValidateUser(user))
    .Map(user => new UserDto(user));
```

### CSharpFunctionalExtensions

```csharp
// Instalar: dotnet add package CSharpFunctionalExtensions

Result<User> result = Result.Success(user);
Result<User> failure = Result.Failure<User>("User not found");

// Envuelve excepciones automáticamente
var result = await Result.Try(async () => await _api.CallAsync());
```

## Buenas prácticas

### Mantenlo en la capa de negocio

Usa el Result Pattern en tu capa de servicio/dominio. No lo uses en los repositorios (deja que lancen excepciones para errores de base de datos) ni en los controladores (conviértelo en respuestas HTTP).

```
Repository (lanza excepciones) 
    → Service (devuelve Results) 
        → Controller/Endpoint (convierte a HTTP)
```

### No lo uses en exceso

No todos los métodos necesitan devolver un Result. Las consultas simples que no deberían fallar pueden devolver valores directamente:

```csharp
// Esto está bien - no se necesita Result
public string GetUserDisplayName(User user) => $"{user.FirstName} {user.LastName}";
```

### Fallar rápido en desarrollo

Considera añadir un helper para escenarios de desarrollo:

```csharp
public static T GetValueOrThrow<T>(this Result<T> result)
{
    if (result.IsFailure)
        throw new InvalidOperationException($"Result failed: {result.Error.Description}");
    return result.Value;
}
```

### Validar varios campos

Para validaciones con múltiples errores:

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

## Conclusión

El Result Pattern aporta claridad al manejo de errores al hacer explícitos los fallos en la firma de los métodos. No sustituye a las excepciones: las complementa para gestionar con elegancia los fallos de negocio esperados.

Puntos clave:

- Usa excepciones para situaciones verdaderamente excepcionales (fallos de I/O, estado corrupto)
- Usa Result para fallos esperados (validación, no encontrado, reglas de negocio)
- Centraliza las definiciones de error para mantener la consistencia
- Usa métodos de extensión (Map, Bind, Match) para un encadenado limpio
- Intégralo con ASP.NET Core usando ProblemDetails para las respuestas de la API

El Result Pattern añade algo de ceremonia, pero sus beneficios —manejo de errores explícito, código autodocumentado y un flujo de control más limpio— lo hacen valioso para cualquier aplicación seria.
