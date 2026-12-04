---
title: "HybridCache en .NET 9: una única API de caché, con protección contra stampede incluida"
summary: "IMemoryCache es rápido pero local a cada servidor. IDistributedCache es compartido pero lento y lleno de código repetitivo. HybridCache de .NET 9 combina ambos en una sola API: caché en dos niveles, protección contra stampede incluida e invalidación por etiquetas. Así es como usarlo correctamente."
date: "2026-06-02"
tags: ["dotnet", "csharp", "caching", "redis", "performance", "aspnetcore"]
---

![HybridCache in .NET 9: One Caching API, Stampede Protection Included – by Adrian Bailador Panero](hybrid-cache.png)

Una página de producto recibe 50.000 solicitudes por minuto. Detrás hay una consulta a base de datos que tarda 200ms. Añades `IMemoryCache` —una línea— y la latencia cae a casi nada. Lo despliegas.

Luego el tráfico crece y escalas a tres servidores detrás de un balanceador de carga. El ratio de aciertos de caché se desploma silenciosamente. Cada servidor mantiene su propia copia, cada uno falla de forma independiente, y tu base de datos recibe el triple de carga que creías haber eliminado. Entonces recurres a `IDistributedCache` y Redis —y ahora cada lectura de caché es un viaje de red, estás escribiendo código de serialización a mano, y el día que una entrada popular expira, mil solicitudes concurrentes fallan en el mismo milisegundo y provocan un stampede sobre tu base de datos.

Ninguna de las dos cachés está "mal". Resuelven mitades distintas del mismo problema. El hueco entre ellas es exactamente donde vive `HybridCache`.

Introducido en .NET 9, `HybridCache` es una única API que se apoya sobre ambas: una capa rápida en proceso respaldada por una capa distribuida compartida, con protección contra stampede y serialización gestionadas por ti. Este artículo explica cómo usarla sin pegarte un tiro en el pie.

## Los dos problemas que resuelve

Antes de esta nueva API, elegías entre dos herramientas, cada una con una debilidad conocida.

**`IMemoryCache` es por proceso.** Es extremadamente rápido —los objetos viven en el heap, sin serialización, sin red. Pero cada instancia de servidor tiene su propia copia. Con tres instancias tienes tres cachés independientes, tres ratios de fallo independientes, y ninguna forma de invalidar una entrada en todas ellas a la vez. Tampoco sobrevive a un reinicio.

**`IDistributedCache` es compartido pero crudo.** Redis (o SQL Server, o Postgres) da a cada instancia la misma vista, sobrevive a reinicios y escala horizontalmente. El coste: cada lectura cruza la red, serializas y deserializas `byte[]` tú mismo, y —de forma crítica— no hay protección contra stampede. El código repetitivo clásico es así:

```csharp
public async Task<Product?> GetProductAsync(int id, CancellationToken ct)
{
    var key = $"product:{id}";
    var cached = await _distributedCache.GetAsync(key, ct);

    if (cached is not null)
        return JsonSerializer.Deserialize<Product>(cached);

    // Fallo de caché. Y lo mismo le pasa a cualquier otra solicitud concurrente en este momento.
    var product = await _db.Products.FindAsync([id], ct);
    if (product is null) return null;

    var bytes = JsonSerializer.SerializeToUtf8Bytes(product);
    await _distributedCache.SetAsync(key, bytes,
        new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5) }, ct);

    return product;
}
```

Funciona. Pero cada recuperación deserializa, mantienes la serialización tú mismo, y la rama de "fallo de caché" no tiene ninguna coordinación —cuando la entrada expira bajo carga, cada llamador concurrente ejecuta la consulta a la base de datos, serializa el resultado y lo vuelve a escribir. Eso es un **stampede de caché**, y es el modo de fallo que tumba un servicio justo en el momento en que más ocupado está.

## Qué es realmente HybridCache

