---
title: "Trazado distribuido en ASP.NET Core: de HTTP a la cola con OpenTelemetry"
summary: "OpenTelemetry resuelve la mitad HTTP de una traza distribuida de forma automática: dos servicios, una traza, cero cableado manual. El fallo interesante está un salto más allá, en el momento en que esa misma petición cruza hacia una cola. Dos servicios ASP.NET Core reales, una traza capturada en Jaeger, y el punto exacto donde el contexto deja de propagarse en silencio a menos que lo lleves tú mismo."
date: "2026-08-24"
tags: ["dotnet", "csharp", "aspnetcore", "opentelemetry", "observability", "distributed-tracing", "microservices", "devops"]
heroImage: "Distributed.png"
---

![Trazado distribuido en ASP.NET Core: de HTTP a la cola con OpenTelemetry – por Adrian Bailador Panero](Distributed.png)

Cada health check que he escrito [responde bien a una pregunta](/blog/54-health-checks-aspnetcore): si esta dependencia está accesible ahora mismo. Cada [probe de Kubernetes](/blog/55-kubernetes-probes-dotnet) responde a una más estrecha: si este pod debería seguir recibiendo tráfico. Ninguna de las dos responde a la pregunta que realmente despierta a alguien a las 2 de la madrugada: *esta petición concreta tardó 900ms, ¿y cuál de los cuatro servicios por los que pasó dedicó ese tiempo haciendo qué?*

Este artículo tiene un único objetivo: seguir una petición a través de una llamada HTTP entre dos servicios reales, y luego encontrar el punto exacto donde ese seguimiento deja de funcionar. No es la llamada HTTP. OpenTelemetry resuelve eso gratis, y lo voy a demostrar. Es un salto más allá, el momento en que esa misma petición entrega trabajo a través de una cola. Ese límite es donde la mayoría de configuraciones de trazado se quedan ciegas en producción, y es la parte que ninguna guía de inicio cubre, porque esas guías solo llaman a un servicio desde otro por HTTP.

Todo lo que viene a continuación sale de ejecutarlo de verdad: dos APIs de ASP.NET Core y Jaeger, conectados con `docker compose up`, sin cuenta en la nube ni agente de por medio. El repositorio está enlazado al final.

## De qué está hecha realmente una traza

Una **traza** es un árbol de **spans**. Cada span es una unidad de trabajo (una petición HTTP, una llamada a base de datos, un bloque de lógica de negocio), con una hora de inicio, una duración y un padre. Lo que la convierte en una traza *distribuida* en lugar de un montón de logs inconexos es el estándar **W3C Trace Context**: una cabecera HTTP `traceparent` que lleva el ID de la traza y el ID del span que llama, adjunta a cada petición saliente y leída por el servidor receptor para enganchar sus propios spans al mismo árbol.

No escribes esa cabecera a mano. `OpenTelemetry.Instrumentation.AspNetCore` la lee al entrar, `OpenTelemetry.Instrumentation.Http` la escribe al salir, y los dos paquetes están de acuerdo en el formato porque es una especificación, no una convención de proveedor. Cablea ambos en dos servicios y la traza cruza el límite del proceso gratis.

## El montaje: dos servicios, una traza

La demo es deliberadamente pequeña: `OrdersApi` recibe una petición, llama a `PricingApi` por HTTP, guarda el resultado en SQLite vía EF Core, y encola una notificación. `PricingApi` hace una sola cosa: calcular un precio, lo bastante despacio como para que aparezca como un span real. Aquí está el registro completo de OpenTelemetry de `OrdersApi`:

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

`AddAspNetCoreInstrumentation` y `AddHttpClientInstrumentation` son el par que hace automática la propagación entre procesos, y `AddEntityFrameworkCoreInstrumentation` (todavía en una versión beta del paquete en el momento de escribir esto) convierte `SaveChangesAsync` en su propio span sin tocar una línea del `DbContext`. `AddOtlpExporter` envía todo a Jaeger por gRPC en el puerto 4317, el mismo endpoint OTLP que cualquier otro backend (Tempo, Application Insights, Honeycomb) también aceptaría. Nada aquí es específico de Jaeger.

