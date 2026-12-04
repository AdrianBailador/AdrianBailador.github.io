---
title: "CQRS mit MediatR, überarbeitet für .NET 10"
summary: "Eine Anleitung aus 2024 zu CQRS mit MediatR, von Grund auf neu aufgebaut auf .NET 10 statt nachträglich gepatcht: was die Lizenz von MediatR 14 in der Praxis tatsächlich verlangt, Minimal-API-Endpunkte und IExceptionHandler statt des Platzhalter-Exception-Verhaltens des Originals, SQLite im Speicher statt eines gemockten DbContext in den Tests, die Native-AOT-Grenzen der reflexionsbasierten Handler-Erkennung, und eine source-generierte Alternative, die die Lizenzfrage komplett umgeht."
date: "2026-10-26"
tags: ["dotnet", "csharp", "mediatr", "cqrs", "architecture"]
heroImage: "hero.png"
---

![CQRS mit MediatR, überarbeitet für .NET 10 – von Adrian Bailador Panero](hero.png)

## Code

Vollständige, lauffähige Lösung — API, Pipeline-Behaviors, Tests und ein direkter Vergleich mit einer source-generierten Alternative: [cqrs-mediatr-dotnet10](https://github.com/AdrianBailador/cqrs-mediatr-dotnet10).

## Neu aufbauen statt patchen

2024 habe ich eine Anleitung zur Implementierung von CQRS mit MediatR auf .NET 8 geschrieben. Sie kam gut an — wurde geteilt, aufgegriffen, und taucht immer noch auf, wenn Leute nach MediatR und CQRS zusammen suchen. Leute haben sie benutzt, um das Pattern zu lernen, und manche lassen den Code daraus unverändert immer noch in Produktion laufen.

Zwei Jahre schienen mir genug Abstand, um das Original einfach nachträglich zu patchen nicht mehr ausreichen zu lassen, also habe ich es von Grund auf neu aufgebaut — neues Projekt, neue Tests, gleiches Pattern — auf .NET 10 und dem aktuellen MediatR, statt den alten Code gegen neue Paketversionen zu diffen und das als aktuell zu bezeichnen. Das Pattern selbst musste nicht neu erfunden werden. Was einen zweiten Blick wert war, war alles rundherum: was die Lizenz von MediatR jetzt tatsächlich von dir verlangt, welche Teile des ursprünglichen Codes schwächer waren, als sie aussahen, und was .NET 10 standardmäßig anders macht.

## Setup, und was die Lizenz verlangt

MediatR hat im Juli 2025 die Lizenz geändert — das letzte Apache-2.0-Release war 12.5.0, und ab 13.0 ist es dual-lizenziert (RPL-1.5 oder kommerziell) über [Lucky Penny Software](https://www.jimmybogard.com/automapper-and-mediatr-commercial-editions-launch-today/). Für die meisten ändert das nichts, was man wirklich spürt: Die Community-Edition ist kostenlos unter 5.000.000 $ Brutto-Jahresumsatz, und man registriert einen Key auf [mediatr.io](https://mediatr.io) und setzt ihn über `MEDIATR_LICENSE_KEY`. Lässt man das weg, loggt MediatR eine Erinnerung; es bricht nichts.

Ich habe über [den Aufbau von CQRS ganz ohne MediatR](https://adrianbailador.github.io/blog/57-cqrs-without-mediatr-dotnet/) geschrieben, als die Lizenzänderung aktuell war — das ist der Artikel für „ich will dieses Pattern mit null Third-Party-Abhängigkeit". Dieser hier geht davon aus, dass du bei MediatR bleibst, oder nahe dran, und sich dafür interessiert, was sich sonst geändert hat.

Die Registrierung sieht so aus, mit dem Key an die Konfiguration angebunden statt hartcodiert:

```csharp
builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssemblyContaining<Program>();
    cfg.AddOpenBehavior(typeof(LoggingBehavior<,>));
    cfg.AddOpenBehavior(typeof(ValidationBehavior<,>));

    var licenseKey = builder.Configuration["MediatR:LicenseKey"];
    if (!string.IsNullOrWhiteSpace(licenseKey))
    {
        cfg.LicenseKey = licenseKey;
    }
});
```

`appsettings.json` wird mit `"MediatR": { "LicenseKey": "" }` als Platzhalter ausgeliefert — der tatsächliche Key kommt in jedem echten Deployment aus der Konfiguration oder aus Umgebungsvariablen, niemals zusammen mit dem Code committet.

## Es noch einmal bauen, auf .NET 10

Gleiche Form wie das Original: ein `CreateProductCommand`, das schreibt, eine `GetProductByIdQuery`, die liest, beide laufen durch die Pipeline von MediatR statt einen Service direkt aufzurufen. Was sich unterscheidet, ist die Verrohrung herum — Minimal-API-Endpunkte statt eines Controllers, `Results.Created`/`Results.NotFound` statt eines generischen `IActionResult`, und ein `IExceptionHandler` statt eines Behaviors, das `Exception` fing und nichts Nützliches damit anfing:

```csharp
app.MapPost("/products", async (CreateProductCommand command, ISender sender, CancellationToken ct) =>
{
    var id = await sender.Send(command, ct);
    return Results.Created($"/products/{id}", new { id });
});

app.MapGet("/products/{id:int}", async (int id, ISender sender, CancellationToken ct) =>
{
    var product = await sender.Send(new GetProductByIdQuery(id), ct);
    return product is Product found ? Results.Ok(found) : Results.NotFound();
});
```

Endpunkte hängen von `ISender` ab, nicht vom vollen `IMediator` — sie senden immer nur Requests, veröffentlichen niemals direkt Notifications, also ist die engere Schnittstelle das, was sie anfordern sollten.

## Die Pipeline-Behaviors: Validation und Logging

Das `ExceptionHandlingBehavior` der ursprünglichen Anleitung fing `Exception`, hinterließ einen Kommentar `// Log and handle the exception` und warf erneut. Es war ein Platzhalter, der wie ein Feature aussah. Diese Version ersetzt ihn durch etwas, das sich tatsächlich in eine HTTP-Antwort auflöst:

```csharp
public sealed class ValidationBehavior<TRequest, TResponse>(IEnumerable<IValidator<TRequest>> validators)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        if (!validators.Any())
        {
            return await next(cancellationToken);
        }

        var context = new ValidationContext<TRequest>(request);
        var failures = (await Task.WhenAll(validators.Select(v => v.ValidateAsync(context, cancellationToken))))
            .SelectMany(result => result.Errors)
            .Where(failure => failure is not null)
            .ToList();

        if (failures.Count > 0)
        {
            throw new ValidationException(failures);
        }

        return await next(cancellationToken);
    }
}
```

`ValidationException` wird von einem registrierten `IExceptionHandler` gefangen, der sie in einen 400 mit feldbezogenen Fehlern verwandelt, statt in einen generischen 500 oder ein selbstgebautes try/catch, das über jeden Endpunkt verstreut ist.

Noch etwas zur Library, als Tatsache formuliert, nicht als Warnung: Der `CancellationToken`-Parameter von `RequestHandlerDelegate<TResponse>` ist optional, also kompiliert `next()` auch ohne ihn. Ihn so aufzurufen ist nicht die Fußangel, die es zu sein scheint — der Pipeline-Wrapper von MediatR selbst prüft das explizit. Im tatsächlichen Quellcode:

```csharp
Task<TResponse> Handler(CancellationToken t = default) =>
    serviceProvider.GetRequiredService<IRequestHandler<TRequest, TResponse>>()
        .Handle((TRequest) request, t == default ? cancellationToken : t);
```

Jede Schicht der Pipeline setzt den Token der ursprünglichen Request wieder ein, sobald sie `default` sieht. `next(cancellationToken)` explizit aufzurufen, wie es dieses Repo tut, behebt nichts — MediatR schützt sich bereits gegen den ausgelassenen Fall. Es liest sich nur klarer, und es ist die einzige Möglichkeit, bewusst einen *anderen* Token weiterzureichen (etwa einen abgeleiteten Timeout-Token), ohne dass diese Substitution ihn still überschreibt: Übergib irgendetwas außer `default`, und dieser Fallback greift nicht. `CancellationTokenPipelineTests.Send_IgnoresADeliberateCancellationTokenNone_AndUsesTheOriginalToken` beweist das end-to-end, durch die echte Pipeline statt durch ein handgebautes Delegate: Ein Behavior, das bewusst `next(CancellationToken.None)` aufruft, kann den ursprünglichen Token von `Send()` trotzdem nicht davon abhalten, den Handler zu erreichen.

Das `LoggingBehavior` folgt demselben expliziten Stil:

```csharp
public sealed class LoggingBehavior<TRequest, TResponse>(ILogger<LoggingBehavior<TRequest, TResponse>> logger)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        var requestName = typeof(TRequest).Name;
        var stopwatch = Stopwatch.StartNew();

        try
        {
            return await next(cancellationToken);
        }
        finally
        {
            logger.LogInformation(
                "{RequestName} completed in {ElapsedMilliseconds}ms",
                requestName,
                stopwatch.ElapsedMilliseconds);
        }
    }
}
```

Behaviors laufen in der Registrierungsreihenfolge — Logging umhüllt Validation umhüllt den Handler — sodass eine Request, die bei der Validierung scheitert, trotzdem gemessen und geloggt wird, statt zu verschwinden, bevor irgendetwas festhält, dass sie überhaupt passiert ist.

## Domain Events, im Kern unverändert

Die Event-Seite der ursprünglichen Anleitung musste nicht neu gebaut werden, nur nachgezogen werden. Ein Command-Handler, der ein `Product` erstellt, veröffentlicht danach eine Notification; ein separater Handler reagiert darauf. Dieselbe Entkopplung wie vorher, jetzt über `IPublisher` statt des vollen `IMediator`:

```csharp
public sealed class CreateProductCommandHandler(ApplicationDbContext context, IPublisher publisher)
    : IRequestHandler<CreateProductCommand, int>
{
    public async Task<int> Handle(CreateProductCommand request, CancellationToken cancellationToken)
    {
        var product = new Product { Name = request.Name, Price = request.Price };

        context.Products.Add(product);
        await context.SaveChangesAsync(cancellationToken);

        await publisher.Publish(new ProductCreatedEvent(product.Id), cancellationToken);

        return product.Id;
    }
}
```

Der Handler weiß nicht und kümmert sich nicht darum, was auf `ProductCreatedEvent` reagiert — Logging, eine künftige E-Mail, ein künftiges Integrationsereignis auf einen Bus. Das ist immer noch der Sinn des Patterns, und das hat sich nicht geändert.

## Handler testen, ohne den DbContext zu mocken

Der Test der ursprünglichen Anleitung mockte `ApplicationDbContext` direkt mit Moq und prüfte, dass `SaveChangesAsync` einmal aufgerufen wurde. Dieses Muster ist schwächer, als es aussieht: `DbContext` und `DbSet<T>` sind nicht dafür ausgelegt, getreu gemockt zu werden — `Add` verhält sich nicht so, wie sich ein echter Change-Tracker gegen ein Mock verhält, und der Test prüft am Ende „habe ich eine Methode aufgerufen" statt „sind am Ende die richtigen Daten persistiert worden".

Der erste Instinkt ist der InMemory-Provider von EF Core, und das ist eine echte Verbesserung gegenüber dem Mocken — aber es lohnt sich, präzise zu sein, was er tatsächlich ist: ein vereinfachter prozessinterner Store, der relationales Verhalten komplett überspringt. Er fängt keine Constraint-Verletzung ab, und seine LINQ-Übersetzung geht nicht denselben Weg wie die eines echten Providers. Für Handler-Tests, die nur „sind die Daten dort gelandet" brauchen, beißt diese Lücke selten. Für alles, was sich wie die Datenbank verhalten muss, gegen die es tatsächlich laufen wird, ist es das falsche Werkzeug.

Das Begleit-Repo verwendet stattdessen eine echte SQLite-Datenbank, für die Lebensdauer des Tests im Speicher gehalten — dieselbe relationale Engine, dasselbe Constraint- und Query-Verhalten, das ein Produktions-SQLite-Deployment sehen würde, nur nicht auf Platte persistiert:

```csharp
internal sealed class SqliteTestContext : IAsyncDisposable
{
    private readonly SqliteConnection _connection;

    public ApplicationDbContext Context { get; }

    private SqliteTestContext(SqliteConnection connection, ApplicationDbContext context)
    {
        _connection = connection;
        Context = context;
    }

    public static async Task<SqliteTestContext> CreateAsync()
    {
        var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite(connection)
            .Options;

        var context = new ApplicationDbContext(options);
        await context.Database.EnsureCreatedAsync();

        return new SqliteTestContext(connection, context);
    }

    public async ValueTask DisposeAsync()
    {
        await Context.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
```

Die Verbindung muss so lange offen bleiben wie der Context — SQLite verwirft eine In-Memory-Datenbank in dem Moment, in dem ihre einzige Verbindung geschlossen wird, deshalb wird sie hier eingepackt statt innerhalb von `DbContextOptionsBuilder` geöffnet und verworfen. Jeder Test bekommt seine eigene Verbindung, damit sie sich keinen Zustand teilen:

```csharp
[Fact]
public async Task Handle_PersistsProduct_AndReturnsItsId()
{
    await using var db = await SqliteTestContext.CreateAsync();
    var context = db.Context;
    var publisher = new RecordingPublisher();
    var handler = new CreateProductCommandHandler(context, publisher);

    var id = await handler.Handle(new CreateProductCommand("Keyboard", 49.99m), CancellationToken.None);

    var stored = await context.Products.FindAsync(id);
    Assert.NotNull(stored);
    Assert.Equal("Keyboard", stored!.Name);
}
```

`RecordingPublisher` ist eine zweimethodige Fake-Implementierung von `IPublisher`, die an eine Liste anhängt — genug, um zu prüfen, dass `ProductCreatedEvent` tatsächlich veröffentlicht wurde, mit der echten Produkt-ID, ohne ein Mocking-Framework für ein Interface hereinzuziehen, das trivial direkt zu implementieren ist.

## Die Native-AOT-Grenzen der reflexionsbasierten Handler-Erkennung

Hier lassen sich leicht drei getrennte Dinge in einen Topf werfen, also lohnt es sich, sie zu trennen. Die Standardregistrierung von MediatR — `RegisterServicesFromAssemblyContaining<T>()` — findet Handler durch das Scannen von Assembly-Typen mittels Reflexion (`ConnectImplementationsToTypesClosing`, das `assembliesToScan` im eigenen `ServiceRegistrar`-Quellcode von MediatR durchläuft). Das ist reflexionsbasierte *Erkennung*, und sie ist für sich genommen orthogonal zu AOT — eine Menge reflexionsintensiver Code läuft problemlos auf der normalen JIT-Runtime. Der eigentliche Konflikt besteht mit dem *Trimming*: einem separaten Schritt zur Publish-Zeit, der Typen und Member entfernt, die er nicht als erreichbar beweisen kann. Ein Handler-Typ, auf den nur dynamisch verwiesen wird, über diesen Assembly-Scan, gibt dem Trimmer nichts, woran er sich verankern kann, also kann er aus einem getrimmten Build entfernt werden. Native AOT ist dort, wo das in der Praxis beißt, denn laut [Microsofts eigener Dokumentation](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/) *erfordert* eine Native-AOT-Veröffentlichung Trimming — die beiden sind keine unabhängigen Schalter mehr, sobald `PublishAot` gesetzt ist.

Nichts davon ist Nachlässigkeit von MediatR. Direkt auf GitHub gefragt, [ob MediatR AOT unterstützt](https://github.com/LuckyPennySoftware/MediatR/issues/892), war Jimmy Bogards Antwort unverblümt: „I have no idea... it's not something any of my clients need, none of them need any kind of AOT." Das ist eine ehrliche Aussage über Prioritäten, kein verwaistes Bug-Ticket — und genau deshalb ist um genau diesen Issue-Thread herum ein kleines Ökosystem von Source-Generator-Alternativen entstanden: [FastMediatR](https://mykolaaleksandrov.dev/posts/2026/05/fastmediatr-zero-reflection-mediator-dotnet-10/), [ZeroAlloc.Mediator](https://www.nuget.org/packages/ZeroAlloc.Mediator.Generator), und die, die dieser Artikel unten zum Vergleich benutzt — alle verlagern die Handler-Erkennung auf die Compile-Zeit, statt sich auf einen Laufzeit-Scan zu verlassen, durch den Trimming nicht hindurchsehen kann.

Wenn du nicht mit `PublishAot` veröffentlichst, betrifft dich nichts davon — überspring es. Wenn du es tust, ist es besser, das jetzt zu wissen, als während des Debuggens eines getrimmten Builds, der einen Handler nicht findet, den er unter `dotnet run` problemlos fand.

## Eine dritte Option: Mediator, source-generiert

Wenn den Dispatcher selbst von Hand zu bauen — [der Ansatz im „ohne MediatR"-Artikel](https://adrianbailador.github.io/blog/57-cqrs-without-mediatr-dotnet/) — mehr Kontrolle ist, als du willst, gibt es einen Mittelweg. [martinothamar/Mediator](https://github.com/martinothamar/Mediator) — der Paketname ist einfach `Mediator`, leicht mit dem Pattern zu verwechseln, das es implementiert — ist ein source-generierter, MIT-lizenzierter, reflexionsfreier In-Process-Mediator. Kein Lizenzschlüssel, kein Laufzeit-Assembly-Scan, und keine Interfaces, die man selbst entwerfen muss: Er existiert teilweise *wegen* der Lizenzänderung von MediatR, gebaut, um nah genug an der API von MediatR zu sein, dass ein Wechsel keine Neuschreibung ist.

Nah genug, dass sich derselbe `CreateProductCommand`-Handler kaum in der Form ändert:

```csharp
public sealed record CreateProductCommand(string Name, decimal Price) : IRequest<int>;

public sealed class CreateProductCommandHandler : IRequestHandler<CreateProductCommand, int>
{
    private static int _nextId = 1;

    public ValueTask<int> Handle(CreateProductCommand request, CancellationToken cancellationToken)
    {
        var id = _nextId++;
        return new ValueTask<int>(id);
    }
}
```

Dieselben Namen `IRequest<TResponse>`, dasselbe `IRequestHandler<TRequest, TResponse>`. Der Unterschied, der zählt: `Handle` gibt `ValueTask<TResponse>` statt `Task<TResponse>` zurück — eine echte Signaturänderung, nicht kosmetisch, da ein `ValueTask` nicht zweimal awaited werden kann wie ein `Task`. Die Registrierung erfolgt über `services.AddMediator()`, vom Source Generator erzeugt statt beim Start per Assembly-Scan aufgelöst. Und es sind zwei Pakete, nicht eines: `Mediator.SourceGenerator` kommt in dein äußerstes ausführbares Projekt, `Mediator.Abstractions` kommt dorthin, wo du Messages und Handler definierst.

Dieses Beispiel ist bewusst dünn — ein statischer Zähler, der für die Schreiboperation steht, keine Persistenz, kein `ProductCreatedEvent`-Äquivalent, das danach veröffentlicht wird. Es dient dem Vergleich der Mediator-Verrohrung, nicht dem Anspruch, dies sei ein funktionsgleicher Drop-in-Ersatz für die MediatR-Version, die über EF Core persistiert und eine echte Notification veröffentlicht. `Mediator` hat sein eigenes `INotification`/`INotificationHandler<T>` für diese Seite des Patterns; es anzuschließen ist mehr von derselben Form-Entsprechung, die hier gezeigt wurde, keine andere Geschichte.

Was man aufgibt: mehr als ein Jahrzehnt MediatR-spezifischer Stack-Overflow-Antworten, Blogposts und Drittanbieter-Erweiterungen, die seine exakte API voraussetzen — ein Teil davon übersetzt sich nicht sauber. Für einen Greenfield-Service, bei dem Native AOT oder die Lizenzbedingungen eine echte Einschränkung sind, ist es ein legitimer Standard. Für eine bestehende MediatR-Codebasis ist es eine Migration mit echten Kosten, kein Drop-in-Austausch — beginne keine nur wegen einer Lizenzpräferenz.

## Wann CQRS mit einem Mediator weiterhin Sinn ergibt

Nichts von alldem ändert, wann sich dieses Pattern lohnt. Es lohnt sich immer noch, wenn:

- Commands und Queries wirklich unterschiedliche Skalierungs- oder Konsistenzanforderungen haben — ein eventually-consistent, stark gecachtes Lesemodell neben einem Schreibpfad, der das nicht ist.
- Cross-Cutting-Concerns — Validierung, Logging, Autorisierung — zahlreich genug sind, dass eine Pipeline sich lohnt, statt dieselben Prüfungen über Services zu verteilen.
- Das Team groß genug oder die Domäne komplex genug ist, dass „jeder Handler tut genau eine Sache" die zusätzlichen Dateien wert ist, die es kostet.

Und es lohnt sich immer noch nicht für eine CRUD-API mit fünf Endpunkten und einem Entwickler. Eine Mediator-Pipeline fügt Indirektion hinzu — eine Request zu verfolgen bedeutet, `Send` zu einem Handler zu folgen, zu dem man in nicht jeder IDE Strg-klicken kann, durch Behaviors, die in einer Reihenfolge laufen, die man sich merken muss. Diese Kosten verschwinden nicht, weil die Library interessanter geworden ist; wenn überhaupt, sind eine Lizenzentscheidung und ein AOT-Vorbehalt zwei weitere Dinge, die man gegen ein Pattern abwägen muss, das man vielleicht gar nicht gebraucht hätte.

## Fallstricke in Produktion

- **Ein fehlender oder abgelaufener Lizenzschlüssel schlägt nicht laut fehl.** Er loggt. Wenn deine Logging-Pipeline `Information`-Level-Rauschen in Produktion filtert, kannst du monatelang unlizenziert laufen, ohne dass es jemand merkt — wisse, was MediatR loggt, bevor du entscheidest, dass das akzeptabel ist.
- **Fehler in einem Notification-Handler können den auslösenden Command zum Scheitern bringen.** Der Standard-Publisher von MediatR wartet jeden Notification-Handler nacheinander ab; wenn `ProductCreatedEventHandler` wirft, propagiert diese Exception zurück durch `Publish` und in den Command-Handler, der sie aufgerufen hat. Entscheide bewusst, ob das gewollt ist; für wirklich fire-and-forget gemeinte Seiteneffekte ist es das meist nicht.
- **Die Reihenfolge von `AddOpenBehavior` ist die Registrierungsreihenfolge, nicht alphabetisch oder nach deklariertem Typ.** Zwei `cfg.AddOpenBehavior`-Aufrufe umzusortieren ändert, welches Behavior eine Request zuerst sieht. Behandle diese Reihenfolge als Teil des Designs, nicht als Implementierungsdetail.
- **Die 5-Mio.-$-Umsatzschwelle ist Bruttoumsatz, kein Gewinn, und wird pro Unternehmen bewertet, nicht pro Projekt.** Ein kleines Team innerhalb eines großen Unternehmens kann den Community-Tier nicht beanspruchen, nur weil sein konkretes Projekt klein ist.
- **Willst du bewusst `CancellationToken.None` weiterreichen, kannst du es nicht — weder aus Versehen noch absichtlich.** Die Pipeline von MediatR setzt den Token der ursprünglichen Request wieder ein, sobald sie auf irgendeiner Schicht `default` sieht — praktisch für den gängigen Fall, bedeutet aber, dass es keine Möglichkeit gibt, allein über den Token-Parameter zu sagen „dieser spezielle Sub-Call soll die Cancellation nicht beobachten".

## Best Practices

1. **Setze den Lizenzschlüssel aus Konfiguration oder Umgebung, niemals hartcodiert.** `MEDIATR_LICENSE_KEY` als Umgebungsvariable hält ihn vollständig aus der Versionskontrolle heraus — kein Platzhalterwert, der versehentlich committet wird.
2. **Injiziere `ISender`/`IPublisher`, nicht `IMediator`, an der Aufrufstelle.** Die engere Schnittstelle dokumentiert die Absicht: Dieser Endpunkt sendet Requests, jener Handler veröffentlicht Notifications, und keiner der beiden braucht die andere Hälfte der API.
3. **Rufe `next(cancellationToken)` in einem Behavior explizit auf, auch wenn MediatR es nicht strikt verlangt.** Es liest sich klarer, und es ist die einzige Möglichkeit, bewusst einen anderen Token weiterzureichen, ohne dass der eigene Fallback der Library ihn überschreibt.
4. **Teste Handler gegen eine echte Datenbank-Engine, nicht einen gemockten `DbContext` oder den InMemory-Provider von EF Core.** SQLite im Speicher ist weiterhin schnell und wegwerfbar, übt aber echtes relationales Verhalten aus — ein gemockter `DbContext` sagt dir nur, dass eine Methode aufgerufen wurde, und InMemory überspringt die Constraints und die Query-Übersetzung, die ein echter Provider anwendet.
5. **Halte die Validierung in der Pipeline, nicht in den Handlern.** Ein `ValidationBehavior`, das vor jedem Handler läuft, bedeutet, dass kein Handler sich merken muss, manuell einen Validator aufzurufen — und keiner es vergessen kann.
6. **Entscheide einmal, schriftlich, ob Fehler eines Event-Handlers den auslösenden Command scheitern lassen sollen.** `IPublisher.Publish` trifft diese Entscheidung standardmäßig für dich (ja, sie lassen ihn scheitern); entdecke das nicht erst in einem Incident.
7. **Wenn du nicht in Native AOT ausliefert, ist die Frage Reflexion-vs-Source-Generator heute nicht deine zu lösen.** Migriere nicht vorsorglich von MediatR weg wegen einer Einschränkung, die du nicht hast.

## Fazit

Das Pattern in dieser Anleitung ist dasselbe Pattern wie 2024 — Commands und Queries, Pipeline-Behaviors für die Cross-Cutting-Concerns, Notifications für die Seiteneffekte, die niemand an den Schreibpfad gekoppelt haben will. Nichts davon musste neu erfunden werden, und der Neuaufbau von Grund auf hat das bestätigt. Was der Neuaufbau tatsächlich verändert hat, war alles rund um das Pattern: eine Lizenz, die jetzt etwas von dir verlangt, was sie früher nicht verlangte, ein Exception-Handling-Platzhalter, ersetzt durch etwas, das sich in eine echte Antwort auflöst, eine Testsuite, die Persistenz prüft statt einen gemockten Methodenaufruf, und eine glaubwürdige source-generierte Alternative, die es noch nicht gab, als die ursprüngliche Anleitung entstand.

Wenn dein MediatR-Setup aus der Zeit vor Mitte 2025 stammt und du sich nichts davon noch angeschaut hast, ist das die Lücke, die zu schließen sich lohnt. Das CQRS war die ganze Zeit in Ordnung.