`HybridCache` es una abstracción unificada sobre ambas capas:

1. **Caché en dos niveles (L1 + L2).** L1 es memoria en proceso —rápida, sin serialización. L2 es tu `IDistributedCache` configurado (Redis, SQL Server, Postgres). Una lectura comprueba L1, luego L2, luego el origen. Un valor calculado se escribe en ambos.
2. **Protección contra stampede.** Para una clave dada, solo un llamador concurrente ejecuta la factory. Todos los demás esperan ese único resultado. La estampida se convierte en una sola consulta.
3. **Serialización gestionada por ti.** `string` y `byte[]` se gestionan internamente; todo lo demás usa `System.Text.Json` por defecto, intercambiable por protobuf, XML o lo que quieras.
4. **Invalidación basada en etiquetas.** Agrupa entradas relacionadas bajo etiquetas e invalídalas como una unidad.

El detalle más importante por delante: **L2 es opcional.** Sin ningún `IDistributedCache` registrado, `HybridCache` te sigue dando caché en memoria *y* protección contra stampede. Eso ya lo convierte en una mejor opción por defecto que `IMemoryCache` en bruto, incluso en un solo servidor.

## Paso 1: Configuración

Instala el paquete:

```bash
dotnet add package Microsoft.Extensions.Caching.Hybrid
```

Registra el servicio:

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHybridCache();

var app = builder.Build();
```

Eso es el mínimo. Puedes configurar valores por defecto y límites globales en el registro:

```csharp
builder.Services.AddHybridCache(options =>
{
    options.MaximumPayloadBytes = 1024 * 1024; // 1 MB — las entradas mayores que esto no se cachean
    options.MaximumKeyLength = 1024;            // las claves más largas evitan la caché en vez de saturarla

    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),       // vida en L2
        LocalCacheExpiration = TimeSpan.FromMinutes(2) // vida en L1
    };
});
```

`MaximumPayloadBytes` y `MaximumKeyLength` son barreras de seguridad, no sugerencias. Un payload demasiado grande se registra en el log y *no se almacena* —no lanza excepción, simplemente no se cachea en silencio, lo cual conviene saber antes de depurar un misterio de "¿por qué esto no se cachea?" en producción.

## Paso 2: Uso básico

Toda la API se reduce casi a un único método: `GetOrCreateAsync`. Recibe una clave y una factory; si la clave no está cacheada, ejecuta la factory, almacena el resultado y lo devuelve.

```csharp
public class ProductService(HybridCache cache, AppDbContext db)
{
    public async Task<Product?> GetProductAsync(int id, CancellationToken ct = default)
    {
        return await cache.GetOrCreateAsync(
            $"product:{id}", // clave única
            async token => await db.Products.FindAsync([id], token),
            cancellationToken: ct);
    }
}
```

Compara esto con el bloque de `IDistributedCache` de antes. Sin serialización manual, sin rama de fallo, sin `SetAsync`. La factory solo se ejecuta ante un fallo genuino, y solo una vez por clave incluso bajo carga concurrente.

Una nota sobre las claves, directamente de la guía de diseño: constrúyelas con interpolación *en línea* en la propia llamada (`$"product:{id}"`), usa un delimitador para evitar ambigüedad (`order:42:123`, no `order42123`, que colisiona con `order:421:23`), y **nunca** metas entrada de usuario sin validar directamente en una clave. Las claves no confiables son un vector de denegación de servicio —un atacante inunda la caché con claves basura y expulsa todo lo que importa.

## Paso 3: Opciones de entrada — Dos expiraciones, no una

Esta es la parte en la que la gente se equivoca. `HybridCacheEntryOptions` tiene dos expiraciones separadas porque hay dos niveles:

```csharp
var options = new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(30),         // cuánto vive en L2 (distribuida)
    LocalCacheExpiration = TimeSpan.FromMinutes(5) // cuánto vive en L1 (este servidor)
};

