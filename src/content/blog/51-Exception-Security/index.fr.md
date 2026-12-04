---
title: "Ce que vos exceptions .NET révèlent aux attaquants (et comment y remédier)"
summary: "Les exceptions non gérées dans les API .NET exposent des stack traces, des schémas de base de données et des chemins internes à quiconque observe. Découvrez comment mettre en place une gestion d'erreurs sécurisée dans ASP.NET Core pour protéger votre application sans sacrifier l'observabilité."
date: "2026-03-20"
tags: ["dotnet", "csharp", "security", "aspnetcore", "error-handling", "best-practices", "api"]
---

![Ce que vos exceptions .NET révèlent aux attaquants (et comment y remédier) – par Adrian Bailador Panero](Exceptions.png)

Comment les exceptions non gérées font fuiter des stack traces, des connection strings et l'architecture interne — et comment corriger cela proprement dans ASP.NET Core.

---

## Introduction : l'exception qui devient une carte routière

Imaginez que vous construisez une API. Un développeur oublie de gérer un cas limite, et une requête déclenche une exception non gérée. Que voit l'appelant ?

Dans un projet ASP.NET Core par défaut en mode développement, il voit quelque chose comme ceci :

```
System.NullReferenceException: Object reference not set to an instance of an object.
   at MyApi.Services.OrderService.GetOrderAsync(Int32 id)
      in /home/runner/work/MyApi/src/Services/OrderService.cs:line 47
   at MyApi.Controllers.OrdersController.GetOrder(Int32 id)
      in /home/runner/work/MyApi/src/Controllers/OrdersController.cs:line 23
   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor...

ConnectionString: Server=prod-db.internal;Database=orders;User=sa;Password=Sup3rS3cr3t!
```

Cette réponse vient de révéler à un attaquant :
- Votre structure de dossiers interne et l'organisation du projet
- La classe et la méthode exactes où l'erreur s'est produite
- Le nom d'hôte de votre serveur de base de données
- Les identifiants de votre base de données

Ce n'est pas théorique. Les réponses d'erreur sont l'une des sources les plus courantes de divulgation d'informations dans les API web — et l'une des plus faciles à corriger.

---

## Ce que les attaquants apprennent de vos exceptions

Différents types d'exceptions font fuiter différents types d'informations. Comprendre ce qui est exposé aide à prioriser les correctifs.

### Les stack traces — votre architecture interne

Une stack trace révèle la chaîne d'appels exacte à l'intérieur de votre application. Les attaquants s'en servent pour comprendre comment votre code est structuré, quelles bibliothèques vous utilisez, et où chercher des vulnérabilités connues.

```
System.Data.SqlClient.SqlException: Invalid column name 'user_id'.
   at System.Data.SqlClient.SqlConnection.OnError(...)
   at MyApi.Repositories.UserRepository.FindByEmailAsync(String email)
   at MyApi.Services.AuthService.LoginAsync(LoginRequest request)
```

Grâce à cette seule exception, un attaquant sait désormais :
- Que vous utilisez SQL Server (`SqlClient`)
- Qu'une colonne s'appelle `user_id` — utile pour des tentatives d'injection SQL
- Que votre flux d'authentification passe par `AuthService.LoginAsync`

### Les erreurs de base de données — votre schéma

Les exceptions de base de données sont particulièrement dangereuses car elles exposent des noms de tables, des noms de colonnes, et parfois la requête exacte qui a échoué.

```
Microsoft.EntityFrameworkCore.DbUpdateException:
An error occurred while saving the entity changes.
Table 'orders_db.dbo.CustomerPayments' doesn't exist.
```

Les noms de tables et de bases de données sont livrés à l'attaquant sur un plateau.

### Les erreurs de validation — vos règles métier

Même des erreurs de validation en apparence anodines peuvent exposer de la logique interne :

```
FluentValidation.ValidationException:
  -- OrderId: Order ID must be between 100000 and 999999. Severity: Error
  -- CustomerId: Customer must have a verified account with status 'Premium' or 'Enterprise'.
```

