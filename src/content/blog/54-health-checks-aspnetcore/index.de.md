---
title: "Health Checks in ASP.NET Core: jenseits des einfachen /health-Endpoints"
summary: "Die meisten Entwickler fügen einen /health-Endpoint hinzu und betrachten die Sache als erledigt. So baut man Health Checks, die tatsächlich sagen, was nicht stimmt — Datenbank, externe APIs, Festplattenspeicher und Kubernetes-Probes, alles mit produktionsreifem Code."
date: "2026-04-12"
tags: ["aspnetcore", "dotnet", "csharp", "healthchecks", "kubernetes", "devops", "production"]
---

![Health Checks in ASP.NET Core: Beyond the Basic /health Endpoint – by Adrian Bailador Panero](health-checks.png)

Ein Dienst, der auf `/health` `200 OK` zurückgibt, bedeutet nicht, dass er gesund ist. Es bedeutet, dass der Prozess läuft und der Route-Handler ausgeführt wurde. Ihre Datenbank könnte unerreichbar sein, Ihr Message Broker offline, Ihre Festplatte zu 99 % voll — und `/health` würde trotzdem grün zurückgeben.

Ich habe genau diese Situation einen stillen Ausfall verursachen sehen. Der Load Balancer war zufrieden, Kubernetes startete nichts neu, und das Monitoring-Dashboard zeigte alle Services als up. Währenddessen schlug jede Anfrage, die die Datenbank berührte, fehl. Der Health Check log.

So bringt man ihn zur Wahrheit.

## Das Setup, das jeder hat

```csharp
// Program.cs — the version that gives you false confidence
app.MapGet("/health", () => "Healthy");
```

Oder etwas besser, mit der eingebauten Middleware:

```csharp
builder.Services.AddHealthChecks();
app.MapHealthChecks("/health");
```

Beide geben `200 OK` zurück, solange der Prozess läuft. Keiner der beiden prüft etwas Bedeutsames.

## Was ASP.NET-Core-Health-Checks wirklich bieten

Das Paket `Microsoft.AspNetCore.Diagnostics.HealthChecks` (im ASP.NET-Core-Metapaket enthalten) bietet eine erweiterbare Pipeline, in der jeder Check `IHealthCheck` implementiert:

```csharp
public interface IHealthCheck
{
    Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default);
}
```

Ein `HealthCheckResult` ist einer von drei Zuständen:

- `HealthCheckResult.Healthy()` — alles in Ordnung
- `HealthCheckResult.Degraded()` — funktioniert, aber nicht mit voller Kapazität
- `HealthCheckResult.Unhealthy()` — etwas ist defekt

Der Gesamtstatus des Endpoints ist der schlechteste Status unter allen registrierten Checks. Ein einziger `Unhealthy`-Check lässt den gesamten Endpoint `503 Service Unavailable` zurückgeben.

## Prüfen, was wirklich zählt

### Datenbankkonnektivität

Der kritischste Check für die meisten APIs. Installieren Sie das NuGet-Paket für Ihre Datenbank:

```bash
dotnet add package AspNetCore.HealthChecks.SqlServer
dotnet add package AspNetCore.HealthChecks.NpgSql       # PostgreSQL
dotnet add package AspNetCore.HealthChecks.MySql         # MySQL
```

```csharp
builder.Services.AddHealthChecks()
    .AddSqlServer(
        connectionString: builder.Configuration.GetConnectionString("DefaultConnection")!,
        healthQuery: "SELECT 1",
        name: "sql-server",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["database", "sql"])
    .AddNpgSql(
        connectionString: builder.Configuration.GetConnectionString("Postgres")!,
        name: "postgresql",
        tags: ["database", "postgres"]);
```

> **Eine Anmerkung zu `SELECT 1`:** Es ist der Industriestandard für diesen Check — schnell, universell unterstützt und harmlos. Manche Puristen argumentieren, es prüfe nur die Verbindung, nicht ob die Datenbank gesperrt ist oder ob der Anwendungsbenutzer Schreibrechte hat. Sie haben recht. Für die meisten Services reicht Konnektivität aus. Brauchen Sie tiefere Sicherheit, ersetzen Sie es durch eine leichte Query gegen eine bekannte Tabelle: `SELECT TOP 1 1 FROM Orders WITH (NOLOCK)`. Übertreiben Sie es nur nicht — ein Health Check, der unter Last 500ms braucht, ist schlimmer als `SELECT 1`.

### Redis-Cache

```bash
dotnet add package AspNetCore.HealthChecks.Redis
```

