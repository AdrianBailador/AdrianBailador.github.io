---
title: "Cómo resolví el rate limiting de Supabase en producción"
summary: "Las llamadas directas a Supabase desde el frontend en The Coffee Timer disparaban errores 429 bajo carga. Así se resolvió para siempre moviendo las operaciones críticas a un backend en .NET, usando RPCs de Supabase, caché en el servidor y una caché TTL en localStorage."
date: "2026-03-28"
tags: ["supabase", "dotnet", "csharp", "backend", "performance", "architecture", "frontend"]
---

![Cómo resolví el rate limiting de Supabase en producción – por Adrian Bailador Panero](supabase.png)

The Coffee Timer estaba alcanzando los límites de rate limiting de Supabase en producción. Aquí está el problema exacto, por qué ocurrió y la solución en cuatro partes que lo resolvió.

---

## El problema: el frontend llamando directamente a Supabase

The Coffee Timer es una aplicación web basada en suscripción. La arquitectura original era sencilla — el frontend llamaba directamente a Supabase para todo: autenticación, comprobación de suscripción, feature flags y lectura de datos. Funcionaba bien en desarrollo y en los primeros días de producción con una base de usuarios pequeña.

Luego dejó de funcionar.

Bajo carga real, el frontend hacía múltiples llamadas a Supabase por cada render de página. Un usuario autenticado que abría la app disparaba:

1. Una llamada para obtener el perfil de usuario
2. Una llamada para comprobar el estado de la suscripción
3. Una llamada para cargar sus temporizadores guardados
4. Una llamada para obtener las feature flags

Eso son cuatro peticiones a Supabase para una sola carga de página. Multiplica eso por usuarios concurrentes refrescando la app, y llegas rápido al HTTP 429 — Too Many Requests.

```
POST https://[project].supabase.co/rest/v1/rpc/check_subscription
→ 429 Too Many Requests
Retry-After: 60
```

La interfaz se quedaba colgada, las suscripciones aparecían como caducadas y los usuarios se quedaban sin acceso a funciones que habían pagado. Nada bueno.

---

## Entendiendo los límites de rate limiting de Supabase

Los límites de rate limiting de Supabase operan en varios niveles. Los que más importan para este problema son:

- **Peticiones REST API por segundo** — por proyecto, en todos los clientes
- **Peticiones de Auth por hora** — por IP y por usuario
- **Conexiones Realtime** — suscripciones concurrentes

La idea clave es que Supabase está pensado para un uso moderado y desde el servidor — no para actuar como una conexión directa a base de datos desde miles de pestañas de navegador. Cuando llamas a Supabase directamente desde el frontend, el navegador de cada usuario es un cliente independiente golpeando el mismo pool de límites.

La solución es arquitectónica: **el navegador no debería ser quien habla con Supabase para nada crítico.**

---

## Solución 1 — Mover las operaciones críticas al backend de .NET

El cambio con más impacto fue sacar las comprobaciones de suscripción y las operaciones de escritura del frontend y ponerlas detrás de una API de .NET. Ahora el navegador llama a mi API, y la API llama a Supabase con una clave a nivel de servicio. Una conexión servidor-a-servidor, no cientos de conexiones navegador-a-Supabase.

```csharp
// SubscriptionService.cs
public class SubscriptionService
{
    private readonly SupabaseClient _supabase;
    private readonly ILogger<SubscriptionService> _logger;

    public SubscriptionService(SupabaseClient supabase, ILogger<SubscriptionService> logger)
    {
        _supabase = supabase;
        _logger = logger;
    }

    public async Task<SubscriptionStatus> GetSubscriptionStatusAsync(string userId)
    {
        var response = await _supabase
            .From<Subscription>()
            .Where(s => s.UserId == userId && s.IsActive)
            .Single();

        if (response is null)
            return SubscriptionStatus.Free;

        return response.Plan switch
        {
            "pro"        => SubscriptionStatus.Pro,
            "enterprise" => SubscriptionStatus.Enterprise,
            _            => SubscriptionStatus.Free
        };
    }
}
```

El endpoint de la API que llama el frontend:

