---
title: "Modernizar aplicaciones .NET heredadas sin reescribirlas"
summary: "La mayoría de aplicaciones .NET heredadas no necesitan una reescritura — necesitan un plan. Esto es cómo migrar una base de código empresarial real desde .NET Framework a .NET moderno sin detener el trabajo de funcionalidades: acceso a datos async-first, logging estructurado, resiliencia con Polly, health checks, y el patrón strangler fig hecho correctamente."
date: "2026-06-21"
tags: ["dotnet", "csharp", "architecture", "aspnetcore", "legacy", "refactoring", "production"]
---

![Modernizar aplicaciones .NET heredadas sin reescribirlas – por Adrian Bailador Panero](modernising-enterprise-dotnet.png)

La base de código tenía doce años. Había empezado como una Web API sencilla sobre .NET Framework 4.5, había crecido a través de cuatro adquisiciones, y ahora impulsaba una plataforma logística que procesaba seis mil pedidos al día. Nadie la entendía por completo. El equipo que la construyó se había ido en su mayoría. La documentación era un documento de Word de 200 páginas que describía un sistema que ya no existía.

El negocio necesitaba tres cosas: una funcionalidad que la arquitectura existente no podía soportar, un rendimiento cada vez más difícil de explicar a los stakeholders, y desarrolladores dispuestos a trabajar en ella — algo que se había vuelto genuinamente complicado de lograr cuando .NET Framework 4.x aparecía en una oferta de empleo.

La respuesta que se repetía en las reuniones de arquitectura era "reescribirla". Greenfield. Stack moderno. Tabla rasa.

No lo hicimos. Y esto es por qué, y qué hicimos en su lugar.

## Por qué fallan las reescrituras

Una reescritura se siente como claridad. Escapas de las decisiones acumuladas, de los workarounds apilados sobre workarounds, de las APIs que ya no tienen sentido. Tienes la oportunidad de hacerlo bien.

El problema es que el sistema antiguo contiene doce años de lógica de negocio que nadie documentó por completo. Casos límite que se descubrieron en producción en 2016 y se arreglaron de formas que no son obvias al leer el código. Reglas que vienen de contratos con clientes específicos. Comportamiento que existe porque un regulador lo pidió en 2019 y el ticket se cerró cuando alguien hizo commit de una línea en un método que nadie más toca.

Una reescritura entrega algo que parece correcto y falla en producción de formas que tardan meses en diagnosticarse. El argumento de Joel Spolsky — que el código antiguo contiene correcciones de bugs que no conoces — no es teórico. Ocurre en casi todas las reescrituras, y casi nunca se presupuesta.

La alternativa es la modernización incremental: hacer que el sistema mejore sin detenerse, sustituyendo piezas sin reescribir el todo, y midiendo el progreso contra resultados reales en lugar de ideales arquitectónicos.

## Empieza con un diagnóstico, no con un plan

Antes de cambiar nada, necesitas entender qué tienes realmente. Este es el paso que los equipos se saltan porque parece una demora. Es el paso que hace que todo lo demás funcione.

Ejecuta esto contra la solución:

```bash
# .NET Upgrade Assistant — evalúa la preparación para la actualización
dotnet tool install -g upgrade-assistant
upgrade-assistant analyze MySolution.sln

# Ver qué proyectos todavía apuntan a Framework
grep -r "TargetFramework" **/*.csproj

# Encontrar llamadas síncronas a base de datos (heurística aproximada)
grep -rn "\.ExecuteNonQuery\(\)\|\.ExecuteReader\(\)\|\.Fill(" --include="*.cs" .
```

Lo que estás buscando:

- **Distribución de target framework** — ¿están todos los proyectos en la misma versión, o es una mezcla?
- **I/O síncrono** — `ExecuteNonQuery()`, `SqlDataReader` sin async, `Thread.Sleep` en rutas de petición
- **Estado estático** — service locators estáticos, instancias estáticas de `HttpClient`, estado mutable global
- **Patrones de excepciones no manejadas** — excepciones tragadas, bloques catch vacíos, excepciones usadas como flujo de control
- **Llamadas a dependencias externas** — llamadas HTTP, llamadas a base de datos, interacciones con colas sin timeout ni reintento