```csharp
builder.Services.AddHealthChecks()
    .AddRedis(
        redisConnectionString: builder.Configuration.GetConnectionString("Redis")!,
        name: "redis",
        failureStatus: HealthStatus.Degraded, // degraded, not unhealthy — cache miss is survivable
        tags: ["cache"]);
```

Beachten Sie, dass ich hier `Degraded` verwende. Fällt Redis aus, funktioniert meine App trotzdem weiter — sie wird langsamer, aber nicht versagen. Diese Unterscheidung ist wichtig für Kubernetes-Probes, wie wir später sehen werden.

### Externe HTTP-Abhängigkeiten

```bash
dotnet add package AspNetCore.HealthChecks.Uris
```

```csharp
builder.Services.AddHealthChecks()
    .AddUrlGroup(
        uri: new Uri("https://api.stripe.com/v1/"),
        name: "stripe-api",
        failureStatus: HealthStatus.Degraded,
        tags: ["external"]);
```

### Einen eigenen Health Check schreiben

Existiert kein Paket für Ihre Abhängigkeit, schreiben Sie Ihren eigenen. Das ist unkompliziert:

```csharp
public class OrderServiceHealthCheck : IHealthCheck
{
    private readonly IOrderRepository _orderRepository;

    public OrderServiceHealthCheck(IOrderRepository orderRepository)
    {
        _orderRepository = orderRepository;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var canConnect = await _orderRepository.CanConnectAsync(cancellationToken);

            if (!canConnect)
            {
                return HealthCheckResult.Unhealthy("Order repository is unreachable.");
            }

            var pendingOrders = await _orderRepository.GetPendingCountAsync(cancellationToken);

            // Degraded if queue is building up — not broken, but worth knowing
            if (pendingOrders > 10_000)
            {
                return HealthCheckResult.Degraded(
                    $"Order queue is growing: {pendingOrders} pending orders.",
                    data: new Dictionary<string, object> { ["pending_orders"] = pendingOrders });
            }

            return HealthCheckResult.Healthy(
                data: new Dictionary<string, object> { ["pending_orders"] = pendingOrders });
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy(
                "Order service check threw an exception.",
                exception: ex);
        }
    }
}
```

Registrieren Sie ihn:

```csharp
builder.Services.AddHealthChecks()
    .AddCheck<OrderServiceHealthCheck>(
        name: "order-service",
        failureStatus: HealthStatus.Unhealthy,
        tags: ["orders", "database"]);
```

### Festplattenspeicher

Ein Check, der fast immer fehlt — und der im ungünstigsten Moment zuschlägt:

```csharp
public class DiskSpaceHealthCheck : IHealthCheck
{
    private readonly long _minimumFreeBytesThreshold;

    public DiskSpaceHealthCheck(long minimumFreeMegabytes = 500)
    {
        _minimumFreeBytesThreshold = minimumFreeMegabytes * 1024 * 1024;
    }

    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        var drive = DriveInfo.GetDrives()
            .FirstOrDefault(d => d.IsReady && d.Name == "/");

        if (drive is null)
        {
            return Task.FromResult(HealthCheckResult.Unhealthy("Root drive not found."));
        }

        var freeBytes = drive.AvailableFreeSpace;
        var freeMb = freeBytes / (1024 * 1024);

        var data = new Dictionary<string, object>
        {
            ["free_mb"] = freeMb,
            ["total_mb"] = drive.TotalSize / (1024 * 1024)
        };

        if (freeBytes < _minimumFreeBytesThreshold)
        {
            return Task.FromResult(
                HealthCheckResult.Unhealthy($"Low disk space: {freeMb} MB free.", data: data));
        }

        if (freeBytes < _minimumFreeBytesThreshold * 2)
        {
            return Task.FromResult(
                HealthCheckResult.Degraded($"Disk space getting low: {freeMb} MB free.", data: data));
        }

        return Task.FromResult(HealthCheckResult.Healthy(data: data));
    }
}
```

## Checks für Kubernetes-Probes taggen

Hier werden Health Checks von nützlich zu unverzichtbar. Kubernetes verwendet drei Probes:

| Probe | Zweck | Konsequenz bei Fehlschlag |
|---|---|---|
| **Liveness** | Ist der Prozess am Leben? | Container neu starten |
| **Readiness** | Kann er Traffic bedienen? | Aus dem Load Balancer entfernen |
| **Startup** | Hat er den Start abgeschlossen? | Liveness/Readiness noch nicht prüfen |

