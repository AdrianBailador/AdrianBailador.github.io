---
title: "Verteiltes Tracing in ASP.NET Core: Von HTTP bis zur Queue mit OpenTelemetry"
summary: "OpenTelemetry löst die HTTP-Hälfte eines verteilten Traces automatisch richtig: zwei Services, ein Trace, null manuelle Verdrahtung. Der interessante Fehlerfall liegt einen Hop weiter, in dem Moment, in dem dieselbe Anfrage in eine Queue übergeht. Zwei echte ASP.NET-Core-Services, ein in Jaeger erfasster Trace, und die genaue Stelle, an der der Kontext still und leise aufhört, sich zu propagieren, wenn man ihn nicht selbst mitführt."
date: "2026-08-24"
tags: ["dotnet", "csharp", "aspnetcore", "opentelemetry", "observability", "distributed-tracing", "microservices", "devops"]
heroImage: "Distributed.png"
---

![Verteiltes Tracing in ASP.NET Core: Von HTTP bis zur Queue mit OpenTelemetry – von Adrian Bailador Panero](Distributed.png)

Jeder Health Check, den ich je geschrieben habe, [beantwortet eine Frage gut](/blog/54-health-checks-aspnetcore): Ist diese Abhängigkeit gerade erreichbar. Jeder [Kubernetes-Probe](/blog/55-kubernetes-probes-dotnet) beantwortet eine engere: Sollte dieser Pod weiterhin Traffic bekommen. Keine der beiden beantwortet die Frage, die tatsächlich jemanden um 2 Uhr nachts aus dem Bett holt: *Diese konkrete Anfrage hat 900ms gedauert — welcher der vier durchlaufenen Services hat diese Zeit mit was verbracht?*

Dieser Beitrag hat genau ein Ziel: eine einzelne Anfrage über einen HTTP-Call zwischen zwei realen Services zu verfolgen und dann den exakten Punkt zu finden, an dem diese Verfolgung aufhört zu funktionieren. Es ist nicht der HTTP-Call. OpenTelemetry bekommt den kostenlos richtig hin, und ich zeige das. Es ist einen Hop weiter, in dem Moment, in dem dieselbe Anfrage Arbeit über eine Queue weitergibt. Genau diese Grenze ist der Punkt, an dem die meisten Tracing-Setups in Produktion blind werden, und es ist der Teil, den kein Einsteiger-Guide abdeckt, weil diese Guides immer nur einen Service von einem anderen per HTTP aufrufen.

Alles Folgende stammt aus einem echten Lauf: zwei ASP.NET Core APIs und Jaeger, verdrahtet mit `docker compose up`, ohne Cloud-Account oder Agenten im Spiel. Das Repo ist unten verlinkt.

## Woraus ein Trace eigentlich besteht

Ein **Trace** ist ein Baum aus **Spans**. Jeder Span ist eine Arbeitseinheit (eine HTTP-Anfrage, ein Datenbankaufruf, ein Block Geschäftslogik), mit Startzeit, Dauer und einem Elternelement. Was daraus einen *verteilten* Trace macht statt eines Haufens unzusammenhängender Logs, ist der **W3C-Trace-Context**-Standard: ein `traceparent`-HTTP-Header, der die Trace-ID und die ID des aufrufenden Spans trägt, an jede ausgehende Anfrage angehängt und vom empfangenden Server gelesen, um seine eigenen Spans an denselben Baum anzuhängen.

Diesen Header schreibt man nicht von Hand. `OpenTelemetry.Instrumentation.AspNetCore` liest ihn beim Eingang, `OpenTelemetry.Instrumentation.Http` schreibt ihn beim Ausgang, und die beiden Pakete sind sich über das Format einig, weil es eine Spezifikation ist, keine Hersteller-Konvention. Beide in zwei Services verdrahten, und der Trace überquert die Prozessgrenze gratis.

## Der Aufbau: zwei Services, ein Trace