```csharp
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class SubscriptionController : ControllerBase
{
    private readonly SubscriptionService _subscriptionService;

    public SubscriptionController(SubscriptionService subscriptionService)
    {
        _subscriptionService = subscriptionService;
    }

    [HttpGet("status")]
    public async Task<IActionResult> GetStatus()
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (userId is null) return Unauthorized();

        var status = await _subscriptionService.GetSubscriptionStatusAsync(userId);
        return Ok(new { status = status.ToString().ToLower() });
    }
}
```

Ahora el frontend hace una sola llamada a `GET /api/subscription/status`, que devuelve una respuesta limpia. Supabase nunca vuelve a ver al navegador para las comprobaciones de suscripción.

> **Una nota sobre el SDK de Supabase para .NET:** El SDK oficial `supabase-csharp` funciona, pero no se mantiene tan activamente como el cliente de JavaScript, y su API de consultas fluida tiene casos límite conocidos con filtros complejos y la deserialización de RPCs. Para backends de producción, puede merecer la pena recurrir a un `HttpClient` directo contra el endpoint REST de Supabase — es más explícito, más fácil de depurar y no está sujeto a bugs a nivel de SDK. Yo uso el SDK para operaciones CRUD sencillas, pero cambio a `HttpClient` para cualquier cosa que implique RPCs o cabeceras personalizadas.

---

## Solución 2 — Usar RPCs de Supabase para operaciones agrupadas

Incluso con el backend en marcha, seguía habiendo casos en los que una sola operación necesitaba leer y escribir en varias tablas. Hacerlo como llamadas secuenciales independientes desde el backend sigue generando N peticiones a Supabase.

La solución son las RPCs de Supabase — funciones de PostgreSQL expuestas como una única llamada HTTP. En lugar de tres lecturas y una escritura, una sola llamada a función gestiona toda la operación de forma atómica.

```sql
-- Editor SQL de Supabase: crear la función
CREATE OR REPLACE FUNCTION get_user_dashboard(p_user_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    result JSON;
BEGIN
    SELECT json_build_object(
        'subscription', (
            SELECT row_to_json(s)
            FROM subscriptions s
            WHERE s.user_id = p_user_id AND s.is_active = true
            LIMIT 1
        ),
        'timers', (
            SELECT json_agg(t)
            FROM timers t
            WHERE t.user_id = p_user_id
            ORDER BY t.updated_at DESC
            LIMIT 20
        ),
        'feature_flags', (
            SELECT json_agg(f)
            FROM feature_flags f
            WHERE f.user_id = p_user_id OR f.is_global = true
        )
    ) INTO result;

    RETURN result;
END;
$$;
```

Llamando a la RPC desde el backend de .NET:

```csharp
public async Task<DashboardData> GetDashboardAsync(string userId)
{
    var response = await _supabase
        .Rpc("get_user_dashboard", new { p_user_id = userId });

    if (response.ResponseMessage?.IsSuccessStatusCode != true)
    {
        _logger.LogError("RPC get_user_dashboard failed for user {UserId}", userId);
        throw new InvalidOperationException("Failed to load dashboard data.");
    }

    return JsonSerializer.Deserialize<DashboardData>(response.Content!)
        ?? throw new InvalidOperationException("Empty response from dashboard RPC.");
}
```

Una sola llamada HTTP a Supabase sustituye a tres. La función se ejecuta dentro de la base de datos — sin idas y vueltas de red entre tablas.

> **Nota de seguridad:** `SECURITY DEFINER` significa que la función se ejecuta con los privilegios de quien la creó, no de quien la llama. Esto es apropiado aquí porque el backend usa una clave a nivel de servicio y la llamada nunca llega al frontend. Sin embargo, si alguna vez expones una RPC directamente desde el frontend, `SECURITY DEFINER` se salta la Row Level Security — en ese caso, valida `p_user_id` contra `auth.uid()` explícitamente dentro del cuerpo de la función, o cambia a `SECURITY INVOKER` y confía en las políticas de RLS.

> **Cuándo no usar RPCs:** Las RPCs son estupendas para agrupar lecturas o encapsular lógica transaccional compleja. No son ideales para operaciones que necesitan poder probarse o depurarse fácilmente de forma aislada. Úsalas de forma selectiva — una RPC para cargar el dashboard tiene sentido; una RPC para cada operación de tu app genera una carga de mantenimiento.

