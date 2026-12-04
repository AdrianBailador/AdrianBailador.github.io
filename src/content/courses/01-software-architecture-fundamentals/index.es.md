---
title: "Fundamentos de arquitectura de software: patrones, estilos y prácticas"
summary: "Un recorrido gratuito y con opinión propia por los estilos, patrones y prácticas de arquitectura que de verdad aparecen en código .NET en producción — desde monolitos hasta sistemas orientados a eventos."
date: "2026-11-23"
tags: ["architecture", "clean-architecture", "ddd", "software-design"]
heroImage: "hero.png"
lessons:
  - title: "Clean Architecture: explicada y puesta a prueba"
    repoUrl: "https://github.com/AdrianBailador/clean-architecture-dotnet10"
  - title: "Arquitectura Hexagonal: lo esencial"
    repoUrl: "https://github.com/AdrianBailador/hexagonal-architecture-dotnet10"
  - title: "Arquitectura centrada en el dominio (Onion)"
  - title: "MVC: qué es y cómo funciona"
  - title: "El patrón MVVM en 10 minutos"
  - title: "Vertical Slice Architecture: una mirada honesta"
  - title: "CQRS: separar lecturas de escrituras"
  - title: "Arquitectura orientada a eventos, explicada"
  - title: "Domain-Driven Design sin la jerga"
  - title: "Test-Driven Development, aplicado con honestidad"
---

La arquitectura es el paraguas que da forma a cualquier otra decisión de diseño en un sistema. Debajo de ese paraguas hay varias capas distintas de las que se habla como si fueran intercambiables, y no lo son:

- **Arquitecturas y estilos arquitectónicos** — monolito, microservicios, hexagonal, clean, onion, orientada a eventos, etc. Describen cómo se divide un sistema y dónde están sus límites.
- **Patrones** — CQRS, Event Sourcing, MVVM. Describen una forma concreta y recurrente que aplicas dentro de esos límites o entre ellos.
- **Prácticas** — Domain-Driven Design, Test-Driven Development. No son arquitecturas en absoluto, pero cambian cómo se construye de verdad una arquitectura y cómo se mantiene honesta con el tiempo.

Estas categorías no son una taxonomía cerrada — es razonable que haya desacuerdo sobre dónde termina Onion y empieza Clean, o si lo orientado a eventos cuenta como arquitectura o como estilo. Toma la agrupación anterior como la forma en que este curso organiza el material, no como una clasificación definitiva.

Este curso recorre las tres capas, lección a lección. El objetivo no es coronar una arquitectura "mejor" — es que puedas mirar un proyecto real y saber cuál de estas encaja de verdad, cuáles se están copiando sin entenderlas, y cómo combinarlas sin montar una fábrica de indirecciones que nadie sepa navegar dentro de seis meses.

Cada lección es corta, tiene opinión propia, y viene acompañada de un repositorio que puedes clonar y ejecutar — código, no solo diagramas. Los repositorios se publican lección a lección; la lección que todavía no tenga uno lo indica más abajo.

## 01. Clean Architecture: explicada y puesta a prueba

La aportación real de Clean Architecture no es el diagrama de círculos concéntricos — es la Regla de Dependencia: las dependencias del código fuente solo apuntan hacia dentro, hacia el dominio, nunca hacia fuera, hacia frameworks o infraestructura. Todo lo demás, los nombres concretos de las capas, si lo llamas "Application" o "UseCases", es nomenclatura, no sustancia.

Se gana su complejidad en sistemas con lógica de dominio real que merece la pena proteger de los vaivenes del framework: bases de código longevas, equipos lo bastante grandes como para que "dónde va este código" necesite una respuesta en la que todos estén de acuerdo. Es excesiva para servicios tipo CRUD sin reglas de negocio reales, donde acabarás dedicando más tiempo a mapear entre capas del que ese mapeo te ahorra nunca.