Die Demo ist bewusst klein: `OrdersApi` empfängt eine Anfrage, ruft `PricingApi` per HTTP auf, speichert das Ergebnis via EF Core in SQLite und reiht eine Benachrichtigung in eine Queue ein. `PricingApi` macht genau eine Sache: einen Preis berechnen, langsam genug, dass es als echter Span auftaucht. Hier die vollständige OpenTelemetry-Registrierung von `OrdersApi`:

```csharp
const string ServiceName = "orders-api";
var activitySource = new ActivitySource(ServiceName);

builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService(
        serviceName: ServiceName,
        serviceVersion: "1.0.0"))
    .WithTracing(tracing => tracing
        .AddSource(ServiceName)
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddEntityFrameworkCoreInstrumentation()
        .AddOtlpExporter(otlp =>
        {
            otlp.Endpoint = new Uri(builder.Configuration["Otlp:Endpoint"] ?? "http://localhost:4317");
        }));
```

`AddAspNetCoreInstrumentation` und `AddHttpClientInstrumentation` sind das Paar, das die Propagation über Prozessgrenzen automatisch macht, und `AddEntityFrameworkCoreInstrumentation` (zum Zeitpunkt des Schreibens noch in einer Beta-Version des Pakets) macht aus `SaveChangesAsync` einen eigenen Span, ohne eine einzige Zeile des `DbContext` zu berühren. `AddOtlpExporter` schickt alles per gRPC auf Port 4317 an Jaeger — denselben OTLP-Endpunkt, den auch jedes andere Backend (Tempo, Application Insights, Honeycomb) akzeptieren würde. Nichts davon ist Jaeger-spezifisch.

Auto-Instrumentierung deckt ab "eine Anfrage ist passiert". Sie hat keine Ahnung, was dein Code eigentlich *getan* hat, und dafür ist `ActivitySource` da. Der Fehlermodus, wenn man das falsch macht, ist lautlos — genau deshalb lohnt sich hier Sorgfalt. `new ActivitySource(ServiceName)` erzeugt eine Quelle, auf der dein Code `StartActivity` aufruft; `.AddSource(ServiceName)` ist das, was das OpenTelemetry-SDK namentlich auf genau diese Quelle abonniert. Geraten die beiden Strings aus der Synchronisation — ein Tippfehler, ein Copy-Paste aus einem anderen Service — wirft `StartActivity` keine Exception, loggt nichts, sondern gibt einfach `null` zurück. `ActivitySource.StartActivity` prüft in der Basisklassenbibliothek, ob überhaupt ein Listener abonniert ist, bevor irgendetwas erzeugt wird, und ist keiner da, gibt es nichts zu erzeugen. Jeder nachfolgende `activity?.SetTag(...)`-Aufruf wird zu einem stillen No-op, und der Span hat, aus Jaegers Sicht, schlicht nie existiert. Dieselbe `ServiceName`-Konstante für beide Aufrufe zu verwenden, wie es der Codeausschnitt oben tut, ist keine Stilfrage. Es ist die ganze Lösung für diese Fehlerklasse.

Mit verdrahteter Quelle sieht ein manueller Span so aus:

```csharp
using var activity = activitySource.StartActivity("CalculatePrice");
activity?.SetTag("product.id", productId);
activity?.SetTag("order.quantity", quantity);

var delayMs = Random.Shared.Next(80, 260);
await Task.Delay(delayMs);

activity?.SetTag("pricing.total", (double)total);
```

Der manuelle Span von `PricingApi` umschließt die eigentliche Preisberechnungslogik, getaggt mit den Geschäftsdaten, die dafür gesorgt haben, dass dieser konkrete Aufruf so lange gedauert hat, wie er gedauert hat. `OrdersApi` macht dasselbe um seinen Validierungsschritt herum. `SetStatus(ActivityStatusCode.Error, ...)` markiert einen Span als fehlgeschlagen, wenn die Validierung die Anfrage ablehnt; dieser Status ist es, der eine fehlerhafte Anfrage im Trace-Wasserfall sichtbar rot macht, statt nur eine weitere grüne Box zu sein.