---

## Solución 3 — Añadir caché en el servidor con IMemoryCache

Una caché en el cliente elimina las llamadas redundantes *por usuario*. Pero no ayuda cuando muchos usuarios hacen su primera carga simultáneamente — cada una de sus peticiones sigue llegando a Supabase de forma independiente desde el backend.

La capa que falta es una caché en el servidor usando `IMemoryCache`. El estado de la suscripción es la misma respuesta para un usuario dado, sin importar qué petición la obtenga. Cachearlo en el backend significa que 50 inicios de sesión concurrentes no generan 50 llamadas a Supabase — generan una, y el resto se sirve desde memoria.

```csharp
// Program.cs
builder.Services.AddMemoryCache();
```

```csharp
// SubscriptionService.cs
public class SubscriptionService
{
    private readonly SupabaseClient _supabase;
    private readonly IMemoryCache _cache;
    private readonly ILogger<SubscriptionService> _logger;

    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(1);

    public SubscriptionService(
        SupabaseClient supabase,
        IMemoryCache cache,
        ILogger<SubscriptionService> logger)
    {
        _supabase = supabase;
        _cache = cache;
        _logger = logger;
    }

    public async Task<SubscriptionStatus> GetSubscriptionStatusAsync(string userId)
    {
        var cacheKey = $"subscription:{userId}";

        if (_cache.TryGetValue(cacheKey, out SubscriptionStatus cached))
            return cached;

        var response = await _supabase
            .From<Subscription>()
            .Where(s => s.UserId == userId && s.IsActive)
            .Single();

        var status = response?.Plan switch
        {
            "pro"        => SubscriptionStatus.Pro,
            "enterprise" => SubscriptionStatus.Enterprise,
            _            => SubscriptionStatus.Free
        };

        _cache.Set(cacheKey, status, CacheTtl);
        return status;
    }

    public void InvalidateCache(string userId)
    {
        _cache.Remove($"subscription:{userId}");
    }
}
```

Obtén siempre el `userId` del claim del JWT autenticado — nunca del cuerpo de la petición — al invalidar la caché. Aceptar un `userId` procedente del cliente permitiría que un usuario invalidara la entrada de caché de otro usuario:

```csharp
// ✅ userId viene del JWT, no del cuerpo de la petición
[HttpPost("checkout/complete")]
public async Task<IActionResult> CompleteCheckout([FromBody] CheckoutRequest request)
{
    var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
    if (userId is null) return Unauthorized();

    await _checkoutService.ProcessAsync(request.SessionId);
    _subscriptionService.InvalidateCache(userId);
    return Ok();
}
```

> **IMemoryCache frente a IDistributedCache:** `IMemoryCache` es local al proceso — si ejecutas varias instancias del backend detrás de un balanceador de carga, cada instancia tiene su propia caché y un usuario podría encontrar una entrada obsoleta en otro nodo. Para despliegues de una sola instancia (como el plan free/starter de Render), `IMemoryCache` va perfectamente. Si escalas horizontalmente, cambia a `IDistributedCache` respaldado por Redis para compartir el estado de la caché entre instancias.

---

## Solución 4 — Cachear el estado de la suscripción en localStorage con un TTL

Incluso con la caché en el servidor, el navegador sigue haciendo una llamada a la API por carga de página y por usuario. Para un estado de suscripción que no cambia a menudo, eso es innecesario. Una caché en el cliente con `localStorage` elimina las llamadas redundantes para los usuarios que navegan dentro de la app.

```typescript
// subscriptionCache.ts
const CACHE_KEY = "subscription_status";
const TTL_MS = 60 * 1000; // 1 minuto

interface CachedSubscription {
  status: string;
  cachedAt: number;
}

export function getCachedSubscription(): string | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;

    const cached: CachedSubscription = JSON.parse(raw);
    const age = Date.now() - cached.cachedAt;

    if (age > TTL_MS) {
      localStorage.removeItem(CACHE_KEY);
      return null;
    }

    return cached.status;
  } catch {
    localStorage.removeItem(CACHE_KEY);
    return null;
  }
}

export function setCachedSubscription(status: string): void {
  const entry: CachedSubscription = {
    status,
    cachedAt: Date.now(),
  };
  localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
}

export function invalidateSubscriptionCache(): void {
  localStorage.removeItem(CACHE_KEY);
}
```

