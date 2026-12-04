---
title: "Aplicando el Patrón Mediator en ASP.NET Core con MediatR"
summary: "Desacopla tus aplicaciones ASP.NET Core usando el patrón Mediator y MediatR. Esta guía muestra cómo estructurar tu código para lograr mantenibilidad, testabilidad y arquitectura limpia, con ejemplos reales y pipeline behaviours."
date: "2025-07-27"
tags: [".NET", "ASP.NET Core", "mediatr", "Design Patterns", "Clean Architecture", "Dependency Injection", "C#"]
---

![Aplicando el Patrón Mediator en ASP.NET Core con MediatR – por Adrián Bailador Panero](MediatorPattern.png)

En una aplicación ASP.NET Core típica, es fácil caer en la tentación de meter demasiada lógica en los controladores o servicios. A medida que la aplicación crece, esto puede derivar en:

* Controladores sobrecargados de lógica de negocio
* Servicios fuertemente acoplados y difíciles de testear
* Una maraña de dependencias que se convierte en una pesadilla de mantener

¿Te suena familiar?

Aquí entra el **patrón Mediator**, y más concretamente, [**MediatR**](https://github.com/jbogard/MediatR): una librería ligera que trae este patrón a tus aplicaciones .NET.

---

## ¿Qué Es el Patrón Mediator?

El patrón Mediator fomenta la comunicación entre objetos a través de un "mediador" central en lugar de referencias directas. Promueve:

- **Bajo acoplamiento** entre componentes
- **Responsabilidad única** en los handlers
- **Coordinación centralizada** del comportamiento

En ASP.NET Core, esto significa que en lugar de llamar directamente a los servicios desde los controladores, enviamos una **request** a MediatR, que la enruta a un **handler**.

---

## ¿Por Qué Usar MediatR?

Algunas ventajas clave:

✅ Tus controladores se mantienen limpios y enfocados
✅ La lógica de negocio queda encapsulada en unidades pequeñas y testeables
✅ Gran sinergia con el [patrón CQRS](https://martinfowler.com/bliki/CQRS.html)
✅ Soporte integrado para behaviours (logging, validación, caché)

---

## Primeros Pasos con MediatR

Instala los paquetes NuGet:

```bash
dotnet add package MediatR
dotnet add package MediatR.Extensions.Microsoft.DependencyInjection
````

Registra MediatR en tu aplicación (ejemplo usando Minimal APIs de .NET 8):

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMediatR(cfg =>
    cfg.RegisterServicesFromAssembly(typeof(Program).Assembly));

var app = builder.Build();
```

---

## Define una Request

Crea una request que represente tu acción. Por ejemplo, obtener un listado de productos:

```csharp
public record GetAllProductsQuery() : IRequest<IEnumerable<Product>>;
```

Esta es una **query** (operación de lectura) que usa la interfaz `IRequest<TResponse>` de MediatR.

---

## Crea el Handler

Ahora define un handler que contenga la lógica real:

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

Este handler puede testearse fácilmente de forma aislada.

---

## Úsalo en tu Endpoint

Ahora tu endpoint queda limpio y enfocado:

```csharp
app.MapGet("/products", async (ISender sender) =>
{
    var products = await sender.Send(new GetAllProductsQuery());
    return Results.Ok(products);
});
```

Fíjate en que no inyectamos el contexto de base de datos ni el repositorio directamente — solo el `ISender` de MediatR.

---

## Estructura: Commands vs Queries

Al aplicar **CQRS** con MediatR, normalmente separamos:

* `IRequest<T>`: **Queries** (solo lectura, devuelven datos)
* `IRequest<Unit>` o `IRequest<bool>`: **Commands** (operaciones de escritura, no devuelven nada o devuelven éxito/fallo)

Esto favorece una separación clara de responsabilidades.

---

## Añade Pipeline Behaviours (Validación, Logging, etc.)

Una de las características más potentes de MediatR es el **pipeline**.

Puedes inyectar preocupaciones transversales como validación, logging, caché, etc., sin tocar tus handlers.

Ejemplo: un behaviour simple de logging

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

Regístralo en tu `Program.cs`:

```csharp
builder.Services.AddTransient(typeof(IPipelineBehavior<,>), typeof(LoggingBehaviour<,>));
```

Puedes hacer lo mismo con FluentValidation, políticas de reintento o trazado de rendimiento.

---

## ¿Puedo Seguir Usando Dependency Injection?

¡Por supuesto! Todos tus handlers y behaviours pueden usar inyección por constructor como de costumbre. MediatR convive perfectamente con el sistema de DI estándar de ASP.NET Core.

---

## ¿Cómo Lo Testeo?

Testear es sencillo. Basta con instanciar el handler y pasarle la request directamente:

```csharp
[Fact]
public async Task GetAllProducts_ReturnsData()
{
    // Arrange
    var context = FakeDbContextFactory.Create(); // usa EF Core InMemory para testing
    var handler = new GetAllProductsHandler(context);

    // Act
    var result = await handler.Handle(new GetAllProductsQuery(), default);

    // Assert
    Assert.NotNull(result);
    Assert.NotEmpty(result);
}
```

No se necesita servidor web ni tests de integración.

---

## ¿Cuándo No Usar MediatR?

Aunque MediatR es fantástico en muchos escenarios, no siempre es la mejor opción:

* Si tu aplicación es muy pequeña, puede añadir complejidad innecesaria
* Si los handlers se fragmentan demasiado, pueden ser más difíciles de gestionar
* Para cadenas de comandos síncronas, considera usar una clase de servicio en su lugar

Úsalo donde aporte **claridad y estructura**, no por defecto.

---

## Conclusión

El patrón Mediator — implementado con MediatR — es una gran forma de mejorar la estructura, la testabilidad y la mantenibilidad de tus aplicaciones ASP.NET Core.

Al centralizar el manejo de mensajes y habilitar behaviours transversales a través de pipelines, MediatR te ayuda a escribir código más limpio y robusto — especialmente en aplicaciones que adoptan **Clean Architecture** o **CQRS**.

Pruébalo en tu próxima feature. Puede que ya no quieras volver atrás.

---




