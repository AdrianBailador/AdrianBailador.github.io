---
title: "Claude Fable 5 para .NET: qué cambia realmente en la API, y cuánto cuesta"
summary: "Fable 5 es el modelo más capaz de Anthropic, con un precio por encima de Opus 5, con thinking que no se puede desactivar y 30 días de retención de datos como requisito obligatorio. Antes de decidir si tiene sitio en un stack .NET, aquí está exactamente qué cambia en la forma de la petición — verificado contra la documentación en vivo de Anthropic y el propio código fuente del SDK de C# — y cómo conectarlo, tanto con el SDK en crudo como a través de Microsoft.Extensions.AI."
date: "2026-08-12"
tags: ["dotnet", "csharp", "ai", "anthropic", "claude", "llm", "microsoft-extensions-ai"]
draft: true
---

Un par de semanas después de escribir sobre [Microsoft.Extensions.AI e `IChatClient`](/blog/microsoft-extensions-ai-ichatclient), Anthropic lanzó Claude Fable 5, su modelo más capaz entre los de disponibilidad amplia, por encima de Opus 5 tanto en precio como en superficie de API. No es una revisión de Opus que puedas enchufar con un simple cambio de cadena: tres de sus reglas de forma de petición son restricciones estrictas, no parámetros de ajuste, y equivocarte en ellas te da un 400, no un warning.

Antes de conectar nada a un proyecto .NET, quería el contrato real, no el post de anuncio del blog. Todo lo que sigue está verificado contra la documentación actual de modelos de Anthropic y, para los detalles específicos de C#, contra el propio código fuente de `anthropic-sdk-csharp`, no solo su README. Todavía no he hecho una comparación directa de coste/calidad contra Opus 5 o Sonnet 5; eso es un seguimiento para cuando tenga una carga de trabajo que merezca la pena cronometrar correctamente. Este artículo es el contrato de API y la ruta de integración en .NET: lo que es cierto ahora mismo, no un veredicto sobre si merece el precio para tu carga de trabajo.

## Qué es realmente diferente en Fable 5

**El thinking está siempre activo, y no puedes desactivarlo.** Cualquier otro modelo actual de Claude te permite desactivar el thinking o ejecutarlo de forma adaptativa. Fable 5 no tiene ese interruptor: omite el parámetro `thinking` y piensa igualmente; envía `{"type": "disabled"}` y la API lo rechaza con un 400, en cualquier nivel de esfuerzo. Controlas la *profundidad*, no el *si*, vía `output_config.effort` (de `low` a `max`).

**Nunca ves el razonamiento en crudo.** Fable 5 devuelve bloques `thinking` como cualquier otro modelo actual, pero la cadena de pensamiento en sí nunca se expone: `display: "summarized"` te da una paráfrasis, y el valor por defecto (`"omitted"`) transmite un bloque `thinking` con texto vacío. Si tu producto muestra el razonamiento a los usuarios por confianza o depuración, eso es una brecha de comportamiento sobre la que diseñar, no un ajuste de configuración.

**30 días de retención de datos es obligatorio.** Fable 5 no está disponible bajo cero retención de datos. Si tu organización está configurada para ZDR, cada petición devuelve `400 invalid_request_error`, un mensaje que se lee como un problema del payload pero en realidad es una configuración a nivel de cuenta, que merece la pena comprobar antes de gastar tiempo depurando tu JSON.

La ventana de contexto es de 1M tokens: el máximo *es* el valor por defecto, no necesita cabecera beta. La salida máxima es 128K, igual que Opus 5.

### Precios, verificados contra la página de precios en vivo

| | Sonnet 5 | Opus 5 | Fable 5 |
|---|---|---|---|
| Entrada por MTok | $2 | $5 | $10 |
| Salida por MTok | $10 | $25 | $50 |
| Ventana de contexto | 1M | 1M (por defecto y máximo) | 1M (por defecto y máximo) |
| Salida máxima | 128K | 128K | 128K |
| Thinking | Adaptativo, activo por defecto | Activo por defecto; se puede desactivar con esfuerzo ≤ `high` | Siempre activo, no se puede desactivar |
| Retención de datos | Configuración estándar de la organización | Configuración estándar de la organización | Mínimo 30 días obligatorio |

Una corrección sobre lo que originalmente asumí: el precio de $2/$10 de Sonnet 5 se marcó internamente como una tarifa introductoria con caducidad prevista el 2026-08-31. La página de precios actual de Anthropic dice explícitamente que la subida programada a $3/$15 **no va a ocurrir**: $2/$10 es la tarifa permanente. Merece la pena saberlo antes de presupuestar en torno a una subida de precio que no va a llegar.