Este diagnóstico produce un mapa. No todos los elementos de ese mapa necesitan arreglarse. El objetivo es saber cuáles están bloqueando las funcionalidades que el negocio necesita, cuáles son responsabilidades de rendimiento bajo carga, y cuáles son simplemente deuda técnica que se puede amortizar más adelante.

![La hoja de ruta de modernización en ocho fases, desde el diagnóstico hasta el strangler fig](roadmap-8-phases.svg)

## Fase 1: actualizar el target framework

El primer paso concreto es mover los proyectos de .NET Framework a una versión LTS actual. Esto desbloquea todas las APIs modernas, todas las mejoras de rendimiento, y todas las ventajas de tooling. También es el paso con el riesgo percibido más alto y el riesgo real más predecible, porque el .NET Upgrade Assistant existe precisamente para esto.

```bash
dotnet tool install -g upgrade-assistant
upgrade-assistant upgrade MySolution.sln --target-tfm net9.0
```

El asistente se ejecuta en modo interactivo, te muestra lo que pretende cambiar, y te permite confirmar cada paso. Para la mayoría de proyectos gestiona:

- Actualizar `<TargetFramework>` en los archivos `.csproj`
- Migrar `packages.config` a `PackageReference`
- Actualizar versiones de paquetes a equivalentes compatibles con .NET
- Marcar las APIs que no existen en .NET moderno para revisión manual

Los elementos marcados son el trabajo real. Los más comunes:

```csharp
// ❌ .NET Framework — sin equivalente en .NET 8
ConfigurationManager.AppSettings["key"]

// ✅ .NET moderno
IConfiguration config; // inyectado
config["key"]

// ❌ HttpContext.Current — ASP.NET Classic
var user = HttpContext.Current.User.Identity.Name;

// ✅ ASP.NET Core
// inyecta IHttpContextAccessor o recibe HttpContext directamente en los controladores
```

Ejecuta la suite de tests completa después de cada actualización de proyecto. Si no tienes suite de tests, la actualización es el momento de escribir characterisation tests — tests que capturan el comportamiento existente, correcto o no, para que sepas si lo has cambiado.

