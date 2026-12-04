---
title: "Lo que tus excepciones de .NET le están contando a los atacantes (y cómo evitarlo)"
summary: "Las excepciones sin gestionar en las APIs de .NET exponen stack traces, esquemas de base de datos y rutas internas a quien esté observando. Aprende a implementar un manejo de errores seguro en ASP.NET Core para proteger tu aplicación sin sacrificar la observabilidad."
date: "2026-03-20"
tags: ["dotnet", "csharp", "security", "aspnetcore", "error-handling", "best-practices", "api"]
---

![Lo que tus excepciones de .NET le están contando a los atacantes (y cómo evitarlo) – por Adrian Bailador Panero](Exceptions.png)

Cómo las excepciones sin gestionar filtran stack traces, connection strings y la arquitectura interna — y cómo solucionarlo correctamente en ASP.NET Core.

---

## Introducción: la excepción que se convierte en un mapa

Imagina que estás construyendo una API. Un desarrollador olvida gestionar un caso límite, y una petición dispara una excepción sin gestionar. ¿Qué ve quien hizo la llamada?

En un proyecto de ASP.NET Core por defecto en modo desarrollo, ve algo así:

```
System.NullReferenceException: Object reference not set to an instance of an object.
   at MyApi.Services.OrderService.GetOrderAsync(Int32 id)
      in /home/runner/work/MyApi/src/Services/OrderService.cs:line 47
   at MyApi.Controllers.OrdersController.GetOrder(Int32 id)
      in /home/runner/work/MyApi/src/Controllers/OrdersController.cs:line 23
   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor...

ConnectionString: Server=prod-db.internal;Database=orders;User=sa;Password=Sup3rS3cr3t!
```

Esa respuesta le acaba de contar a un atacante:
- Tu estructura interna de carpetas y la disposición del proyecto
- La clase y el método exactos donde ocurrió el error
- El hostname de tu servidor de base de datos
- Las credenciales de tu base de datos

Esto no es hipotético. Las respuestas de error son una de las fuentes más comunes de divulgación de información en APIs web — y una de las más fáciles de solucionar.

---

## Qué aprenden los atacantes de tus excepciones

Distintos tipos de excepciones filtran distintos tipos de información. Entender qué se expone ayuda a priorizar qué solucionar primero.

### Stack traces — tu arquitectura interna

Un stack trace revela la cadena exacta de llamadas dentro de tu aplicación. Los atacantes usan esto para entender cómo está estructurado tu código, qué librerías usas y dónde buscar vulnerabilidades conocidas.

```
System.Data.SqlClient.SqlException: Invalid column name 'user_id'.
   at System.Data.SqlClient.SqlConnection.OnError(...)
   at MyApi.Repositories.UserRepository.FindByEmailAsync(String email)
   at MyApi.Services.AuthService.LoginAsync(LoginRequest request)
```

Con esta única excepción, un atacante ya sabe:
- Que usas SQL Server (`SqlClient`)
- Que hay una columna llamada `user_id` — útil para intentos de inyección SQL
- Que tu flujo de autenticación pasa por `AuthService.LoginAsync`

### Errores de base de datos — tu esquema

Las excepciones de base de datos son particularmente peligrosas porque exponen nombres de tablas, nombres de columnas y, a veces, la consulta exacta que falló.

```
Microsoft.EntityFrameworkCore.DbUpdateException:
An error occurred while saving the entity changes.
Table 'orders_db.dbo.CustomerPayments' doesn't exist.
```

Los nombres de tablas y de bases de datos se le entregan al atacante en bandeja de plata.

### Errores de validación — tus reglas de negocio

Incluso errores de validación aparentemente inofensivos pueden exponer lógica interna:

```
FluentValidation.ValidationException:
  -- OrderId: Order ID must be between 100000 and 999999. Severity: Error
  -- CustomerId: Customer must have a verified account with status 'Premium' or 'Enterprise'.
```

Ahora el atacante conoce tus rangos de ID, tus niveles de cuenta y los valores de estado que tu sistema usa internamente.

---

## La solución: middleware global de gestión de excepciones

El paso más importante es asegurarte de que ninguna excepción sin procesar llegue nunca al cliente en producción. ASP.NET Core ofrece dos formas limpias de conseguirlo.

### Opción 1: UseExceptionHandler (integrado)

Para la mayoría de APIs, el `UseExceptionHandler` integrado es el punto de partida correcto:

```csharp
// Program.cs
if (app.Environment.IsDevelopment())
{
    app.UseDeveloperExceptionPage(); // Detalles completos solo en desarrollo
}
else
{
    app.UseExceptionHandler("/error"); // Respuesta segura en producción
}
```

