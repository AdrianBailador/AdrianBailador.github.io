---
title: "CQRS sin MediatR: command y query handlers hechos a mano en .NET"
summary: "MediatR pasó a licencia comercial y media comunidad .NET se puso a buscar la salida. La buena noticia: CQRS nunca dependió de MediatR. Así se construyen command y query handlers limpios y testables usando solo el contenedor de DI integrado."
date: "2026-05-04"
tags: ["dotnet", "csharp", "architecture", "cqrs", "patterns", "aspnetcore"]
---

![CQRS Without MediatR: Hand-Rolled Command and Query Handlers in .NET – by Adrian Bailador Panero](cqrs-without-mediatr.png)

Durante años, abrir un proyecto .NET nuevo significaba el mismo ritual: `dotnet add package MediatR`. La librería se volvió tan sinónimo de CQRS en la comunidad .NET que muchos desarrolladores no sabrían decir dónde terminaba el patrón y dónde empezaba el paquete.

Entonces MediatR pasó a licencia comercial. De repente, todos los equipos que habían construido su arquitectura alrededor de ella se hacían la misma pregunta: *¿realmente necesitamos esto?*

Esto no es una crítica a MediatR ni a Jimmy Bogard — la librería marcó cómo piensa toda una generación de desarrolladores .NET sobre handlers, pipelines y separación limpia de responsabilidades, y la comunidad le debe mucho. El cambio de licencia es solo una oportunidad para mirar qué hay debajo, y darse cuenta de cuán poco de todo eso necesita realmente ser una librería.

La mayoría de los equipos no necesita MediatR. CQRS es un patrón, no una librería — y el contenedor de DI de .NET tiene todo lo necesario para implementarlo de forma limpia. Este artículo muestra cómo.

## Qué es realmente CQRS

Command Query Responsibility Segregation tiene dos partes:

1. **Los commands** cambian el estado. Tienen efectos secundarios. Pueden devolver un resultado, pero su propósito principal es modificar el sistema.
2. **Las queries** leen el estado. No tienen efectos secundarios. Devuelven datos y nada más.

Eso es todo. Todo lo demás — el dispatcher, los handlers, los pipeline behaviors — es detalle de implementación. Nada de ello requiere una librería.

La razón por la que MediatR se convirtió en la opción por defecto es la comodidad: te daba descubrimiento de handlers, un dispatcher y un pipeline de behaviors en tres líneas de `Program.cs`. Pero todas esas cosas son unas diez líneas de código cada una, y escribirlas tú mismo te da algo que MediatR nunca pudo: control total sobre la abstracción.

## La abstracción mínima

Empieza con dos familias de interfaces. Una para commands, otra para queries.

```csharp
// Marker interfaces — they exist only for the type system
public interface ICommand { }
public interface ICommand<TResult> { }

public interface IQuery<TResult> { }

// Handlers
public interface ICommandHandler<TCommand>
    where TCommand : ICommand
{
    Task HandleAsync(TCommand command, CancellationToken ct = default);
}

public interface ICommandHandler<TCommand, TResult>
    where TCommand : ICommand<TResult>
{
    Task<TResult> HandleAsync(TCommand command, CancellationToken ct = default);
}

public interface IQueryHandler<TQuery, TResult>
    where TQuery : IQuery<TResult>
{
    Task<TResult> HandleAsync(TQuery query, CancellationToken ct = default);
}
```

Cinco interfaces. Sin dependencias externas. Sin magia de reflection. El compilador impone la relación entre commands, queries y sus handlers.

Una nota sobre las interfaces vacías `ICommand` e `IQuery`: algunos desarrolladores consideran que las marker interfaces son un anti-patrón, y en muchos casos tienen razón — un atributo o una convención de nombres suele ser suficiente. Aquí, se ganan su sitio. Le dan al escáner de ensamblados un anclaje inequívoco (`AssignableTo(typeof(ICommand<>))` es imposible sin ellas), y permiten que el dispatcher restrinja sus parámetros genéricos, de modo que un mal uso sea un error de compilación y no de ejecución. No son decoración — son el contrato del sistema de tipos que hace que todo lo demás sea type-safe.

