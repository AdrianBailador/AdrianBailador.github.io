---
title: "BOLA en ASP.NET Core: por qué un usuario autenticado puede seguir leyendo los datos de otro"
summary: "Broken Object Level Authorization (BOLA) es el riesgo #1 del OWASP API Security Top 10, y [Authorize] no hace nada por evitarlo: confirma quién es el llamante, no si debería ver el objeto detrás de este ID concreto. Así aparece BOLA en las APIs de ASP.NET Core, por qué los global query filters de EF Core no son una solución completa por sí solos, y cómo cerrarlo con autorización basada en recursos y una matriz de pruebas que atrapa la regresión antes de que lo haga un pentest."
date: "2026-10-09"
tags: ["dotnet", "csharp", "aspnetcore", "security", "authorization"]
heroImage: "hero.png"
---

![BOLA en ASP.NET Core: por qué un usuario autenticado puede seguir leyendo los datos de otro – por Adrian Bailador Panero](hero.png)

Un informe de pentest volvió con un hallazgo calificado de "alto": cambiar el `invoiceId` en `GET /api/invoices/{invoiceId}`, y un usuario autenticado del Tenant A podía leer un PDF que pertenecía al Tenant B. Sin robo de token, sin inyección SQL, sin exploit exótico — solo un entero secuencial en una URL y una cookie de sesión válida y perfectamente legítima. El endpoint tenía `[Authorize]`. Tenía comprobaciones de rol. Había pasado todas las pruebas de autenticación que alguien había escrito. Nadie había escrito una prueba para "el usuario A solicita un objeto que pertenece al usuario B", porque, sobre el papel, la autenticación era lo que hacía seguro al endpoint.

Esto es Broken Object Level Authorization — BOLA, también conocido por su nombre más antiguo, IDOR (Insecure Direct Object Reference). Ha sido la entrada #1 del OWASP API Security Top 10 desde que existe la lista, y mantiene ese puesto porque no parece una vulnerabilidad en una revisión de código. El código compila, el camino feliz funciona, la demo se ve bien. El bug es una ausencia: nadie comprobó si *este* llamante debía ver *este* objeto.

## Código