Sie wollen nicht, dass ein langsames Redis Ihren Pod neu startet. Sie wollen, dass er aufhört, Traffic zu erhalten, bis Redis sich erholt. Tags erlauben Ihnen, verschiedene Checks auf verschiedene Endpoints zu routen:

```csharp
builder.Services.AddHealthChecks()
    .AddSqlServer(
        connectionString: connectionString,
        name: "sql-server",
        tags: ["ready"])                        // readiness only
    .AddRedis(
        redisConnectionString: redisConnection,
        name: "redis",
        failureStatus: HealthStatus.Degraded,
        tags: ["ready"])                        // readiness only
    .AddCheck<DiskSpaceHealthCheck>(
        name: "disk-space",
        tags: ["live", "ready"])                // both
    .AddCheck<OrderServiceHealthCheck>(
        name: "order-service",
        tags: ["ready"]);                       // readiness only
```

Mappen Sie separate, nach Tag gefilterte Endpoints:

```csharp
// Liveness — only checks the process is alive and has disk space
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("live"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,    // degraded still alive
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});

// Readiness — checks everything needed to serve requests
app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),
    ResultStatusCodes =
    {
        [HealthStatus.Healthy] = StatusCodes.Status200OK,
        [HealthStatus.Degraded] = StatusCodes.Status200OK,    // degraded can still serve
        [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable
    }
});
```

Kubernetes-Konfiguration:

```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 8080
  initialDelaySeconds: 10
  periodSeconds: 15
  failureThreshold: 3

readinessProbe:
  httpGet:
    path: /health/ready
    port: 8080
  initialDelaySeconds: 5
  periodSeconds: 10
  failureThreshold: 3

startupProbe:
  httpGet:
    path: /health/live
    port: 8080
  initialDelaySeconds: 0
  periodSeconds: 5
  failureThreshold: 30   # 30 * 5s = 150 seconds to start up
```

## Reichhaltige JSON-Antworten

Standardmäßig gibt der Health-Endpoint reinen Text zurück (`Healthy`, `Degraded`, `Unhealthy`). Für Monitoring-Dashboards und Debugging wollen Sie JSON:

```csharp
app.MapHealthChecks("/health", new HealthCheckOptions
{
    ResponseWriter = WriteHealthCheckResponse
});

static Task WriteHealthCheckResponse(HttpContext context, HealthReport report)
{
    context.Response.ContentType = "application/json";

    var response = new
    {
        status = report.Status.ToString(),
        duration = report.TotalDuration.TotalMilliseconds,
        checks = report.Entries.Select(e => new
        {
            name = e.Key,
            status = e.Value.Status.ToString(),
            description = e.Value.Description,
            duration = e.Value.Duration.TotalMilliseconds,
            data = e.Value.Data,
            exception = e.Value.Exception?.Message
        })
    };

    return context.Response.WriteAsync(
        JsonSerializer.Serialize(response, new JsonSerializerOptions
        {
            WriteIndented = true,
            PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower
        }));
}
```

Ausgabe:

```json
{
  "status": "Degraded",
  "duration": 142.5,
  "checks": [
    {
      "name": "sql-server",
      "status": "Healthy",
      "duration": 12.3,
      "data": {}
    },
    {
      "name": "redis",
      "status": "Degraded",
      "description": "Redis connection timeout after 5000ms",
      "duration": 5001.2,
      "data": {}
    },
    {
      "name": "disk-space",
      "status": "Healthy",
      "duration": 0.8,
      "data": {
        "free_mb": 42301,
        "total_mb": 102400
      }
    }
  ]
}
```

## Einen Timeout pro Check hinzufügen

Ein Health Check, der hängt, ist schlimmer als einer, der schnell fehlschlägt. Fügen Sie einen Timeout hinzu, damit eine langsame Abhängigkeit nicht den gesamten Health-Endpoint blockiert:

```csharp
public class ExternalPaymentApiHealthCheck : IHealthCheck
{
    private readonly HttpClient _httpClient;

    public ExternalPaymentApiHealthCheck(IHttpClientFactory factory)
    {
        _httpClient = factory.CreateClient("payment-api");
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        cts.CancelAfter(TimeSpan.FromSeconds(3)); // never wait more than 3 seconds

        try
        {
            var response = await _httpClient.GetAsync("/ping", cts.Token);

            return response.IsSuccessStatusCode
                ? HealthCheckResult.Healthy()
                : HealthCheckResult.Degraded($"Payment API returned {(int)response.StatusCode}");
        }
        catch (OperationCanceledException)
        {
            return HealthCheckResult.Degraded("Payment API timed out after 3 seconds.");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("Payment API unreachable.", ex);
        }
    }
}
```