L'attaquant connaît désormais vos plages d'ID, vos niveaux de compte, et les valeurs de statut utilisées en interne par votre système.

---

## La correction : un middleware global de gestion des exceptions

L'étape la plus importante consiste à garantir qu'aucune exception brute n'atteigne jamais le client en production. ASP.NET Core propose deux façons propres de le faire.

### Option 1 : UseExceptionHandler (intégré)

Pour la plupart des API, le `UseExceptionHandler` intégré est le bon point de départ :

```csharp
// Program.cs
if (app.Environment.IsDevelopment())
{
    app.UseDeveloperExceptionPage(); // Détails complets uniquement en développement
}
else
{
    app.UseExceptionHandler("/error"); // Réponse sûre en production
}
```

Ajoutez un endpoint d'erreur dédié :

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

Cela renvoie une réponse Problem Details RFC 7807 standardisée, sans aucune information interne :

```json
{
  "type": "https://tools.ietf.org/html/rfc7807",
  "title": "An unexpected error occurred.",
  "status": 500
}
```

### Option 2 : middleware personnalisé (plus de contrôle)

Pour plus de contrôle sur le logging, les correlation ID et la forme de la réponse, écrivez votre propre middleware :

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

        // Journalise l'exception complète en interne — ne sacrifiez jamais l'observabilité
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

        // Renvoie une réponse sûre — le correlation ID permet au support de retrouver l'erreur réelle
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

Enregistrez-le dans `Program.cs` — avant tous les autres middlewares :

```csharp
app.UseMiddleware<ExceptionHandlingMiddleware>();
```

Le `correlationId` dans la réponse est l'idée clé ici : le client obtient une référence qu'il peut fournir au support, tandis que vous pouvez retrouver l'exception complète dans vos logs. Aucune fuite d'information, une observabilité complète.

### Option 3 : IExceptionHandler (ASP.NET Core 8+ — l'approche moderne)

Si vous êtes sur .NET 8 ou une version ultérieure, n'écrivez pas de middleware depuis zéro. L'interface `IExceptionHandler` est la façon propre et officiellement supportée de gérer les exceptions globalement :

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

        // Renvoie true = l'exception est gérée, le pipeline s'arrête ici
        // Renvoie false = passe au handler suivant de la chaîne
        return true;
    }
}
```

Enregistrez-le dans `Program.cs` :

```csharp
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();

// ...

app.UseExceptionHandler();
```

Vous pouvez enregistrer **plusieurs handlers** dans l'ordre — utile quand vous voulez des handlers différents pour les exceptions de domaine et les erreurs inattendues :

```csharp
builder.Services.AddExceptionHandler<DomainExceptionHandler>();   // traite en premier
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();   // repli
```

Si un handler renvoie `false` depuis `TryHandleAsync`, le handler suivant enregistré a sa chance. Cela vous donne une chaîne de responsabilité propre, sans arbres if/else désordonnés dans une seule classe de middleware. Pour les nouveaux projets sur .NET 8+, c'est l'approche à adopter.

---

## Problem Details : la façon standard de renvoyer des erreurs

ASP.NET Core 7+ dispose d'un support intégré pour RFC 7807 Problem Details. Utilisez-le plutôt que de créer votre propre format de réponse d'erreur :

```csharp
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = context =>
    {
        // Ajoute le correlation ID à chaque réponse de problème
        context.ProblemDetails.Extensions["traceId"] =
            context.HttpContext.TraceIdentifier;

        // N'incluez jamais les détails de l'exception en production
        context.ProblemDetails.Extensions.Remove("exception");
    };
});

// In Program.cs
app.UseExceptionHandler();
app.UseStatusCodePages();
```

Pour les exceptions de domaine personnalisées, créez des réponses Problem Details spécifiques :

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
// Dans votre exception handler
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

## Journaliser les exceptions en toute sécurité

Corriger la réponse n'est que la moitié du travail. L'autre moitié consiste à s'assurer que vous ne journalisez pas accidentellement des données sensibles.

### Ce qu'il ne faut PAS journaliser

```csharp
// ❌ Journalise le corps complet de la requête — peut contenir des mots de passe, des numéros de carte, des PII
_logger.LogError("Request failed: {Request}", JsonSerializer.Serialize(request));