Usándolo al cargar la app:

```typescript
// useSubscription.ts
export async function getSubscriptionStatus(): Promise<string> {
  // Devuelve el valor cacheado si todavía es reciente
  const cached = getCachedSubscription();
  if (cached) return cached;

  // Obtiene los datos del backend, no directamente de Supabase
  const response = await fetch("/api/subscription/status", {
    headers: { Authorization: `Bearer ${await getAuthToken()}` },
  });

  if (!response.ok) throw new Error("Failed to fetch subscription status.");

  const { status } = await response.json();
  setCachedSubscription(status);
  return status;
}
```

Invalida la caché cada vez que la suscripción cambia realmente — al completar el checkout, al mejorar de plan, al cerrar sesión:

```typescript
// Tras un checkout exitoso
await completeCheckout(sessionId);
invalidateSubscriptionCache(); // Fuerza una recarga fresca en la siguiente carga
```

> **¿Por qué 1 minuto?** El TTL es un equilibrio entre frescura y volumen de peticiones. Demasiado corto (< 30 s) y sigues disparando llamadas frecuentes para usuarios que navegan rápido. Demasiado largo (> 5 min) y un usuario que acaba de mejorar de plan no verá sus nuevas funciones sin un refresco manual. Un minuto hace que un cambio de suscripción se note casi al instante mientras elimina las llamadas redundantes en el uso normal. Si tu caso de uso necesita una propagación más rápida, considera enviar los cambios de suscripción al cliente mediante un WebSocket e invalidar la caché explícitamente — en lugar de acortar el TTL.

> **Advertencia importante:** La caché en localStorage implica que un usuario que *cancela* su suscripción puede seguir viendo las funciones Pro hasta 1 minuto en el cliente, hasta que el TTL expira. Esto es un trade-off aceptable para la mayoría de apps SaaS — el backend aplica el control de acceso real, y que el estado de la UI en el cliente tarde hasta 60 segundos en actualizarse no supone una brecha de seguridad significativa. Sin embargo, si necesitas una aplicación más estricta (por ejemplo, acceso a API medido o funciones de alto valor con control de acceso), acorta el TTL o envía los cambios de suscripción vía WebSocket en lugar de depender de la expiración del TTL.

---

## El resultado: antes y después

**Antes:**
- 4 llamadas REST directas a Supabase por carga de página, desde cada pestaña del navegador
- ~120 peticiones/minuto a Supabase en pico, con ~30 usuarios activos concurrentes
- Errores 429 apareciendo de forma consistente por encima de ~25 usuarios concurrentes
- Comprobaciones de suscripción fallando en el 8–12% de las peticiones en horas de mucho tráfico
- Tiempo mediano hasta interactividad: ~1.400 ms (esperando llamadas secuenciales a Supabase)

**Después:**
- 0 llamadas directas a Supabase desde el navegador
- El backend hace 1 llamada RPC a Supabase por cada fallo de caché — la mayoría de cargas de página se sirven desde IMemoryCache
- El volumen de peticiones a Supabase cayó ~85% con una carga de usuarios equivalente
- Errores 429: eliminados
- Tiempo mediano hasta interactividad: ~310 ms (una sola llamada al backend, mayormente aciertos de caché)

El gráfico de uso de la API en el dashboard de Supabase hizo visible el cambio de inmediato — el patrón de picos en cada despliegue se aplanó el mismo día en que las capas de caché entraron en producción.

---

## Errores comunes que evitar

**Llamar directamente a Supabase desde el frontend para comprobaciones de suscripción o facturación**
El estado de la suscripción es a la vez crítico y sensible. Nunca debería calcularse ni obtenerse en el cliente. Un usuario puede interceptar y modificar la respuesta de una llamada directa a Supabase. Enrútalo a través de tu backend, donde controlas la validación.

---

**No invalidar la caché tras cambios de estado**
Si cacheas el estado de la suscripción pero olvidas invalidarlo tras el checkout, los usuarios completarán un pago y seguirán viéndose en el plan gratuito hasta que el TTL expire. Llama siempre a `invalidateSubscriptionCache()` en cualquier acción que cambie el estado de la suscripción.

