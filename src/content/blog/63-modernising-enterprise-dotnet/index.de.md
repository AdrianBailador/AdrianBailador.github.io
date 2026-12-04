---
title: "Legacy-.NET-Anwendungen modernisieren, ohne sie neu zu schreiben"
summary: "Die meisten Legacy-.NET-Anwendungen brauchen keine Neuentwicklung — sie brauchen einen Plan. So bewegt man eine echte Enterprise-Codebasis von .NET Framework zu modernem .NET, ohne die Feature-Arbeit zu stoppen: async-first Datenzugriff, strukturiertes Logging, Resilienz mit Polly, Health Checks und das Strangler-Fig-Pattern richtig umgesetzt."
date: "2026-06-21"
tags: ["dotnet", "csharp", "architecture", "aspnetcore", "legacy", "refactoring", "production"]
---

![Legacy-.NET-Anwendungen modernisieren, ohne sie neu zu schreiben – von Adrian Bailador Panero](modernising-enterprise-dotnet.png)

Die Codebasis war zwölf Jahre alt. Sie hatte als schlichte .NET Framework 4.5 Web API begonnen, war durch vier Akquisitionen gewachsen und trieb nun eine Logistikplattform an, die sechstausend Bestellungen pro Tag verarbeitete. Niemand verstand sie vollständig. Das Team, das sie gebaut hatte, war größtenteils weg. Die Dokumentation war ein 200-seitiges Word-Dokument, das ein System beschrieb, das es nicht mehr gab.

Das Geschäft brauchte drei Dinge: ein Feature, das die bestehende Architektur nicht unterstützen konnte, eine Performance, die zunehmend schwer gegenüber Stakeholdern zu erklären war, und Entwickler, die bereit waren, daran zu arbeiten — etwas, das genuin schwierig geworden war, sobald .NET Framework 4.x in einer Stellenausschreibung auftauchte.

Die Antwort, die in den Architektur-Meetings immer wieder aufkam, war "neu schreiben". Greenfield. Moderner Stack. Weiße Weste.

Wir haben es nicht getan. Und hier ist, warum — und was wir statt dessen gemacht haben.

## Warum Neuentwicklungen scheitern

Eine Neuentwicklung fühlt sich wie Klarheit an. Man entkommt den angesammelten Entscheidungen, den Workarounds, die auf Workarounds gestapelt sind, den APIs, die keinen Sinn mehr ergeben. Man bekommt die Chance, es richtig zu machen.

Das Problem ist, dass das alte System zwölf Jahre Geschäftslogik enthält, die niemand vollständig dokumentiert hat. Edge Cases, die 2016 in Produktion entdeckt und auf eine Weise behoben wurden, die beim Lesen des Codes nicht offensichtlich ist. Regeln, die aus Verträgen mit bestimmten Kunden stammen. Verhalten, das existiert, weil ein Regulator es 2019 verlangt hat und das Ticket geschlossen wurde, als jemand eine Einzeiler-Änderung in eine Methode committet hat, die sonst niemand berührt.

Eine Neuentwicklung liefert etwas, das korrekt aussieht und in Produktion auf Arten fehlschlägt, die Monate zur Diagnose brauchen. Joel Spolskys Argument — dass der alte Code Bugfixes enthält, von denen man nichts weiß — ist nicht theoretisch. Es passiert bei fast jeder Neuentwicklung, und es wird fast nie budgetiert.

Die Alternative ist inkrementelle Modernisierung: das System besser machen, ohne es anzuhalten, Teile ersetzen, ohne das Ganze neu zu schreiben, und Fortschritt an echten Ergebnissen messen statt an architektonischen Idealen.

## Beginne mit einer Diagnose, nicht mit einem Plan

Bevor du irgendetwas änderst, musst du verstehen, was du tatsächlich hast. Das ist der Schritt, den Teams überspringen, weil er sich wie eine Verzögerung anfühlt. Es ist der Schritt, der alles andere funktionieren lässt.

Führe Folgendes gegen die Solution aus:

```bash
# .NET Upgrade Assistant — bewertet die Upgrade-Bereitschaft
dotnet tool install -g upgrade-assistant
upgrade-assistant analyze MySolution.sln

# Sehen, welche Projekte noch auf Framework zielen
grep -r "TargetFramework" **/*.csproj

# Synchrone Datenbankaufrufe finden (grobe Heuristik)
grep -rn "\.ExecuteNonQuery\(\)\|\.ExecuteReader\(\)\|\.Fill(" --include="*.cs" .
```

Worauf du achten solltest:

- **Verteilung der Target Frameworks** — sind alle Projekte auf derselben Version, oder ist es ein Mix?
- **Synchrone I/O** — `ExecuteNonQuery()`, `SqlDataReader` ohne async, `Thread.Sleep` in Request-Pfaden
- **Statischer Zustand** — statische Service Locators, statische `HttpClient`-Instanzen, globaler mutabler Zustand
- **Muster unbehandelter Exceptions** — verschluckte Exceptions, leere Catch-Blöcke, Exceptions als Kontrollfluss genutzt
- **Aufrufe externer Abhängigkeiten** — HTTP-Aufrufe, Datenbankaufrufe, Queue-Interaktionen ohne Timeout oder Retry

Diese Diagnose erzeugt eine Karte. Nicht jeder Punkt auf dieser Karte muss behoben werden. Das Ziel ist zu wissen, welche die vom Geschäft benötigten Features blockieren, welche Performance-Risiken unter Last sind, und welche schlicht technische Schulden sind, die man später abtragen kann.

![Die achtphasige Modernisierungs-Roadmap, von der Diagnose bis zum Strangler Fig](roadmap-8-phases.svg)

## Phase 1: Das Target Framework aktualisieren

Der erste konkrete Schritt ist, Projekte von .NET Framework auf eine aktuelle LTS-Version zu heben. Das schaltet jede moderne API, jede Performance-Verbesserung und jeden Tooling-Vorteil frei. Es ist auch der Schritt mit dem höchsten gefühlten Risiko und dem vorhersehbarsten tatsächlichen Risiko, weil der .NET Upgrade Assistant genau dafür existiert.

```bash
dotnet tool install -g upgrade-assistant
upgrade-assistant upgrade MySolution.sln --target-tfm net9.0
```

Der Assistent läuft im interaktiven Modus, zeigt dir, was er ändern will, und lässt dich jeden Schritt bestätigen. Für die meisten Projekte erledigt er:

- Das Aktualisieren von `<TargetFramework>` in `.csproj`-Dateien
- Die Migration von `packages.config` zu `PackageReference`
- Das Aktualisieren von Paketversionen auf .NET-kompatible Äquivalente
- Das Markieren von APIs, die in modernem .NET nicht existieren, zur manuellen Prüfung

Die markierten Elemente sind die eigentliche Arbeit. Häufige Beispiele:

```csharp
// ❌ .NET Framework — kein Äquivalent in .NET 8
ConfigurationManager.AppSettings["key"]

// ✅ Modernes .NET
IConfiguration config; // injiziert
config["key"]

// ❌ HttpContext.Current — ASP.NET Classic
var user = HttpContext.Current.User.Identity.Name;

// ✅ ASP.NET Core
// IHttpContextAccessor injizieren oder HttpContext direkt in Controllern entgegennehmen
```

Führe die vollständige Testsuite nach jedem Projekt-Upgrade aus. Wenn du keine Testsuite hast, ist das Upgrade der Moment, um Characterisation Tests zu schreiben — Tests, die das bestehende Verhalten festhalten, richtig oder falsch, damit du weißt, ob du es geändert hast.