Añade un endpoint de error dedicado:

```csharp
[ApiController]
public class ErrorController : ControllerBase
{
    [Route("/error")]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult HandleError()
    {
        return Problem(
            title: "An unexpected error occurred.",
            statusCode: StatusCodes.Status500InternalServerError
        );
    }
}
```

Esto devuelve una respuesta estandarizada RFC 7807 Problem Details sin ninguna información interna:

```json
{
  "type": "https://tools.ietf.org/html/rfc7807",
  "title": "An unexpected error occurred.",
  "status": 500
}
```

### Opción 2: middleware personalizado (más control)

Para tener más control sobre el logging, los correlation IDs y la forma de la respuesta, escribe tu propio middleware:

```csharp
public class ExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;

    public ExceptionHandlingMiddleware(
        RequestDelegate next,
        ILogger<ExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (Exception ex)
        {
            await HandleExceptionAsync(context, ex);
        }
    }

    private async Task HandleExceptionAsync(HttpContext context, Exception exception)
    {
        var correlationId = context.TraceIdentifier;

        // Registra la excepción completa internamente — nunca pierdas observabilidad
        _logger.LogError(exception,
            "Unhandled exception. CorrelationId: {CorrelationId}, Path: {Path}",
            correlationId,
            context.Request.Path);

        var (statusCode, title) = exception switch
        {
            UnauthorizedAccessException => (401, "Unauthorised."),
            KeyNotFoundException        => (404, "Resource not found."),
            ArgumentException           => (400, "Invalid request."),
            _                           => (500, "An unexpected error occurred.")
        };

        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/problem+json";

        // Devuelve una respuesta segura — el correlation ID permite que soporte localice el error real
        var problem = new
        {
            type    = "https://httpstatuses.com/" + statusCode,
            title   = title,
            status  = statusCode,
            traceId = correlationId   // Safe: links to logs without exposing details
        };

        await context.Response.WriteAsJsonAsync(problem);
    }
}
```

Regístralo en `Program.cs` — antes de cualquier otro middleware:

```csharp
app.UseMiddleware<ExceptionHandlingMiddleware>();
```

El `correlationId` en la respuesta es la idea clave aquí: el cliente obtiene una referencia que puede dar a soporte, mientras que tú puedes buscar la excepción completa en tus logs. Sin fuga de información, con observabilidad total.

### Opción 3: IExceptionHandler (ASP.NET Core 8+ — el enfoque moderno)

Si estás en .NET 8 o posterior, no escribas middleware desde cero. La interfaz `IExceptionHandler` es la forma limpia y oficialmente soportada de gestionar excepciones de forma global:

```csharp
public class GlobalExceptionHandler : IExceptionHandler
{
    private readonly ILogger<GlobalExceptionHandler> _logger;

    public GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger)
    {
        _logger = logger;
    }

    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        var correlationId = httpContext.TraceIdentifier;

        _logger.LogError(exception,
            "Unhandled exception. CorrelationId: {CorrelationId}, Path: {Path}",
            correlationId,
            httpContext.Request.Path);

        var (statusCode, title) = exception switch
        {
            UnauthorizedAccessException => (401, "Unauthorised."),
            KeyNotFoundException        => (404, "Resource not found."),
            ArgumentException           => (400, "Invalid request."),
            _                           => (500, "An unexpected error occurred.")
        };

        httpContext.Response.StatusCode = statusCode;

        var problem = new ProblemDetails
        {
            Title  = title,
            Status = statusCode,
            Extensions = { ["traceId"] = correlationId }
        };

        await httpContext.Response.WriteAsJsonAsync(problem, cancellationToken);

        // Devuelve true = la excepción está gestionada, el pipeline se detiene aquí
        // Devuelve false = pasa al siguiente handler de la cadena
        return true;
    }
}
```

Regístralo en `Program.cs`:

```csharp
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();

// ...

app.UseExceptionHandler();
```

Puedes registrar **varios handlers** en orden — útil cuando quieres handlers distintos para excepciones de dominio frente a errores inesperados:

```csharp
builder.Services.AddExceptionHandler<DomainExceptionHandler>();   // gestiona primero
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();   // de respaldo
```

Si un handler devuelve `false` desde `TryHandleAsync`, el siguiente handler registrado tiene su oportunidad. Esto te da una cadena de responsabilidad limpia, sin árboles de if/else desordenados en una sola clase de middleware. Para proyectos nuevos en .NET 8+, este es el enfoque a seguir.

---

## Problem Details: la forma estándar de devolver errores