## Den tatsächlichen Trace lesen

```bash
docker compose up --build
curl -X POST http://localhost:5080/orders \
  -H "Content-Type: application/json" \
  -d '{"productId": 42, "quantity": 3}'
```

Öffne `http://localhost:16686`, wähle `orders-api` im Service-Dropdown und öffne den `POST /orders`-Trace. Das ist eine echte Aufnahme dieser exakten Anfrage, kein Mockup:

![Jaeger-Trace-Wasserfall für POST /orders mit sechs Spans über orders-api und pricing-api mit echten Laufzeiten](jaeger-trace.png)

Als beschrifteter Baum, mit den von Jaeger tatsächlich gemeldeten Laufzeiten:

```
POST /orders (429.41ms)
├── ValidateOrder (76µs)
├── GET (261.62ms)                          — orders-api, HttpClient-Instrumentierung
│   └── GET /pricing/{productId:int} (236.3ms)  — pricing-api
│       └── CalculatePrice (192.81ms)           — pricing-api
└── main → /app/orders.db (13.13ms)          — orders-api, EF Core SaveChangesAsync
```

Zwei Dinge sind hier leicht missverständlich.

Der `GET`-Span (261.62ms) gehört zu `orders-api`: Es ist die Sicht von `HttpClient` auf den Aufruf, gemessen von kurz vor dem Absenden der Anfrage bis kurz nach Eintreffen der Antwort. Der darin verschachtelte Span `GET /pricing/{productId:int}` (236.3ms) gehört zu `pricing-api`: Es ist die Sicht des Servers, gemessen vom Empfang der Anfrage bis zum Senden der Antwort. Die ~25ms Differenz zwischen beiden sind die zwei Netzwerk-Hops hin und zurück, und im Wasserfall zeigt sich das genau so: eine kleine Lücke, bevor der innere Balken beginnt, und eine weitere, nachdem er endet — nicht ein eigens beschrifteter Span. W3C Trace Context garantiert, dass die beiden Spans zu einem Trace verknüpft werden; es garantiert nicht, dass die Leitungszeit eine eigene Box bekommt.

Das andere ist dieser Name, `main`. Jaegers Peer-Label erklärt, warum: `orders-api → /app/orders.db main`. Ich habe das geprüft statt angenommen: `new SqliteConnection("Data Source=orders.db").Database` liefert immer den wörtlichen String `"main"`, egal wie die Datei heißt. Das ist SQLites eigener Name für die primäre, an eine Verbindung angehängte Datenbank, und das EF-Core-Instrumentierungspaket liest diese `Database`-Property wörtlich als Span-Namen. Der tatsächliche Dateipfad steht in der Peer-Annotation direkt daneben. Deine wird auch `main` sagen, bei jeder SQLite-Datenbank, bis zu dem Tag, an dem du eine zweite per `ATTACH` anhängst. Kleines Detail, aber genau die Art, die einen stolpern lässt, wenn man es nie überprüft hat.

## Wo es tatsächlich bricht

Echte Systeme rufen nicht nur einen Service von einem anderen per HTTP auf; sie geben Arbeit auch über eine Queue weiter: jetzt veröffentlichen, ein anderer Prozess konsumiert später. Diese Grenze propagiert den Trace-Kontext nicht automatisch, und der Grund ist einfach: Es gibt keinen gemeinsamen Ausführungskontext zwischen "der Anfrage, die die Nachricht geschrieben hat" und "der Hintergrundschleife, die sie liest" — selbst wenn beide zufällig im selben Prozess laufen.

Genau diese Grenze habe ich in `OrdersApi` eingebaut. Nach dem Speichern der Bestellung schreibt der Handler eine Benachrichtigung in einen In-Memory-`Channel<T>`, und ein `BackgroundService` liest sie separat — ein bewusst minimaler Ersatz für einen echten Message Broker, gewählt, weil er den Fehler reproduzierbar macht, ohne RabbitMQ oder Service Bus im Spiel zu haben:

```csharp
// im POST /orders-Handler
var parentContext = propagateTraceContext ? Activity.Current?.Context : null;
await notifications.Writer.WriteAsync(new OrderNotification(order.Id, parentContext));
```

```csharp
// in NotificationBackgroundService
using var activity = activitySource.StartActivity(
    "ProcessOrderNotification",
    ActivityKind.Consumer,
    parentContext: notification.ParentContext ?? default);
```

`OrdersApi__PropagateTraceContext` ist in `docker-compose.yml` standardmäßig `false`. Ist das abgeschaltet, ist `parentContext` immer `null`, `StartActivity` erhält `default(ActivityContext)`, und OpenTelemetry behandelt das als "kein Elternelement": ein brandneuer Root-Trace. Dieselbe Bestellung, zwei getrennte Traces in Jaeger:

```
OHNE PROPAGATION (Standard)

  POST /orders ─────────────────────────  Trace A
  ├── ValidateOrder
  ├── GET → CalculatePrice
  └── main

  ProcessOrderNotification ──────────────  Trace B — kein Elternelement, keine Rückverknüpfung


MIT PROPAGATION (OrdersApi__PropagateTraceContext=true)

  POST /orders ─────────────────────────  Trace A
  ├── ValidateOrder
  ├── GET → CalculatePrice
  ├── main
  └── ProcessOrderNotification            — derselbe Trace, verknüpft
```

Ich habe es in beiden Varianten laufen lassen und beide Bäume in der Jaeger-UI bestätigt. Das Umschalten des Flags ändert nichts an `Channel<T>` oder am `BackgroundService`. Das Einzige, was sich ändert, ist, ob `Activity.Current?.Context` — erfasst *während man noch innerhalb der Anfrage ist* — als Daten über die Grenze hinweg mitgeführt wird, statt einfach fallengelassen zu werden.

Erfasse den `ActivityContext`, bevor du die Arbeit weitergibst, führe ihn zusammen mit der Nachricht mit (ein Header, in einem echten Broker), und übergib ihn auf der Konsumentenseite explizit an `StartActivity`: Das ist die ehrliche Version von "Trace-Kontext über eine Queue propagieren". Eine Service-Bus-Nachricht oder ein Kafka-Record brauchen exakt dieselbe Behandlung wie dieser In-Memory-Channel, weil das zugrunde liegende Problem in beiden Fällen identisch ist. Der Ausführungskontext des Konsumenten war von vornherein nie mit dem des Produzenten verbunden, und nichts an der Messaging-Infrastruktur behebt das von selbst.

## Logs mit dem Trace korrelieren

Sobald `Activity.Current` existiert, kostet es nichts, ihn in einer Log-Zeile zu verwenden:

```csharp
logger.LogInformation(
    "Created order {OrderId} for product {ProductId} (traceId={TraceId})",
    order.Id, order.ProductId, Activity.Current?.TraceId);
```

Ein einziges Feld, und man kommt von "ich habe eine langsame Log-Zeile gefunden" zu "hier ist der genaue Trace in Jaeger", ohne ein zweites Observability-Backend. Trace-ID in die Suchleiste einfügen, und man sieht dieselbe Anfrage.

## Was ich nicht abgedeckt habe

Hier geht es um Instrumentierung und Propagation: was ein Trace tatsächlich enthält und wo es bricht. Es geht nicht um Sampling-Strategien für Produktionsvolumen, um Exemplare, die Metriken mit Traces verknüpfen, oder um eine echte Message-Broker-Integration statt des In-Memory-Ersatzes. Das ist die nächste Schicht, sobald die Grundform solide steht, und das oben beschriebene `ActivityContext`-Erfassungsmuster ist genau das, auf das man in jedem dieser Fälle zurückgreifen würde.

Der vollständige, lauffähige Code (beide Services, die Dockerfiles, `docker-compose.yml`, und der Schalter zum Umschalten zwischen dem defekten und dem reparierten Trace) liegt im begleitenden Repo: [opentelemetry-tracing-dotnet](https://github.com/AdrianBailador/opentelemetry-tracing-dotnet).