Fable 5 es directamente el doble de Opus 5 tanto en entrada como en salida. Ese es el número que hay que sopesar frente a lo que te compre el thinking siempre activo y los turnos más largos en una tarea concreta, que es exactamente la comparación para la que quiero números reales antes de escribir la mitad de "merece la pena" de este artículo.

## Llamándolo desde C#

### SDK en crudo

El paquete NuGet oficial `Anthropic` maneja Fable 5 como cualquier otro modelo en la ruta beta de Messages: las diferencias están en lo que *no* configuras. Omite `thinking` por completo (se ejecuta adaptativo por defecto), fija `effort` para controlar la profundidad, y comprueba siempre `StopReason` antes de tocar `response.Content`, porque los clasificadores de seguridad de Fable 5 pueden rechazar una petición directamente.

La forma de fallback de abajo está copiada del propio `examples/FallbacksExample/Program.cs` del SDK, incluido el alias `Messages::`, que existe porque `Model` vive en `Anthropic.Models.Messages` mientras que la llamada beta necesita `Anthropic.Models.Beta.Messages` en el ámbito, y los dos colisionan:

```csharp
using Anthropic;
using Anthropic.Models.Beta;
using Anthropic.Models.Beta.Messages;
using Messages = Anthropic.Models.Messages;

AnthropicClient client = new();

BetaMessage response = await client.Beta.Messages.Create(new()
{
    Model = Messages::Model.ClaudeFable5,
    MaxTokens = 16000,
    OutputConfig = new BetaOutputConfig { Effort = Effort.High },
    Betas = [AnthropicBeta.ServerSideFallback2026_07_01],
    Fallbacks = new([new(Messages::Model.ClaudeOpus4_8)]),
    Messages =
    [
        new() { Role = Role.User, Content = "Refactor the DbContext lifetime across every endpoint in this project." }
    ],
});

if (response.StopReason == "refusal" && response.StopDetails is { } details)
{
    Console.WriteLine($"Declined — category: {details.Category}");
}
else
{
    foreach (var text in response.Content.Select(b => b.Value).OfType<BetaTextBlock>())
        Console.WriteLine(text.Text);
}
```

La línea `Fallbacks` importa más de lo que parece. Los clasificadores de Fable 5 apuntan específicamente a contenido de biología de investigación y ciberseguridad, pero trabajo legítimo adyacente (herramientas de seguridad, código de ciencias de la vida) puede disparar un falso positivo. Sin un fallback configurado, eso es una petición muerta; con él, una llamada rechazada se vuelve a servir en silencio por Opus 4.8 dentro del mismo round trip, y `response.Model` te dice quién respondió realmente.

### A través de Microsoft.Extensions.AI

Si ya estás en la abstracción `IChatClient` de mi último artículo, el SDK incluye el puente directamente: no se necesita ningún paquete separado más allá de `Microsoft.Extensions.AI` (el concreto, no `.Abstractions`) junto con el paquete base `Anthropic`. Este fragmento es el propio `examples/ChatClientExample/Program.cs` del SDK, ajustado para apuntar a Fable 5:

```csharp
using Anthropic;
using Microsoft.Extensions.AI;

IChatClient chatClient = new AnthropicClient()
    .AsIChatClient("claude-fable-5")
    .AsBuilder()
    .UseFunctionInvocation()
    .Build();

var response = await chatClient.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.");

Console.WriteLine(response);
```

Dos cosas merece la pena saber antes de recurrir a esto en código de producción. Primero, `AsIChatClient` está declarado *dentro* del namespace `Microsoft.Extensions.AI` a propósito, como un método de extensión sobre `IAnthropicClient`, de modo que se activa en el momento en que tienes ese `using` en el ámbito, con el mismo registro de DI y la misma pipeline de middleware que cualquier otro proveedor. Segundo, en el código fuente del SDK actualmente está detrás de `#pragma warning disable MEAI001`, el diagnóstico que Microsoft usa para marcar la superficie experimental de `Microsoft.Extensions.AI`. Funciona, y es la forma a la que recurriría para mantener los call sites idénticos entre Sonnet, Opus y Fable, pero trátalo como API no estable todavía: espera que se mueva antes de que sea una garantía `1.0`, y fija la versión del SDK si dependes de ella.

## Qué queda abierto

Los hechos de precios y de contrato de API de arriba están verificados, no asumidos. Lo que todavía no está en este artículo es una comparación real de coste/calidad: cuánto compra de verdad el thinking siempre activo y los turnos más largos de Fable 5 en una tarea genuina de .NET frente a Opus 5 con esfuerzo `xhigh` o Sonnet 5, con el mismo prompt, con números reales. Esa es la pieza que merece la pena ejecutar correctamente en lugar de adivinar, y es lo siguiente.