## Häufige Fehler

### Fehler 1: Health-Check-Details öffentlich exponieren

Die JSON-Antwort mit Datenbanknamen, Hinweisen auf Verbindungsinformationen in Exception-Meldungen und Stack-Traces sollte nicht öffentlich sein. Ich habe erlebt, wie Exception-Stack-Traces Connection Strings über einen öffentlichen `/health/detail`-Endpoint durchsickern ließen. Schränken Sie ihn ein.

Die einfachste Option ist das Filtern nach Host:

```csharp
// Public endpoint — minimal response
app.MapHealthChecks("/health", new HealthCheckOptions
{
    ResponseWriter = (ctx, report) =>
    {
        ctx.Response.ContentType = "text/plain";
        return ctx.Response.WriteAsync(report.Status.ToString());
    }
});

// Internal endpoint — full details, restricted by host
app.MapHealthChecks("/health/detail", new HealthCheckOptions
{
    ResponseWriter = WriteHealthCheckResponse
}).RequireHost("*.internal.mycompany.com");
```

Aber in Unternehmensumgebungen mit einem Service Mesh wie Istio kann das Filtern nach Host unzuverlässig sein — das Mesh schreibt Header um, und internes Routing macht `RequireHost` unvorhersehbar. In solchen Fällen ist eine einfache API-Key-Middleware robuster:

```csharp
app.MapHealthChecks("/health/detail", new HealthCheckOptions
{
    ResponseWriter = WriteHealthCheckResponse
}).AddEndpointFilter(async (context, next) =>
{
    var config = context.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
    var expectedKey = config["HealthChecks:ApiKey"];
    var providedKey = context.HttpContext.Request.Headers["X-Health-Key"].FirstOrDefault();

    if (string.IsNullOrEmpty(expectedKey) || providedKey != expectedKey)
    {
        context.HttpContext.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Results.Unauthorized();
    }

    return await next(context);
});
```

Speichern Sie den Key in Ihrem Secrets-Manager, nicht in `appsettings.json`. Ihr Monitoring-Tool sendet ihn als Header. Keine Annahmen über die Netzwerktopologie nötig.

### Fehler 2: teure Checks zu häufig ausführen

Kubernetes-Probes können alle 5–10 Sekunden laufen. Ein Check, der bei jeder Probe eine vollständige Datenbankabfrage ausführt, erzeugt Last, die Sie nicht brauchen. Cachen Sie das Ergebnis:

```csharp
public class CachedDatabaseHealthCheck : IHealthCheck
{
    private readonly IDbConnectionFactory _factory;
    private HealthCheckResult _cachedResult = HealthCheckResult.Healthy();
    private DateTime _lastCheck = DateTime.MinValue;
    private static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(30);

    public CachedDatabaseHealthCheck(IDbConnectionFactory factory)
    {
        _factory = factory;
    }

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (DateTime.UtcNow - _lastCheck < CacheDuration)
            return _cachedResult;

        try
        {
            await using var conn = await _factory.CreateConnectionAsync(cancellationToken);
            await conn.ExecuteAsync("SELECT 1");
            _cachedResult = HealthCheckResult.Healthy();
        }
        catch (Exception ex)
        {
            _cachedResult = HealthCheckResult.Unhealthy("Database check failed.", ex);
        }

        _lastCheck = DateTime.UtcNow;
        return _cachedResult;
    }
}
```

### Fehler 3: denselben Endpoint für Liveness und Readiness verwenden

Ist Ihre Datenbank down und die Readiness gibt `503` zurück, startet Kubernetes auch Ihren Pod neu, wenn derselbe Endpoint für die Liveness genutzt wird. Sie landen in einer Neustart-Schleife wegen eines Problems, das nichts mit der Gesundheit Ihres Prozesses zu tun hat. Trennen Sie sie immer.

### Fehler 4: nicht das prüfen, was tatsächlich ausfällt

Ein Health Check, der nur verifiziert, dass der Prozess läuft, bringt keine Observability. Prüfen Sie die Dinge, die tatsächlich Vorfälle verursacht haben: die Datenbank, den Message Broker, die externen APIs, von denen Ihr Service abhängt, das Dateisystem, wenn Sie Logs oder Uploads schreiben.

## Best Practices

**Benennen Sie Ihre Checks klar.** `sql-server`, `redis-cache`, `stripe-api` — Namen, die in Logs und Dashboards auftauchen, sollten sofort erkennbar sein.