**Repositorio:** [clean-architecture-dotnet10](https://github.com/AdrianBailador/clean-architecture-dotnet10) — una API de creación de pedidos en .NET 10: `Domain` → `Application` → `Infrastructure` (EF Core) → `Api` (minimal APIs), 26 tests, CI en cada push.

### La regla, aplicada por un test, no por un diagrama

La mayoría de repos de "Clean Architecture" imponen la Regla de Dependencia por convención y confían en que nadie la rompa en una PR con prisas. Este la impone con un test de reflexión que falla el build en el momento en que se viola:

```csharp
[Fact]
public void Domain_does_not_reference_any_Entity_Framework_package()
{
    Assert.DoesNotContain(
        ReferencedAssemblyNames(DomainAssembly),
        name => name.StartsWith("Microsoft.EntityFrameworkCore"));
}
```

Si dentro de seis meses alguien añade `using Microsoft.EntityFrameworkCore;` a una clase de `CleanArchitecture.Domain` porque era el camino de menor resistencia, este test falla en CI — no en una revisión de código que nadie tuvo tiempo de hacer bien.

### Dónde vive la única regla de negocio

Esta muestra está construida alrededor de una sola cosa: un descuento de fidelidad del 10% en pedidos de 100 $ o más, y de dónde vive — exactamente en un sitio.

```csharp
public Money Total()
{
    var subtotal = Subtotal();
    return subtotal.Amount >= LoyaltyDiscountThreshold
        ? subtotal.ApplyDiscount(LoyaltyDiscountPercentage)
        : subtotal;
}
```

`PlaceOrderInteractor`, en la capa de Application, llama a `order.Total()`. No tiene ni idea de que existe un descuento. Tampoco el repositorio de EF Core, ni el endpoint de la minimal API. Eso es la Regla de Dependencia dando sus frutos de una forma que un diagrama nunca te muestra: para esta regla en concreto, el único archivo que hay que tocar es `Order.cs` — no todas las futuras reglas de negocio se quedan tan contenidas, pero las que de verdad pertenecen al dominio suelen hacerlo.

### Lo que el repo no esconde: el gotcha de EF Core

Un borrador inicial de esta muestra lanzaba `No suitable constructor was found for the type 'OrderLine'` la primera vez que se ejecutaba de verdad, no al compilar. El único constructor público de `OrderLine` recibe un parámetro `Money`, y `Money` está mapeado como referencia propia (owned), no como columna escalar — así que EF Core no puede vincularlo a través de un constructor como hace con un `string` o un `int`. La solución es un constructor privado y sin parámetros, solo para EF, de modo que EF recurra a asignar las propiedades a través de sus campos de respaldo:

```csharp
private OrderLine()
{
    ProductName = string.Empty;
    UnitPrice = Money.Zero;
}
```

Esa es exactamente el tipo de fricción que Clean Architecture debería contener en una sola capa, y aquí lo consigue: la solución vive entera en `OrderLine.cs` dentro de `CleanArchitecture.Domain` y en la configuración de mapeo de `CleanArchitecture.Infrastructure`. `PlaceOrderInteractor`, los tests que lo ejercitan y el endpoint de la API nunca tuvieron que cambiar.

## 02. Arquitectura Hexagonal: lo esencial

La Arquitectura Hexagonal (Puertos y Adaptadores) y Clean Architecture se solapan bastante — ambas imponen la misma regla de dependencia hacia dentro — pero no son nombres intercambiables para lo mismo; cada una tiene su propio vocabulario y énfasis. El vocabulario propio que aporta Hexagonal es útil por sí mismo: los **puertos** son interfaces que expresan lo que necesita el núcleo de la aplicación (un repositorio, un reloj, una pasarela de pago) — si los colocas en el dominio o en una capa de aplicación/casos de uso es una decisión de diseño, no una regla — y los **adaptadores** son las implementaciones concretas que se conectan a esos puertos desde fuera.

El beneficio práctico se nota en los tests: cambia un adaptador de base de datos por uno en memoria detrás del mismo puerto, y tus tests de dominio nunca tocan infraestructura. El fallo que hay que vigilar es definir puertos que dejan escapar conceptos de infraestructura (un `IRepository` con `IQueryable` en su firma no es un puerto, es EF Core disfrazado con gabardina).

**Repositorio:** [hexagonal-architecture-dotnet10](https://github.com/AdrianBailador/hexagonal-architecture-dotnet10) — una API de reservas de salas en .NET 10: `Core` (dominio + puertos + caso de uso) ocupa el centro, con `Adapters.Persistence` (EF Core), `Adapters.Infrastructure` (reloj + notificaciones) y `Api` (minimal APIs) conectados desde fuera. 18 tests, CI en cada push.

### Un puerto con fusible, no solo con nombre

La línea de arriba sobre `IQueryable` disfrazado con gabardina no es solo una advertencia — es un test en este repo. `IBookingRepository` es un puerto de salida:

```csharp
public interface IBookingRepository
{
    Task<IReadOnlyList<Booking>> GetByRoomIdAsync(Guid roomId, CancellationToken ct = default);
    Task<Booking?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task AddAsync(Booking booking, CancellationToken ct = default);
}
```

Cada método devuelve una forma concreta que el núcleo ya entiende, nunca un acceso consultable hacia la base de datos que haya detrás del adaptador. Un test de reflexión recorre los métodos de cada puerto de salida buscando `IQueryable` en cualquier parámetro o tipo de retorno, directamente o anidado en un genérico, y falla el build en cuanto aparece uno:

```csharp
[Fact]
public void Outbound_ports_do_not_expose_IQueryable()
{
    foreach (var port in OutboundPortInterfaces())
    {
        foreach (var method in port.GetMethods())
        {
            var typesInSignature = method.GetParameters()
                .Select(p => p.ParameterType)
                .Append(method.ReturnType);

            Assert.DoesNotContain(typesInSignature, LeaksIQueryable);
        }
    }
}
```

(Recortado por espacio — la versión completa en `PortLeakageTests.cs` incluye `OutboundPortInterfaces()`, que encuentra todas las interfaces de puertos de salida por namespace, y `LeaksIQueryable`, que recorre los argumentos genéricos para que ni siquiera un `Task<PagedResult<IQueryable<Booking>>>` escondido se cuele.)

Esa es la diferencia entre un principio que escribes en un README y uno que de verdad impones.

### Dónde vive la regla de negocio, y dónde no

La única regla que protege esta muestra: una sala no puede tener dos reservas que se solapen, y no puedes reservar una en el pasado. Ambas viven en `Booking.Create(...)`, en el dominio, no en la capa de API ni en el repositorio:

```csharp
public static Booking Create(
    Guid roomId, TimeRange range, string bookedBy,
    DateTimeOffset now, IEnumerable<Booking> existingBookingsForRoom)
{
    if (range.Start < now)
        throw new BookingInPastException(roomId, range);

    if (existingBookingsForRoom.Any(b => b.Range.OverlapsWith(range)))
        throw new DoubleBookingException(roomId, range);

    return new Booking(Guid.NewGuid(), roomId, range, bookedBy);
}
```

Fíjate en lo que *no* hay: ningún `IClock`. El dominio recibe un simple `DateTimeOffset now` como valor — es el interactor, la capa que de verdad depende de puertos, quien lee `clock.UtcNow` y lo pasa hacia abajo. El dominio se mantiene completamente libre de puertos; solo el caso de uso que lo orquesta sabe que el mundo exterior existe. Esa distinción es fácil de perder en cuanto una base de código tiene unas cuantas docenas de entidades y alguien decide que sería "más limpio" inyectar `IClock` en todas partes.

Una simplificación que merece la pena nombrar con honestidad: `existingBookingsForRoom` ya está acotado a una sala por `GetByRoomIdAsync` antes de llegar al dominio, no es todas las reservas del sistema — pero sigue siendo *toda* la lista de esa sala, entregada a una factoría estática. Eso está bien mientras la lista de reservas de una sala se mantenga pequeña. Una sala con años de historial querría que el interactor acotara primero la consulta por rango de fechas, o un `HasConflict(range)` dedicado en el repositorio, en lugar de materializar toda la colección solo para recorrerla buscando solapes.

### El bug de frontera que los tests existen para atrapar

Un borrador inicial de `TimeRange.OverlapsWith` comparaba los rangos con `<=` en lugar de `<`, y rechazaba cualquier reserva consecutiva: una reunión de 9:00 a 10:00 y otra que empezaba a las 10:00 se marcaban como conflicto, porque la comparación trataba el instante compartido como solape.

```csharp
public bool OverlapsWith(TimeRange other) =>
    Start < other.End && other.Start < End;
```

La desigualdad estricta lo arregla, pero lo interesante no es el arreglo — es el test. `TimeRangeTests.Back_to_back_ranges_do_not_overlap` comprueba exactamente el caso que se rompió, así que si alguien "simplifica" esta comparación de vuelta a `<=`, el build falla en lugar de salir a producción sin que nadie se entere.

## 03. Arquitectura centrada en el dominio (Onion)

Onion Architecture fue una de las primeras formulaciones de "las dependencias apuntan hacia dentro", anterior a Clean Architecture por unos cuantos años. Imagina capas concéntricas — el Modelo de Dominio en el centro, los Servicios de Dominio alrededor, los Servicios de Aplicación después, e Infraestructura y UI en el exterior — donde cada anillo solo puede referenciar a los anillos que tiene dentro.

Lo que aporta a la conversación y merece la pena conservar: el modelo de dominio no debería depender de preocupaciones de infraestructura o de framework que condicionen cómo está escrito. Nada de una interfaz `IRepository` colocada en la capa de dominio que en secreto está moldeada por un ORM concreto. Una dependencia genuinamente neutral no rompe la regla por sí sola — el objetivo no es "cero paquetes NuGet", es que nada fuera del dominio pueda dictar su diseño.

Eso cierra el trío: Clean, Hexagonal y Onion son la misma Regla de Dependencia descrita tres veces, cada una con su propio vocabulario. Desde aquí el curso pasa a los patrones que viven dentro de esas capas, empezando por el que todo el mundo cree ya conocer.

*Repositorio: próximamente.*

## 04. MVC: qué es y cómo funciona

Model-View-Controller es anterior a casi todos los patrones de este curso, y la mayoría de quienes dicen usarlo en una API web en realidad usan una división Controller-Service-Repository sin ninguna "View" real a la vista — lo cual está bien, pero no es MVC. La afirmación real del patrón es más estrecha: el Controller media la entrada, el Model posee el estado y el comportamiento, la View lo renderiza, y ninguno de los tres debería conocer los detalles internos de los otros dos.

Sigue siendo la opción correcta por defecto para cualquier cosa con páginas renderizadas en servidor o una capa de UI fuertemente acoplada. Deja de ser la abstracción correcta en el momento en que tu "lógica de negocio" empieza a filtrarse a los controladores porque nunca hubo una capa explícita donde vivir en su lugar.

*Repositorio: próximamente.*

## 05. El patrón MVVM en 10 minutos

La idea central de Model-View-ViewModel es separar la View de la lógica de presentación a través de un ViewModel que expone estado y comandos a los que la View se enlaza (binding). El binding en sí puede ser de una sola dirección o bidireccional según la plataforma — pero el binding bidireccional es lo que convirtió a MVVM en la opción obvia por defecto en WPF y MAUI, y también es la razón por la que el patrón encaja mal en una API HTTP sin estado que, de entrada, no tiene ningún motor de binding que aprovechar.

La trampa que merece la pena nombrar: un "ViewModel" que acumula lógica de negocio en silencio porque es la única clase fácil de probar con tests unitarios. Si tu ViewModel hace llamadas HTTP o aplica reglas de negocio en lugar de exponer estado para la View, ha dejado de ser un ViewModel y se ha convertido en una capa de servicio no declarada.

*Repositorio: próximamente.*

## 06. Vertical Slice Architecture: una mirada honesta

En lugar de dividir una base de código horizontalmente por capa técnica (controladores, servicios, repositorios), Vertical Slice Architecture la divide por funcionalidad: todo lo que necesita un caso de uso concreto — petición, handler, llamada de persistencia, respuesta — vive junto, a menudo en un solo archivo. Los handlers al estilo MediatR son la forma más habitual de ver esto en .NET.

La contrapartida honesta: consigues poco acoplamiento entre funcionalidades y muy poca ceremonia por caso de uso, a cambio de duplicación entre slices que comparten lógica parecida. Esa duplicación suele ser la decisión correcta — compartir código prematuramente entre funcionalidades que acabarán divergiendo es la receta para terminar con una abstracción compartida que nadie puede cambiar con seguridad. Es la decisión equivocada cuando la duplicación es realmente lógica idéntica que deberá cambiar al unísono.

*Repositorio: próximamente.*

## 07. CQRS: separar lecturas de escrituras

CQRS — Command Query Responsibility Segregation — separa el modelo que gestiona las escrituras (comandos que cambian el estado) del modelo que gestiona las lecturas (consultas que devuelven datos), en lugar de hacer que una sola entidad cumpla ambos papeles. La idea detrás: un modelo de escritura que se precie impone invariantes y reglas de negocio, mientras que un buen modelo de lectura está desnormalizado y moldeado exactamente para lo que necesita la UI. Forzar ambas cosas a través del mismo modelo es un compromiso que no sirve bien a ninguna de las dos.

Separar los modelos no implica por sí solo bases de datos separadas — eso es una decisión adicional, no un requisito de CQRS. Vale la pena recordar la advertencia de Martin Fowler al respecto: CQRS es un patrón al que recurrir cuando la complejidad que añade de verdad se justifica, no algo que aplicar por defecto en todas partes por costumbre.

En .NET esto aparece como dos cosas distintas con un solo nombre. El **CQRS ligero** — una sola base de datos, handlers de comandos y consultas separados (al estilo MediatR) — es en realidad la organización por handler-por-caso-de-uso que Vertical Slice Architecture ya te da, con un vocabulario propio. El **CQRS completo** — almacenes de lectura y escritura genuinamente separados, sincronizados mediante eventos y a menudo combinados con Event Sourcing — es infraestructura que la mayoría de aplicaciones de negocio no necesita. Usa por defecto la versión ligera. Recurre a almacenes separados solo cuando tus cargas de lectura y escritura difieran lo bastante en escala o forma como para que una sola base de datos no pueda servir bien a ambas.

*Repositorio: próximamente.*

## 08. Arquitectura orientada a eventos, explicada

La Arquitectura Orientada a Eventos invierte el flujo habitual de petición-respuesta: en lugar de que quien llama le pida a un servicio que haga algo y espere un resultado, un servicio publica un hecho ("OrderPlaced") y cualquiera que esté interesado reacciona a él, de forma asíncrona, sin que quien publica sepa ni le importe quién está escuchando. Esto es lo que de verdad desacopla los servicios a gran escala — no el límite de red, sino el hecho de que productores y consumidores no comparten ningún contrato más allá de la forma del evento.

La parte que no sobrevive al contacto con producción sin un diseño deliberado: la consistencia eventual, el orden de los mensajes y los consumidores idempotentes (porque la entrega "al menos una vez" es la garantía realista, no "exactamente una vez"). Adopta esto cuando necesites capacidad de despliegue independiente y un desacoplamiento genuino entre bounded contexts — no porque las llamadas HTTP síncronas te parezcan anticuadas.

*Repositorio: próximamente.*

## 09. Domain-Driven Design sin la jerga

Quita el vocabulario (Aggregates, Bounded Contexts, Ubiquitous Language) y DDD es una práctica con una sola exigencia central: el código debería usar las mismas palabras, e imponer las mismas reglas, que usan los expertos de dominio reales cuando hablan del problema. Un `Shipment` que puede pasar de `Delivered` de vuelta a `Pending` es un fallo de DDD antes que un bug — el modelo de dominio permitió una transición de estado que el mundo real no permite.

Los patrones tácticos de DDD (Aggregates como límites de consistencia, Value Objects para todo lo que se define por completo por sus atributos, Repositories por cada raíz de Aggregate) son la parte que adopta la mayoría de equipos. El lado estratégico — Bounded Contexts, y el reconocimiento explícito de que "Customer" significa algo distinto para Billing que para Support — es la parte que la mayoría de equipos se salta, y suele ser justo la mitad que habría evitado el lío de integración que están depurando ahora mismo.

*Repositorio: próximamente.*

## 10. Test-Driven Development, aplicado con honestidad

Test-Driven Development es una disciplina de diseño antes que una estrategia de pruebas: escribe un test que falle para el comportamiento que quieres, escribe el código mínimo para que pase, luego refactoriza — rojo, verde, refactor, repetido en ciclos de minutos, no de horas. Los tests que salen de ese bucle son un efecto secundario; el producto real es un diseño al que nunca se le permitió acumular código sin probar desde el principio.

Dónde se gana TDD su sitio: lógica con ramificaciones y casos límite reales — reglas de dominio, cálculos, máquinas de estados — donde escribir el test primero te obliga a nombrar el comportamiento antes de implementarlo. Dónde es puro cargo cult: código de cableado, DTOs, cualquier cosa que sea un simple paso directo hacia un framework, donde escribir el test primero añade ceremonia sin añadir presión de diseño. El fallo que merece la pena nombrar: equipos que miden el éxito de TDD por el porcentaje de cobertura en lugar de si los tests alguna vez atraparon una regresión — un 100% de cobertura en getters triviales demuestra disciplina, no seguridad.

*Repositorio: próximamente.*

---

Se añaden nuevas lecciones y repositorios de forma incremental. Suscríbete abajo para que te avisemos cuando salga la siguiente.