Un command y un handler concretos se ven así:

```csharp
public record CreateOrder(string CustomerEmail, List<OrderLine> Lines) : ICommand<OrderId>;

public class CreateOrderHandler : ICommandHandler<CreateOrder, OrderId>
{
    private readonly IOrderRepository _orders;
    private readonly IEventBus _events;

    public CreateOrderHandler(IOrderRepository orders, IEventBus events)
    {
        _orders = orders;
        _events = events;
    }

    public async Task<OrderId> HandleAsync(CreateOrder command, CancellationToken ct = default)
    {
        var order = Order.Create(command.CustomerEmail, command.Lines);

        await _orders.SaveAsync(order, ct);
        await _events.PublishAsync(new OrderCreated(order.Id), ct);

        return order.Id;
    }
}
```

Y una query:

```csharp
public record GetOrderById(Guid OrderId) : IQuery<OrderDto?>;

public class GetOrderByIdHandler : IQueryHandler<GetOrderById, OrderDto?>
{
    private readonly IOrderReadModel _reads;

    public GetOrderByIdHandler(IOrderReadModel reads)
    {
        _reads = reads;
    }

    public Task<OrderDto?> HandleAsync(GetOrderById query, CancellationToken ct = default)
        => _reads.GetByIdAsync(query.OrderId, ct);
}
```

Eso es todo el patrón. A partir de aquí, todo es fontanería.

## El dispatcher

El dispatcher resuelve el handler correspondiente a un command o query dado y lo invoca. Existe para que los llamadores no tengan que inyectar cada handler que quieran usar — inyectan un único dispatcher y envían mensajes a través de él.

```csharp
public interface ICommandDispatcher
{
    Task SendAsync(ICommand command, CancellationToken ct = default);
    Task<TResult> SendAsync<TResult>(ICommand<TResult> command, CancellationToken ct = default);
}

public interface IQueryDispatcher
{
    Task<TResult> SendAsync<TResult>(IQuery<TResult> query, CancellationToken ct = default);
}
```

La implementación es corta. Usa el tipo en tiempo de ejecución del mensaje para encontrar el handler correcto en el contenedor de DI.

```csharp
public class CommandDispatcher : ICommandDispatcher
{
    private readonly IServiceProvider _provider;

    public CommandDispatcher(IServiceProvider provider)
    {
        _provider = provider;
    }

    public Task SendAsync(ICommand command, CancellationToken ct = default)
    {
        var handlerType = typeof(ICommandHandler<>).MakeGenericType(command.GetType());
        dynamic handler = _provider.GetRequiredService(handlerType);
        return handler.HandleAsync((dynamic)command, ct);
    }

    public Task<TResult> SendAsync<TResult>(ICommand<TResult> command, CancellationToken ct = default)
    {
        var handlerType = typeof(ICommandHandler<,>)
            .MakeGenericType(command.GetType(), typeof(TResult));
        dynamic handler = _provider.GetRequiredService(handlerType);
        return handler.HandleAsync((dynamic)command, ct);
    }
}

public class QueryDispatcher : IQueryDispatcher
{
    private readonly IServiceProvider _provider;

    public QueryDispatcher(IServiceProvider provider)
    {
        _provider = provider;
    }

    public Task<TResult> SendAsync<TResult>(IQuery<TResult> query, CancellationToken ct = default)
    {
        var handlerType = typeof(IQueryHandler<,>)
            .MakeGenericType(query.GetType(), typeof(TResult));
        dynamic handler = _provider.GetRequiredService(handlerType);
        return handler.HandleAsync((dynamic)query, ct);
    }
}
```

Las llamadas con `dynamic` son el truco. Sin ellas necesitarías reflection (`MethodInfo.Invoke`) y el coste sería similar — pero `dynamic` mantiene el código legible y cachea el call site tras la primera invocación.