return await cache.GetOrCreateAsync(
    $"product:{id}",
    async token => await db.Products.FindAsync([id], token),
    options,
    cancellationToken: ct);
```

`LocalCacheExpiration` debería ser normalmente **más corta** que `Expiration`. El razonamiento: L1 es por servidor y no se puede invalidar desde otro servidor (más sobre esto abajo), así que quieres que se refresque desde la capa L2 compartida con cierta frecuencia. Un L1 de 5 minutos sobre un L2 de 30 minutos significa que cada servidor confía en su copia local durante 5 minutos, y luego revalida contra la verdad compartida —acotando cuán obsoleta puede llegar a estar una sola instancia sin pagar el coste de la base de datos en cada solicitud.

Si pones ambas demasiado largas, un valor obsoleto se queda pegado por servidor. Si pones L1 a cero, has tirado por la borda el camino rápido. El punto óptimo es "L1 lo bastante corto para que la obsolescencia sea aceptable, L2 lo bastante largo para que el origen rara vez se golpee".

## Paso 4: Protección contra stampede, la característica estrella

Esta es la razón para adoptar `HybridCache` incluso si nunca tocas una caché distribuida.

Imagina que una clave popular expira mientras recibe 500 solicitudes por segundo. Con `IMemoryCache` o `IDistributedCache` en bruto, las 500 solicitudes en esa ventana ven un fallo, las 500 ejecutan la factory (la consulta a la base de datos), y las 500 escriben el resultado de vuelta. Tu base de datos recibe 500 consultas idénticas y costosas en ráfaga.

`HybridCache` colapsa eso: para una clave dada, exactamente un llamador ejecuta la factory. Los otros 499 esperan la *misma* operación en curso y reciben su resultado. Una consulta a la base de datos, no 500.

```csharp
// 500 llamadores concurrentes, misma clave, la entrada acaba de expirar.
// HybridCache ejecuta la factory UNA VEZ. El resto espera.
var product = await cache.GetOrCreateAsync(
    $"product:{id}",
    async token =>
    {
        // Este cuerpo se ejecuta una vez, sin importar cuántos llamadores compitieran.
        return await db.Products.FindAsync([id], token);
    },
    cancellationToken: ct);
```

Un detalle sutil: el `CancellationToken` que recibe tu factory es el *combinado* de todos los llamadores que esperan en esa clave. La factory solo se cancela si **todos** los llamadores en espera han cancelado. Que un único llamador se rinda no aborta el trabajo que los otros 499 todavía necesitan —que es exactamente el comportamiento que quieres.

## Paso 5: Añadiendo la capa distribuida (L2)

Todo lo anterior funciona en memoria sin configuración extra. Para hacer la caché compartida entre servidores, registra un `IDistributedCache` —`HybridCache` lo detecta automáticamente como L2. Con Redis:

```bash
dotnet add package Microsoft.Extensions.Caching.StackExchangeRedis
```

```csharp
builder.Services.AddStackExchangeRedisCache(options =>
{
    options.Configuration = builder.Configuration.GetConnectionString("Redis");
});

builder.Services.AddHybridCache(options =>
{
    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(30),
        LocalCacheExpiration = TimeSpan.FromMinutes(5)
    };
});
```

Sin cambios en tu código de `GetProductAsync`. La misma llamada exacta a `GetOrCreateAsync` ahora lee L1 → L2 → origen y escribe a través de ambos niveles. Esa es la verdadera ventaja de la abstracción: desarrollas contra caché en memoria y añades Redis más tarde registrando un servicio, sin cambios en los puntos de llamada.

## Paso 6: Invalidación — Por clave y por etiqueta

Cuando los datos subyacentes cambian, expulsas explícitamente. Por clave:

```csharp
public async Task UpdateProductAsync(Product product, CancellationToken ct = default)
{
    db.Products.Update(product);
    await db.SaveChangesAsync(ct);

    // Elimina de AMBOS L1 (este servidor) y L2 (compartido).
    await cache.RemoveAsync($"product:{product.Id}", ct);
}
```

Las etiquetas te permiten invalidar un *grupo* de entradas de una vez. Las asocias al cachear, y luego expulsas por etiqueta:

```csharp
public async Task<Product?> GetProductAsync(int id, int categoryId, CancellationToken ct = default)
{
    var tags = new[] { "products", $"category:{categoryId}" };

    return await cache.GetOrCreateAsync(
        $"product:{id}",
        async token => await db.Products.FindAsync([id], token),
        new HybridCacheEntryOptions { Expiration = TimeSpan.FromMinutes(30) },
        tags,
        cancellationToken: ct);
}