Los characterisation tests contra un sistema heredado solo son fiables si corren contra una base de datos real, no una simulada — los mocks tienden a estar de acuerdo con cualquier suposición que ya tuvieras sobre el código antiguo, lo cual anula el propósito. [Testcontainers](https://dotnet.testcontainers.org/) resuelve esto levantando una base de datos efímera y descartable en Docker durante la ejecución del test:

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
        // ejecuta aquí las migraciones existentes / restaura un dump de esquema parecido a producción
    }

    public Task DisposeAsync() => _sqlContainer.DisposeAsync().AsTask();

    [Fact]
    public async Task ProcessOrder_AppliesLegacyDiscountRule_ForBulkCustomers()
    {
        using var connection = new SqlConnection(_sqlContainer.GetConnectionString());
        // ejercita la ruta de código heredada contra una instancia real y descartable de SQL Server
    }
}
```

Esto importa más para .NET heredado que para código nuevo: una base de código de doce años a menudo tiene reglas de negocio implementadas como procedimientos almacenados, triggers, o columnas calculadas que un mock no puede replicar. Testcontainers permite que la suite de characterisation ejercite el esquema real y los procedimientos almacenados reales, de modo que un cambio de comportamiento tanto en la capa de C# como en la de base de datos quede atrapado.

## Fase 2: migrar fuera de EF6 y EDMX

Si la aplicación es anterior a EF Core, casi con seguridad está usando EF6 con un EDMX — un modelo visual generado por diseñador con una plantilla `.tt` que genera clases de entidad, un `DbContext`, y mapeo XML en un paquete fuertemente acoplado. EDMX no existe en EF Core, y esto suele ser el mayor cuello de botella de toda la modernización, más grande que la propia actualización de framework.

La versión honesta de este trabajo tiene tres partes, y saltarse cualquiera de ellas es cómo las migraciones se estancan durante meses:

**1 — Inventariar qué hace realmente el EDMX.** Ábrelo y busca específicamente:
- **Mapeos de procedimientos almacenados** para inserts/updates/deletes (EF Core soporta llamar a procedimientos almacenados, pero la sintaxis de mapeo generada por el diseñador no se traslada — hay que recablearlos a través de `ModelBuilder`)
- **Tipos complejos y mapeo de herencia** (TPH/TPT/TPC) — el soporte de EF Core difiere del de EF6 de formas que cambian el SQL generado
- **Columnas calculadas por la base de datos y triggers** — necesitan configuración explícita con `[DatabaseGenerated]` o `HasComputedColumnSql` en EF Core; el EDMX de EF6 inferia mucho de esto desde el diseñador

```bash
# EF Core tiene una herramienta comunitaria para hacer ingeniería inversa de un EDMX a Code First
dotnet tool install -g ErikEJ.EFCorePowerTools
```

**2 — Pasar a Code First, contra la base de datos existente, antes de cambiar ningún esquema.** El objetivo de esta fase es un modelo equivalente en EF Core, no uno mejorado. Resiste la tentación de "limpiar" el esquema al mismo tiempo — eso convierte una migración mecánica en un rediseño con el riesgo propio de un rediseño.

```csharp
// ✅ EF Core Code First, mapeado contra el esquema heredado sin modificar
public class AppDbContext : DbContext
{
    public DbSet<Order> Orders => Set<Order>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Order>(entity =>
        {
            entity.ToTable("tbl_Orders"); // nombre de tabla heredado, sin cambios
            entity.Property(o => o.TotalAmount).HasColumnType("decimal(18,2)");
            // mapeo de procedimiento almacenado que el EDMX generaba visualmente
            entity.InsertUsingStoredProcedure("usp_InsertOrder", sp => sp
                .HasParameter(o => o.CustomerId)
                .HasParameter(o => o.TotalAmount)
                .HasResultColumn(o => o.OrderId));
        });
    }
}
```

**3 — Ejecutar el acceso a datos antiguo y el nuevo en paralelo contra los characterisation tests.** Antes de retirar el `DbContext` de EF6, ejecuta la misma suite de tests respaldada por Testcontainers contra ambas rutas, la de EF6 y la de EF Core, y compara los resultados. La traducción LINQ de EF Core no es idéntica a la de EF6 — consultas que dependían de evaluación del lado del cliente en EF6 lanzan excepciones o cambian de comportamiento en silencio en EF Core. Este paso de comparación es lo que atrapa eso antes de que lo haga producción.

Los modelos EDMX pesados basados en procedimientos almacenados son el caso en el que "reescribir limpiamente la capa de datos" resulta tentador y normalmente equivocado, por la misma razón que una reescritura completa es equivocada: los procedimientos almacenados codifican reglas de negocio que nadie documentó. Migra el mapeo, no la lógica, y moderniza la lógica más adelante como una decisión separada y deliberada.

![EF6 y EDMX migrando a EF Core Code First, verificados en paralelo antes de retirar el contexto antiguo](ef6-to-efcore-migration.svg)

## Fase 3: sustituir el estado estático y los service locators

Las aplicaciones .NET heredadas están llenas de estado estático. Era idiomático en su época.

```csharp
// ❌ Patrón común en apps de .NET Framework
public class OrderService
{
    public void ProcessOrder(int orderId)
    {
        var logger = LogManager.GetLogger(typeof(OrderService)); // búsqueda estática
        var db = DatabaseFactory.GetConnection();               // factory estática
        var emailService = ServiceLocator.Get<IEmailService>(); // service locator

        // lógica de negocio
    }
}
```

El problema no es estético. Las dependencias estáticas son invisibles para los tests, hacen que el comportamiento sea impredecible bajo carga concurrente, y evitan que el contenedor de DI gestione los lifetimes. Sustitúyelas con inyección por constructor:

```csharp
// ✅ Inyección por constructor — testeable, explícita, gestionada por el contenedor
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
        // lógica de negocio
    }
}
```

Registra los servicios en `Program.cs`:

```csharp
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<IEmailService, SmtpEmailService>();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Default")));
```

No intentes convertirlo todo de una vez. Elige los servicios en la ruta crítica — los que el negocio necesita cambiar — y conviértelos primero. El resto puede esperar.

## Fase 4: hacerlo async — sin romperlo

El I/O síncrono en una aplicación web bloquea hilos. Bajo carga sostenida, el thread pool se agota y las peticiones se encolan. Este es el problema de rendimiento más difícil de diagnosticar desde fuera (la latencia sube progresivamente; la tasa de errores se dispara cuando se llena la cola) y el más fácil de arreglar desde dentro.

El punto intermedio peligroso es sync-over-async: llamar a `.Result` o `.Wait()` sobre una Task desde código síncrono. No ayuda — bloquea un hilo igual que lo haría una llamada síncrona, y puede provocar deadlock en synchronization contexts más antiguos.

```csharp
// ❌ Sync-over-async — bloquea un hilo, puede causar deadlock
public Order GetOrder(int id)
{
    return _db.Orders.FindAsync(id).Result; // nunca hagas esto
}