// ❌ Journalise la connection string depuis le message de l'exception
_logger.LogError("DB error: {Message}", exception.Message);

// ❌ Journalise des jetons d'authentification
_logger.LogInformation("User authenticated with token: {Token}", token);

// ❌ L'interpolation de chaînes contourne le structured logging — si user.ToString()
//    inclut accidentellement un hash de mot de passe ou un champ sensible, cela fuit dans vos logs
_logger.LogError($"Error processing user {user}");
```

### Ce qu'il faut journaliser à la place

```csharp
// ✅ Journalise l'objet exception — le structured logging le gère de façon sûre
_logger.LogError(exception, "Order processing failed for OrderId: {OrderId}", orderId);

// ✅ Utilisez toujours des modèles de message, jamais l'interpolation de chaînes
//    Cela journalise la valeur de UserId, pas l'objet entier
_logger.LogWarning("Authentication failed for UserId: {UserId}", user.Id);

// ✅ Journalise qu'une donnée sensible était présente, pas sa valeur
_logger.LogInformation("Payment processed. CardLastFour: {Last4}", card.LastFour);
```

> **Pourquoi l'interpolation de chaînes est dangereuse dans les logs :** Quand vous écrivez `_logger.LogError($"Error for {user}")`, l'objet `user` entier est sérialisé via `ToString()` avant même que le logger ne le voie. Si la surcharge `ToString()` de votre modèle (ou un sérialiseur JSON par défaut) inclut un hash de mot de passe, une clé d'API ou un jeton de session, cette valeur finit en texte clair dans votre système de logs. Le structured logging avec des modèles de message (`{UserId}`) passe la valeur comme un paramètre typé — vous contrôlez exactement ce qui est capturé.

### Filtrer les propriétés sensibles dans Serilog

Si vous utilisez Serilog, utilisez des politiques de déstructuration pour masquer automatiquement les champs sensibles :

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

## Valider les entrées avant qu'elles ne déclenchent une exception

De nombreuses fuites d'informations basées sur des exceptions commencent par des entrées non validées. Si vous validez correctement à la frontière, les exceptions dangereuses ne sont jamais levées.

```csharp
// ❌ Lève SqlException avec des détails du schéma si l'entrée est malveillante
public async Task<Order> GetOrderAsync(string rawId)
{
    var id = int.Parse(rawId); // lève FormatException avec l'entrée brute
    return await _db.Orders.FindAsync(id);
}

// ✅ Valide à la frontière — l'exception n'atteint jamais la couche base de données
public async Task<IActionResult> GetOrder([FromRoute] int id)
{
    if (id <= 0)
        return BadRequest(new { error = "Invalid order ID." });

    var order = await _orderService.GetOrderAsync(id);
    return order is null ? NotFound() : Ok(order);
}
```

Pour les validations complexes, utilisez FluentValidation et renvoyez des erreurs structurées sans exposer les règles internes :

```csharp
public class CreateOrderValidator : AbstractValidator<CreateOrderRequest>
{
    public CreateOrderValidator()
    {
        RuleFor(x => x.ProductId)
            .GreaterThan(0)
            .WithMessage("Invalid product.");   // Générique — ne révèle pas les plages d'ID

        RuleFor(x => x.Quantity)
            .InclusiveBetween(1, 100)
            .WithMessage("Quantity must be between 1 and 100.");
    }
}
```

---

## Masquer les informations sur le serveur et la technologie

Au-delà des exceptions, ASP.NET Core fait fuiter des informations par défaut via les en-têtes de réponse HTTP. Supprimez-les :

```csharp
// Program.cs — supprime l'en-tête Server
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
});
```

Supprimez aussi l'en-tête `X-Powered-By` si vous êtes derrière IIS :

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

Et n'exposez jamais la version d'ASP.NET Core dans les réponses d'erreur. Vérifiez cela avec votre gestionnaire d'erreurs de production :

```csharp
// ❌ Révèle la version du framework
context.Response.Headers["X-AspNet-Version"] = Environment.Version.ToString();

