---
title: "Das Mediator Pattern in ASP.NET Core mit MediatR Anwenden"
summary: "Entkoppeln Sie Ihre ASP.NET-Core-Anwendungen mit dem Mediator Pattern und MediatR. Dieser Guide zeigt, wie Sie Ihren Code für bessere Wartbarkeit, Testbarkeit und Clean Architecture strukturieren – mit praxisnahen Beispielen und Pipeline Behaviours."
date: "2025-07-27"
tags: [".NET", "ASP.NET Core", "mediatr", "Design Patterns", "Clean Architecture", "Dependency Injection", "C#"]
---

![Das Mediator Pattern in ASP.NET Core mit MediatR anwenden – von Adrián Bailador Panero](MediatorPattern.png)

In einer typischen ASP.NET-Core-Anwendung ist es verlockend, sehr viel Logik in Controllern oder Services unterzubringen. Mit wachsender Anwendung führt das häufig zu:

* Controllern, die mit Business-Logik überladen sind
* Services, die stark gekoppelt und schwer zu testen sind
* Einem Geflecht von Abhängigkeiten, das zum Albtraum in der Wartung wird

Kommt Ihnen das bekannt vor?

Hier kommt das **Mediator Pattern** ins Spiel, genauer gesagt [**MediatR**](https://github.com/jbogard/MediatR): eine schlanke Library, die dieses Pattern in Ihre .NET-Anwendungen bringt.

---

## Was Ist das Mediator Pattern?

Das Mediator Pattern fördert die Kommunikation zwischen Objekten über einen zentralen "Mediator" statt über direkte Referenzen. Es fördert:

- **Lose Kopplung** zwischen Komponenten
- **Single Responsibility** in den Handlern
- **Zentralisierte Koordination** des Verhaltens

In ASP.NET Core bedeutet das: Statt Services direkt aus Controllern aufzurufen, senden wir eine **Request** an MediatR, der sie an einen **Handler** weiterleitet.

---

## Warum MediatR Einsetzen?

Einige zentrale Vorteile:

✅ Ihre Controller bleiben schlank und fokussiert
✅ Business-Logik ist in kleinen, testbaren Einheiten gekapselt
✅ Hervorragendes Zusammenspiel mit dem [CQRS-Pattern](https://martinfowler.com/bliki/CQRS.html)
✅ Eingebaute Unterstützung für Behaviours (Logging, Validierung, Caching)

---

## Erste Schritte mit MediatR

Installieren Sie die NuGet-Pakete:

```bash
dotnet add package MediatR
dotnet add package MediatR.Extensions.Microsoft.DependencyInjection
````

Registrieren Sie MediatR in Ihrer Anwendung (Beispiel mit .NET 8 Minimal APIs):

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMediatR(cfg =>
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly));

var app = builder.Build();
```

---

## Eine Request Definieren

Erstellen Sie eine Request, die Ihre Aktion repräsentiert. Zum Beispiel das Abrufen einer Produktliste:

```csharp
public record GetAllProductsQuery() : IRequest<IEnumerable<Product>>;
```

Das ist eine **Query** (Leseoperation), die das Interface `IRequest<TResponse>` von MediatR nutzt.

---

## Den Handler Erstellen

Definieren Sie nun einen Handler, der die eigentliche Logik enthält:

```csharp
public class GetAllProductsHandler : IRequestHandler<GetAllProductsQuery, IEnumerable<Product>>
{
    private readonly ProductDbContext _context;

    public GetAllProductsHandler(ProductDbContext context)
    {
        _context = context;
    }

    public async Task<IEnumerable<Product>> Handle(GetAllProductsQuery request, CancellationToken cancellationToken)
    {
        return await _context.Products
            .AsNoTracking()
            .ToListAsync(cancellationToken);
    }
}
```

Dieser Handler lässt sich leicht isoliert testen.

---

## In Ihrem Endpoint Verwenden

Ihr Endpoint wird dadurch schlank und fokussiert:

```csharp
app.MapGet("/products", async (ISender sender) =>
{
    var products = await sender.Send(new GetAllProductsQuery());
    return Results.Ok(products);
});
```

Beachten Sie: Wir injizieren weder den Datenbankkontext noch das Repository direkt — nur den `ISender` von MediatR.

---

## Struktur: Commands vs Queries

Beim Einsatz von **CQRS** mit MediatR trennen wir üblicherweise:

* `IRequest<T>`: **Queries** (nur lesend, geben Daten zurück)
* `IRequest<Unit>` oder `IRequest<bool>`: **Commands** (Schreiboperationen, geben nichts oder Erfolg/Fehlschlag zurück)

Das fördert eine klare Trennung der Verantwortlichkeiten.

---

## Pipeline Behaviours Hinzufügen (Validierung, Logging, etc.)

Eines der mächtigsten Features von MediatR ist die **Pipeline**.

Sie können Querschnittsbelange wie Validierung, Logging, Caching usw. einbinden, ohne Ihre Handler anzufassen.

Beispiel: ein einfaches Logging-Behaviour

```csharp
public class LoggingBehaviour<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    private readonly ILogger<LoggingBehaviour<TRequest, TResponse>> _logger;

    public LoggingBehaviour(ILogger<LoggingBehaviour<TRequest, TResponse>> logger)
    {
        _logger = logger;
    }

    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        _logger.LogInformation("Handling {RequestName}", typeof(TRequest).Name);
        var response = await next();
        _logger.LogInformation("Handled {RequestName}", typeof(TRequest).Name);
        return response;
    }
}
```

Registrieren Sie es in Ihrer `Program.cs`:

```csharp
builder.Services.AddTransient(typeof(IPipelineBehavior<,>), typeof(LoggingBehaviour<,>));
```

Genauso können Sie mit FluentValidation, Retry-Policies oder Performance-Tracing vorgehen.

---

## Kann Ich Weiterhin Dependency Injection Nutzen?

Absolut! Alle Ihre Handler und Behaviours können wie gewohnt Constructor Injection verwenden. MediatR fügt sich hervorragend in das Standard-DI-System von ASP.NET Core ein.

---

## Wie Teste Ich Das?

Testen ist einfach. Instanziieren Sie einfach den Handler und übergeben Sie die Request direkt:

```csharp
[Fact]
public async Task GetAllProducts_ReturnsData()
{
    // Arrange
    var context = FakeDbContextFactory.Create(); // EF Core InMemory für Tests verwenden
    var handler = new GetAllProductsHandler(context);

    // Act
    var result = await handler.Handle(new GetAllProductsQuery(), default);

    // Assert
    Assert.NotNull(result);
    Assert.NotEmpty(result);
}
```

Kein Webserver und keine Integrationstests nötig.

---

## Wann Sollte Man MediatR Nicht Einsetzen?

MediatR ist in vielen Szenarien fantastisch, aber nicht immer die beste Wahl:

* Ist Ihre Anwendung sehr klein, fügt es unnötige Komplexität hinzu
* Werden Handler zu stark fragmentiert, können sie schwerer zu verwalten sein
* Für synchrone Command-Ketten sollten Sie stattdessen eine Service-Klasse in Betracht ziehen

Setzen Sie es dort ein, wo es **Klarheit und Struktur** bringt — nicht standardmäßig überall.

---

## Fazit

Das Mediator Pattern — umgesetzt mit MediatR — ist ein hervorragender Weg, um Struktur, Testbarkeit und Wartbarkeit Ihrer ASP.NET-Core-Anwendungen zu verbessern.

Durch die Zentralisierung der Message-Verarbeitung und die Ermöglichung von Querschnitts-Behaviours über Pipelines hilft MediatR Ihnen, saubereren und robusteren Code zu schreiben — besonders in Anwendungen, die **Clean Architecture** oder **CQRS** einsetzen.

Probieren Sie es in Ihrem nächsten Feature aus. Vielleicht wollen Sie danach nicht mehr zurück.

---




