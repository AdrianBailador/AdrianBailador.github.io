---
title: "Core-Driven Architecture: estructurando la lógica de negocio para aplicaciones .NET mantenibles y escalables"
summary: "Explora Core-Driven Architecture para mantener tu dominio de negocio aislado y limpio. Aprende a construir aplicaciones .NET mantenibles, escalables y testeables centrándote en la lógica de negocio del núcleo y una separación clara de responsabilidades."
date: "2025-06-08"
tags: [".NET", "architecture", "Clean Code", "Design Patterns", "Domain-Driven Design", "C#"]
---

---



![Core-Driven in .NET – by Adrián Bailador Panero](CoreDriven.png)

---


# Core-Driven Architecture: domina tu dominio

> Una guía práctica y en profundidad para estructurar aplicaciones centradas en la lógica de negocio.

---

## 🧠 ¿Qué es Core-Driven Architecture?

**Core-Driven Architecture** se basa en una idea fundamental: **el corazón del sistema debe ser el dominio de negocio**, completamente aislado de tecnologías, frameworks o infraestructura. Esta estructura favorece un software más **mantenible, escalable y testeable**.

Inspirada en enfoques como **Clean Architecture**, **Onion** y **Hexagonal**, esta arquitectura busca un equilibrio entre principios sólidos y aplicabilidad real. Su propósito es mantener la lógica del núcleo limpia y protegida frente a cambios externos.

---

## 🧩 Separación de responsabilidades

La arquitectura se divide en capas bien definidas. A continuación se explica cada capa con ejemplos y notas sobre su rol.

---

### 1️⃣ Punto de entrada de la aplicación

> Orquesta y compone, no contiene lógica de negocio.

```csharp
// Program.cs - Entry point
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddScoped<ICreateOrderUseCase, CreateOrderUseCase>();
builder.Services.AddScoped<IOrderRepository, SqlOrderRepository>();

var app = builder.Build();

app.MapPost("/orders", async (CreateOrderDto dto, ICreateOrderUseCase useCase) =>
{
    await useCase.Execute(dto);
    return Results.Ok();
});

app.Run();
```

---

### 2️⃣ Capa de casos de uso

> Contiene la lógica de aplicación que orquesta las entidades de dominio.

```csharp
// Application Layer - Core

public interface ICreateOrderUseCase
{
    Task Execute(CreateOrderDto dto);
}

public class CreateOrderUseCase : ICreateOrderUseCase
{
    private readonly IOrderRepository _repo;

    public CreateOrderUseCase(IOrderRepository repo) => _repo = repo;

    public async Task Execute(CreateOrderDto dto)
    {
        var order = Order.Create(dto.ClientId, dto.Products);
        await _repo.Save(order);
    }
}
```

---

### 3️⃣ Elementos externos (infraestructura)

> Adaptadores como bases de datos, APIs externas, frameworks.

```csharp
// Infrastructure Layer - Persistence adapter

public class SqlOrderRepository : IOrderRepository
{
    private readonly AppDbContext _context;

    public SqlOrderRepository(AppDbContext context) => _context = context;

    public async Task Save(Order order)
    {
        _context.Orders.Add(order);
        await _context.SaveChangesAsync();
    }
}
```

---

## 🧷 Inversión de dependencias

El **dominio no debe depender de implementaciones técnicas**, solo de interfaces. Esto se resuelve inyectando las dependencias durante el arranque de la aplicación, como se mostró antes (`Program.cs`).

---

## 🆚 Comparación con otras arquitecturas

| Arquitectura             | Independencia del dominio | Orientada a casos de uso | Complejidad | Ideal para…                |
| ------------------------ | -------------------------- | -------------------------- | ------------ | --------------------------- |
| **Core-Driven**          | ✅ Alta                     | ✅ Explícita                | ⚠️ Media     | Sistemas en evolución       |
| **Clean Architecture**   | ✅ Muy alta                 | ✅ Muy estructurada         | ⚠️ Alta      | Equipos con experiencia     |
| **Hexagonal**            | ✅ Alta                     | ⚠️ Variable                | ⚠️ Media     | Integraciones complejas     |
| **Por capas tradicional** | ❌ Baja                    | ❌ Implícita                | ✅ Baja       | MVPs rápidos o apps legacy  |

---

## 🛠️ ¿Cómo migrar hacia Core-Driven?

> La migración no tiene que ser total ni inmediata. Puede hacerse módulo a módulo.

1. **Identifica** la lógica de negocio dispersa (en controladores, servicios).
2. **Extrae entidades y reglas** a un proyecto `Core`.
3. **Crea interfaces** en el Core para los servicios externos.
4. **Orquesta los casos de uso** desde una nueva capa de aplicación.
5. **Traslada la infraestructura** a proyectos externos.
6. **Ajusta el punto de entrada** para inyectar las dependencias correctamente.

---

## 🧱 Diagrama conceptual

![Diagram](Diagram.png)

---

## 🧪 Testing efectivo en Core-Driven

Una de las grandes ventajas: **puedes testear sin dependencias externas**.

### ✅ Test de dominio

```csharp
[Fact]
public void CreateOrder_Succeeds()
{
    var order = Order.Create("client123", new[] { "product1", "product2" });

    Assert.NotNull(order);
    Assert.Equal(2, order.Products.Count);
}
```

### ✅ Test del caso de uso con mock

```csharp
[Fact]
public async Task Execute_CallsRepository()
{
    var repo = new Mock<IOrderRepository>();
    var useCase = new CreateOrderUseCase(repo.Object);

    await useCase.Execute(new CreateOrderDto { ClientId = "123", Products = new[] { "p1" } });

    repo.Verify(r => r.Save(It.IsAny<Order>()), Times.Once);
}
```

---

## ⚠️ Consideraciones importantes

Aunque es potente, esta arquitectura no es adecuada para todos los contextos:

* **Curva de aprendizaje**: puede ser exigente para equipos junior.
* **Sobrecarga estructural**: más ficheros y capas que mantener.
* **Tiempo de desarrollo inicial**: no es ideal para MVPs o prototipos rápidos.
* **Disciplina arquitectónica**: si se rompe la separación de capas, se pierde el valor.

---

## ❓ FAQs y errores comunes

### ❓ ¿Puedo usar Entity Framework dentro del Core?

No. Debes usar interfaces como `IOrderRepository`, dejando EF para el adaptador de infraestructura.

---

### ❓ ¿Cuándo merece la pena usar Core-Driven?

Cuando tu sistema tiene lógica compleja, crece rápido o requiere alta mantenibilidad. Para aplicaciones CRUD simples y de corta vida, puede ser excesivo.

---

### ⚠️ Error común: acoplar el Core a la infraestructura

No uses `DbContext`, `HttpClient` ni clases de EF dentro del Core. Eso rompe la independencia.

---

### ⚠️ Error común: poner lógica de negocio en los controladores

Los controladores deben orquestar, no decidir. Delega la lógica a los casos de uso.

---

## 🏁 Conclusión

Core-Driven Architecture te obliga a pensar **primero en el negocio, luego en la tecnología**. Esto permite construir aplicaciones que:

* Escalan mejor
* Se adaptan con más facilidad al cambio
* Son más fáciles de testear
* Se mantienen limpias con el tiempo

No es la arquitectura más rápida de implementar, pero sí una de las más **resilientes al cambio**. Si tu sistema necesita vivir muchos años, es una gran inversión técnica.

---