**Verwenden Sie `Degraded` großzügig.** Nicht jedes Problem ist `Unhealthy`. Ein langsamer Cache, eine hohe Queue-Tiefe, ein unkritischer externer Dienst, der ausfällt — all das verdient `Degraded`, keinen Pod-Neustart.

**Nehmen Sie immer Daten in Ihre Ergebnisse auf.** Queue-Tiefe, freier Festplattenspeicher, Antwortzeiten — das Daten-Dictionary in `HealthCheckResult` ist Ihre Debugging-Oberfläche, wenn um 2 Uhr nachts etwas schiefgeht.

**Testen Sie Ihre Health Checks in Staging.** Nehmen Sie absichtlich Ihre Datenbank runter und verifizieren Sie, dass die Readiness-Probe `503` zurückgibt und Pods keinen Traffic mehr erhalten. Entdecken Sie nicht erst während eines echten Vorfalls, dass Ihr Health Check nicht funktioniert.

**Registrieren Sie Health Checks sorgfältig als Singleton oder Transient.** Hält Ihr Check Zustand (wie das oben gecachte Ergebnis), registrieren Sie ihn als Singleton. Nimmt er eine Scoped-Abhängigkeit wie `DbContext`, registrieren Sie ihn als Transient und lösen Sie Abhängigkeiten pro Check-Ausführung auf.

## Bonus: HealthCheck UI in zwei Zeilen

Wenn Sie mit minimalem Aufwand einen Kunden oder Manager beeindrucken wollen, installieren Sie das UI-Paket:

```bash
dotnet add package AspNetCore.HealthChecks.UI
dotnet add package AspNetCore.HealthChecks.UI.InMemory.Storage
```

Konfigurieren Sie es:

```csharp
builder.Services.AddHealthChecksUI(options =>
{
    options.SetEvaluationTimeInSeconds(30); // poll every 30 seconds
    options.AddHealthCheckEndpoint("API", "/health/detail");
}).AddInMemoryStorage();

// After app.MapHealthChecks(...)
app.MapHealthChecksUI(options => options.UIPath = "/health-ui");
```

Navigieren Sie zu `/health-ui`, und Sie erhalten ein Live-Dashboard, das den Status jedes Checks, den historischen Trend und die Antwortzeiten zeigt — alles generiert aus dem JSON, das Ihr Endpoint bereits zurückgibt.

Das ist nichts, was Sie öffentlich exponieren würden, aber für interne Dashboards, Staging-Umgebungen oder eine Demo für Stakeholder ist es durchaus nützlich. Ein Vorbehalt: `AddInMemoryStorage` setzt den Verlauf bei einem Neustart zurück. Für einen persistenten Verlauf verwenden Sie `AspNetCore.HealthChecks.UI.SqlServer.Storage` oder das PostgreSQL-Äquivalent.

## Fazit

Ein Health-Endpoint, der immer `200 OK` zurückgibt, ist kein Health Check — es ist ein Herzschlag. Der Unterschied zählt um 2 Uhr nachts, wenn Ihr Datenbank-Connection-Pool erschöpft ist, Ihr Redis-Cluster im Split-Brain steckt oder Ihre Festplatte zu 98 % voll ist und es niemand bemerkt hat.

Der stille Ausfall, den ich am Anfang beschrieben habe? Er kostete uns zwei Stunden Debugging, weil jedes Signal "healthy" sagte. Nachdem wir echte Health Checks eingerichtet hatten, dauerte die Diagnose des nächsten Vorfalls zehn Minuten — der Redis-Check war `Degraded`, die Readiness-Probe hatte diesen Pod bereits aus der Rotation genommen, und die Logs enthielten den exakten Connection-Timeout.

Das Setup dauert eine Stunde. Die Rendite ist jeder Vorfall danach.

- Ein Liveness-Endpoint — ist es den Prozess wert, am Leben erhalten zu werden?
- Ein Readiness-Endpoint — ist er gerade jetzt bereit, Traffic zu bedienen?
- Eigene Checks für jede Abhängigkeit, die schon einmal einen Vorfall verursacht hat
- Reichhaltiges JSON, damit Sie wissen *warum*, nicht nur *dass*
- Und wenn Sie bei Ihrem Team Bonuspunkte wollen: Die UI kostet fünf Minuten

---

*Fragen? Ein Problem mit den Beispielen gefunden? Eröffnen Sie ein Issue auf [GitHub](https://github.com/AdrianBailador/aspnetcore-health-checks-demo).*