// Invalida todos los productos de una categoría en una sola llamada:
await cache.RemoveByTagAsync($"category:{categoryId}", ct);

// O borra todo (el comodín reservado):
await cache.RemoveByTagAsync("*", ct);
```

Aquí está el modelo mental crucial, y es el que sorprende a la gente: **la invalidación por etiqueta es *lógica*, no física.** Ni `IMemoryCache` ni `IDistributedCache` entienden de etiquetas, así que `RemoveByTagAsync` no va y borra entradas. Registra que cualquier cosa que lleve esa etiqueta ahora debe *tratarse como un fallo*. Los bytes siguen ahí, en Redis y en memoria, hasta que expiran de forma natural —pero la siguiente lectura de una clave etiquetada ve un fallo y vuelve a ejecutar la factory. Funcionalmente se comporta como un borrado; operativamente no se purga nada de forma activa. No esperes que el uso de memoria de Redis caiga en el instante en que la llamas.

## Paso 7: Serialización

Para L2, los valores deben serializarse. `string` y `byte[]` se gestionan internamente; todo lo demás usa `System.Text.Json` por defecto. Para la mayoría de las aplicaciones eso es todo lo que necesitas. Cuando quieras algo más rápido o más compacto —protobuf, por ejemplo— registra un serializador, encadenado desde `AddHybridCache`:

```csharp
// Serializador específico de tipo
builder.Services.AddHybridCache()
    .AddSerializer<ProductDto, ProductProtobufSerializer>();

// O una factory de propósito general que gestiona muchos tipos
builder.Services.AddHybridCache()
    .AddSerializerFactory<ProtobufSerializerFactory>();
```

El serializador solo importa para el nivel distribuido —L1 almacena objetos vivos. Lo cual nos lleva al único matiz de rendimiento que vale la pena entender.

## Rendimiento: Reutilización de objetos

Por defecto, `HybridCache` deserializa una instancia nueva para cada llamador, siguiendo el mismo comportamiento que `IDistributedCache`. Ese es el valor por defecto seguro: instancias separadas no pueden compartir accidentalmente estado mutable entre llamadores concurrentes.

Pero si tu tipo cacheado es genuinamente inmutable, esa deserialización por llamada es pura pérdida. Puedes indicarle a `HybridCache` que es seguro entregar la *misma* instancia haciendo dos cosas: marcar el tipo como `sealed`, y aplicar `[ImmutableObject(true)]`.

```csharp
using System.ComponentModel; // ImmutableObjectAttribute vive aquí

[ImmutableObject(true)]
public sealed record ProductDto(int Id, string Name, decimal Price);
```

Ahora `HybridCache` puede saltarse la copia por llamada y reutilizar una instancia, recortando CPU y asignaciones para objetos grandes y calientes. Esto solo funciona porque has prometido que el objeto nunca se muta —rompe esa promesa y habrás reintroducido un bug de estado mutable compartido entre solicitudes concurrentes. Úsalo para DTOs y value objects, no para nada que mutes después de cachearlo.

Para rutas muy calientes, hay también una sobrecarga de `GetOrCreateAsync` que recibe un *state* explícito más una lambda `static`, evitando la asignación de closure que captura una lambda normal:

```csharp
return await cache.GetOrCreateAsync(
    $"product:{id}",
    (id, db),                              // state, pasado explícitamente
    static async (state, token) =>         // static — no captura nada
        await state.db.Products.FindAsync([state.id], token),
    cancellationToken: ct);