ASP.NET Core 7+ tiene soporte integrado para RFC 7807 Problem Details. Úsalo en lugar de crear tu propio formato de respuesta de error:

```csharp
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = context =>
    {
        // Añade el correlation ID a cada respuesta de problema
        context.ProblemDetails.Extensions["traceId"] =
            context.HttpContext.TraceIdentifier;

        // Nunca incluyas detalles de la excepción en producción
        context.ProblemDetails.Extensions.Remove("exception");
    };
});

// In Program.cs
app.UseExceptionHandler();
app.UseStatusCodePages();
```

Para excepciones de dominio personalizadas, crea respuestas de Problem Details específicas:

```csharp
public class OrderNotFoundException : Exception
{
    public int OrderId { get; }
    public OrderNotFoundException(int orderId)
        : base($"Order {orderId} was not found.")
    {
        OrderId = orderId;
    }
}
```

```csharp
// En tu exception handler
if (exception is OrderNotFoundException notFound)
{
    return TypedResults.Problem(
        title: "Order not found.",
        detail: $"No order with ID {notFound.OrderId} exists.",  // Safe — no internal details
        statusCode: 404
    );
}
```

---

## Registrar excepciones de forma segura

Arreglar la respuesta es solo la mitad del trabajo. La otra mitad es asegurarte de que no estás registrando datos sensibles por accidente.

### Qué NO registrar

```csharp
// ❌ Registra el cuerpo completo de la petición — puede contener contraseñas, números de tarjeta, PII
_logger.LogError("Request failed: {Request}", JsonSerializer.Serialize(request));

// ❌ Registra la connection string desde el mensaje de la excepción
_logger.LogError("DB error: {Message}", exception.Message);

// ❌ Registra tokens de autenticación
_logger.LogInformation("User authenticated with token: {Token}", token);

// ❌ La interpolación de strings evita el structured logging — si user.ToString()
//    incluye accidentalmente un hash de contraseña o un campo sensible, se filtra a tus logs
_logger.LogError($"Error processing user {user}");
```

### Qué registrar en su lugar

```csharp
// ✅ Registra el objeto de la excepción — el structured logging lo gestiona de forma segura
_logger.LogError(exception, "Order processing failed for OrderId: {OrderId}", orderId);

// ✅ Usa siempre plantillas de mensaje, nunca interpolación de strings
//    Esto registra el valor de UserId, no el objeto completo
_logger.LogWarning("Authentication failed for UserId: {UserId}", user.Id);

// ✅ Registra que había datos sensibles presentes, no su valor
_logger.LogInformation("Payment processed. CardLastFour: {Last4}", card.LastFour);
```

> **Por qué la interpolación de strings es peligrosa en los logs:** Cuando escribes `_logger.LogError($"Error for {user}")`, el objeto `user` completo se serializa mediante `ToString()` antes de que el logger lo vea siquiera. Si la sobrescritura de `ToString()` de tu modelo (o un serializador JSON por defecto) incluye un hash de contraseña, una API key o un token de sesión, ese valor termina en tu almacén de logs en texto plano. El structured logging con plantillas de mensaje (`{UserId}`) pasa el valor como un parámetro tipado — tú controlas exactamente qué se captura.

### Filtrar propiedades sensibles en Serilog

Si usas Serilog, usa políticas de destructuring para redactar automáticamente los campos sensibles:

```csharp
Log.Logger = new LoggerConfiguration()
    .Destructure.ByTransforming<LoginRequest>(r => new
    {
        r.Email,
        Password = "***REDACTED***"
    })
    .WriteTo.Console()
    .CreateLogger();
```

---

## Validar la entrada antes de que lance una excepción

Muchas fugas de información basadas en excepciones empiezan con entradas sin validar. Si validas correctamente en el límite, las excepciones peligrosas nunca llegan a lanzarse.

```csharp
// ❌ Lanza SqlException con detalles del esquema si la entrada es maliciosa
public async Task<Order> GetOrderAsync(string rawId)
{
    var id = int.Parse(rawId); // lanza FormatException con la entrada sin procesar
    return await _db.Orders.FindAsync(id);
}

// ✅ Valida en el límite — la excepción nunca llega a la capa de base de datos
public async Task<IActionResult> GetOrder([FromRoute] int id)
{
    if (id <= 0)
        return BadRequest(new { error = "Invalid order ID." });

    var order = await _orderService.GetOrderAsync(id);
    return order is null ? NotFound() : Ok(order);
}
```

Para validaciones complejas, usa FluentValidation y devuelve errores estructurados sin exponer las reglas internas:

```csharp
public class CreateOrderValidator : AbstractValidator<CreateOrderRequest>
{
    public CreateOrderValidator()
    {
        RuleFor(x => x.ProductId)
            .GreaterThan(0)
            .WithMessage("Invalid product.");   // Genérico — no revela los rangos de ID

        RuleFor(x => x.Quantity)
            .InclusiveBetween(1, 100)
            .WithMessage("Quantity must be between 1 and 100.");
    }
}
```

---

## Ocultar información del servidor y la tecnología

Más allá de las excepciones, ASP.NET Core filtra información por defecto a través de las cabeceras HTTP de respuesta. Elimínalas:

```csharp
// Program.cs — elimina la cabecera Server
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
});
```

Elimina también la cabecera `X-Powered-By` si estás detrás de IIS:

```xml
<!-- web.config -->
<system.webServer>
  <httpProtocol>
    <customHeaders>
      <remove name="X-Powered-By" />
    </customHeaders>
  </httpProtocol>
</system.webServer>
```

Y nunca expongas la versión de ASP.NET Core en las respuestas de error. Verifica esto con tu gestor de errores de producción:

```csharp
// ❌ Revela la versión del framework
context.Response.Headers["X-AspNet-Version"] = Environment.Version.ToString();

// ✅ Elimínala por completo
context.Response.Headers.Remove("X-AspNet-Version");
```

---

## Configuración específica por entorno

El error más común es desplegar accidentalmente con `ASPNETCORE_ENVIRONMENT=Development` en producción. Esto activa la developer exception page, que muestra stack traces completos.

Bloquea esto de forma explícita:

```csharp
// Program.cs — comprobación explícita, no confianza implícita
if (!app.Environment.IsProduction())
{
    app.UseDeveloperExceptionPage();
}
else
{
    app.UseExceptionHandler();
    app.UseHsts();
}
```

Y verifícalo en tu pipeline de CI/CD. En GitHub Actions:

```yaml
- name: Verify production environment
  run: |
    if [ "$ASPNETCORE_ENVIRONMENT" = "Development" ]; then
      echo "ERROR: Cannot deploy with Development environment"
      exit 1
    fi
  env:
    ASPNETCORE_ENVIRONMENT: ${{ vars.ASPNETCORE_ENVIRONMENT }}
```

---

## Errores comunes y cómo evitarlos

**Mostrar stack traces en producción**
Este es el problema más crítico. Configura siempre `UseExceptionHandler` o un middleware personalizado para producción. Usa `IHostEnvironment.IsProduction()` — nunca te bases en `#if DEBUG` para decisiones de seguridad.

---

**Devolver los mensajes de excepción directamente a los clientes**
Nunca hagas `return BadRequest(exception.Message)`. Los mensajes de excepción están escritos para desarrolladores, no para clientes. A menudo contienen rutas internas, fragmentos de SQL o valores de configuración. Devuelve siempre un mensaje que hayas escrito tú explícitamente.

```csharp
// ❌
return BadRequest(ex.Message);

// ✅
return BadRequest("The request could not be processed. Please check your input.");
```

---

**Capturar y silenciar excepciones sin más**
Ocultar excepciones sin registrarlas destruye tu capacidad de depurar problemas en producción.

```csharp
// ❌ La excepción desaparece — nunca sabrás que esto ocurrió
try { await ProcessOrderAsync(order); }
catch (Exception) { }

// ✅ Regístrala y luego decide cómo responder
try { await ProcessOrderAsync(order); }
catch (Exception ex)
{
    _logger.LogError(ex, "Failed to process order {OrderId}", order.Id);
    throw; // o devuelve una respuesta de error segura
}
```

---

**Filtrar IDs internos en los mensajes de error**
Evita devolver identificadores internos (IDs autoincrementales, GUIDs de sistemas internos) en los mensajes de error. Ayudan a los atacantes a enumerar recursos.

```csharp
// ❌ Confirma que el recurso existe y revela el formato interno del ID
return NotFound($"Order with ID {id} not found in database.");

// ✅ Genérico — no revela nada
return NotFound();
```

---

**Usar `Environment.StackTrace` en respuestas o logs**
A veces los desarrolladores incluyen manualmente `Environment.StackTrace` en mensajes de log o en respuestas de error mientras depuran un problema complicado — y se olvidan de quitarlo. Esto es tan peligroso como que una excepción sin gestionar llegue al cliente: expone la pila de llamadas completa, las rutas de archivos y los números de línea.

