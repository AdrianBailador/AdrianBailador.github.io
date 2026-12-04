---
title: "CQRS con MediatR, Revisado para .NET 10"
summary: "Una guía de 2024 sobre CQRS con MediatR, reconstruida desde cero sobre .NET 10 en lugar de parcheada sobre la marcha: qué exige realmente en la práctica la licencia de MediatR 14, endpoints de minimal API e IExceptionHandler sustituyendo el comportamiento de excepciones placeholder del original, SQLite en memoria sustituyendo a un DbContext mockeado en los tests, las limitaciones de Native AOT del descubrimiento de handlers basado en reflexión, y una alternativa generada en tiempo de compilación que evita por completo la cuestión de la licencia."
date: "2026-10-26"
tags: ["dotnet", "csharp", "mediatr", "cqrs", "architecture"]
heroImage: "hero.png"
---

![CQRS con MediatR, Revisado para .NET 10 – por Adrian Bailador Panero](hero.png)

## Código

Solución completa y ejecutable — API, pipeline behaviors, tests y una comparación cara a cara con una alternativa generada en tiempo de compilación: [cqrs-mediatr-dotnet10](https://github.com/AdrianBailador/cqrs-mediatr-dotnet10).

## Reconstruir en Lugar de Parchear

En 2024 escribí una guía para implementar CQRS con MediatR sobre .NET 8. Funcionó bien — se compartió, se recogió en otros sitios, y todavía aparece cuando la gente busca MediatR y CQRS juntos. La gente la usó para aprender el patrón, y algunos siguen ejecutando el código de ese artículo, sin modificar, en producción.

Dos años me parecieron suficiente distancia como para que parchear el original sobre la marcha no fuera a bastar, así que lo reconstruí desde cero — proyecto nuevo, tests nuevos, mismo patrón — sobre .NET 10 y el MediatR actual, en lugar de comparar el código antiguo contra las nuevas versiones de paquetes y llamarlo al día. El patrón en sí no necesitaba reinventarse. Lo que merecía una segunda mirada era todo lo que lo rodeaba: qué pide realmente la licencia de MediatR ahora, qué partes del código original eran más débiles de lo que parecían, y qué hace .NET 10 de forma distinta por defecto.

## Configuración, y lo que Exige la Licencia

MediatR cambió su licencia en julio de 2025 — la última versión Apache 2.0 fue 12.5.0, y desde la 13.0 en adelante tiene licencia dual (RPL-1.5, o comercial) a través de [Lucky Penny Software](https://www.jimmybogard.com/automapper-and-mediatr-commercial-editions-launch-today/). Para la mayoría de la gente esto no cambia nada que vayas a notar realmente: la edición Community es gratuita por debajo de $5,000,000 de ingresos brutos anuales, y registras una clave en [mediatr.io](https://mediatr.io) y la estableces vía `MEDIATR_LICENSE_KEY`. Si te lo saltas, MediatR registra un recordatorio en el log; no rompe nada.

Escribí sobre [construir CQRS sin MediatR en absoluto](https://adrianbailador.github.io/blog/57-cqrs-without-mediatr-dotnet/) cuando el cambio de licencia era noticia — ese es el artículo para "quiero este patrón con cero dependencias de terceros". Este asume que te quedas con MediatR, o cerca de él, y se preocupa por qué más ha cambiado.

El registro se ve así, con la clave conectada a la configuración en lugar de hardcodeada:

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

`appsettings.json` se publica con `"MediatR": { "LicenseKey": "" }` como placeholder — la clave real viene de configuración o de variables de entorno en todo despliegue real, nunca commiteada junto al código.

## Construyéndolo de Nuevo, en .NET 10

Misma forma que el original: un `CreateProductCommand` que escribe, un `GetProductByIdQuery` que lee, ambos pasando por el pipeline de MediatR en lugar de llamar a un servicio directamente. Lo que cambia es el fontanería alrededor — endpoints de minimal API en lugar de un controller, `Results.Created`/`Results.NotFound` en lugar de un `IActionResult` genérico, y un `IExceptionHandler` en lugar de un behavior que capturaba `Exception` y no hacía nada útil con ello:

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

Los endpoints dependen de `ISender`, no del `IMediator` completo — solo envían requests, nunca publican notificaciones directamente, así que la interfaz más estrecha es lo que deberían pedir.

## Los Pipeline Behaviors: Validación y Logging

El `ExceptionHandlingBehavior` de la guía original capturaba `Exception`, dejaba un comentario `// Log and handle the exception` y volvía a lanzarla. Era un placeholder que parecía una feature. Esta versión lo sustituye por algo que realmente resuelve en una respuesta HTTP:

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

`ValidationException` es capturada por un `IExceptionHandler` registrado que la convierte en un 400 con errores a nivel de campo, en lugar de un 500 genérico o un try/catch hecho a mano disperso por cada endpoint.

Una cosa más sobre la librería, dicha como un hecho y no como una advertencia: el parámetro `CancellationToken` de `RequestHandlerDelegate<TResponse>` es opcional, así que `next()` compila sin él. Llamarlo así no es la trampa que parece — el propio wrapper de pipeline de MediatR lo comprueba explícitamente. En el código fuente real:

```csharp
Task<TResponse> Handler(CancellationToken t = default) =>
    serviceProvider.GetRequiredService<IRequestHandler<TRequest, TResponse>>()
        .Handle((TRequest) request, t == default ? cancellationToken : t);
```

Cada capa del pipeline sustituye de vuelta el token del request original cada vez que ve `default`. Llamar a `next(cancellationToken)` explícitamente, como hace este repo, no arregla nada — MediatR ya se defiende contra el caso omitido. Simplemente se lee más claro, y es la única forma de pasar deliberadamente un token *distinto* hacia abajo (un token de timeout derivado, por ejemplo) sin que esa sustitución lo sobreescriba silenciosamente: pasa cualquier cosa que no sea `default`, y este fallback no aplica. `CancellationTokenPipelineTests.Send_IgnoresADeliberateCancellationTokenNone_AndUsesTheOriginalToken` lo demuestra de extremo a extremo, a través del pipeline real en lugar de un delegate hecho a mano: un behavior que deliberadamente llama a `next(CancellationToken.None)` sigue sin poder impedir que el token original de `Send()` llegue al handler.

El `LoggingBehavior` sigue el mismo estilo explícito:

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

Los behaviors se ejecutan en el orden de registro — logging envuelve a validation que envuelve al handler — así que un request que falla la validación aún se cronometra y se registra en el log, en lugar de desaparecer antes de que nada constate que ocurrió.

## Eventos de Dominio, sin Cambios en su Espíritu

El lado de eventos de la guía original no necesitaba reconstrucción, solo ajustarse. Un command handler que crea un `Product` publica una notificación después; un handler separado reacciona a ella. Mismo desacoplamiento que antes, ahora a través de `IPublisher` en lugar del `IMediator` completo:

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

El handler no sabe ni le importa qué reacciona a `ProductCreatedEvent` — logging, un futuro email, un futuro evento de integración hacia un bus. Eso sigue siendo el punto del patrón, y no ha cambiado.

## Testeando Handlers sin Mockear el DbContext

El test de la guía original mockeaba `ApplicationDbContext` directamente con Moq y afirmaba que `SaveChangesAsync` se había llamado una vez. Ese patrón es más débil de lo que parece: `DbContext` y `DbSet<T>` no están diseñados para ser mockeados con fidelidad — `Add` no se comporta como lo hace un change tracker real contra un mock, y el test termina comprobando "¿llamé a un método?" en lugar de "¿acabaron los datos correctos persistidos?".

El primer instinto es el provider InMemory de EF Core, y es una mejora real respecto a mockear — pero merece la pena ser precisos sobre lo que realmente es: un almacén simplificado dentro del proceso que se salta por completo el comportamiento relacional. No detectará una violación de constraint, y su traducción LINQ no pasa por el mismo camino que la de un provider real. Para tests de handlers que solo necesitan "¿acabaron los datos ahí?", ese hueco rara vez muerde. Para cualquier cosa que necesite comportarse como la base de datos contra la que realmente va a correr, es la herramienta equivocada.

El repo complementario usa en su lugar una base de datos SQLite real, mantenida en memoria durante la vida del test — mismo motor relacional, mismo comportamiento de constraints y queries que vería un despliegue de producción con SQLite, simplemente sin persistir a disco:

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

La conexión tiene que permanecer abierta tanto tiempo como el context — SQLite descarta una base de datos en memoria en el instante en que su única conexión se cierra, por eso aquí se envuelve en lugar de abrirse y descartarse dentro de `DbContextOptionsBuilder`. Cada test obtiene su propia conexión, así que no comparten estado:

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

`RecordingPublisher` es una implementación fake de dos métodos de `IPublisher` que añade a una lista — suficiente para afirmar que `ProductCreatedEvent` se publicó realmente, con el ID de producto real, sin traer un framework de mocking para una interfaz trivial de implementar directamente.

## Las Limitaciones de Native AOT del Descubrimiento de Handlers Basado en Reflexión

Aquí es fácil mezclar tres cosas separadas, así que merece la pena desglosarlas. El registro por defecto de MediatR — `RegisterServicesFromAssemblyContaining<T>()` — encuentra handlers escaneando tipos del assembly con reflexión (`ConnectImplementationsToTypesClosing`, recorriendo `assembliesToScan` en el propio código fuente de `ServiceRegistrar` de MediatR). Eso es *descubrimiento* basado en reflexión, y es ortogonal al AOT por sí mismo — mucho código intensivo en reflexión corre perfectamente en el runtime JIT normal. El conflicto real es con el *trimming*: un paso separado en tiempo de publicación que elimina tipos y miembros que no puede probar que son alcanzables. Un tipo handler al que solo se hace referencia dinámicamente, a través de ese escaneo de assembly, no le da al trimmer nada donde anclarse, así que puede acabar eliminado en un build trimeado. Native AOT es donde esto muerde en la práctica porque, según [la propia documentación de Microsoft](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/), una publicación Native AOT *requiere* trimming — los dos no son interruptores independientes una vez que `PublishAot` está activado.

Nada de esto es MediatR siendo descuidado. Preguntado directamente en GitHub [sobre si MediatR soporta AOT](https://github.com/LuckyPennySoftware/MediatR/issues/892), la respuesta de Jimmy Bogard fue directa: "I have no idea... it's not something any of my clients need, none of them need any kind of AOT." Es una declaración honesta de prioridades, no un bug report abandonado — y es exactamente por eso que ha crecido un pequeño ecosistema de alternativas con generadores de código alrededor de ese mismo hilo de issue: [FastMediatR](https://mykolaaleksandrov.dev/posts/2026/05/fastmediatr-zero-reflection-mediator-dotnet-10/), [ZeroAlloc.Mediator](https://www.nuget.org/packages/ZeroAlloc.Mediator.Generator), y la que este artículo usa para comparar más abajo, todas moviendo el descubrimiento de handlers al tiempo de compilación en lugar de apoyarse en un escaneo en tiempo de ejecución que el trimming no puede ver a través.

Si no estás publicando con `PublishAot`, nada de esto te afecta — sáltatelo. Si lo estás, mejor saberlo ahora que mientras depuras un build trimeado que no puede encontrar un handler que encontraba perfectamente en `dotnet run`.

## Una Tercera Opción: Mediator, Generado en Tiempo de Compilación

Si construir el dispatcher a mano — [el enfoque del artículo "sin MediatR"](https://adrianbailador.github.io/blog/57-cqrs-without-mediatr-dotnet/) — es más control del que quieres, hay un término medio. [martinothamar/Mediator](https://github.com/martinothamar/Mediator) — el nombre del paquete es solo `Mediator`, fácil de confundir con el patrón que implementa — es un mediator in-process generado en tiempo de compilación, con licencia MIT, sin reflexión. Sin clave de licencia, sin escaneo de assemblies en tiempo de ejecución, y sin interfaces que diseñar tú mismo: existe en parte *a causa* del cambio de licencia de MediatR, construido para estar lo bastante cerca de la API de MediatR como para que cambiar no sea una reescritura.

Lo bastante cerca como para que el mismo handler de `CreateProductCommand` apenas cambie de forma:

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

Mismos nombres `IRequest<TResponse>`, mismo `IRequestHandler<TRequest, TResponse>`. La diferencia que importa: `Handle` devuelve `ValueTask<TResponse>` en lugar de `Task<TResponse>` — un cambio de firma real, no cosmético, ya que `ValueTask` no puede ser esperado (`await`) dos veces como sí puede `Task`. El registro es `services.AddMediator()`, generado por el source generator en lugar de resuelto al arrancar mediante escaneo de assemblies. Y son dos paquetes, no uno: `Mediator.SourceGenerator` va en tu proyecto ejecutable más externo, `Mediator.Abstractions` va donde sea que definas mensajes y handlers.

Ese ejemplo es deliberadamente delgado — un contador estático que hace de sustituto de la escritura, sin persistencia, sin equivalente a `ProductCreatedEvent` publicado después. Está ahí para comparar la fontanería del mediator, no para afirmar que esto es un reemplazo funcional directo de la versión con MediatR, que persiste a través de EF Core y publica una notificación real. `Mediator` tiene su propio `INotification`/`INotificationHandler<T>` para ese lado del patrón; conectarlo es más de la misma correspondencia de formas mostrada aquí, no una historia distinta.

Lo que se pierde: más de una década de respuestas de Stack Overflow, posts de blog y extensiones de terceros específicas de MediatR que asumen su API exacta — parte de eso no se traducirá limpiamente. Para un servicio greenfield donde Native AOT o los términos de la licencia son una restricción real, es un default legítimo. Para un codebase existente con MediatR, es una migración con un coste real, no un reemplazo directo — no empieces una solo por una preferencia de licencia.

## Cuándo CQRS con un Mediator Sigue Teniendo Sentido

Nada de lo anterior cambia cuándo merece la pena recurrir a este patrón. Sigue mereciendo la pena cuando:

- Los commands y las queries tienen necesidades de escalado o consistencia genuinamente distintas — un modelo de lectura eventualmente consistente y fuertemente cacheado, junto a un camino de escritura que no lo es.
- Las preocupaciones transversales — validación, logging, autorización — son suficientemente numerosas como para que un pipeline se gane su sitio frente a dispersar las mismas comprobaciones por servicios.
- El equipo es lo bastante grande, o el dominio lo bastante complejo, como para que "cada handler hace exactamente una cosa" merezca los ficheros extra que cuesta.

Y sigue sin merecer la pena para una API CRUD con cinco endpoints y un desarrollador. Un pipeline de mediator añade indirección — trazar un request significa seguir `Send` hasta un handler al que no puedes hacer Ctrl+click en todos los IDEs, a través de behaviors que se ejecutan en un orden que hay que recordar. Ese coste no desaparece porque la librería se haya vuelto más interesante; si acaso, una decisión de licencia y una advertencia de AOT son dos razones más para sopesar contra un patrón que quizá no necesitabas.

## Trampas en Producción

- **Una clave de licencia ausente o caducada no falla ruidosamente.** Se registra en el log. Si tu pipeline de logging filtra el ruido de nivel `Information` en producción, puedes correr sin licencia durante meses sin que nadie se dé cuenta — conoce qué registra MediatR antes de decidir que eso es aceptable.
- **Los fallos de un notification handler pueden hacer fallar el command que los dispara.** El publisher por defecto de MediatR espera (`await`) a cada notification handler por turnos; si `ProductCreatedEventHandler` lanza, esa excepción se propaga de vuelta a través de `Publish` y hacia el command handler que lo llamó. Decide deliberadamente si eso es lo que quieres; normalmente no lo es para efectos secundarios realmente fire-and-forget.
- **El orden de `AddOpenBehavior` es el orden de registro, no alfabético ni el orden del tipo declarado.** Reordenar dos llamadas a `cfg.AddOpenBehavior` cambia qué behavior ve primero un request. Trata ese orden como parte del diseño, no como un detalle de implementación.
- **El umbral de $5M de ingresos es ingreso bruto, no beneficio, y se evalúa por empresa, no por proyecto.** Un equipo pequeño dentro de una empresa grande no puede reclamar el tier Community porque su proyecto concreto sea pequeño.
- **Si quieres deliberadamente pasar `CancellationToken.None` hacia abajo, no puedes, ni por accidente ni a propósito.** El pipeline de MediatR sustituye de vuelta el token del request original cada vez que ve `default` en cualquier capa — conveniente para el caso común, pero significa que no hay forma de decir "esta sub-llamada específica no debería observar la cancelación" solo a través del parámetro del token.

## Buenas Prácticas

1. **Establece la clave de licencia desde configuración o entorno, nunca hardcodeada.** `MEDIATR_LICENSE_KEY` como variable de entorno la mantiene completamente fuera del control de versiones — sin valor placeholder que commitear por accidente.
2. **Inyecta `ISender`/`IPublisher`, no `IMediator`, en el call site.** La interfaz más estrecha documenta la intención: este endpoint envía requests, aquel handler publica notificaciones, y ninguno de los dos necesita la otra mitad de la API.
3. **Llama a `next(cancellationToken)` explícitamente en un behavior, aunque MediatR no lo exija estrictamente.** Se lee más claro, y es la única forma de pasar deliberadamente un token distinto hacia abajo sin que el fallback propio de la librería lo sobreescriba.
4. **Testea los handlers contra un motor de base de datos real, no un `DbContext` mockeado ni el provider InMemory de EF Core.** SQLite en memoria sigue siendo rápido y descartable, pero ejercita comportamiento relacional real — un `DbContext` mockeado solo te dice que se llamó a un método, e InMemory se salta las constraints y la traducción de queries que aplica un provider real.
5. **Mantén la validación en el pipeline, no en los handlers.** Un `ValidationBehavior` que corre antes de cada handler significa que ningún handler tiene que recordar llamar a un validator manualmente — y ninguno puede olvidarlo.
6. **Decide una vez, por escrito, si los fallos de un event handler deben hacer fallar el command que los dispara.** `IPublisher.Publish` toma esa decisión por ti por defecto (sí lo hacen fallar); no lo descubras en un incidente.
7. **Si no estás enviando Native AOT, la cuestión reflexión-frente-a-source-generator no es tuya para resolver hoy.** No migres fuera de MediatR preventivamente por una restricción que no tienes.

## Conclusión

El patrón de esta guía es el mismo patrón de 2024 — commands y queries, pipeline behaviors para las preocupaciones transversales, notifications para los efectos secundarios que nadie quiere acoplados al camino de escritura. Nada de eso necesitaba reinventarse, y reconstruirlo desde cero lo confirmó. Lo que la reconstrucción realmente cambió fue todo lo que rodeaba al patrón: una licencia que ahora te pide algo que antes no pedía, un placeholder de manejo de excepciones sustituido por algo que resuelve en una respuesta real, una suite de tests que comprueba persistencia en lugar de una llamada a un método mockeado, y una alternativa generada en tiempo de compilación creíble que no existía cuando la guía original sí.

Si tu configuración de MediatR es anterior a mediados de 2025 y aún no has mirado nada de esto, esa es la brecha que merece la pena cerrar. El CQRS estuvo bien todo el tiempo.