Si quieres evitar `dynamic` por completo, la alternativa es un método extra por cada aridad genérica usando `MethodInfo.Invoke`. La diferencia de rendimiento es insignificante para todo salvo bucles críticos, y los handlers de CQRS no son un bucle crítico. Desde .NET 8 en adelante, el compilador JIT es notablemente bueno devirtualizando e inlineando el dispatch genérico — la versión "hecha a mano" rinde igual que MediatR para la inmensa mayoría de las aplicaciones, lo que es una razón más para no intimidarse escribiendo esto uno mismo.

Un matiz que merece mención en el código del dispatcher: `command.GetType()` devuelve el tipo *en tiempo de ejecución* de la instancia del command. Si construyes una jerarquía de commands donde una clase derivada se envía a través del pipeline pero solo hay registrado un handler para el tipo base, la resolución fallará en tiempo de ejecución — el contenedor busca un handler del tipo concreto. En la práctica esto rara vez es un problema porque los commands suelen ser `record` sellados, pero conviene saberlo si alguna vez consideras compartir handlers entre variantes de un command.

## Conectando todo

Necesitas tres cosas en `Program.cs`:

1. Registrar los dispatchers
2. Registrar todos los handlers
3. (Opcionalmente) registrar pipeline behaviors

El registro manual funciona para proyectos pequeños:

```csharp
builder.Services.AddScoped<ICommandDispatcher, CommandDispatcher>();
builder.Services.AddScoped<IQueryDispatcher, QueryDispatcher>();

builder.Services.AddScoped<ICommandHandler<CreateOrder, OrderId>, CreateOrderHandler>();
builder.Services.AddScoped<IQueryHandler<GetOrderById, OrderDto?>, GetOrderByIdHandler>();
// ...una línea por handler
```