```csharp
// ❌ Nunca incluyas Environment.StackTrace en respuestas HTTP
return StatusCode(500, new {
    error = "Something went wrong",
    stack = Environment.StackTrace  // Se envía el stack trace completo al cliente
});

// ❌ Registrarlo es más seguro, pero igualmente filtra la estructura interna a tu almacén de logs
_logger.LogError("Error occurred. Stack: {Stack}", Environment.StackTrace);

// ✅ En su lugar, registra el objeto de la excepción — incluye el stack trace
//    de forma estructurada, acotado a la excepción real que se lanzó
_logger.LogError(exception, "Unhandled error processing order {OrderId}", orderId);
```

El objeto de excepción pasado a `_logger.LogError(exception, ...)` captura el stack trace como un campo estructurado en tu almacén de logs. Obtienes contexto completo sin concatenar strings manualmente — y nunca termina por accidente en una respuesta HTTP.

---

**Respuestas de error distintas para usuarios válidos frente a inválidos**
Si tu API devuelve mensajes de error distintos para «usuario no encontrado» frente a «contraseña incorrecta», los atacantes pueden enumerar nombres de usuario válidos. Usa respuestas idénticas:

```csharp
// ❌ Revela si el email existe
if (user is null) return Unauthorized("Email address not registered.");
if (!VerifyPassword(user, request.Password)) return Unauthorized("Incorrect password.");

// ✅ El mismo mensaje en ambos casos
if (user is null || !VerifyPassword(user, request.Password))
    return Unauthorized("Invalid credentials.");
```

> **No olvides los ataques de temporización (timing attacks).** Los mensajes idénticos no bastan por sí solos. Si validar un usuario que no existe tarda 2 ms (una comprobación rápida de null) y validar una contraseña incorrecta tarda 200 ms (una comparación de hash bcrypt), un atacante puede seguir enumerando emails válidos midiendo los tiempos de respuesta — incluso sin leer el cuerpo del mensaje. Usa una verificación ficticia de tiempo constante para igualar el tiempo de respuesta, exista o no el usuario:
>
> ```csharp
> var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == request.Email);
>
> // Ejecuta siempre la comparación de hash — incluso para usuarios que no existen
> // Esto garantiza que el tiempo de respuesta sea el mismo exista o no el usuario
> var passwordValid = user is not null
>     ? VerifyPassword(user.PasswordHash, request.Password)
>     : BCrypt.Verify(request.Password, _dummyHash); // comprobación ficticia de tiempo constante
>
> if (user is null || !passwordValid)
>     return Unauthorized("Invalid credentials.");
> ```
>
> Esta es una técnica más avanzada, pero cierra la brecha entre «mensajes seguros» y «autenticación verdaderamente segura».

---

## Buenas prácticas

- **Nunca expongas stack traces en producción.** Configura `UseExceptionHandler` antes de desplegar — está desactivado por defecto en entornos no Development solo si lo configuras así.
- **Devuelve Problem Details (RFC 7807)** para todas las respuestas de error. Es un formato estándar que los clientes pueden gestionar de forma genérica.
- **Incluye siempre un correlation/trace ID** en las respuestas de error. Permite que los clientes reporten errores a soporte sin exponer detalles internos.
- **Registra la excepción completa internamente** — nunca sacrifiques la observabilidad por la seguridad. El objetivo es ocultar detalles a los clientes, no a tu propia monitorización.
- **Valida toda la entrada en el límite.** La mayoría de las fugas de información empiezan con datos sin validar que llegan a capas que no estaban diseñadas para gestionarlos.
- **Usa mensajes de error idénticos** para los fallos de autenticación, para evitar la enumeración de nombres de usuario.
- **Elimina las cabeceras del servidor** (`Server`, `X-Powered-By`, `X-AspNet-Version`) de todas las respuestas.
- **Audita tus respuestas de error en staging** antes de cada release. Ejecuta tu API contra una herramienta como OWASP ZAP y comprueba qué detalles de error se filtran.

---

## Conclusión

Las excepciones no son solo una cuestión de fiabilidad — son una frontera de seguridad. Cada excepción sin gestionar que llega a un cliente es una vulnerabilidad potencial de divulgación de información. Los stack traces, los esquemas de base de datos, las rutas internas y las connection strings se convierten en inteligencia para el atacante cuando se filtran a través de las respuestas de error.

Las soluciones son sencillas: middleware global de excepciones, respuestas Problem Details, structured logging con redacción, y configuración específica por entorno. Nada de esto requiere un especialista en seguridad — es una práctica estándar de desarrollo en ASP.NET Core que todo equipo debería tener implementada antes de salir a producción.

El objetivo es simple: tus logs deberían tenerlo todo, tus clientes no deberían tener nada que no necesitaran saber.
