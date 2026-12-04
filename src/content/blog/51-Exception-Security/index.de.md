---
title: "Was Ihre .NET-Exceptions Angreifern verraten (und wie Sie das verhindern)"
summary: "Unbehandelte Exceptions in .NET-APIs legen Stack Traces, Datenbankschemata und interne Pfade gegenüber jedem offen, der mitliest. Erfahren Sie, wie Sie in ASP.NET Core sichere Fehlerbehandlung implementieren, ohne auf Observability zu verzichten."
date: "2026-03-20"
tags: ["dotnet", "csharp", "security", "aspnetcore", "error-handling", "best-practices", "api"]
---

![Was Ihre .NET-Exceptions Angreifern verraten (und wie Sie das verhindern) – von Adrian Bailador Panero](Exceptions.png)

Wie unbehandelte Exceptions Stack Traces, Connection Strings und die interne Architektur offenlegen — und wie man das in ASP.NET Core richtig behebt.

---

## Einleitung: Die Exception, die zum Lageplan wird

Stellen Sie sich vor, Sie bauen eine API. Ein Entwickler vergisst, einen Grenzfall zu behandeln, und eine Anfrage löst eine unbehandelte Exception aus. Was sieht der Aufrufer?

In einem Standard-ASP.NET-Core-Projekt im Entwicklungsmodus sieht er etwa Folgendes:

```
System.NullReferenceException: Object reference not set to an instance of an object.
   at MyApi.Services.OrderService.GetOrderAsync(Int32 id)
      in /home/runner/work/MyApi/src/Services/OrderService.cs:line 47
   at MyApi.Controllers.OrdersController.GetOrder(Int32 id)
      in /home/runner/work/MyApi/src/Controllers/OrdersController.cs:line 23
   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor...

ConnectionString: Server=prod-db.internal;Database=orders;User=sa;Password=Sup3rS3cr3t!
```

Diese Antwort hat einem Angreifer gerade Folgendes verraten:
- Ihre interne Ordnerstruktur und den Projektaufbau
- Die genaue Klasse und Methode, in der der Fehler aufgetreten ist
- Den Hostnamen Ihres Datenbankservers
- Ihre Datenbank-Zugangsdaten

Das ist nicht hypothetisch. Fehlerantworten sind eine der häufigsten Quellen für Informationsoffenlegung in Web-APIs — und eine der am leichtesten zu behebenden.

---

## Was Angreifer aus Ihren Exceptions lernen

Verschiedene Arten von Exceptions legen unterschiedliche Arten von Informationen offen. Zu verstehen, was dabei offengelegt wird, hilft bei der Priorisierung.

### Stack Traces — Ihre interne Architektur

Ein Stack Trace zeigt die genaue Aufrufkette innerhalb Ihrer Anwendung. Angreifer nutzen das, um zu verstehen, wie Ihr Code strukturiert ist, welche Bibliotheken Sie verwenden und wo nach bekannten Schwachstellen zu suchen ist.

```
System.Data.SqlClient.SqlException: Invalid column name 'user_id'.
   at System.Data.SqlClient.SqlConnection.OnError(...)
   at MyApi.Repositories.UserRepository.FindByEmailAsync(String email)
   at MyApi.Services.AuthService.LoginAsync(LoginRequest request)
```

Aus dieser einzigen Exception weiß ein Angreifer jetzt:
- Dass Sie SQL Server verwenden (`SqlClient`)
- Dass eine Spalte `user_id` heißt — nützlich für SQL-Injection-Versuche
- Dass Ihr Authentifizierungsfluss über `AuthService.LoginAsync` läuft

### Datenbankfehler — Ihr Schema

Datenbank-Exceptions sind besonders gefährlich, weil sie Tabellennamen, Spaltennamen und manchmal die genaue fehlgeschlagene Abfrage offenlegen.

```
Microsoft.EntityFrameworkCore.DbUpdateException:
An error occurred while saving the entity changes.
Table 'orders_db.dbo.CustomerPayments' doesn't exist.
```

Tabellen- und Datenbanknamen werden dem Angreifer auf dem Silbertablett serviert.

### Validierungsfehler — Ihre Geschäftsregeln

Selbst scheinbar harmlose Validierungsfehler können interne Logik offenlegen:

```
FluentValidation.ValidationException:
  -- OrderId: Order ID must be between 100000 and 999999. Severity: Error
  -- CustomerId: Customer must have a verified account with status 'Premium' or 'Enterprise'.
```