// ✅ Supprimez-la entièrement
context.Response.Headers.Remove("X-AspNet-Version");
```

---

## Configuration spécifique à l'environnement

L'erreur la plus courante est de déployer accidentellement avec `ASPNETCORE_ENVIRONMENT=Development` en production. Cela active la page d'exception développeur, qui affiche des stack traces complètes.

Verrouillez cela explicitement :

```csharp
// Program.cs — vérification explicite, pas de confiance implicite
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

Et vérifiez-le dans votre pipeline CI/CD. Dans GitHub Actions :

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

## Erreurs courantes et comment les éviter

**Afficher des stack traces en production**
C'est le problème le plus critique. Configurez toujours `UseExceptionHandler` ou un middleware personnalisé pour la production. Utilisez `IHostEnvironment.IsProduction()` — ne vous reposez jamais sur `#if DEBUG` pour des décisions de sécurité.

---

**Renvoyer les messages d'exception directement aux clients**
Ne faites jamais `return BadRequest(exception.Message)`. Les messages d'exception sont écrits pour les développeurs, pas pour les clients. Ils contiennent fréquemment des chemins internes, des fragments SQL ou des valeurs de configuration. Renvoyez toujours un message que vous avez explicitement écrit.

```csharp
// ❌
return BadRequest(ex.Message);

// ✅
return BadRequest("The request could not be processed. Please check your input.");
```

---

**Capturer et avaler silencieusement les exceptions**
Cacher des exceptions sans les journaliser détruit votre capacité à déboguer les problèmes en production.

```csharp
// ❌ L'exception disparaît — vous ne saurez jamais que cela s'est produit
try { await ProcessOrderAsync(order); }
catch (Exception) { }

// ✅ Journalisez-la, puis décidez comment répondre
try { await ProcessOrderAsync(order); }
catch (Exception ex)
{
    _logger.LogError(ex, "Failed to process order {OrderId}", order.Id);
    throw; // ou renvoyez une réponse d'erreur sûre
}
```

---

**Faire fuiter des ID internes dans les messages d'erreur**
Évitez de renvoyer des identifiants internes (ID auto-incrémentés, GUID de systèmes internes) dans les messages d'erreur. Ils aident les attaquants à énumérer les ressources.

```csharp
// ❌ Confirme que la ressource existe et révèle le format interne de l'ID
return NotFound($"Order with ID {id} not found in database.");

// ✅ Générique — ne révèle rien
return NotFound();
```

---

**Utiliser `Environment.StackTrace` dans les réponses ou les logs**
Les développeurs incluent parfois manuellement `Environment.StackTrace` dans des messages de log ou des réponses d'erreur en déboguant un problème délicat — et oublient de le retirer. C'est tout aussi dangereux qu'une exception non gérée atteignant le client : cela expose toute la pile d'appels, les chemins de fichiers et les numéros de ligne.

```csharp
// ❌ N'incluez jamais Environment.StackTrace dans les réponses HTTP
return StatusCode(500, new {
    error = "Something went wrong",
    stack = Environment.StackTrace  // Stack trace complète envoyée au client
});

// ❌ La journaliser est plus sûr mais fait quand même fuiter la structure interne dans votre système de logs
_logger.LogError("Error occurred. Stack: {Stack}", Environment.StackTrace);

// ✅ Journalisez plutôt l'objet exception — il inclut la stack trace
//    de façon structurée, limitée à l'exception réellement levée
_logger.LogError(exception, "Unhandled error processing order {OrderId}", orderId);
```

L'objet exception passé à `_logger.LogError(exception, ...)` capture la stack trace comme un champ structuré dans votre système de logs. Vous obtenez un contexte complet sans concaténer manuellement des chaînes — et elle ne finit jamais accidentellement dans une réponse HTTP.

