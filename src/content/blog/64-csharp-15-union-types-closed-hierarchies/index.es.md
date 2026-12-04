---
title: "C# 15 Preview: Union Types y jerarquías cerradas, por fin"
summary: "C# por fin incorpora union types. Tras una década de workarounds con clases selladas y paquetes como OneOf, C# 15 trae uniones reales y jerarquías cerradas en la preview de .NET 11. Esto es cómo son, cuándo recurrir a cada una, y las trampas que los posts de anuncio no te van a contar."
date: "2026-07-08"
tags: ["csharp", "dotnet", "csharp-15", "dotnet-11", "language-features", "pattern-matching", "preview"]
heroImage: "Union.png"
---

![C# 15 Preview: Union Types y jerarquías cerradas, por fin – por Adrian Bailador Panero](Union.png)

El año pasado construí una integración con una pasarela de pago que necesitaba un tipo de resultado con tres formas: `Approved(string TransactionId)`, `Declined(string Reason)`, y `RequiresReview(string CaseId)`. Ninguna comparte campos. Ninguna pertenece a una jerarquía de herencia — un pago rechazado no es un tipo de pago aprobado, por mucho que fuerces la vista sobre el diagrama de clases. Lo que realmente quería era fácil de expresar en palabras e imposible de expresar en código: *exactamente uno de estos tres, y que el compilador me grite si me olvido de manejar alguno.*

C# no tenía eso. Así que hicimos lo que hace todo equipo .NET. Discutimos durante veinte minutos, y elegimos entre los dos workarounds habituales: un record base `PaymentResult` con tres subclases y un brazo `default` en cada switch "por si acaso", o una dependencia del paquete comunitario `OneOf`. Nos quedamos con el record base. El brazo `default` lanzaba una `UnreachableException` que, claro, se alcanzó ocho meses después cuando alguien añadió un cuarto caso.

[C# 15](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-15), que se lanza en las previews de .NET 11, por fin cierra esta brecha. Union types reales. Además de jerarquías cerradas, que resuelven un problema relacionado pero distinto, y el primer paso de un replanteamiento a varias versiones de qué significa `unsafe`. Nada de esto es definitivo — .NET 11 llega a GA en noviembre de 2026 y el diseño todavía se está discutiendo en abierto en GitHub — pero la forma que aprendes hoy está muy cerca de lo que se va a lanzar, y merece la pena aprenderla ya.

## Diez años pidiéndolo

Las discriminated unions han sido una de las funciones más solicitadas de C# desde que el diseño del lenguaje se hace en público. F# las tiene desde su primera versión. Rust y TypeScript las tratan como algo básico. C# ha pasado una década aproximándolas con jerarquías de clases selladas y pattern matching, lo cual funciona — hasta que necesitas combinar dos tipos que no tienen nada que ver entre sí.

```csharp
// El viejo workaround: forzar formas no relacionadas dentro de una jerarquía
public abstract record PaymentResult;
public sealed record Approved(string TransactionId) : PaymentResult;
public sealed record Declined(string Reason) : PaymentResult;
public sealed record RequiresReview(string CaseId) : PaymentResult;
```

Esto está bien. Genuinamente — lo he llevado a producción muchas veces, y seguirá estando bien después de que llegue C# 15. Pero tiene dos modos de fallo que solo aparecen más adelante.

El primero es el que le mordió a mi equipo: alguien añade una cuarta subclase, posiblemente en un ensamblado distinto, y todos los switch "exhaustivos" del código dejan de serlo en silencio. Sin ningún aviso. El compilador no tiene forma de saber que la jerarquía se suponía completa, porque C# nunca ha tenido forma de decirlo.

El segundo es más sutil: el workaround solo funciona cuando los casos plausiblemente *son* una familia. En el momento en que quieres un valor que sea o un `string` o una `Exception`, o un `int` o un `IEnumerable<T>`, la herencia no tiene nada que ofrecer. Terminas con `object` y comprobaciones de tipo en tiempo de ejecución, y el sistema de tipos se despide.

## Union Types: la sintaxis real

Una unión declara un conjunto fijo y cerrado de tipos de caso con la palabra clave `union`. Los tipos de caso no necesitan estar relacionados entre sí de ninguna manera:

```csharp
public record class Cat(string Name);
public record class Dog(string Name);
public record class Bird(string Name);

public union Pet(Cat, Dog, Bird);
```

Esa última línea es toda la función. `Pet` no es una clase base, y `Cat` no sabe que `Pet` existe. La unión compone tipos existentes en un conjunto cerrado de alternativas, y el compilador proporciona conversiones implícitas desde cada tipo de caso, de modo que la asignación se lee como uno esperaría:

```csharp
Pet pet = new Dog("Rex");
```

La recompensa está en el `switch`. Las expresiones sobre una unión se comprueban por exhaustividad a través de todos los tipos de caso — sin descarte `_`, sin brazo `default`, sin brecha silenciosa:

```csharp
string name = pet switch
{
    Dog d => d.Name,
    Cat c => c.Name,
    Bird b => b.Name,
    // Elimina cualquier brazo y el compilador marca el switch como no exhaustivo.
};
```

Esta es la diferencia de comportamiento que importa. Con el workaround de jerarquía, la exhaustividad era una convención que mantenías a mano y esperabas que nadie rompiera. Con una unión, es estructural — el conjunto de casos forma parte del tipo, y el compilador lo hace cumplir en cada switch, en cada archivo, para siempre.

## El resultado de pago, hecho correctamente

Volviendo a mi pasarela. Con union types, el resultado de tres formas se convierte en:

```csharp
public record class Approved(string TransactionId);
public record class Declined(string Reason);
public record class RequiresReview(string CaseId);

public union PaymentResult(Approved, Declined, RequiresReview);
```

Puedes adjuntar miembros auxiliares directamente en el cuerpo de la unión — útil para lógica que pertenece al tipo en lugar de copiarse y pegarse en cada punto de llamada:

```csharp
public union PaymentResult(Approved, Declined, RequiresReview)
{
    public bool NeedsHumanAttention => Value switch
    {
        RequiresReview => true,
        _ => false
    };
}
```

Y consumirla se parece exactamente al pattern matching que ya escribes, menos el brazo en el que nunca confiaste del todo:

```csharp
PaymentResult result = ProcessPayment(order);

string message = result switch
{
    Approved a => $"Payment {a.TransactionId} confirmed.",
    Declined d => $"Payment declined: {d.Reason}",
    RequiresReview r => $"Case {r.CaseId} flagged for manual review.",
};
```

Sin clase base. Sin miembros compartidos impuestos a tipos que no los necesitan. Sin brazo `default` tragándose en silencio el caso para el que nadie escribió un manejador. Cuando llegue el inevitable cuarto caso — `Refunded`, siempre es `Refunded` — todos los switch del código dejan de compilar hasta que alguien lo maneje. Eso no es un inconveniente. Esa es la función.

## La trampa: cómo almacenan realmente los datos las uniones

Aquí está la parte que los posts de anuncio tienden a enterrar. En la preview actual, una instancia de unión almacena su contenido como una única referencia `object?` internamente, y los tipos de valor se boxean para encajar en ella. El [artículo técnico del propio blog de .NET](https://devblogs.microsoft.com/dotnet/csharp-15-union-types/) es claro al respecto. `Pet` de arriba no te cuesta nada extra porque `Cat`, `Dog` y `Bird` ya son tipos de referencia — pero una unión sobre `int` y `bool` boxea ambos, en cada asignación.

Eso convierte a las uniones en una mala opción para los caminos calientes donde recurrirías a un `struct` específicamente para evitar asignaciones — un bucle estrecho clasificando millones de resultados numéricos, por ejemplo. Para tipos de ámbito de petición como `PaymentResult`, una asignación por pago es ruido y no deberías pensarlo dos veces. Sabe en cuál de las dos situaciones estás antes de elegir una unión como sustituto de un `readonly struct`, porque no lo es.

También hay un vacío en forma de null del que conviene ser consciente: el valor por defecto de una unión tiene un `Value` igual a `null`, que no coincidirá con ninguno de tus brazos de tipo de caso. Si una unión puede quedar sin inicializar en un campo o un array, añade un brazo `null` explícito o protégete contra ello — la comprobación de exhaustividad no puede cubrir un estado que no es uno de los casos declarados.

## Jerarquías cerradas: la otra mitad de la respuesta

Las uniones sirven para combinar tipos no relacionados. Las jerarquías cerradas resuelven el caso opuesto: tipos que *sí* comparten una relación de herencia real, donde lo que faltaba era decirle al compilador que la familia está completa.

```csharp
public closed record class GateState;
public record class Closed : GateState;
public record class Open(float Percent) : GateState;
```

El modificador `closed` significa que la clase solo puede derivarse dentro de su ensamblado declarante — el conjunto de descendientes directos queda fijado en tiempo de compilación. Y una vez que el compilador conoce cada subclase, puede hacer con las jerarquías lo mismo que hace con las uniones:

```csharp
string Describe(GateState state) => state switch
{
    Closed => "closed",
    Open(var percent) => $"{percent}% open",
    // Sin aviso: cada descendiente directo de 'GateState' está manejado.
};
```

Esto es la solución al bug exacto que le mordió a mi pasarela de pago. Si `PaymentResult` hubiera sido un record `closed`, la cuarta subclase habría roto la compilación en lugar de alcanzar la excepción "unreachable" en producción.

Dos detalles que conviene conocer antes de usarlo. Primero, `closed` es implícitamente `abstract`, y no puede combinarse con `sealed`, `static`, ni con un modificador `abstract` explícito — estás declarando cerrada la *jerarquía*, no haciendo instanciable el tipo base. Segundo, el cierre no es transitivo: una subclase no cerrada de una clase cerrada todavía puede derivarse desde cualquier sitio. Si quieres que la exhaustividad se mantenga dos niveles por debajo, marca también `closed` las clases intermedias.

Una arruga de la preview: a partir de la Preview 5, el runtime todavía no incluye `ClosedAttribute`, así que cada proyecto que use el modificador tiene que declarar el atributo él mismo:

```csharp
namespace System.Runtime.CompilerServices;

[AttributeUsage(AttributeTargets.Class, AllowMultiple = false, Inherited = false)]
public sealed class ClosedAttribute : Attribute { }
```

Eso no es un bug que estés esquivando — es una preview de lenguaje que se lanza un poco por delante de su propio soporte en el runtime. Es de esperar que el workaround desaparezca en una preview posterior.

## ¿A cuál recurres?

La distinción es sobre relación, no sobre preferencia:

- **Recurre a una unión** cuando los tipos de caso no están relacionados, o no controlas todos ellos — `string | Exception`, o tres DTOs que ya existen por otras razones y no deberían forzarse dentro de una clase base común.
- **Recurre a una jerarquía cerrada** cuando los casos genuinamente son una familia con comportamiento compartido, y de todas formas habrías escrito una clase base — `GateState`, una jerarquía de nodos AST, una máquina de estados de dominio.

Mi `PaymentResult` funciona como cualquiera de las dos, lo cual resulta ser una prueba útil: si tus hipotéticos casos de unión siguen acumulando miembros compartidos, en realidad estás modelando una jerarquía cerrada y deberías cambiar. Si la clase base de tu jerarquía cerrada se queda vacía para siempre, quería ser una unión.

## La tercera función silenciosa: `unsafe` se redefine

Lejos del foco del pattern matching, C# 15 también inicia un proyecto a varias versiones para cambiar lo que `unsafe` realmente controla. Hoy, el mero hecho de declarar un *tipo* puntero requiere un contexto unsafe, incluso si nunca lo desreferencias. El nuevo modelo liga el requisito a las operaciones que realmente tocan memoria no administrada — porque ahí es donde viven las vulnerabilidades, y eso es lo que un revisor de seguridad necesita encontrar.

Compilando con `<LangVersion>preview</LangVersion>`, esto ya no requiere `unsafe`:

- Declarar un tipo puntero y tomar una dirección con `&`
- La instrucción `fixed` que fija una variable
- Convertir una expresión `stackalloc` a un puntero
- `sizeof` sobre cualquier tipo no administrado

```csharp
int number = 42;
int* pointer = &number;

int[] numbers = [10, 20, 30];
fixed (int* first = numbers)
{
    // Desreferenciar el puntero todavía requiere un contexto unsafe.
}
```

Desreferenciar (`*p`), el acceso a miembros a través de un puntero (`p->member`), la indexación (`p[i]`), y la invocación de punteros a función siguen todos controlados — el objetivo del rediseño es precisamente que estos destaquen mientras las declaraciones inofensivas no lo hacen. El modelo completo va más allá: `unsafe` en un miembro eventualmente significará *requires-unsafe*, trasladando la obligación de auditoría a los llamadores, con una nueva palabra clave `safe` para miembros `extern` y campos de layout explícito que son demostrablemente seguros. Ambas llegan en una preview posterior.

Si mantienes una librería con código de buffers de bajo nivel, sigue esto incluso antes de que sea definitivo. Cambia dónde empiezan y terminan tus bloques `unsafe` en código que actualmente los sobredimensiona solo para declarar una variable puntero.

## ¿Deberías tocar algo de esto hoy?

¿En producción? No. Esto necesita el SDK preview de .NET 11 o Visual Studio 2026 Insiders, `<LangVersion>preview</LangVersion>` en el `.csproj`, y tolerancia a una sintaxis que todavía puede cambiar antes del GA. Los tipos de runtime `UnionAttribute` e `IUnion` solo llegaron en la Preview 5, el workaround de `ClosedAttribute` es un parche por definición, y la propia documentación de Microsoft señala que partes de la [propuesta de uniones](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/union) todavía no están implementadas.

Pero si estás diseñando un tipo de resultado, un payload de evento, o una jerarquía de estados *ahora mismo*, y estás a punto de escribir un `OneOf<A, B, C>` o un workaround más de clase sellada más brazo default — cambia el cálculo. Mantén el workaround delgado. Aíslalo detrás de un tipo que puedas sustituir. La respuesta nativa está a meses, no a años.

## El cuarto caso

Esa pasarela de pago sigue en producción, sigue corriendo la jerarquía de records sellados, sigue cargando el brazo `default` que lanzó la excepción "unreachable" el día en que se añadió `Refunded`. Recibió un manejador adecuado y un post-mortem, y el brazo volvió a ser inalcanzable — creemos.

Cuando .NET 11 llegue a GA en noviembre, una de las primeras pull requests que quiero abrir es la que convierte esa jerarquía en una unión y borra ese brazo. No porque el código esté roto hoy, sino porque prefiero que el compilador me avise del quinto caso antes que otro post-mortem.

Diez años pidiéndolo. Mereció la pena esperar.