Jetzt kennt der Angreifer Ihre ID-Bereiche, Ihre Account-Stufen und die intern verwendeten Status-Werte Ihres Systems.

---

## Die Lösung: globale Exception-Handling-Middleware

Der wichtigste Schritt besteht darin, sicherzustellen, dass niemals eine rohe Exception in Produktion den Client erreicht. ASP.NET Core bietet dafür zwei saubere Wege.

### Option 1: UseExceptionHandler (eingebaut)

Für die meisten APIs ist der eingebaute `UseExceptionHandler` der richtige Ausgangspunkt:

```csharp
// Program.cs
if (app.Environment.IsDevelopment())
{
    app.UseDeveloperExceptionPage(); // Volle Details nur in der Entwicklung
}
else
{
    app.UseExceptionHandler("/error"); // Sichere Antwort in Produktion
}
```

Fügen Sie einen dedizierten Fehler-Endpunkt hinzu:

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

Das liefert eine standardisierte RFC-7807-Problem-Details-Antwort ohne jede interne Information:

```json
{
  "type": "https://tools.ietf.org/html/rfc7807",
  "title": "An unexpected error occurred.",
  "status": 500
}
```

### Option 2: Eigene Middleware (mehr Kontrolle)

Für mehr Kontrolle über Logging, Correlation IDs und die Form der Antwort schreiben Sie Ihre eigene Middleware:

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

        // Protokolliert die vollständige Exception intern — Observability niemals aufgeben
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

        // Liefert eine sichere Antwort — die Correlation ID erlaubt dem Support, den echten Fehler nachzuschlagen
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

Registrieren Sie sie in `Program.cs` — vor allen anderen Middlewares:

```csharp
app.UseMiddleware<ExceptionHandlingMiddleware>();
```

Die `correlationId` in der Antwort ist hier der entscheidende Punkt: Der Client erhält eine Referenz, die er dem Support geben kann, während Sie die vollständige Exception in Ihren Logs nachschlagen können. Keine Informationslücke, volle Observability.

### Option 3: IExceptionHandler (ASP.NET Core 8+ — der moderne Ansatz)

Wenn Sie auf .NET 8 oder höher sind, schreiben Sie keine Middleware von Grund auf. Die Schnittstelle `IExceptionHandler` ist der saubere, offiziell unterstützte Weg, Exceptions global zu behandeln:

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

        // Rückgabe true = Exception ist behandelt, die Pipeline stoppt hier
        // Rückgabe false = wird an den nächsten Handler in der Kette weitergegeben
        return true;
    }
}
```

Registrieren Sie ihn in `Program.cs`:

```csharp
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();

// ...

app.UseExceptionHandler();
```

Sie können **mehrere Handler** in einer Reihenfolge registrieren — nützlich, wenn Sie unterschiedliche Handler für Domain-Exceptions und unerwartete Fehler möchten:

```csharp
builder.Services.AddExceptionHandler<DomainExceptionHandler>();   // greift zuerst
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();   // Fallback
```

Wenn ein Handler `false` aus `TryHandleAsync` zurückgibt, bekommt der nächste registrierte Handler die Chance. Das gibt Ihnen eine saubere Verantwortungskette ohne unübersichtliche if/else-Bäume in einer einzigen Middleware-Klasse. Für neue Projekte auf .NET 8+ ist dies der zu verwendende Ansatz.

---

## Problem Details: der Standardweg, Fehler zurückzugeben

ASP.NET Core 7+ bietet integrierte Unterstützung für RFC 7807 Problem Details. Verwenden Sie das, statt ein eigenes Fehlerantwortformat zu erfinden:

```csharp
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = context =>
    {
        // Fügt jeder Problem-Antwort eine Correlation ID hinzu
        context.ProblemDetails.Extensions["traceId"] =
            context.HttpContext.TraceIdentifier;

        // Niemals Exception-Details in Produktion einschließen
        context.ProblemDetails.Extensions.Remove("exception");
    };
});

// In Program.cs
app.UseExceptionHandler();
app.UseStatusCodePages();
```

Für benutzerdefinierte Domain-Exceptions erstellen Sie spezifische Problem-Details-Antworten:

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
// In Ihrem Exception-Handler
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

## Exceptions sicher protokollieren

Die Antwort zu korrigieren ist nur die halbe Arbeit. Die andere Hälfte besteht darin, sicherzustellen, dass Sie nicht versehentlich sensible Daten protokollieren.

### Was NICHT protokolliert werden sollte

```csharp
// ❌ Protokolliert den vollständigen Request-Body — kann Passwörter, Kartennummern, PII enthalten
_logger.LogError("Request failed: {Request}", JsonSerializer.Serialize(request));