---

**Des réponses d'erreur différentes pour les utilisateurs valides et invalides**
Si votre API renvoie des messages d'erreur différents pour « utilisateur introuvable » et « mot de passe incorrect », les attaquants peuvent énumérer des noms d'utilisateur valides. Utilisez des réponses identiques :

```csharp
// ❌ Révèle si l'email existe
if (user is null) return Unauthorized("Email address not registered.");
if (!VerifyPassword(user, request.Password)) return Unauthorized("Incorrect password.");

// ✅ Même message dans les deux cas
if (user is null || !VerifyPassword(user, request.Password))
    return Unauthorized("Invalid credentials.");
```

> **N'oubliez pas les attaques temporelles (timing attacks).** Des messages identiques ne suffisent pas à eux seuls. Si valider un utilisateur inexistant prend 2 ms (une vérification rapide de null) et valider un mauvais mot de passe prend 200 ms (une comparaison de hash bcrypt), un attaquant peut toujours énumérer des emails valides en mesurant les temps de réponse — même sans lire le corps du message. Utilisez une vérification factice à temps constant pour égaliser le temps de réponse, que l'utilisateur existe ou non :
>
> ```csharp
> var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == request.Email);
>
> // Exécute toujours la comparaison de hash — même pour les utilisateurs inexistants
> // Cela garantit que le temps de réponse est le même, que l'utilisateur existe ou non
> var passwordValid = user is not null
>     ? VerifyPassword(user.PasswordHash, request.Password)
>     : BCrypt.Verify(request.Password, _dummyHash); // vérification factice à temps constant
>
> if (user is null || !passwordValid)
>     return Unauthorized("Invalid credentials.");
> ```
>
> C'est une technique plus avancée, mais elle comble l'écart entre des « messages sécurisés » et une « authentification véritablement sécurisée ».

---

## Bonnes pratiques

- **N'exposez jamais de stack traces en production.** Configurez `UseExceptionHandler` avant de déployer — ce n'est désactivé par défaut dans les environnements non-Development que si vous le configurez ainsi.
- **Renvoyez des Problem Details (RFC 7807)** pour toutes les réponses d'erreur. C'est un format standard que les clients peuvent gérer de façon générique.
- **Incluez toujours un correlation/trace ID** dans les réponses d'erreur. Cela permet aux clients de signaler des erreurs au support sans exposer de détails internes.
- **Journalisez l'exception complète en interne** — ne sacrifiez jamais l'observabilité pour la sécurité. L'objectif est de cacher les détails aux clients, pas à votre propre monitoring.
- **Validez toutes les entrées à la frontière.** La plupart des fuites d'informations commencent par des données non validées qui atteignent des couches non conçues pour les gérer.
- **Utilisez des messages d'erreur identiques** pour les échecs d'authentification afin d'empêcher l'énumération de noms d'utilisateur.
- **Supprimez les en-têtes serveur** (`Server`, `X-Powered-By`, `X-AspNet-Version`) de toutes les réponses.
- **Auditez vos réponses d'erreur en staging** avant chaque release. Faites tourner votre API contre un outil comme OWASP ZAP et vérifiez quels détails d'erreur fuitent.

---

## Conclusion

Les exceptions ne sont pas qu'une question de fiabilité — elles constituent une frontière de sécurité. Chaque exception non gérée qui atteint un client est une vulnérabilité potentielle de divulgation d'informations. Les stack traces, les schémas de base de données, les chemins internes et les connection strings deviennent tous du renseignement pour l'attaquant lorsqu'ils fuitent via les réponses d'erreur.

Les correctifs sont simples : middleware global d'exceptions, réponses Problem Details, structured logging avec masquage, et configuration spécifique à l'environnement. Rien de tout cela ne nécessite un spécialiste de la sécurité — c'est une pratique de développement ASP.NET Core standard que chaque équipe devrait avoir mise en place avant d'aller en production.

L'objectif est simple : vos logs devraient tout avoir, vos clients ne devraient avoir que ce qu'ils ont besoin de savoir.