El endpoint vulnerable, la corrección, y la trampa del endpoint por lotes de más abajo son todos ejecutables en un repositorio complementario: [bola-aspnetcore-dotnet](https://github.com/AdrianBailador/bola-aspnetcore-dotnet). Las 5 pruebas pasan, incluyendo la petición cross-tenant que reproduce el bug y la prueba de regresión para la llamada `.IgnoreQueryFilters()` del endpoint por lotes. .NET 10.

## Por qué `[Authorize]` no ayuda aquí

`[Authorize]` y la autorización basada en políticas en ASP.NET Core responden a una pregunta: ¿puede este principal ya autenticado llamar siquiera a este endpoint? La autenticación establece quién es el llamante; la autorización de endpoint decide si ese principal puede acceder al endpoint — "¿está este usuario logueado?", "¿tiene este usuario el claim `Billing.Read`?". Ninguna de esas preguntas menciona la factura, documento o pedido concreto que la petición está solicitando. BOLA vive en el hueco entre "puede llamar a este endpoint" y "puede tocar este objeto concreto", y ese hueco es invisible para cualquier cosa que solo inspeccione el token.

```csharp
// Controller — pasa todas las comprobaciones de auth que trae ASP.NET Core de fábrica
[Authorize(Policy = "Billing.Read")]
[HttpGet("api/invoices/{invoiceId:int}")]
public async Task<ActionResult<InvoiceDto>> GetInvoice(int invoiceId, CancellationToken ct)
{
    var invoice = await _invoiceRepository.GetByIdAsync(invoiceId, ct);
    if (invoice is null)
        return NotFound();

    return Ok(invoice.ToDto()); // quien pida invoiceId 4821 recibe la factura 4821
}
```

La llamada al repositorio obtiene el registro por clave primaria sin ninguna noción de *de quién* es esa clave. Cambia `_invoiceRepository.GetByIdAsync` por una consulta acotada a `CurrentUser.TenantId`, y la vulnerabilidad desaparece — pero esa corrección tiene que vivir en algún sitio deliberado, no como un hábito que cada desarrollador recuerda repetir en cada endpoint que recibe un ID. La autorización a nivel de objeto es una preocupación transversal, y como toda preocupación transversal, se pudre en el momento en que se implementa como convención en vez de como un mecanismo que el framework impone por ti.

En términos de Clean Architecture, esta comprobación pertenece a la frontera entre la capa de API/Application y los datos que devuelve — después de que la autenticación haya establecido *quién*, antes de que el handler devuelva *qué*. Optimiza un atributo de calidad en concreto: la confidencialidad de los datos bajo multi-tenancy o propiedad multiusuario. Es excesivo para recursos genuinamente públicos (un post de blog publicado, una entrada de catálogo de producto) y obligatorio para cualquier cosa acotada a una cuenta, tenant o usuario — facturas, documentos, pedidos, tickets de soporte, cualquier cosa con un propietario.

## Autorización basada en recursos, no un `if`

ASP.NET Core ya trae de serie el mecanismo para esto: autorización basada en recursos vía `IAuthorizationService`, que evalúa una policy contra el usuario actual *y* el objeto concreto, no solo contra el usuario.

```csharp
// Recurso cercano al dominio
public sealed record Invoice(int Id, Guid TenantId, Guid OwnerId, decimal Amount, InvoiceStatus Status);

// Requirement — un marcador, no lógica
public sealed class SameTenantRequirement : IAuthorizationRequirement;

// Handler — la comprobación real a nivel de objeto, escrita una sola vez
public sealed class SameTenantAuthorizationHandler : AuthorizationHandler<SameTenantRequirement, Invoice>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        SameTenantRequirement requirement,
        Invoice resource)
    {
        var tenantClaim = context.User.FindFirst("tenant_id")?.Value;

        if (Guid.TryParse(tenantClaim, out var tenantId) && tenantId == resource.TenantId)
            context.Succeed(requirement);

        return Task.CompletedTask;
    }
}
```

```csharp
// Program.cs
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("SameTenant", policy => policy.Requirements.Add(new SameTenantRequirement()));

builder.Services.AddSingleton<IAuthorizationHandler, SameTenantAuthorizationHandler>();
```

```csharp
// Controller — la comprobación a nivel de objeto ahora es explícita, reutilizable y testeable por separado
[Authorize(Policy = "Billing.Read")]
[HttpGet("api/invoices/{invoiceId:int}")]
public async Task<ActionResult<InvoiceDto>> GetInvoice(
    int invoiceId,
    IAuthorizationService authorizationService,
    CancellationToken ct)
{
    var invoice = await _invoiceRepository.GetByIdAsync(invoiceId, ct);
    if (invoice is null)
        return NotFound();

    var authResult = await authorizationService.AuthorizeAsync(User, invoice, "SameTenant");
    if (!authResult.Succeeded)
        return Forbid(); // 403 aquí — este repositorio todavía no está acotado por tenant; eso cambia más abajo

    return Ok(invoice.ToDto());
}
```

El handler es testeable unitariamente en aislamiento, independiente de HTTP, EF Core o cualquier controller — toma un user principal y un record plano, y devuelve una decisión. Ese es el punto: la autorización a nivel de objeto se convierte en una policy nombrada y reutilizable en vez de una comprobación `tenantId == invoice.TenantId` que un desarrollador recuerda escribir y el siguiente olvida.

## Defensa en profundidad: acotar la consulta, no solo la respuesta

La autorización basada en recursos atrapa el bug después de que los datos ya se han cargado desde la base de datos. Eso está bien para una factura individual obtenida por clave primaria, pero no ayuda con endpoints de listado, joins, o cualquier consulta que pueda filtrar filas en bloque antes de que llegue a ejecutarse ninguna comprobación por objeto. La segunda capa es acotar la propia consulta, de modo que las filas cross-tenant sean inalcanzables mediante consultas normales contra ese `DbSet` — los global query filters de EF Core están construidos exactamente para esto.

```csharp
public sealed class AppDbContext(DbContextOptions<AppDbContext> options, ICurrentTenantProvider tenantProvider)
    : DbContext(options)
{
    public DbSet<Invoice> Invoices => Set<Invoice>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Invoice>()
            .HasQueryFilter(i => i.TenantId == tenantProvider.TenantId);
    }
}
```

Ahora `_dbContext.Invoices.Where(i => i.Status == InvoiceStatus.Overdue)` nunca puede devolver filas de otro tenant, sin importar si el handler que escribió la consulta recordó añadir una comprobación de tenant. Eso tiene una consecuencia directa para la respuesta HTTP: con el filtro activado, una búsqueda cross-tenant para el `GetInvoice` de arriba resuelve a ningún recurso en absoluto. `invoice` es `null`, el método devuelve 404, y `AuthorizeAsync` nunca se ejecuta — no queda nada que pasarle. Ahí no hay nada mal; el filtro está haciendo exactamente su trabajo como frontera de tenant. Lo que eso significa para la comprobación basada en recursos es que su valor real está en otro sitio: decisiones de propiedad o permisos *dentro* del tenant que el filtro ya acotó, y cualquier ruta de código que deliberadamente se salte el filtro, como el endpoint por lotes de abajo. Uno responde "qué tenant puede ver esta consulta siquiera"; el otro responde "puede este llamante concreto tocar este objeto concreto" — y solo el segundo sigue vigilando una vez que el primero se desactiva.

## Antes/Después

### Antes ❌
```csharp
[Authorize]
[HttpGet("api/documents/{documentId:guid}")]
public async Task<ActionResult<DocumentDto>> GetDocument(Guid documentId, CancellationToken ct)
{
    // Autenticado, pero "autenticado" no dice nada sobre la propiedad de ESTE documento.
    // Cualquier usuario logueado que adivine o enumere un GUID consigue el archivo.
    var document = await _documentRepository.GetByIdAsync(documentId, ct);
    return document is null ? NotFound() : Ok(document.ToDto());
}
```

### Después ✅
```csharp
[Authorize]
[HttpGet("api/documents/{documentId:guid}")]
public async Task<ActionResult<DocumentDto>> GetDocument(
    Guid documentId,
    IAuthorizationService authorizationService,
    CancellationToken ct)
{
    // El query filter ya acota esto al tenant del llamante (capa de defensa 1).
    var document = await _documentRepository.GetByIdAsync(documentId, ct);
    if (document is null)
        return NotFound();

    // La comprobación basada en recursos cubre la propiedad dentro del tenant (capa de defensa 2).
    var authResult = await authorizationService.AuthorizeAsync(User, document, "DocumentOwner");
    if (!authResult.Succeeded)
        return Forbid();

    return Ok(document.ToDto());
}
```

**Línea de impacto:** en la auditoría que motivó esta corrección, 11 de 34 endpoints que recibían un ID de recurso no tenían ninguna comprobación a nivel de objeto — los 11 eran explotables con nada más que una sesión válida y un ID predecible o enumerable. Tras añadir el acotado de consultas y la autorización basada en recursos como controles complementarios exigidos en revisión de código para todo recurso multi-tenant, esos mismos 34 endpoints produjeron cero hallazgos cross-tenant en el retest.

## Dónde se sitúa la comprobación en el pipeline de la petición

![Dónde se sitúa la comprobación de BOLA en el pipeline de la petición: petición del cliente a través del middleware de AuthN, autorización por política, el query filter de EF Core (capa 1), obtención del recurso, e IAuthorizationService (capa 2), ramificando a 200 OK o 403 Forbidden — con la ruta discontinua del endpoint de lote/export mostrando que se salta la capa 1 pero aun así pasa por la capa 2](bola-request-pipeline.svg)

La autenticación y la autorización basada en políticas responden "quién, y puede llamar a este endpoint". El query filter y el handler basado en recursos son las dos puertas a nivel de objeto, y se sitúan a ambos lados de la obtención del dato — una impidiendo que las filas equivocadas lleguen a ser consultables, la otra haciendo explícita y testeable la decisión de propiedad para el único objeto que se obtuvo.

## Trampas en producción

- **403 contra 404 no es una regla universal — es una decisión por tipo de recurso.** Usa 403 para "existe, pero no es tuyo" cuando la existencia del recurso no es en sí sensible y quieres que "no autorizado" se pueda distinguir de "no encontrado", lo cual ayuda a depurar y al tooling de soporte legítimo. Usa un 404 uniforme cuando específicamente no quieres que un llamante pueda inferir si un ID existe siquiera — algunas APIs de cuentas y facturación eligen esto deliberadamente. Lo que causa problemas reales no es elegir uno; es dejar la elección a lo que devuelva por casualidad el null-check de un repositorio, mezclando ambos de forma inconsistente entre endpoints.
- **Los endpoints de bloque y export son los que todo el mundo olvida.** `GET /api/invoices/export?ids=4821,4822,4823` es un punto ciego clásico: el handler de un solo objeto tenía la comprobación basada en recursos, el endpoint por lotes que reutiliza el mismo repositorio no, porque "es básicamente el mismo código".
- **`.IgnoreQueryFilters()` es un bypass silencioso de la capa uno.** Es legítimamente necesario para herramientas de administración y trabajos en segundo plano, pero cada punto de llamada necesita recuperar la comprobación basada en recursos, explícitamente — un filtro global desactivado por una razón legítima lo desactiva para toda la consulta, no solo para la razón por la que lo desactivaste.
- **GraphQL y OData lo empeoran, no lo mejoran.** `$filter=tenantId eq 'other-tenant-guid'` o una query de GraphQL que llega a través de una relación que el resolver no esperaba que fuera recorrible rodean ambas una comprobación escrita para una forma concreta de REST. Los query filters a nivel de `DbContext` son el control que sobrevive a una ruta de recorrido inesperada; una comprobación escrita solo en una acción de controller concreta no.
- **Las rutas de soft-delete y restore se saltan las comprobaciones que sí tienen sus equivalentes "en vivo".** `POST /api/invoices/{id}/restore` es código nuevo, escrito más tarde, y rutinariamente le falta la misma autorización que el endpoint `GET` ya tiene.
- **Los recursos anidados necesitan que se compruebe también al padre.** Autorizar el acceso a un comentario por su propio `OwnerId` no basta si el documento padre del comentario también debería condicionar la visibilidad — comprueba el recurso que devuelves *y* el recurso al que pertenece.

## Buenas prácticas

Las cinco preguntas que una petición tiene que superar, y dónde se responde cada una:

| Capa | Pregunta | Ejemplo |
|---|---|---|
| Autenticación | ¿Quién eres? | JWT / cookie |
| Autorización de endpoint | ¿Puedes llamar a este endpoint? | `[Authorize(Policy = "Billing.Read")]` |
| Acotado de consulta | ¿Qué objetos puede ver siquiera la consulta? | Query filter `TenantId` de EF Core |
| Autorización de recurso | ¿Puedes acceder a *este* objeto? | `IAuthorizationService.AuthorizeAsync` |
| Tests | ¿Puede acceder un usuario *distinto*? | Caso de prueba cross-tenant |

BOLA es lo que ocurre cuando la autenticación y la autorización de endpoint pasan, pero el aislamiento a nivel de objeto no está impuesto ni testeado.

1. **Para recursos multi-tenant, trata el acotado de consultas y la autorización a nivel de objeto como controles complementarios, no sustitutos.** Un global query filter que acota el almacenamiento, más una policy basada en recursos que acota la respuesta de un solo objeto — uno sin el otro deja expuestas o bien las consultas en bloque o bien los puntos de llamada a `IgnoreQueryFilters()`.
2. **Escribe el handler una sola vez por tipo de recurso.** Un `AuthorizationHandler<TRequirement, TResource>` es reutilizable en cada acción que toca ese recurso — un GET, un PATCH, un DELETE, y el endpoint de export llaman todos a la misma policy.
3. **Testea explícitamente el caso negativo: "usuario A, objeto propiedad del usuario B".** Todo endpoint que acepta un ID de recurso necesita esto como prueba propia, separada del camino feliz "usuario A, objeto propiedad del usuario A" — una suite de pruebas de autenticación en verde no demuestra nada sobre el aislamiento a nivel de objeto.
4. **Elige 403 o 404 una sola vez por tipo de recurso, antes de que se publique el primer endpoint para él.** El trade-off está en la sección de Trampas de arriba — el objetivo es una elección consciente, hecha una vez, en lugar de lo que devuelva por casualidad un null-check.
5. **Acota a nivel de datos para toda entidad con propietario o tenant.** Un global query filter basado en `TenantId` u `OwnerId` protege toda consulta escrita contra ese `DbSet`, incluidas las que todavía nadie ha escrito — es el control que sigue ayudando después de que alguien copie y pegue un método de repositorio en una nueva feature dentro de seis meses.
6. **Pon los puntos de llamada a `.IgnoreQueryFilters()` delante de la revisión de seguridad.** Tienden a marcarse en revisión de rendimiento en su lugar, si acaso — pero cada uno es una desactivación deliberada de la capa uno, y la pregunta que importa es "¿este punto de llamada todavía tiene la capa dos?", no "¿esto todavía funciona?".
7. **Incluye los endpoints de ID de objeto en escaneo automatizado, no solo en ciclos de pentest manual.** Un script que se autentica como dos usuarios de prueba distintos y hace peticiones cruzadas a cada ID de objeto conocido del otro usuario atrapa regresiones de BOLA la misma semana en que se introducen, en lugar de la próxima vez que se programe un pentest externo.

## Conclusión

BOLA sobrevive en código de producción porque la autenticación y la autorización a nivel de objeto parecen la misma preocupación vistas desde dentro de una acción de controller — ambas implican `[Authorize]`, ambas implican un user principal, ambas pasan o fallan con un código de estado. No son la misma preocupación. La autenticación confirma la identidad una vez, en el borde; la autorización a nivel de objeto tiene que reevaluarse para cada objeto que una petición nombra, y tiene que ser un mecanismo que la arquitectura impone, no una línea de código defensivo que un desarrollador individual recuerda escribir un martes.

La corrección no es exótica — `IAuthorizationService` y los query filters de EF Core llevan años en ASP.NET Core y EF Core. Lo que falta en la mayoría de bases de código que se queman con esto no es el tooling, es el hábito de tratar "¿este endpoint comprueba al llamante?" y "¿este endpoint comprueba al llamante contra *este objeto concreto*?" como dos preguntas separadas que necesitan, ambas, una respuesta explícita y testeable. Aplica el par — query filter más handler basado en recursos — a toda entidad con propietario, y el próximo informe de pentest tendrá un hallazgo "alto" menos.