// ❌ Protokolliert die Connection String aus der Exception-Message
_logger.LogError("DB error: {Message}", exception.Message);

// ❌ Protokolliert Authentifizierungstoken
_logger.LogInformation("User authenticated with token: {Token}", token);

// ❌ String-Interpolation umgeht structured Logging — wenn user.ToString()
//    versehentlich einen Passwort-Hash oder ein sensibles Feld enthält, landet es in Ihren Logs
_logger.LogError($"Error processing user {user}");
```

### Was Sie statt­dessen protokollieren sollten

```csharp
// ✅ Protokolliert das Exception-Objekt — structured Logging behandelt es sicher
_logger.LogError(exception, "Order processing failed for OrderId: {OrderId}", orderId);

// ✅ Verwenden Sie immer Message-Templates, niemals String-Interpolation
//    Das protokolliert den UserId-Wert, nicht das gesamte Objekt
_logger.LogWarning("Authentication failed for UserId: {UserId}", user.Id);

// ✅ Protokolliert, dass sensible Daten vorhanden waren, nicht ihren Wert
_logger.LogInformation("Payment processed. CardLastFour: {Last4}", card.LastFour);
```

> **Warum String-Interpolation in Logs gefährlich ist:** Wenn Sie `_logger.LogError($"Error for {user}")` schreiben, wird das gesamte `user`-Objekt über `ToString()` serialisiert, bevor der Logger es überhaupt sieht. Wenn die `ToString()`-Überschreibung Ihres Modells (oder ein Standard-JSON-Serialisierer) einen Passwort-Hash, einen API-Key oder ein Session-Token enthält, landet dieser Wert im Klartext in Ihrem Log-Speicher. Structured Logging mit Message-Templates (`{UserId}`) übergibt den Wert als typisierten Parameter — Sie kontrollieren genau, was erfasst wird.

### Sensible Eigenschaften in Serilog filtern

Wenn Sie Serilog verwenden, nutzen Sie Destructuring-Policies, um sensible Felder automatisch zu schwärzen:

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

## Eingaben validieren, bevor sie eine Exception auslösen

Viele exception-basierte Informationslecks beginnen mit nicht validierten Eingaben. Wenn Sie an der Grenze ordentlich validieren, werden die gefährlichen Exceptions nie ausgelöst.

```csharp
// ❌ Löst SqlException mit Schemadetails aus, wenn die Eingabe bösartig ist
public async Task<Order> GetOrderAsync(string rawId)
{
    var id = int.Parse(rawId); // löst FormatException mit der rohen Eingabe aus
    return await _db.Orders.FindAsync(id);
}

// ✅ Validiert an der Grenze — die Exception erreicht nie die DB-Schicht
public async Task<IActionResult> GetOrder([FromRoute] int id)
{
    if (id <= 0)
        return BadRequest(new { error = "Invalid order ID." });

    var order = await _orderService.GetOrderAsync(id);
    return order is null ? NotFound() : Ok(order);
}
```

Für komplexe Validierung verwenden Sie FluentValidation und geben strukturierte Fehler zurück, ohne interne Regeln offenzulegen:

```csharp
public class CreateOrderValidator : AbstractValidator<CreateOrderRequest>
{
    public CreateOrderValidator()
    {
        RuleFor(x => x.ProductId)
            .GreaterThan(0)
            .WithMessage("Invalid product.");   // Generisch — verrät keine ID-Bereiche

        RuleFor(x => x.Quantity)
            .InclusiveBetween(1, 100)
            .WithMessage("Quantity must be between 1 and 100.");
    }
}
```

---

## Server- und Technologieinformationen verbergen

Über Exceptions hinaus gibt ASP.NET Core standardmäßig Informationen über HTTP-Response-Header weiter. Entfernen Sie sie:

```csharp
// Program.cs — entfernt den Server-Header
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
});
```

Entfernen Sie auch den `X-Powered-By`-Header, falls Sie hinter IIS stehen:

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

Und legen Sie niemals die ASP.NET-Core-Version in Fehlerantworten offen. Prüfen Sie das in Ihrem Produktions-Error-Handler:

```csharp
// ❌ Gibt die Framework-Version preis
context.Response.Headers["X-AspNet-Version"] = Environment.Version.ToString();