// ❌ Sigue siendo incorrecto — mismo problema, sintaxis distinta
public Order GetOrder(int id)
{
    return _db.Orders.FindAsync(id).GetAwaiter().GetResult();
}

// ✅ Async de arriba a abajo
public async Task<Order?> GetOrderAsync(int id, CancellationToken ct = default)
{
    return await _db.Orders.FindAsync([id], ct);
}
```

La conversión a async tiene que propagarse hacia arriba en la pila de llamadas. No puedes hacer async un método y dejar síncronos a sus llamadores — eso solo mueve el problema de sync-over-async un nivel más arriba. Empieza en el límite de I/O (llamada a base de datos, llamada HTTP, lectura de archivo) y sube hasta la acción del controlador.

Las acciones de controlador en ASP.NET Core soportan `async Task<IActionResult>` de forma nativa:

```csharp
// ✅ Controlador async — ASP.NET Core gestiona el hilo correctamente
[HttpGet("{id}")]
public async Task<ActionResult<OrderDto>> GetOrder(int id, CancellationToken ct)
{
    var order = await _orderService.GetOrderAsync(id, ct);
    return order is null ? NotFound() : Ok(order.ToDto());
}
```

Pasa `CancellationToken` por cada llamada async. Cuando un cliente se desconecta a mitad de la petición, ASP.NET Core cancela el token — y cada operación awaited que lo respete saldrá limpiamente en lugar de ejecutarse hasta el final para un resultado que nadie está esperando.

## Fase 5: añadir logging estructurado

Las aplicaciones heredadas registran con `Console.WriteLine`, `Debug.WriteLine`, o frameworks como log4net escribiendo en archivos de texto. Los logs de texto no se agregan, no se filtran, y no soportan consultas más allá de grep.

Sustitúyelos por `Microsoft.Extensions.Logging` y un sink estructurado. El logger integrado funciona desde el primer día; añade un provider para donde sea que envíes los logs:

```bash
dotnet add package Serilog.AspNetCore
dotnet add package Serilog.Sinks.Console
dotnet add package Serilog.Sinks.Seq  # o Elasticsearch, OpenTelemetry, etc.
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
        .WriteTo.Seq("http://localhost:5341"); // o tu agregador de logs
});
```

El cambio más importante es pasar del formateo de mensajes al logging de propiedades:

```csharp
// ❌ Log de texto — no buscable, no estructurado
_logger.LogInformation($"Order {orderId} processed in {elapsed}ms for customer {customerId}");

// ✅ Log estructurado — cada propiedad es consultable
_logger.LogInformation(
    "Order {OrderId} processed in {ElapsedMs}ms for customer {CustomerId}",
    orderId, elapsed, customerId);