La auto-instrumentación cubre "ha pasado una petición". No tiene ni idea de qué estaba *haciendo* realmente tu código, y para eso está `ActivitySource`. El modo de fallo cuando te equivocas aquí es silencioso, que es justo por lo que merece la pena tener cuidado. `new ActivitySource(ServiceName)` crea una fuente sobre la que tu código llama a `StartActivity`; `.AddSource(ServiceName)` es lo que suscribe el SDK de OpenTelemetry a esa fuente concreta, por nombre. Si las dos cadenas se desincronizan, un typo, un copia-pega de otro servicio, `StartActivity` no lanzará excepción, no registrará nada, simplemente devolverá `null`. `ActivitySource.StartActivity`, en la biblioteca base, comprueba si hay algún listener suscrito antes de crear nada, y si no hay ninguno, no hay nada que crear. Cada llamada `activity?.SetTag(...)` posterior se convierte en un no-op silencioso, y el span simplemente nunca existió por lo que a Jaeger respecta. Usar la misma constante `ServiceName` en ambas llamadas, como hace el fragmento anterior, no es una cuestión de estilo. Es toda la solución a esa clase de error.

Con la fuente cableada, un span manual tiene este aspecto:

```csharp
using var activity = activitySource.StartActivity("CalculatePrice");
activity?.SetTag("product.id", productId);
activity?.SetTag("order.quantity", quantity);

var delayMs = Random.Shared.Next(80, 260);
await Task.Delay(delayMs);

activity?.SetTag("pricing.total", (double)total);
```

El span manual de `PricingApi` envuelve la lógica de cálculo de precios en sí, etiquetado con los datos de negocio que hicieron que esta llamada concreta tardara lo que tardó. `OrdersApi` hace lo mismo alrededor de su paso de validación. `SetStatus(ActivityStatusCode.Error, ...)` marca un span como fallido cuando la validación rechaza la petición; ese estado es lo que hace que una petición mala se vea visiblemente en rojo en la cascada de la traza en lugar de ser una caja verde más.

## Leyendo la traza real

```bash
docker compose up --build
curl -X POST http://localhost:5080/orders \
  -H "Content-Type: application/json" \
  -d '{"productId": 42, "quantity": 3}'
```

Abre `http://localhost:16686`, elige `orders-api` en el desplegable de servicios, y abre la traza `POST /orders`. Esta es una captura real de esa petición exacta, no una maqueta:

![Cascada de traza de Jaeger para POST /orders, mostrando seis spans entre orders-api y pricing-api con duraciones reales](jaeger-trace.png)

Como árbol etiquetado, con las duraciones que Jaeger reportó realmente:

```
POST /orders (429.41ms)
├── ValidateOrder (76µs)
├── GET (261.62ms)                          — orders-api, instrumentación de HttpClient
│   └── GET /pricing/{productId:int} (236.3ms)  — pricing-api
│       └── CalculatePrice (192.81ms)           — pricing-api
└── main → /app/orders.db (13.13ms)          — orders-api, EF Core SaveChangesAsync
```

Hay dos cosas fáciles de confundir aquí.

El span `GET` (261.62ms) pertenece a `orders-api`: es la vista de `HttpClient` sobre la llamada, cronometrada desde justo antes de que salga la petición hasta justo después de que vuelva la respuesta. El span `GET /pricing/{productId:int}` anidado dentro (236.3ms) pertenece a `pricing-api`: es la vista del servidor, cronometrada desde que se recibe la petición hasta que se envía la respuesta. La diferencia de ~25ms entre ambos son los dos saltos de red de ida y vuelta, y en la cascada se muestra exactamente así: un pequeño hueco antes de que empiece la barra interna y otro después de que termine, no un span etiquetado por separado. W3C Trace Context garantiza que los dos spans se enlacen en una sola traza; no garantiza que el tiempo en el cable tenga su propia caja.

La otra es ese nombre, `main`. La etiqueta de peer de Jaeger explica por qué: `orders-api → /app/orders.db main`. Comprobé esto en lugar de asumirlo: `new SqliteConnection("Data Source=orders.db").Database` devuelve la cadena literal `"main"`, siempre, sin importar cómo se llame el archivo. Ese es el nombre propio de SQLite para la base de datos principal adjunta a una conexión, y el paquete de instrumentación de EF Core lee esa propiedad `Database` tal cual como nombre del span. La ruta real del archivo vive en la anotación de peer justo al lado. La tuya también dirá `main`, en cualquier base de datos SQLite, hasta el día en que hagas `ATTACH` de una segunda. Detalle pequeño, pero justo del tipo que pilla a la gente si nunca lo ha comprobado.

## Donde realmente se rompe