Esto funciona, pero para una base de código real quieres auto-registro. La forma más limpia es [Scrutor](https://github.com/khellang/Scrutor), que añade escaneo de ensamblados al contenedor de DI estándar.

```csharp
builder.Services.AddScoped<ICommandDispatcher, CommandDispatcher>();
builder.Services.AddScoped<IQueryDispatcher, QueryDispatcher>();

builder.Services.Scan(scan => scan
    .FromAssemblyOf<CreateOrder>()
    .AddClasses(c => c.AssignableTo(typeof(ICommandHandler<>)))
        .AsImplementedInterfaces()
        .WithScopedLifetime()
    .AddClasses(c => c.AssignableTo(typeof(ICommandHandler<,>)))
        .AsImplementedInterfaces()
        .WithScopedLifetime()
    .AddClasses(c => c.AssignableTo(typeof(IQueryHandler<,>)))
        .AsImplementedInterfaces()
        .WithScopedLifetime());
```

Tres bloques de escaneo, y cada handler de tu proyecto queda registrado. Añadir un handler nuevo significa escribir la clase — no requiere ningún cambio en `Program.cs`.

Si no quieres una dependencia de Scrutor, puedes escanear manualmente con reflection:

```csharp
public static IServiceCollection AddCqrsHandlers(this IServiceCollection services, Assembly assembly)
{
    var handlerInterfaces = new[]
    {
        typeof(ICommandHandler<>),
        typeof(ICommandHandler<,>),
        typeof(IQueryHandler<,>)
    };

    var handlerTypes = assembly.GetTypes()
        .Where(t => !t.IsAbstract && !t.IsInterface)
        .SelectMany(t => t.GetInterfaces()
            .Where(i => i.IsGenericType && handlerInterfaces.Contains(i.GetGenericTypeDefinition()))
            .Select(i => new { Implementation = t, Service = i }));

    foreach (var handler in handlerTypes)
        services.AddScoped(handler.Service, handler.Implementation);

    return services;
}
```

Llámalo una vez: `builder.Services.AddCqrsHandlers(typeof(CreateOrder).Assembly);`. Unas treinta líneas de código que sustituyen a toda una dependencia.

## Pipeline behaviors sin magia

Aquí es donde la mayoría asume que necesita MediatR. No es así. El patrón decorator + Scrutor te da lo mismo sin sorpresas.

Supongamos que quieres que cada command quede registrado en logs y validado. Define los behaviors como decoradores de `ICommandHandler<,>`:

```csharp
public class LoggingCommandHandler<TCommand, TResult> : ICommandHandler<TCommand, TResult>
    where TCommand : ICommand<TResult>
{
    private readonly ICommandHandler<TCommand, TResult> _inner;
    private readonly ILogger<TCommand> _logger;

    public LoggingCommandHandler(ICommandHandler<TCommand, TResult> inner, ILogger<TCommand> logger)
    {
        _inner = inner;
        _logger = logger;
    }

    public async Task<TResult> HandleAsync(TCommand command, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        _logger.LogInformation("Handling {Command}", typeof(TCommand).Name);

        try
        {
            var result = await _inner.HandleAsync(command, ct);
            _logger.LogInformation("Handled {Command} in {Elapsed}ms", typeof(TCommand).Name, sw.ElapsedMilliseconds);
            return result;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed handling {Command} after {Elapsed}ms", typeof(TCommand).Name, sw.ElapsedMilliseconds);
            throw;
        }
    }
}

public class ValidationCommandHandler<TCommand, TResult> : ICommandHandler<TCommand, TResult>
    where TCommand : ICommand<TResult>
{
    private readonly ICommandHandler<TCommand, TResult> _inner;
    private readonly IEnumerable<IValidator<TCommand>> _validators;

    public ValidationCommandHandler(
        ICommandHandler<TCommand, TResult> inner,
        IEnumerable<IValidator<TCommand>> validators)
    {
        _inner = inner;
        _validators = validators;
    }

    public async Task<TResult> HandleAsync(TCommand command, CancellationToken ct = default)
    {
        var failures = _validators
            .Select(v => v.Validate(command))
            .SelectMany(r => r.Errors)
            .Where(e => e is not null)
            .ToList();

        if (failures.Count != 0)
            throw new ValidationException(failures);

        return await _inner.HandleAsync(command, ct);
    }
}
```

Conéctalos con `Scrutor.Decorate`:

```csharp
builder.Services.Decorate(typeof(ICommandHandler<,>), typeof(ValidationCommandHandler<,>));
builder.Services.Decorate(typeof(ICommandHandler<,>), typeof(LoggingCommandHandler<,>));
```

El orden importa: la última llamada a `Decorate` es la capa más externa. Con la configuración anterior, cada command fluye por `Logging → Validation → handler real`.

La ventaja frente al `IPipelineBehavior` de MediatR es que puedes ver exactamente qué está pasando. No hay un delegado `next()` escondido detrás de un tipo genérico — solo decoradores sencillos con sus dependencias visibles en el constructor.

## Saltarse el dispatcher en Minimal APIs

Vale la pena hacerse una pregunta: ¿realmente necesitas el dispatcher?

Si usas Minimal APIs, el endpoint ya es una función con acceso a DI. Puedes inyectar el command handler directamente:

```csharp
app.MapPost("/orders", async (
    CreateOrder command,
    ICommandHandler<CreateOrder, OrderId> handler,
    CancellationToken ct) =>
{
    var orderId = await handler.HandleAsync(command, ct);
    return Results.Created($"/orders/{orderId.Value}", new { orderId });
});

app.MapGet("/orders/{id:guid}", async (
    Guid id,
    IQueryHandler<GetOrderById, OrderDto?> handler,
    CancellationToken ct) =>
{
    var dto = await handler.HandleAsync(new GetOrderById(id), ct);
    return dto is null ? Results.NotFound() : Results.Ok(dto);
});
```

Sin dispatcher, sin `dynamic`, sin resolución de tipos en tiempo de ejecución. El compilador sabe exactamente qué handler se está inyectando. Los decoradores siguen aplicándose porque envuelven la interfaz de handler registrada.

¿Cuándo se gana el dispatcher su sitio? Cuando tienes llamadores que no conocen el tipo concreto del command en tiempo de compilación — workers en segundo plano que leen de una cola, pipelines de reintento, o endpoints de API genéricos que mapean un envelope JSON a un command. Para endpoints tipados, la inyección directa es más simple y más rápida.

Una regla razonable por defecto: evita el dispatcher en tu capa web, mantenlo para el código de infraestructura que gestiona envelopes de mensajes.

## Qué pierdes sin MediatR

Vale la pena ser honesto sobre esto:

**Publicación de notifications.** El `IPublisher` de MediatR permite que un evento se reparta entre varios handlers. Si lo necesitas, escríbelo — son unas veinte líneas.

```csharp
public interface IDomainEventPublisher
{
    Task PublishAsync<TEvent>(TEvent @event, CancellationToken ct = default)
        where TEvent : IDomainEvent;
}

public class DomainEventPublisher : IDomainEventPublisher
{
    private readonly IServiceProvider _provider;

    public DomainEventPublisher(IServiceProvider provider) => _provider = provider;

    public async Task PublishAsync<TEvent>(TEvent @event, CancellationToken ct = default)
        where TEvent : IDomainEvent
    {
        var handlers = _provider.GetServices<IDomainEventHandler<TEvent>>();
        foreach (var handler in handlers)
            await handler.HandleAsync(@event, ct);
    }
}
```

**Streaming requests.** `IStreamRequestHandler` devuelve `IAsyncEnumerable`. Si necesitas streaming, define una interfaz para ello. La mayoría de las aplicaciones no lo necesitan.

**Familiaridad de la comunidad.** Los desarrolladores nuevos reconocerán MediatR. Una abstracción propia implica un párrafo en el README.

Lo que ganas: ninguna dependencia de terceros, sin preocupaciones de licencia, sin tener que seguir actualizaciones, transparencia total sobre cómo los mensajes llegan del emisor al handler. Para la mayoría de los proyectos, es un intercambio justo.

## Errores habituales

### Error 1: tratar CQRS como dos bases de datos

CQRS no requiere modelos de lectura y escritura separados, bases de datos separadas, ni consistencia eventual. Son decisiones que *pueden* tomarse sobre CQRS, pero el patrón en sí trata solo de separar commands de queries a nivel de código.

Puedes tener una única base de datos, un único ORM, un único conjunto de tablas, y seguir beneficiándote de la separación. `CreateOrderHandler` escribe a través de EF Core; `GetOrderByIdHandler` lee a través de Dapper. Misma base de datos, estrategias de optimización distintas.

### Error 2: poner lógica en commands o queries

```csharp
// ❌ Command con lógica
public record CreateOrder(...)
{
    public bool IsValid() => Lines.Count > 0 && CustomerEmail.Contains("@");
    public decimal CalculateTotal() => Lines.Sum(l => l.Price * l.Quantity);
}
```

Los commands y las queries son mensajes. Transportan datos; no los procesan. Toda la lógica pertenece al handler o al dominio. Si un `record` empieza a acumular métodos, has creado un servicio oculto.

### Error 3: handlers que llaman a otros handlers

```csharp
// ❌ Un handler invocando a otro handler
public class CreateOrderHandler : ICommandHandler<CreateOrder, OrderId>
{
    private readonly ICommandDispatcher _dispatcher;

    public async Task<OrderId> HandleAsync(CreateOrder command, CancellationToken ct = default)
    {
        var customerId = await _dispatcher.SendAsync(new EnsureCustomerExists(command.CustomerEmail), ct);
        // ...
    }
}
```

Así es como terminas con grafos de dependencias implícitas que nadie puede rastrear. Si `CreateOrderHandler` necesita asegurarse de que un cliente existe, inyecta `ICustomerService` y llama a un método. Los handlers deberían ser hojas del árbol de llamadas, no ramas.

### Error 4: reutilizar commands como DTOs

La forma que llega desde la API raramente es la forma que debería aceptar tu handler. Valida, transforma y *entonces* construye el command:

```csharp
// ❌ Tratar el cuerpo de la petición como un command
app.MapPost("/orders", (CreateOrderRequest req, ICommandDispatcher d) =>
    d.SendAsync(new CreateOrder(req.Email, req.Lines)));
```

Si `CreateOrderRequest` y `CreateOrder` terminan siendo idénticos, no pasa nada — pero tienen permitido divergir, y esa capacidad es lo que hace útil al patrón.

## Buenas prácticas

**Mantén los commands y las queries planos.** Un command debería ser un `record` con campos primitivos o value objects. Si estás anidando entidades de dominio dentro, estás enviando estado a través de un bus de mensajes en lugar de identificadores.

**Un handler por command.** Varios handlers para el mismo command crean preguntas de orden y propiedad que no tienen buenas respuestas. Si necesitas fan-out, eso es un evento, no un command.

**Haz los handlers finos.** Un handler orquesta: carga el aggregate, llama al método de dominio, guarda, publica eventos. El método de dominio hace el trabajo. Si tu handler tiene 80 líneas de lógica, esa lógica pertenece al dominio.

**Testea los handlers como unidades.** Los handlers son fáciles de testear — son simplemente clases con dependencias de constructor. Haz mock del repositorio, llama a `HandleAsync`, verifica el resultado y los efectos secundarios.

```csharp
[Fact]
public async Task CreateOrderHandler_PersistsOrder_AndPublishesEvent()
{
    var orders = Substitute.For<IOrderRepository>();
    var events = Substitute.For<IEventBus>();
    var handler = new CreateOrderHandler(orders, events);

    var result = await handler.HandleAsync(new CreateOrder("a@b.com", [new OrderLine("SKU1", 1, 10)]));

    await orders.Received(1).SaveAsync(Arg.Any<Order>(), Arg.Any<CancellationToken>());
    await events.Received(1).PublishAsync(Arg.Any<OrderCreated>(), Arg.Any<CancellationToken>());
}
```

**Mantén el dispatcher tonto.** Resiste la tentación de añadir caché, reintentos o enrutado "inteligente" dentro del dispatcher. Eso son decoradores, registrados como tales. El trabajo del dispatcher es encontrar un handler e invocarlo.

## Cuándo MediatR sigue teniendo sentido

El cambio de licencia es real, pero si tu equipo ya paga la licencia comercial y tiene años de código construido alrededor de ella, arrancarla rara vez es la decisión correcta. El patrón no cambia — solo el paquete.

También hay alternativas legítimas si quieres una librería mantenida: [Wolverine](https://wolverine.netlify.app/), [Brighter](https://www.goparamore.io/) y [MassTransit](https://masstransit.io/) hacen CQRS con extras (mensajería durable, sagas, transportes). Merece la pena mirarlas si cruzas límites de proceso.

Pero para la inmensa mayoría de monolitos y monolitos modulares, el código de este artículo es el kit de herramientas completo. Cinco interfaces, dos dispatchers, pipeline basado en decoradores. Sin dependencia de terceros, sin breaking changes que rastrear, sin sorpresas sobre cómo los mensajes llegan a sus handlers.

## Conclusión

CQRS siempre fue un patrón sobre separar escrituras de lecturas, no una librería sobre enrutar mensajes. El giro comercial de MediatR fue un forcing function útil — hizo que los equipos se preguntaran si realmente necesitaban esa indirección, y muchos se dieron cuenta de que no.

La versión hecha a mano no es un downgrade. Es el mismo patrón con la implementación visible. Puedes leer cada línea de cómo un command llega a su handler. Puedes seguirlo paso a paso en el depurador. Puedes cambiarlo cuando tus necesidades cambien. El contenedor de DI hace el trabajo pesado; el resto son interfaces y un decorador o dos.

Si tu base de código ya tiene MediatR y funciona bien, déjala como está. Si empiezas de cero, o si la licencia es un problema, esto es una alternativa limpia — y probablemente descubrirás que unos handlers explícitos son más fáciles de razonar que un mediador genérico de todas formas.

El patrón nunca fue el paquete. El paquete era solo la comodidad.

---

*Código fuente completo: [github.com/AdrianBailador/cqrs-without-mediatr-dotnet](https://github.com/AdrianBailador/cqrs-without-mediatr-dotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/cqrs-without-mediatr-dotnet/issues).*