```

La cadena se ve igual en una terminal. En un agregador de logs, `OrderId`, `ElapsedMs`, y `CustomerId` son campos indexados. Puedes consultar "todos los pedidos del cliente 42 que tardaron más de 500ms" sin parsear texto.

## Fase 6: añadir resiliencia para las llamadas externas

Cada llamada que tu aplicación hace a un sistema externo — una base de datos, una API HTTP, un broker de mensajes — puede fallar. La mayoría de aplicaciones heredadas gestionan esto con try/catch y quizás un bucle de reintento escrito a mano. Los problemas: la lógica de reintento no es consistente, los timeouts no están configurados, y no hay circuit breaker que detenga el martilleo a una dependencia que está realmente caída.

Polly v8 resuelve esto con pipelines de resiliencia tipados:

```bash
dotnet add package Microsoft.Extensions.Http.Resilience
```

```csharp
// Program.cs — se aplica a cada HttpClient registrado con este nombre
builder.Services.AddHttpClient<PaymentGatewayClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["PaymentGateway:BaseUrl"]!);
    client.Timeout = TimeSpan.FromSeconds(30);
})
.AddStandardResilienceHandler(options =>
{
    // Reintento: 3 intentos con backoff exponencial + jitter
    options.Retry.MaxRetryAttempts = 3;
    options.Retry.Delay = TimeSpan.FromSeconds(1);
    options.Retry.UseJitter = true;

    // Circuit breaker: se abre tras 5 fallos en 30s, reintenta tras 30s
    options.CircuitBreaker.FailureRatio = 0.5;
    options.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(30);
    options.CircuitBreaker.BreakDuration = TimeSpan.FromSeconds(30);

    // Timeout por intento
    options.AttemptTimeout.Timeout = TimeSpan.FromSeconds(10);
});
```

Para llamadas a base de datos y otras operaciones no HTTP, usa el `ResiliencePipelineBuilder` genérico:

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

La idea clave: la resiliencia es una preocupación transversal, no algo que cada servicio deba implementar de forma ad hoc. Defínela una vez a nivel del registro de `HttpClient` o de la construcción del pipeline. El código que la llama se mantiene limpio.

## Fase 7: añadir health checks

Un endpoint de health check es el contrato mínimo de observabilidad entre tu servicio y su infraestructura. Kubernetes lo usa para las sondas de liveness y readiness. Los balanceadores de carga lo usan para enrutar tráfico. Los monitores de uptime lo usan para enviar alertas.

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

// Mapea dos endpoints: uno para liveness, otro para readiness
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false // liveness: solo confirma que el proceso está arriba
});

app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => !check.Tags.Contains("external"), // readiness: solo dependencias internas
    ResponseWriter = UIResponseWriter.WriteHealthCheckUIResponse
});
```

La separación entre liveness y readiness importa. Una sonda de liveness que comprueba la base de datos reiniciará el pod cuando la base de datos esté lenta — matando un proceso perfectamente sano. Liveness solo debería verificar que el proceso está vivo y no en deadlock. Readiness verifica que el servicio puede manejar tráfico.

## Fase 8: el strangler fig — sustituir de forma incremental

El strangler fig es el patrón arquitectónico para sustituir un sistema heredado sin reescribirlo. Construyes funcionalidad nueva junto al sistema antiguo y vas enrutando tráfico gradualmente de lo antiguo a lo nuevo, estrangulando el código heredado hasta que nada depende de él.

![Tráfico enrutado desde un router de feature flags hacia los sistemas heredado y nuevo, con una Anti-Corruption Layer haciendo de puente entre ambos sobre una base de datos compartida](strangler-fig-pattern.svg)

En .NET, esto típicamente se ve así:

**1 — Servicio nuevo, misma base de datos (inicialmente)**

Construye endpoints nuevos junto a los antiguos. Pueden compartir la misma base de datos mientras la migración está en curso — esto es un compromiso pragmático, no un estado permanente.

```
/api/v1/orders  → Controlador heredado (código existente, sin cambios)
/api/v2/orders  → Controlador nuevo (código moderno, DI, async, validado)
```

**2 — Introduce la Anti-Corruption Layer**

Cuando el código nuevo necesita consumir funcionalidad del sistema antiguo (para funcionalidades que todavía no se han reconstruido), envuelve el código antiguo en una ACL. El sistema nuevo habla el modelo nuevo; la ACL traduce.