Los sistemas reales no solo llaman a un servicio desde otro por HTTP; también entregan trabajo a través de una cola: publicar ahora, un proceso distinto lo consume más tarde. Ese límite no propaga el contexto de traza automáticamente, y la razón es sencilla: no hay contexto de ejecución compartido entre "la petición que escribió el mensaje" y "el bucle en segundo plano que lo lee", incluso cuando los dos se ejecutan dentro del mismo proceso.

Construí exactamente ese límite dentro de `OrdersApi`. Después de guardar el pedido, el handler escribe una notificación en un `Channel<T>` en memoria, y un `BackgroundService` lo lee por separado, un sustituto deliberadamente mínimo de un broker de mensajes real, elegido específicamente porque hace el fallo reproducible sin RabbitMQ ni Service Bus de por medio:

```csharp
// en el handler de POST /orders
var parentContext = propagateTraceContext ? Activity.Current?.Context : null;
await notifications.Writer.WriteAsync(new OrderNotification(order.Id, parentContext));
```

```csharp
// en NotificationBackgroundService
using var activity = activitySource.StartActivity(
    "ProcessOrderNotification",
    ActivityKind.Consumer,
    parentContext: notification.ParentContext ?? default);
```

`OrdersApi__PropagateTraceContext` tiene por defecto `false` en `docker-compose.yml`. Con eso desactivado, `parentContext` siempre es `null`, `StartActivity` recibe `default(ActivityContext)`, y OpenTelemetry lo trata como "sin padre": una traza raíz completamente nueva. El mismo pedido, dos trazas desconectadas en Jaeger:

```
SIN PROPAGACIÓN (por defecto)

  POST /orders ─────────────────────────  Traza A
  ├── ValidateOrder
  ├── GET → CalculatePrice
  └── main

  ProcessOrderNotification ──────────────  Traza B — sin padre, sin enlace de vuelta


CON PROPAGACIÓN (OrdersApi__PropagateTraceContext=true)

  POST /orders ─────────────────────────  Traza A
  ├── ValidateOrder
  ├── GET → CalculatePrice
  ├── main
  └── ProcessOrderNotification            — misma traza, enlazada
```

Lo ejecuté de las dos formas y confirmé ambos árboles en la interfaz de Jaeger. Activar o desactivar la bandera no cambia nada sobre `Channel<T>` ni sobre el `BackgroundService`. Lo único que cambia es si `Activity.Current?.Context`, capturado *mientras todavía estamos dentro de la petición*, se lleva a través del límite como dato en lugar de tirarse al suelo.

Captura el `ActivityContext` antes de entregar el trabajo, llévalo junto al mensaje (una cabecera, en un broker real), y pásalo explícitamente a `StartActivity` en el lado consumidor: esa es la versión honesta de "propagar el contexto de traza a través de una cola". Un mensaje de Service Bus o un registro de Kafka necesitan exactamente el mismo tratamiento que este canal en memoria, porque el problema subyacente es idéntico en ambos casos. El contexto de ejecución del consumidor nunca estuvo conectado al del productor en primer lugar, y nada de la infraestructura de mensajería lo arregla por sí sola.

## Correlacionando logs con la traza

Una vez que `Activity.Current` existe, usarlo en una línea de log no cuesta nada:

```csharp
logger.LogInformation(
    "Created order {OrderId} for product {ProductId} (traceId={TraceId})",
    order.Id, order.ProductId, Activity.Current?.TraceId);
```

Un campo, y puedes pasar de "he encontrado una línea de log lenta" a "aquí está la traza exacta en Jaeger" sin un segundo backend de observabilidad. Pega el ID de traza en el buscador y estás mirando la misma petición.

## Lo que no he cubierto

Esto es instrumentación y propagación: qué contiene realmente una traza y dónde se rompe. No es estrategia de muestreo para volumen de producción, ejemplares que enlazan métricas con trazas, ni una integración real con un broker de mensajes en lugar del sustituto en memoria. Esas son la siguiente capa una vez que la forma básica está sólida, y el patrón de captura de `ActivityContext` de arriba es el mismo al que recurrirías en cada caso.

El código completo y funcional (ambos servicios, los Dockerfiles, `docker-compose.yml`, y el interruptor para alternar entre la traza rota y la arreglada) está en el repositorio complementario: [opentelemetry-tracing-dotnet](https://github.com/AdrianBailador/opentelemetry-tracing-dotnet).