```typescript
// ❌ Se olvidó invalidar — el usuario ve el estado Free obsoleto tras mejorar de plan
await processUpgrade(userId);

// ✅ Invalida inmediatamente después del cambio de estado
await processUpgrade(userId);
invalidateSubscriptionCache();
```

---

**Cachear en el frontend pero no en el backend**
Una caché en localStorage elimina las llamadas redundantes por usuario. No hace nada ante cargas simultáneas por primera vez. Sin `IMemoryCache` en el backend, 50 usuarios iniciando sesión al mismo tiempo siguen generando 50 llamadas a Supabase. Ambas capas son necesarias.

---

**Usar un TTL corto como sustituto de una invalidación de caché adecuada**
Un TTL de 5 segundos no es una estrategia de caché — es una estrategia de polling con pasos adicionales. O bien cacheas con un TTL razonable e invalidas en cada cambio, o no cacheas en absoluto.

```typescript
// ❌ TTL de 5 segundos — en realidad estás haciendo polling a Supabase cada 5 segundos
const TTL_MS = 5 * 1000;

// ✅ TTL de 1 minuto + invalidación explícita al cambiar la suscripción
const TTL_MS = 60 * 1000;
```

---

**Compartir una clave de Supabase a nivel de servicio en el frontend**
El backend usa una clave de rol de servicio que se salta la Row Level Security. Esta clave nunca debe exponerse al navegador. Mantenla en el servidor, en variables de entorno.

```csharp
// appsettings.json (solo en el servidor)
{
  "Supabase": {
    "Url": "https://[project].supabase.co",
    "ServiceKey": "eyJ..."  // Nunca expongas esto en código de frontend
  }
}
```

---

## Buenas prácticas

- **Nunca llames a Supabase directamente desde el navegador para suscripción, facturación o control de acceso.** Estas operaciones pertenecen a tu backend.
- **Usa RPCs para agrupar lecturas relacionadas en una sola llamada HTTP.** Menos llamadas = menos probabilidades de alcanzar los límites de rate limiting.
- **Añade caché en el servidor con `IMemoryCache`** para cualquier dato costoso de obtener y que no cambia por petición. Protege frente a picos de carga, no solo frente al tráfico estable.
- **Cachea también en el cliente**, pero solo para estado de UI no sensible, como el nivel de suscripción. Aplica siempre el control de acceso real en el backend.
- **Invalida siempre ambas cachés ante cambios de estado** — la caché del servidor y la caché de localStorage — no dejes simplemente que el TTL expire.
- **Deriva siempre el `userId` del claim del JWT en el servidor**, nunca del cuerpo de la petición, al realizar operaciones sensibles como la invalidación de caché.
- **Usa la clave de rol de servicio de Supabase solo en el backend.** El frontend debería usar la clave anónima limitada por las políticas de RLS.
- **Monitoriza el uso de rate limiting de tu proyecto de Supabase** en el dashboard. Configura alertas antes de alcanzar los límites, no después.
- **Si escalas horizontalmente, cambia `IMemoryCache` por `IDistributedCache` respaldado por Redis** para evitar entradas de caché obsoletas entre instancias.

---

## Conclusión

El rate limiting no es un problema de Supabase — es un problema de arquitectura. Supabase es un servicio alojado con límites de uso, y llamarlo directamente desde cada pestaña del navegador lo trata como si fuera una base de datos local. Y no lo es.

La solución para The Coffee Timer se redujo a cuatro cosas: mover las operaciones críticas al backend, reducir el número de llamadas usando RPCs, cachear de forma agresiva en el servidor con `IMemoryCache`, y añadir una caché TTL en el cliente como optimización de última milla. Ninguno de estos cambios es complejo, pero juntos eliminaron por completo los errores 429, redujeron el volumen de peticiones a Supabase en ~85% y recortaron el tiempo hasta interactividad más de 4 veces.

Si tu frontend está llamando a Supabase directamente para algo que importa — estado de suscripción, control de acceso, facturación — muévelo a tu backend. Luego cachéalo. Cuanto antes, mejor.