```csharp
// Modelo de dominio nuevo
public record OrderSummary(int Id, Money Total, OrderStatus Status);

// ACL — traduce desde el modelo heredado al modelo nuevo
public class LegacyOrderAdapter : IOrderRepository
{
    private readonly LegacyOrderService _legacy; // código antiguo

    public async Task<OrderSummary?> GetOrderAsync(int id, CancellationToken ct)
    {
        // Llama al código heredado, traduce el resultado
        var legacyOrder = _legacy.GetOrder(id); // síncrono, devuelve LegacyOrder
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

**3 — Enruta gradualmente, mide, retira**

Usa feature flags o reglas de enrutado para enviar un porcentaje del tráfico a la implementación nueva. Mide tasas de error, latencia, y corrección contra el sistema antiguo. Cuando la confianza es alta, enruta todo al código nuevo y borra el antiguo.

```csharp
// Enrutado por feature flag — tosco pero efectivo
app.MapGet("/api/orders/{id}", async (int id, IFeatureManager features, ...) =>
{
    if (await features.IsEnabledAsync("UseNewOrderService"))
        return await newOrderService.GetOrderAsync(id, ct);

    return await legacyOrderAdapter.GetOrderAsync(id, ct);
});
```

El strangler fig funciona porque es reversible en cada paso. Si el código nuevo se rompe, enrutas de vuelta al código antiguo. Si el código antiguo tiene un bug que no conocías, lo replicas en el código nuevo antes de retirar el antiguo. En ningún momento te comprometes con una reescritura que no se pueda revertir parcialmente.

## Qué no modernizar

No todo debería tocarse. El objetivo es un sistema que sirva mejor al negocio — no un sistema que satisfaga principios arquitectónicos.

**Deja en paz el código estable y testeado.** Si un módulo funciona correctamente, no tiene problemas de rendimiento, y no necesita cambiar para ninguna funcionalidad próxima, el coste de modernizarlo es pura sobrecarga. El negocio no se beneficia de versiones async de código que corre una vez al día de forma programada.

**No añadas abstracciones para una flexibilidad futura.** Cada capa de abstracción que añades para "facilitar el cambio más adelante" tiene que ser mantenida por cada desarrollador que lea ese código. Añádela cuando la flexibilidad sea necesaria, no antes.

**No le injertes patrones a código que no los necesita.** CQRS en un servicio con tres endpoints y veinte queries añade complejidad sin beneficio. Los patrones que aparecen a lo largo de este artículo — logging estructurado, health checks, pipelines de resiliencia — aportan valor independientemente del tráfico y del tamaño del equipo. Los patrones arquitectónicos como CQRS, event sourcing, y domain-driven design son valiosos cuando el problema los exige.

## Medir el progreso

Modernizar sin medir es renovar sin un plano. Haz seguimiento de esto:

- **Latencia P99** en los endpoints que cambiaron — la conversión a async y el connection pooling producen mejoras visibles aquí.
- **Eventos de thread pool starvation** — disponibles en `EventCounters` o vía `dotnet-counters monitor`. Caen a casi cero tras la conversión a async.
- **Tiempo de build** — pasar a .NET moderno típicamente reduce significativamente los tiempos de build.
- **Frecuencia de despliegue** — si la modernización está funcionando, el equipo se mueve más rápido, no más lento.
- **Tasa de errores en la ruta crítica** — los pipelines de resiliencia y el manejo adecuado de excepciones producen caídas medibles aquí.

Una modernización que no se refleja en las métricas, o no está funcionando, o está arreglando las cosas equivocadas.

## La aplicación de doce años

No reescribimos la plataforma logística. Durante dieciocho meses, la movimos a .NET 9, convertimos la ruta crítica a async, sustituimos los archivos de log por logging estructurado en Seq, añadimos pipelines de Polly a cada llamada externa, dividimos el health check en liveness y readiness, y reconstruimos el módulo de procesamiento de pedidos usando el strangler fig — código nuevo junto al antiguo, cambio gradual de tráfico, código antiguo retirado cuando se estableció la confianza.

El equipo es más rápido. La plataforma maneja tres veces el volumen diario de pedidos sin añadir infraestructura. Los desarrolladores quieren trabajar en ella ahora.

La aplicación de doce años sigue funcionando. Simplemente ya no es la misma aplicación de doce años que era.

---

*Código fuente completo: [github.com/AdrianBailador/enterprise-dotnet-modernisation](https://github.com/AdrianBailador/enterprise-dotnet-modernisation)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/enterprise-dotnet-modernisation/issues).*