Characterisation Tests gegen ein Legacy-System sind nur vertrauenswürdig, wenn sie gegen eine echte Datenbank laufen, nicht gegen eine gemockte — Mocks tendieren dazu, jeder Annahme zuzustimmen, die man ohnehin schon über den alten Code hatte, was den Zweck zunichtemacht. [Testcontainers](https://dotnet.testcontainers.org/) löst das, indem es für die Dauer des Testlaufs eine ephemere, wegwerfbare Datenbank in Docker hochfährt:

```bash
dotnet add package Testcontainers.MsSql
```

```csharp
public class OrderServiceCharacterisationTests : IAsyncLifetime
{
    private readonly MsSqlContainer _sqlContainer = new MsSqlBuilder().Build();

    public async Task InitializeAsync()
    {
        await _sqlContainer.StartAsync();
        // hier bestehende Migrationen ausführen / einen produktionsnahen Schema-Dump wiederherstellen
    }

    public Task DisposeAsync() => _sqlContainer.DisposeAsync().AsTask();

    [Fact]
    public async Task ProcessOrder_AppliesLegacyDiscountRule_ForBulkCustomers()
    {
        using var connection = new SqlConnection(_sqlContainer.GetConnectionString());
        // führt den Legacy-Codepfad gegen eine echte, wegwerfbare SQL-Server-Instanz aus
    }
}
```

Das zählt bei Legacy-.NET mehr als bei neuem Code: Eine zwölf Jahre alte Codebasis hat oft Geschäftsregeln, die als Stored Procedures, Trigger oder berechnete Spalten implementiert sind und die ein Mock nicht nachbilden kann. Testcontainers lässt die Characterisation-Suite das tatsächliche Schema und die tatsächlichen Stored Procedures durchlaufen, sodass eine Verhaltensänderung sowohl in der C#- als auch in der Datenbankschicht erkannt wird.

## Phase 2: Weg von EF6 und EDMX

Wenn die Anwendung älter als EF Core ist, nutzt sie fast sicher EF6 mit einem EDMX — einem visuellen, vom Designer generierten Modell mit einem `.tt`-Template, das Entitätsklassen, einen `DbContext` und XML-Mapping in einem eng gekoppelten Bündel erzeugt. EDMX existiert in EF Core nicht, und das ist üblicherweise der größte Engpass der gesamten Modernisierung, größer als das Framework-Upgrade selbst.

Die ehrliche Version dieser Arbeit hat drei Teile, und einen davon zu überspringen ist der Grund, warum Migrationen monatelang stocken:

**1 — Inventarisieren, was das EDMX tatsächlich tut.** Öffne es und suche gezielt nach:
- **Stored-Procedure-Mappings** für Inserts/Updates/Deletes (EF Core unterstützt den Aufruf von Stored Procedures, aber die vom Designer generierte Mapping-Syntax lässt sich nicht übertragen — sie müssen über `ModelBuilder` neu verdrahtet werden)
- **Komplexe Typen und Vererbungsmapping** (TPH/TPT/TPC) — EF Cores Unterstützung unterscheidet sich von der von EF6 auf eine Weise, die das generierte SQL verändert
- **Datenbank-generierte berechnete Spalten und Trigger** — diese brauchen in EF Core explizite Konfiguration über `[DatabaseGenerated]` oder `HasComputedColumnSql`; das EDMX von EF6 hat vieles davon aus dem Designer abgeleitet

```bash
# EF Core hat ein Community-Tool, um ein EDMX in Code First zurückzuentwickeln
dotnet tool install -g ErikEJ.EFCorePowerTools
```

**2 — Zu Code First wechseln, gegen die bestehende Datenbank, bevor irgendein Schema geändert wird.** Das Ziel dieser Phase ist ein gleichwertiges Modell in EF Core, kein verbessertes. Widerstehe dem Drang, das Schema gleich mit "aufzuräumen" — das macht aus einer mechanischen Migration eine Neugestaltung mit dem Risikoumfang einer Neugestaltung.

```csharp
// ✅ EF Core Code First, gemappt auf das unveränderte Legacy-Schema
public class AppDbContext : DbContext
{
    public DbSet<Order> Orders => Set<Order>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Order>(entity =>
        {
            entity.ToTable("tbl_Orders"); // Legacy-Tabellenname, unverändert beibehalten
            entity.Property(o => o.TotalAmount).HasColumnType("decimal(18,2)");
            // Stored-Procedure-Mapping, das das EDMX früher visuell generierte
            entity.InsertUsingStoredProcedure("usp_InsertOrder", sp => sp
                .HasParameter(o => o.CustomerId)
                .HasParameter(o => o.TotalAmount)
                .HasResultColumn(o => o.OrderId));
        });
    }
}
```

**3 — Alten und neuen Datenzugriff gegen die Characterisation Tests nebeneinander laufen lassen.** Bevor du den EF6-`DbContext` ausmusterst, führe dieselbe Testcontainers-gestützte Testsuite gegen den EF6-Pfad und den neuen EF-Core-Pfad aus und vergleiche die Ergebnisse. EF Cores LINQ-Übersetzung ist nicht identisch mit der von EF6 — Abfragen, die sich in EF6 auf clientseitige Auswertung verlassen haben, werfen in EF Core Exceptions oder ändern still ihr Verhalten. Dieser Vergleichsschritt fängt das ab, bevor es die Produktion tut.

Schwere, auf Stored Procedures basierende EDMX-Modelle sind der Fall, in dem "die Datenschicht sauber neu schreiben" verlockend und meist falsch ist, aus demselben Grund, warum eine vollständige Neuentwicklung falsch ist: Die Stored Procedures kodieren Geschäftsregeln, die niemand dokumentiert hat. Migriere das Mapping, nicht die Logik, und modernisiere die Logik später als separate, bewusste Entscheidung.

![EF6 und EDMX migrieren zu EF Core Code First, nebeneinander verifiziert, bevor der alte Kontext ausgemustert wird](ef6-to-efcore-migration.svg)

## Phase 3: Statischen Zustand und Service Locators ersetzen

Legacy-.NET-Anwendungen sind voll von statischem Zustand. Das war zu seiner Zeit idiomatisch.

```csharp
// ❌ Häufiges Pattern in .NET-Framework-Apps
public class OrderService
{
    public void ProcessOrder(int orderId)
    {
        var logger = LogManager.GetLogger(typeof(OrderService)); // statischer Lookup
        var db = DatabaseFactory.GetConnection();               // statische Factory
        var emailService = ServiceLocator.Get<IEmailService>(); // Service Locator

        // Geschäftslogik
    }
}
```

Das Problem ist nicht ästhetisch. Statische Abhängigkeiten sind für Tests unsichtbar, machen Verhalten unter gleichzeitiger Last unvorhersehbar und verhindern, dass der DI-Container Lifetimes verwaltet. Ersetze sie durch Constructor Injection:

```csharp
// ✅ Constructor Injection — testbar, explizit, vom Container verwaltet
public class OrderService
{
    private readonly ILogger<OrderService> _logger;
    private readonly AppDbContext _db;
    private readonly IEmailService _emailService;

    public OrderService(
        ILogger<OrderService> logger,
        AppDbContext db,
        IEmailService emailService)
    {
        _logger = logger;
        _db = db;
        _emailService = emailService;
    }

    public async Task ProcessOrderAsync(int orderId, CancellationToken ct = default)
    {
        // Geschäftslogik
    }
}
```

Registriere die Services in `Program.cs`:

```csharp
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<IEmailService, SmtpEmailService>();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Default")));
```

Versuche nicht, alles auf einmal zu konvertieren. Wähle die Services im kritischen Pfad — die, die das Geschäft ändern muss — und konvertiere diese zuerst. Der Rest kann warten.

## Phase 4: Es async machen — ohne es zu zerbrechen

Synchrone I/O in einer Webanwendung blockiert Threads. Unter anhaltender Last erschöpft sich der Thread Pool und Requests stauen sich in der Warteschlange. Das ist das Performance-Problem, das von außen am schwersten zu diagnostizieren ist (die Latenz steigt stetig; die Fehlerrate schnellt hoch, wenn die Warteschlange voll ist) und von innen am leichtesten zu beheben.

Das gefährliche Mittelding ist Sync-over-Async: `.Result` oder `.Wait()` auf einer Task aus synchronem Code aufrufen. Das hilft nicht — es blockiert einen Thread genauso wie ein synchroner Aufruf, und es kann bei älteren Synchronization Contexts zu einem Deadlock führen.

```csharp
// ❌ Sync-over-Async — blockiert einen Thread, kann deadlocken
public Order GetOrder(int id)
{
    return _db.Orders.FindAsync(id).Result; // niemals so machen
}

// ❌ Immer noch falsch — gleiches Problem, andere Syntax
public Order GetOrder(int id)
{
    return _db.Orders.FindAsync(id).GetAwaiter().GetResult();
}

// ✅ Async bis ganz nach unten
public async Task<Order?> GetOrderAsync(int id, CancellationToken ct = default)
{
    return await _db.Orders.FindAsync([id], ct);
}
```

Die Async-Konvertierung muss den Call-Stack nach oben durchziehen. Du kannst eine Methode async machen und ihre Aufrufer synchron lassen — das verschiebt das Sync-over-Async-Problem nur eine Ebene höher. Beginne an der I/O-Grenze (Datenbankaufruf, HTTP-Aufruf, Dateizugriff) und arbeite dich hoch bis zur Controller-Action.

Controller-Actions in ASP.NET Core unterstützen `async Task<IActionResult>` nativ:

```csharp
// ✅ Async-Controller — ASP.NET Core handhabt den Thread korrekt
[HttpGet("{id}")]
public async Task<ActionResult<OrderDto>> GetOrder(int id, CancellationToken ct)
{
    var order = await _orderService.GetOrderAsync(id, ct);
    return order is null ? NotFound() : Ok(order.ToDto());
}
```

Gib den `CancellationToken` durch jeden Async-Aufruf weiter. Wenn ein Client mitten in der Anfrage die Verbindung trennt, bricht ASP.NET Core das Token ab — und jede awaitete Operation, die es respektiert, beendet sich sauber, statt bis zum Ende für ein Ergebnis zu laufen, auf das niemand wartet.

## Phase 5: Strukturiertes Logging hinzufügen

Legacy-Anwendungen loggen mit `Console.WriteLine`, `Debug.WriteLine`, oder Frameworks wie log4net, die in Textdateien schreiben. Textlogs lassen sich nicht aggregieren, nicht filtern, und unterstützen keine Abfragen jenseits von grep.

Ersetze sie durch `Microsoft.Extensions.Logging` und einen strukturierten Sink. Der eingebaute Logger funktioniert ab dem ersten Tag; füge einen Provider für den Ort hinzu, an den du deine Logs schickst:

```bash
dotnet add package Serilog.AspNetCore
dotnet add package Serilog.Sinks.Console
dotnet add package Serilog.Sinks.Seq  # oder Elasticsearch, OpenTelemetry usw.
```

```csharp
// Program.cs
builder.Host.UseSerilog((context, config) =>
{
    config
        .ReadFrom.Configuration(context.Configuration)
        .Enrich.FromLogContext()
        .WriteTo.Console(outputTemplate:
            "[{Timestamp:HH:mm:ss} {Level:u3}] {Message:lj} {Properties:j}{NewLine}{Exception}")
        .WriteTo.Seq("http://localhost:5341"); // oder dein Log-Aggregator
});
```

Die wichtigste Verschiebung ist die von Nachrichtenformatierung zu Property-Logging:

```csharp
// ❌ Textlog — nicht durchsuchbar, unstrukturiert
_logger.LogInformation($"Order {orderId} processed in {elapsed}ms for customer {customerId}");

// ✅ Strukturiertes Log — jede Property ist abfragbar
_logger.LogInformation(
    "Order {OrderId} processed in {ElapsedMs}ms for customer {CustomerId}",
    orderId, elapsed, customerId);
```

Der String sieht im Terminal gleich aus. In einem Log-Aggregator sind `OrderId`, `ElapsedMs` und `CustomerId` indizierte Felder. Du kannst "alle Bestellungen von Kunde 42, die mehr als 500 ms gedauert haben" abfragen, ohne Text zu parsen.

## Phase 6: Resilienz für externe Aufrufe hinzufügen

Jeder Aufruf, den deine Anwendung an ein externes System macht — eine Datenbank, eine HTTP-API, einen Message Broker — kann fehlschlagen. Die meisten Legacy-Anwendungen handhaben das mit try/catch und vielleicht einer handgeschriebenen Retry-Schleife. Die Probleme: Die Retry-Logik ist nicht konsistent, Timeouts sind nicht gesetzt, und es gibt keinen Circuit Breaker, der das Hämmern auf eine wirklich ausgefallene Abhängigkeit stoppt.

Polly v8 löst das mit typisierten Resilience-Pipelines:

```bash
dotnet add package Microsoft.Extensions.Http.Resilience
```

```csharp
// Program.cs — gilt für jeden unter diesem Namen registrierten HttpClient
builder.Services.AddHttpClient<PaymentGatewayClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["PaymentGateway:BaseUrl"]!);
    client.Timeout = TimeSpan.FromSeconds(30);
})
.AddStandardResilienceHandler(options =>
{
    // Retry: 3 Versuche mit exponentiellem Backoff + Jitter
    options.Retry.MaxRetryAttempts = 3;
    options.Retry.Delay = TimeSpan.FromSeconds(1);
    options.Retry.UseJitter = true;

    // Circuit Breaker: öffnet nach 5 Fehlern in 30s, versucht es nach 30s erneut
    options.CircuitBreaker.FailureRatio = 0.5;
    options.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(30);
    options.CircuitBreaker.BreakDuration = TimeSpan.FromSeconds(30);

    // Timeout pro Versuch
    options.AttemptTimeout.Timeout = TimeSpan.FromSeconds(10);
});
```

Für Datenbankaufrufe und andere Nicht-HTTP-Operationen nutze den generischen `ResiliencePipelineBuilder`:

```csharp
var pipeline = new ResiliencePipelineBuilder()
    .AddRetry(new RetryStrategyOptions
    {
        MaxRetryAttempts = 3,
        Delay = TimeSpan.FromMilliseconds(500),
        BackoffType = DelayBackoffType.Exponential,
        ShouldHandle = new PredicateBuilder()
            .Handle<SqlException>(ex => ex.IsTransient)
    })
    .AddTimeout(TimeSpan.FromSeconds(5))
    .Build();

await pipeline.ExecuteAsync(async ct =>
{
    await _db.SaveChangesAsync(ct);
}, cancellationToken);
```

Die Kerneinsicht: Resilienz ist ein Querschnittsthema, keine Sache, die jeder Service ad hoc selbst implementieren sollte. Definiere sie einmal auf Ebene der `HttpClient`-Registrierung oder des Pipeline-Aufbaus. Der aufrufende Code bleibt sauber.

## Phase 7: Health Checks hinzufügen

Ein Health-Check-Endpunkt ist der minimale Observability-Vertrag zwischen deinem Service und seiner Infrastruktur. Kubernetes nutzt ihn für Liveness- und Readiness-Probes. Load Balancer nutzen ihn, um Traffic zu routen. Uptime-Monitore nutzen ihn, um Alarme zu senden.

```csharp
// Program.cs
builder.Services.AddHealthChecks()
    .AddDbContextCheck<AppDbContext>("database")
    .AddUrlGroup(new Uri(builder.Configuration["PaymentGateway:BaseUrl"] + "/health"),
        name: "payment-gateway",
        tags: ["external"])
    .AddCheck("memory", () =>
    {
        var allocated = GC.GetTotalMemory(forceFullCollection: false);
        var threshold = 1024L * 1024 * 512; // 512 MB
        return allocated < threshold
            ? HealthCheckResult.Healthy($"{allocated / 1024 / 1024}MB")
            : HealthCheckResult.Degraded($"{allocated / 1024 / 1024}MB — approaching limit");
    });

// Zwei Endpunkte mappen: einen für Liveness, einen für Readiness
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false // Liveness: bestätigt nur, dass der Prozess läuft
});

app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => !check.Tags.Contains("external"), // Readiness: nur interne Abhängigkeiten
    ResponseWriter = UIResponseWriter.WriteHealthCheckUIResponse
});
```

Die Trennung zwischen Liveness und Readiness ist wichtig. Eine Liveness-Probe, die die Datenbank prüft, startet den Pod neu, wenn die Datenbank langsam ist — und tötet damit einen völlig gesunden Prozess. Liveness sollte nur prüfen, dass der Prozess lebt und nicht deadlocked ist. Readiness prüft, ob der Service Traffic verarbeiten kann.

## Phase 8: Der Strangler Fig — inkrementell ersetzen

Der Strangler Fig ist das Architekturmuster, um ein Legacy-System ohne Neuentwicklung zu ersetzen. Du baust neue Funktionalität neben dem alten System auf und routest Traffic nach und nach vom Alten zum Neuen, bis der Legacy-Code so lange erstickt wird, bis nichts mehr von ihm abhängt.

![Traffic, geroutet von einem Feature-Flag-Router zu Legacy- und neuem System, mit einer Anti-Corruption Layer, die beide über eine gemeinsame Datenbank verbindet](strangler-fig-pattern.svg)

In .NET sieht das typischerweise so aus:

**1 — Neuer Service, gleiche Datenbank (zunächst)**

Baue neue Endpunkte neben den alten auf. Sie können sich die gleiche Datenbank teilen, während die Migration läuft — das ist ein pragmatischer Kompromiss, kein dauerhafter Zustand.

```
/api/v1/orders  → Legacy-Controller (bestehender Code, unverändert)
/api/v2/orders  → Neuer Controller (moderner Code, DI, async, validiert)
```

**2 — Die Anti-Corruption Layer einführen**

Wenn der neue Code Funktionalität aus dem alten System konsumieren muss (für Features, die noch nicht neu gebaut wurden), umhülle den alten Code mit einer ACL. Das neue System spricht das neue Modell; die ACL übersetzt.

```csharp
// Neues Domänenmodell
public record OrderSummary(int Id, Money Total, OrderStatus Status);

// ACL — übersetzt vom Legacy-Modell ins neue Modell
public class LegacyOrderAdapter : IOrderRepository
{
    private readonly LegacyOrderService _legacy; // alter Code

    public async Task<OrderSummary?> GetOrderAsync(int id, CancellationToken ct)
    {
        // Ruft Legacy-Code auf, übersetzt das Ergebnis
        var legacyOrder = _legacy.GetOrder(id); // synchron, liefert LegacyOrder
        if (legacyOrder is null) return null;

        return new OrderSummary(
            legacyOrder.OrderId,
            new Money(legacyOrder.TotalAmount, Currency.EUR),
            MapStatus(legacyOrder.StatusCode));
    }

    private static OrderStatus MapStatus(int code) => code switch
    {
        1 => OrderStatus.Pending,
        2 => OrderStatus.Processing,
        3 => OrderStatus.Completed,
        _ => OrderStatus.Unknown
    };
}
```

**3 — Schrittweise routen, messen, ausmustern**

Nutze Feature Flags oder Routing-Regeln, um einen Prozentsatz des Traffics an die neue Implementierung zu senden. Messe Fehlerraten, Latenz und Korrektheit im Vergleich zum alten System. Wenn das Vertrauen hoch genug ist, route alles zum neuen Code und lösche den alten.

```csharp
// Feature-Flag-Routing — grob, aber wirksam
app.MapGet("/api/orders/{id}", async (int id, IFeatureManager features, ...) =>
{
    if (await features.IsEnabledAsync("UseNewOrderService"))
        return await newOrderService.GetOrderAsync(id, ct);

    return await legacyOrderAdapter.GetOrderAsync(id, ct);
});
```

Der Strangler Fig funktioniert, weil er auf jedem Schritt reversibel ist. Wenn der neue Code kaputtgeht, routest du zurück zum alten Code. Wenn der alte Code einen Bug hat, von dem du nichts wusstest, repliziere ihn im neuen Code, bevor du den alten ausmusterst. Zu keinem Zeitpunkt bist du an eine Neuentwicklung gebunden, die sich nicht teilweise zurückrollen lässt.

## Was nicht modernisiert werden sollte

Nicht alles sollte angefasst werden. Das Ziel ist ein System, das dem Geschäft besser dient — nicht ein System, das architektonische Prinzipien erfüllt.

**Lass stabilen, getesteten Code in Ruhe.** Wenn ein Modul korrekt funktioniert, keine Performance-Probleme hat und für keine kommenden Features geändert werden muss, ist der Aufwand, es zu modernisieren, reiner Overhead. Das Geschäft profitiert nicht von Async-Versionen von Code, der einmal am Tag nach Zeitplan läuft.

**Füge keine Abstraktionen für zukünftige Flexibilität hinzu.** Jede Abstraktionsschicht, die du hinzufügst, um "es später leichter änderbar zu machen", muss von jedem Entwickler gewartet werden, der diesen Code liest. Füge sie hinzu, wenn die Flexibilität gebraucht wird, nicht vorher.

**Stülpe Patterns nicht Code über, der sie nicht braucht.** CQRS in einem Service mit drei Endpunkten und zwanzig Queries fügt Komplexität ohne Nutzen hinzu. Die Patterns, die in diesem Artikel durchgängig auftauchen — strukturiertes Logging, Health Checks, Resilience-Pipelines — liefern Wert unabhängig von Traffic und Teamgröße. Architekturmuster wie CQRS, Event Sourcing und Domain-Driven Design sind wertvoll, wenn das Problem sie verlangt.

## Fortschritt messen

Modernisierung ohne Messung ist Renovierung ohne Bauplan. Verfolge Folgendes:

- **P99-Latenz** bei geänderten Endpunkten — Async-Konvertierung und Connection Pooling bringen hier sichtbare Verbesserungen.
- **Thread-Pool-Starvation-Ereignisse** — verfügbar über `EventCounters` oder `dotnet-counters monitor`. Sie sinken nach der Async-Konvertierung auf nahezu null.
- **Build-Zeit** — der Wechsel zu modernem .NET verkürzt die Build-Zeiten typischerweise deutlich.
- **Deployment-Frequenz** — wenn die Modernisierung wirkt, wird das Team schneller, nicht langsamer.
- **Fehlerrate im kritischen Pfad** — Resilience-Pipelines und ordentliche Exception-Behandlung bringen hier messbare Rückgänge.

Eine Modernisierung, die sich nicht in den Metriken zeigt, funktioniert entweder nicht oder behebt die falschen Dinge.

## Die zwölf Jahre alte Anwendung

Wir haben die Logistikplattform nicht neu geschrieben. Über achtzehn Monate haben wir sie auf .NET 9 gehoben, den kritischen Pfad auf async umgestellt, die Logdateien durch strukturiertes Logging in Seq ersetzt, Polly-Pipelines für jeden externen Aufruf hinzugefügt, den Health Check in Liveness und Readiness aufgeteilt, und das Bestellverarbeitungsmodul mit dem Strangler Fig neu gebaut — neuer Code neben dem alten, schrittweise Traffic-Verschiebung, alter Code ausgemustert, sobald Vertrauen hergestellt war.

Das Team ist schneller. Die Plattform bewältigt das dreifache tägliche Bestellvolumen, ohne zusätzliche Infrastruktur. Entwickler wollen jetzt daran arbeiten.

Die zwölf Jahre alte Anwendung läuft immer noch. Sie ist nur nicht mehr dieselbe zwölf Jahre alte Anwendung, die sie einmal war.

---

*Vollständiger Quellcode: [github.com/AdrianBailador/enterprise-dotnet-modernisation](https://github.com/AdrianBailador/enterprise-dotnet-modernisation)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/enterprise-dotnet-modernisation/issues).*
