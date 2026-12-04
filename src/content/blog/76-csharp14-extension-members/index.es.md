---
title: "Extension Members en C# 14: El Bug de Shadowing del que el Compilador No te Avisará"
summary: "C# 14 permite que los bloques extension declaren properties y miembros estáticos — no solo métodos. Esa nueva superficie trae un riesgo antiguo visto desde otro ángulo: cuando un miembro real y un extension member comparten nombre, el miembro real gana silenciosamente, sin ningún warning del compilador. Verificado contra el SDK de .NET 10, incluyendo los diagnósticos exactos (CS9296, CS9339) que comprueba una suite de tests basada en Roslyn."
date: "2026-11-01"
tags: ["csharp", "dotnet", "csharp-14", "language-features", "roslyn"]
heroImage: "hero.png"
---

![Extension Members en C# 14: El Bug de Shadowing del que el Compilador No te Avisará – por Adrian Bailador Panero](hero.png)

## Código

Cada afirmación de este artículo está respaldada por un test — la sintaxis completa de extension, los dos diagnósticos del compilador y el comportamiento de shadowing silencioso, cada uno verificado contra el SDK de .NET 10 en lugar de citado de la documentación: [csharp14-extension-members-dotnet10](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10). Pasan 8 tests, y `dotnet build` produce 0 warnings — lo cual es, en sí mismo, parte del argumento.

## Una Property que Dejó de Llamarse, y Nada lo Dijo

Un equipo extiende `Order`, un record que no quieren tocar directamente porque se comparte entre tres servicios, con una property calculada para una promoción de envío:

```csharp
extension(Order order)
{
    public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";
}
```

Se publica. Se usa en una docena de call sites, leyéndose exactamente como una property real porque, sintácticamente, ahora lo es. Ese es el atractivo de los extension members de C# 14 frente a los antiguos extension methods con parámetro `this`.

Semanas después, otro ingeniero promueve esa misma regla a un miembro real directamente en `Order`, en un PR sin relación que nada tiene que ver con envíos. Están migrando reglas de negocio fuera de una capa de servicio hacia el modelo de dominio, y `IsEligibleForFreeShipping` resulta ser una de docenas de properties que se mueven. La regla en sí también cambió ligeramente: ahora exige al menos dos line items, cerrando un resquicio por el que un único artículo caro disparaba un envío gratuito que no debería.

El PR se mergea limpio. CI está en verde. Nadie tocó el bloque extension original, y nada en la salida del build lo menciona. Pero cada call site que antes se dirigía al extension ahora llama silenciosamente al miembro real: lógica distinta, mismo nombre, cero warnings, cero errores. Reproduje este escenario exacto contra el SDK de .NET 10 antes de escribir esto: `dotnet build` en [el repo complementario](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10) termina con **0 Warning(s), 0 Error(s)**, mientras todo un extension member queda ahí, permanentemente inalcanzable.

Esto no es nuevo en su naturaleza. [La regla de precedencia de extension methods de C#](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/extension-methods) siempre ha dicho que un miembro propio de un tipo gana a un extension method con la misma firma, y Microsoft Learn confirma que la sintaxis de extension members de C# 14 sigue esa misma regla. No he rastreado un proyecto concreto que se rompiera así, así que toma la siguiente frase como ilustración, no como un caso demostrado — el caso demostrado es el que este artículo reproduce, más abajo. Que .NET 6 añadiera `MinBy`, `MaxBy` y `Chunk` a `IEnumerable<T>` es la forma de cambio que esta regla cubre: cualquier extension method preexistente con uno de esos nombres y firmas exactos habría sido silenciosamente suplantado en la actualización, sin nada en la salida del build que marcara el cambio.

Lo nuevo en C# 14 es la superficie que la regla ahora cubre. Antes, esto solo aplicaba a métodos — algo que al menos verías como una llamada con paréntesis, a menudo con su propia firma que comparar. Ahora aplica también a properties y miembros estáticos, cada uno de los cuales se lee exactamente como un miembro real en el call site, sin nada que distinga "definido aquí" de "resuelto desde un bloque extension tres ficheros más allá".

## Dónde Encajan los Extension Members

Un bloque `extension` en C# 14 permite que una `static class` declare miembros (métodos de instancia o estáticos, properties y operadores) contra un tipo receptor que no posee:

```csharp
public static class OrderExtensions
{
    extension(Order order)
    {
        public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";

        public Order WithDiscount(decimal percent) =>
            order with { Total = order.Total * (1 - percent / 100m) };
    }
}
```

Arquitectónicamente, esto se sitúa en el mismo lugar que siempre han ocupado los extension methods clásicos: una capa de ergonomía sobre tipos que no puedes o no deberías modificar — tipos de la BCL, tipos sealed, contratos generados, una librería compartida que posee otro equipo. No es una capa, no es un límite de dependencia, y no lleva identidad de tipo propia; `order.IsEligibleForFreeShipping` y un `Order.IsEligibleForFreeShipping` real son indistinguibles en cada call site, que es precisamente la propiedad que los hace convenientes y la propiedad que hace el shadowing invisible.

Si posees el tipo importa, pero no es una regla estricta por sí sola. Los extension members también son una opción legítima sobre tipos que posees — para mantener lógica específica de presentación o de capa fuera de un modelo de dominio compartido, o para añadir un helper que solo tiene sentido en un proyecto (una extension de mapeo que pertenece a la capa de API, no a la entidad). El trade-off es de lo que trata el resto de este artículo: un miembro de instancia real no puede ser shadowed por sí mismo, aparece en el propio fichero del tipo, y participa normalmente en interfaces y herencia, nada de lo cual hacen los extension members. Cuanto más central sea un fragmento de lógica para los propios invariantes del tipo — el tipo de cosa que debería ser cierta en todo lugar donde se use el tipo — más favorece ese trade-off a un miembro real frente a una extension, sin importar quién posea el tipo.

Los extension members estáticos son el filo más afilado de este trade-off. Se llaman como si estuvieran declarados en el propio tipo:

```csharp
extension(Order)
{
    public static Order Empty(string region) => new("empty", 0m, region, 0);
}
```

```csharp
var order = Order.Empty("US");
```

`Order.Empty(...)` se lee exactamente como un método factory estático real, porque nada en la sintaxis de C# marca una llamada estática como resuelta a través de una extension. Si `Order` es un tipo de un paquete NuGet que no controlas, y una futura versión de ese paquete añade un miembro estático `Empty` real, tu código sigue compilando. Simplemente empieza a llamar silenciosamente al suyo.

## Antes/Después

### Antes ❌
```csharp
public static class OrderExtensions
{
    extension(Order order)
    {
        // Nada aquí señala que "IsEligibleForFreeShipping" es un nombre que
        // Order podría reclamar para sí más adelante. Ningún test fija lo que devuelve ahora.
        public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";
    }
}
```

### Después ✅
```csharp
// Si posees Order: conviértelo en un miembro real. No puede ser shadowed por sí mismo,
// y es visible en el propio fichero del tipo para cualquiera que lo lea.
public sealed record Order(string Id, decimal Total, string Region, int LineItemCount)
{
    public bool IsEligibleForFreeShipping =>
        Total >= 50m && Region == "EU" && LineItemCount >= 2;
}
```

```csharp
// Si no lo posees: mantén la extension, pero fija su comportamiento actual con
// un test que valide el valor — el compilador no avisa ante un cambio silencioso
// de resolución, así que un test que compruebe el valor devuelto es la señal
// deliberada más fiable disponible.
[Fact]
public void Real_member_rule_differs_from_the_stale_extension_for_single_item_orders()
{
    var order = new OrderV2("1", 75m, "EU", 1);

    Assert.False(order.IsEligibleForFreeShipping);
}
```

**Línea de impacto:** En la reproducción anterior, promover `IsEligibleForFreeShipping` a un miembro real en `OrderV2` dejando intacto el bloque extension correspondiente produce un build con 0 warnings y 0 errores — y cada call site cambia silenciosamente de la antigua regla de dos condiciones a la nueva de tres condiciones. En el repo complementario concretamente, la única comprobación que detecta el cambio es `ShadowingTests` — un test escrito para afirmar el *valor* devuelto, no solo que el código compila; una revisión general del diff que añadió el miembro real también lo detectaría, si el revisor supiera que hay que buscar la colisión de nombres.

## Orden de Resolución

![C# 14 extension member resolution: for order.IsEligibleForFreeShipping, the compiler first checks for a real member declared on Order — if found, it always wins silently with no warning, even if an extension member matches the same name. If not found, it looks for extension blocks declaring that name: exactly one match resolves normally, two or more matches fail to compile with CS9339. Independently of this flow, an extension property referenced inside an Expression<Func<T,...>>, such as an EF Core Where predicate, always fails to compile with CS9296.](extension-member-resolution.svg)

Los dos errores de compilación (`CS9339`, `CS9296`) son los resultados seguros: ruidosos, inmediatos, imposibles de enviar a producción. La rama peligrosa es la de arriba, la que no tiene ningún camino de error: un miembro real encontrado en el tipo receptor corta por completo la resolución de extensions, y el compilador no tiene nada que decir al respecto incluso cuando un bloque extension define exactamente el mismo nombre un fichero más allá.

## Lo Que No Te Cuentan

- **Un miembro real siempre gana a un extension member con el mismo nombre — silenciosamente, y no hay ningún diagnóstico para ello.** Observado directamente en [`ShadowingTests`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/ShadowingTests.cs): un record con una property real `IsEligibleForFreeShipping` y un bloque extension que declara el mismo nombre con lógica deliberadamente distinta compila con 0 warnings, y el valor del miembro real es el que se devuelve. No un warning, no un mensaje de nivel info — nada.
- **Dos bloques extension colisionando en el mismo nombre es el caso contrario: ruidoso, no silencioso.** Dos static classes independientemente válidas, cada una declarando `IsEligibleForFreeShipping` sobre `Order`, fallan al compilar en el momento en que ambas están en scope en un call site — `CS9339`, resolución de extension ambigua, afirmado en [`Two_extension_blocks_declaring_the_same_member_name_fail_with_CS9339`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/CompilerDiagnosticsTests.cs). El caso peligroso es específicamente *extension frente a miembro real*, no *extension frente a extension* — el compilador ya detecta el segundo.
- **Las extension properties no pueden aparecer dentro de expression trees — una restricción en tiempo de compilación, no una sorpresa de EF Core en tiempo de ejecución.** Documentado en la [referencia de declaraciones `extension`](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) y reproducido en [`Extension_property_inside_an_expression_tree_fails_with_CS9296`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/CompilerDiagnosticsTests.cs): `order => order.IsEligibleForFreeShipping` dentro de un `Expression<Func<Order, bool>>` — a lo que compila un predicado `Where(...)` de EF Core — falla con `CS9296` antes de que el código llegue a enviarse.
- **La sintaxis de llamada a una extension estática es indistinguible de un miembro estático real en el call site.** `Order.Empty(...)` se lee idénticamente tanto si `Empty` está declarado en `Order` como si llega desde un bloque extension. "Go to Definition" puede resolver hacia el bloque extension en la mayoría de IDEs actuales, pero eso es comportamiento del tooling, no una garantía del lenguaje — y a diferencia de los extension *methods*, que algunos IDEs aún marcan con un icono distinto, nada en la propia sintaxis señala que una llamada estática provenga de una extension.
- **La colocación de parámetros de tipo genérico es una trampa solo en tiempo de compilación, pero sigue siendo real.** Según la [misma referencia](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension#generic-extension-blocks): un parámetro de tipo usado en el receptor va en la declaración `extension<T>(...)`; uno usado solo por un miembro específico va en ese miembro. Colócalo en el lugar equivocado y el error habla del parámetro, no de a qué declaración pertenece.

## Buenas Prácticas

1. **Pesa la propiedad del tipo como un factor, no como una regla.** Favorece un miembro real cuanto más cerca esté la lógica de los invariantes propios del tipo; los bloques extension siguen siendo razonables para tipos de la BCL, tipos sealed, contratos compartidos y helpers específicos de capa, incluso sobre tipos que posees.
2. **Combina un test que valide el valor con revisión de diffs, no uno solo de los dos.** Un test solo es tan bueno como el caso que ejercita, y una suite en verde no descarta un caso de shadowing sin cubrir — revisa los diffs que añaden un nombre de miembro que un bloque extension ya reclama.
3. **Evita nombrar un extension member como algo que el mantenedor del receptor pudiera plausiblemente añadir más adelante.** `IsValid`, `IsEmpty` y `Count` son el tipo de nombres a los que recurren los autores de frameworks; ver la regla de precedencia arriba para entender por qué importa.
4. **Mantén las extension properties fuera de los predicados de `IQueryable<T>`.** `CS9296` lo impone, pero encontrártelo a mitad de sprint es iteración desperdiciada — escribe la lógica orientada a queries como miembros de instancia reales o factories explícitas `Expression<Func<T, TResult>>` desde el principio.
5. **Un bloque extension por receptor por static class, para tipos compartidos en todo un codebase.** Reduce la probabilidad de que dos ficheros, o dos equipos, colisionen de forma independiente en `CS9339` al hacer merge en lugar de durante el desarrollo local.
6. **Usa la compatibilidad de migración de forma deliberada, no como un mandato de reescritura.** Los extension methods clásicos con parámetro `this` y los miembros de bloque `extension` [compilan a IL idéntico y son compatibles a nivel binario y de código fuente](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) — moderniza de forma incremental donde se lo gane.
7. **Documenta el propio bloque `extension(...)`, no solo los miembros dentro de él.** [El compilador copia los comentarios XML del bloque a cada miembro generado](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension), y el bloque es el único lugar del fichero que declara visiblemente que un receptor tiene extensions.

## Conclusión

Los extension members son azúcar sintáctico del compilador sobre dispatch estático, siguiendo [la misma regla de precedencia que los extension methods clásicos siempre han tenido](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/extension-methods): un miembro real gana, silenciosamente, sin diagnóstico. Lo que cambia en C# 14 es la superficie que esa regla ahora cubre — properties y estáticos, no solo métodos — escrita en una sintaxis que un lector no tiene forma de distinguir de la real.

Eso es una razón para ser deliberado sobre dónde recurres a `extension`, no una razón para evitarlo. En tipos que no posees, o para lógica genuinamente periférica al comportamiento propio de un tipo, el riesgo es proporcional a la frecuencia con que ese tipo cambia bajo tus pies — normalmente lo bastante raro como para convivir con él. Cuanto más se acerca un fragmento de lógica a los invariantes propios de un tipo, más se gana su lugar un miembro real: es el mismo código, simplemente colocado donde no puede ser shadowed por sí mismo y donde un lector no necesita conocer la regla de precedencia para confiar en lo que está viendo.

C# 15 añade extension indexers bajo [las mismas reglas de resolución](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) documentadas aquí. La superficie sigue creciendo; la regla que importa no cambia.