// ✅ Entfernen Sie ihn vollständig
context.Response.Headers.Remove("X-AspNet-Version");
```

---

## Umgebungsspezifische Konfiguration

Der häufigste Fehler ist, versehentlich mit `ASPNETCORE_ENVIRONMENT=Development` in Produktion zu deployen. Das aktiviert die Developer-Exception-Page, die vollständige Stack Traces anzeigt.

Sperren Sie das explizit ab:

```csharp
// Program.cs — explizite Prüfung statt impliziten Vertrauens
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

Und verifizieren Sie das in Ihrer CI/CD-Pipeline. In GitHub Actions:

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

## Häufige Fehler und wie man sie vermeidet

**Stack Traces in Produktion anzeigen**
Das ist das kritischste Problem. Konfigurieren Sie für Produktion immer `UseExceptionHandler` oder eine eigene Middleware. Verwenden Sie `IHostEnvironment.IsProduction()` — verlassen Sie sich für Sicherheitsentscheidungen niemals auf `#if DEBUG`.

---

**Exception-Messages direkt an Clients zurückgeben**
Machen Sie niemals `return BadRequest(exception.Message)`. Exception-Messages sind für Entwickler geschrieben, nicht für Clients. Sie enthalten häufig interne Pfade, SQL-Fragmente oder Konfigurationswerte. Geben Sie immer eine Nachricht zurück, die Sie explizit selbst geschrieben haben.

```csharp
// ❌
return BadRequest(ex.Message);

// ✅
return BadRequest("The request could not be processed. Please check your input.");
```

---

**Exceptions stillschweigend abfangen und verschlucken**
Exceptions zu verstecken, ohne sie zu protokollieren, zerstört Ihre Fähigkeit, Produktionsprobleme zu debuggen.

```csharp
// ❌ Die Exception verschwindet — Sie werden nie erfahren, dass das passiert ist
try { await ProcessOrderAsync(order); }
catch (Exception) { }

// ✅ Protokollieren Sie sie und entscheiden Sie dann, wie Sie reagieren
try { await ProcessOrderAsync(order); }
catch (Exception ex)
{
    _logger.LogError(ex, "Failed to process order {OrderId}", order.Id);
    throw; // oder geben Sie eine sichere Fehlerantwort zurück
}
```

---

**Interne IDs in Fehlermeldungen offenlegen**
Vermeiden Sie es, interne Bezeichner (Auto-Increment-IDs, GUIDs aus internen Systemen) in Fehlermeldungen zurückzugeben. Sie helfen Angreifern, Ressourcen zu enumerieren.

```csharp
// ❌ Bestätigt, dass die Ressource existiert, und verrät das interne ID-Format
return NotFound($"Order with ID {id} not found in database.");

// ✅ Generisch — verrät nichts
return NotFound();
```

---

**`Environment.StackTrace` in Antworten oder Logs verwenden**
Entwickler fügen beim Debuggen eines kniffligen Problems manchmal manuell `Environment.StackTrace` in Log-Nachrichten oder Fehlerantworten ein — und vergessen, es wieder zu entfernen. Das ist genauso gefährlich wie eine unbehandelte Exception, die den Client erreicht: Es legt den vollständigen Call Stack, Dateipfade und Zeilennummern offen.

```csharp
// ❌ Niemals Environment.StackTrace in HTTP-Antworten einschließen
return StatusCode(500, new {
    error = "Something went wrong",
    stack = Environment.StackTrace  // Vollständiger Stack Trace wird an den Client gesendet
});

// ❌ Es zu protokollieren ist sicherer, legt aber trotzdem interne Struktur in Ihrem Log-Speicher offen
_logger.LogError("Error occurred. Stack: {Stack}", Environment.StackTrace);

// ✅ Protokollieren Sie stattdessen das Exception-Objekt — es enthält den Stack Trace
//    strukturiert und beschränkt auf die tatsächlich ausgelöste Exception
_logger.LogError(exception, "Unhandled error processing order {OrderId}", orderId);
```

Das an `_logger.LogError(exception, ...)` übergebene Exception-Objekt erfasst den Stack Trace als strukturiertes Feld in Ihrem Log-Speicher. Sie erhalten vollen Kontext, ohne Strings manuell zu verketten — und er landet nie versehentlich in einer HTTP-Antwort.

---

**Unterschiedliche Fehlerantworten für gültige und ungültige Nutzer**
Wenn Ihre API unterschiedliche Fehlermeldungen für „Nutzer nicht gefunden“ und „falsches Passwort“ zurückgibt, können Angreifer gültige Benutzernamen enumerieren. Verwenden Sie identische Antworten:

```csharp
// ❌ Verrät, ob die E-Mail existiert
if (user is null) return Unauthorized("Email address not registered.");
if (!VerifyPassword(user, request.Password)) return Unauthorized("Incorrect password.");

// ✅ Dieselbe Nachricht in beiden Fällen
if (user is null || !VerifyPassword(user, request.Password))
    return Unauthorized("Invalid credentials.");
```

> **Denken Sie an Timing-Angriffe.** Identische Nachrichten allein reichen nicht aus. Wenn das Validieren eines nicht existierenden Nutzers 2 ms dauert (eine schnelle Null-Prüfung) und das Validieren eines falschen Passworts 200 ms dauert (ein bcrypt-Hash-Vergleich), kann ein Angreifer gültige E-Mail-Adressen weiterhin anhand der Antwortzeiten enumerieren — selbst ohne den Nachrichtentext zu lesen. Verwenden Sie eine Dummy-Prüfung mit konstanter Zeit, um die Antwortzeit unabhängig davon anzugleichen, ob der Nutzer existiert:
>
> ```csharp
> var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == request.Email);
>
> // Führt den Hash-Vergleich immer aus — auch für nicht existierende Nutzer
> // Das stellt sicher, dass die Antwortzeit gleich ist, unabhängig davon, ob der Nutzer existiert
> var passwordValid = user is not null
>     ? VerifyPassword(user.PasswordHash, request.Password)
>     : BCrypt.Verify(request.Password, _dummyHash); // Dummy-Prüfung mit konstanter Zeit
>
> if (user is null || !passwordValid)
>     return Unauthorized("Invalid credentials.");
> ```
>
> Das ist eine fortgeschrittenere Technik, aber sie schließt die Lücke zwischen „sicheren Nachrichten“ und „wirklich sicherer Authentifizierung“.

---

## Best Practices

- **Legen Sie in Produktion niemals Stack Traces offen.** Konfigurieren Sie `UseExceptionHandler` vor dem Deployment — er ist in Nicht-Development-Umgebungen nur dann standardmäßig deaktiviert, wenn Sie das selbst so einrichten.
- **Geben Sie für alle Fehlerantworten Problem Details (RFC 7807) zurück.** Es ist ein Standardformat, das Clients generisch verarbeiten können.
- **Fügen Sie Fehlerantworten immer eine Correlation/Trace ID hinzu.** Sie erlaubt Clients, Fehler beim Support zu melden, ohne interne Details offenzulegen.
- **Protokollieren Sie die vollständige Exception intern** — opfern Sie Observability niemals für Sicherheit. Das Ziel ist, Details vor Clients zu verbergen, nicht vor Ihrem eigenen Monitoring.
- **Validieren Sie alle Eingaben an der Grenze.** Die meisten Informationslecks beginnen mit nicht validierten Daten, die Schichten erreichen, die nicht dafür ausgelegt waren.
- **Verwenden Sie identische Fehlermeldungen** für Authentifizierungsfehler, um die Enumeration von Benutzernamen zu verhindern.
- **Entfernen Sie Server-Header** (`Server`, `X-Powered-By`, `X-AspNet-Version`) aus allen Antworten.
- **Prüfen Sie Ihre Fehlerantworten in Staging** vor jedem Release. Lassen Sie Ihre API gegen ein Tool wie OWASP ZAP laufen und prüfen Sie, welche Fehlerdetails durchsickern.

---

## Fazit

Exceptions sind nicht nur eine Frage der Zuverlässigkeit — sie sind eine Sicherheitsgrenze. Jede unbehandelte Exception, die einen Client erreicht, ist eine potenzielle Schwachstelle zur Informationsoffenlegung. Stack Traces, Datenbankschemata, interne Pfade und Connection Strings werden alle zu Erkenntnissen für den Angreifer, wenn sie über Fehlerantworten durchsickern.

Die Lösungen sind unkompliziert: globale Exception-Middleware, Problem-Details-Antworten, structured Logging mit Schwärzung und umgebungsspezifische Konfiguration. Nichts davon erfordert einen Sicherheitsspezialisten — es ist Standardpraxis in der ASP.NET-Core-Entwicklung, die jedes Team vor dem Gang in Produktion etabliert haben sollte.

Das Ziel ist einfach: Ihre Logs sollten alles haben, Ihre Clients sollten nichts haben, was sie nicht wissen mussten.