```

Es más verboso y, para la mayoría del código, el coste de legibilidad no compensa. Recurre a ello solo cuando un profiler te diga que la asignación de memoria importa en esta ruta —no por defecto.

## La trampa que nadie menciona

El diseño en dos niveles tiene un filo afilado que acabará mordiéndote. **La invalidación solo alcanza al servidor actual y a L2 —no toca L1 en otros servidores.**

Cuando llamas a `RemoveAsync` (o `RemoveByTagAsync`) en la instancia A, limpia la memoria local de A y marca la entrada como obsoleta en la caché distribuida compartida. Pero las instancias B y C siguen manteniendo sus propias copias de L1, y seguirán sirviéndolas hasta que *su* `LocalCacheExpiration` expire. Así que inmediatamente después de una actualización, distintos servidores pueden devolver valores distintos durante una ventana acotada por `LocalCacheExpiration`.

Esta es la razón real para mantener `LocalCacheExpiration` corto. Es la máxima obsolescencia que cualquier servidor individual puede exhibir después de una invalidación en otro sitio. Si tu dominio genuinamente no puede tolerar esa ventana —precios durante una venta flash, por ejemplo— mantén los datos volátiles fuera de L1 (apóyate solo en L2) o invalida a través de un backplane que propague la expulsión a todas las instancias. Para la inmensa mayoría de datos de lectura intensiva, una ventana de L1 corta es un compromiso aceptable.

Esto es una limitación documentada y deliberada, no un descuido —la guía oficial afirma claramente que "la caché en memoria en otros servidores no se ve afectada" por una invalidación. La separación L1/L2 está diseñada para que un backend L2 suficientemente capaz *pudiera* algún día transmitir mensajes de invalidación a la caché local de cada nodo —un backplane, la misma idea que usa SignalR para propagar mensajes entre instancias. A partir de .NET 9 esa propagación no viene conectada de fábrica, así que la regla del `LocalCacheExpiration` corto es tu red de seguridad práctica hoy. La forma de la API deja la puerta abierta a una invalidación transparente entre nodos en el futuro.

## Errores comunes

### Error 1: Meter entrada de usuario directamente en la clave de caché

```csharp
// ❌ Clave no confiable — un vector de DoS
var key = $"search:{userProvidedQuery}";
await cache.GetOrCreateAsync(key, ...);
```

Un atacante envía miles de consultas basura únicas, cada una creando una entrada distinta, inundando la caché y expulsando las entradas que importan. Aplica hash o restringe las partes de la clave derivadas del usuario, y cachea solo sobre valores que controlas o has validado contra un conjunto conocido.

### Error 2: Expiraciones idénticas en L1 y L2

```csharp
// ❌ No hay razón para tener dos niveles si expiran al mismo tiempo
new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(10),
    LocalCacheExpiration = TimeSpan.FromMinutes(10)
};
```

Si L1 vive tanto como L2, cada servidor confía en su copia local durante toda la vida útil y nunca revalida contra la capa compartida —así que la obsolescencia entre servidores dura los 10 minutos completos. Haz que `LocalCacheExpiration` sea notablemente más corto que `Expiration`. Ese es el ajuste del que depende todo el diseño.

### Error 3: Esperar que RemoveByTagAsync libere memoria

```csharp
// ❌ Llamar a esto y mirar la memoria de Redis esperando que caiga
await cache.RemoveByTagAsync("products");
```

La invalidación por etiqueta es lógica. Las entradas se *tratan* como fallos en la siguiente lectura pero no se purgan físicamente —expiran según su propio calendario. Deja correctamente de servir datos obsoletos; no recupera almacenamiento al instante.

### Error 4: Reutilizar instancias de un tipo mutable

```csharp
// ❌ Tipo mutable marcado como reutilizable — los llamadores concurrentes comparten una instancia
[ImmutableObject(true)]
public sealed class CartDto
{
    public List<string> Items { get; set; } = []; // ¡mutable!
}
```

`[ImmutableObject(true)]` es una promesa que le haces al runtime, no algo que él verifique. Si el objeto "inmutable" en realidad se muta, cada llamador concurrente ahora comparte y compite por la misma instancia. Aplícalo solo a tipos que verdaderamente no pueden cambiar —records con miembros init-only, value objects, colecciones congeladas.

### Error 5: Dejar que los resultados negativos hereden tu TTL largo

```csharp
// ❌ Un resultado null se cachea con el MISMO TTL largo que un producto real
async token => await db.Products.FindAsync([id], token); // devuelve null para un id inexistente
```

Esto es lo contrario de lo que la mayoría asume. `HybridCache` cachea lo que sea que devuelva la factory —`null` incluido— usando las *mismas* opciones de entrada que un acierto válido. Para búsquedas repetidas de un único id inexistente eso en realidad está bien: no volverá a consultar la base de datos. El peligro es un *escaneo*. Un cliente (o un atacante) que solicite miles de ids inexistentes llena ambos niveles con entradas `null`, cada una fijada durante tu TTL completo de 30 minutos, expulsando las entradas que realmente importan para hacer sitio a nada.

El problema es que `GetOrCreateAsync` elige sus opciones *antes* de que la factory se ejecute, así que no puedes darle de forma nativa a un resultado `null` un TTL más corto dentro de la misma llamada. El caching negativo tiene que ser una estrategia deliberada, no algo que aceptas a ciegas por defecto:

- **Valida la entrada primero** —comprueba el id contra un rango o conjunto conocido antes de que llegue siquiera a la caché, así la basura nunca se almacena.
- **Gestiona los resultados vacíos explícitamente** —en lugar de cachear un `null` crudo, haz `RemoveAsync` de la clave cuando sepas que falta, o almacena un centinela de vida corta vía `SetAsync` con su propia expiración breve.

La idea es decidir qué pasa con "no encontrado" —no dejar que herede silenciosamente la vida útil que elegiste para los datos reales.

## Conclusión

`HybridCache` no es una pequeña comodidad sobre las APIs antiguas —cierra el hueco específico que hacía propenso a errores el caching en aplicaciones .NET distribuidas. `IMemoryCache` te daba velocidad sin compartición. `IDistributedCache` te daba compartición sin velocidad, protección contra stampede ni ergonomía. `HybridCache` te da un L1 rápido respaldado por un L2 compartido, una consulta por clave bajo carga en lugar de una estampida, serialización gestionada y etiquetas para invalidación en grupo —detrás de una única llamada `GetOrCreateAsync`.

El camino de adopción es inusualmente limpio. Empieza con `AddHybridCache()` y nada más: incluso sin caché distribuida, obtienes caché en memoria más protección contra stampede, lo cual ya es una mejora estricta sobre recurrir a `IMemoryCache`. Cuando escales horizontalmente, registra un `IDistributedCache` de Redis y tus puntos de llamada no cambian. Ajusta `LocalCacheExpiration` para acotar la obsolescencia por servidor, marca los DTOs inmutables como reutilizables, y tienes una capa de caching que resiste el tipo de carga que expone las costuras de todo lo demás.

Las características que antes eran tu responsabilidad —la rama de fallo, la serialización, la coordinación que detiene una estampida— ahora son responsabilidad de la librería. Ese es todo el sentido.

---

*Código fuente completo: [github.com/AdrianBailador/hybrid-cache-dotnet](https://github.com/AdrianBailador/hybrid-cache-dotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/hybrid-cache-dotnet/issues).*
