---
title: "GPT-6 Astra para .NET: qué cambia en la API, y dónde el SDK todavía no se ha puesto al día"
summary: "OpenAI lanzó GPT-6 Astra el 3 de septiembre de 2026. Antes de conectarlo a un proyecto .NET, aquí está el contrato real de la API — ventana de contexto, precios, esfuerzo de razonamiento — verificado contra la documentación en vivo, más lo que encontré al instalar el paquete real de OpenAI para NuGet: el cliente estable no puede hacer tool calling de Astra en absoluto, el cliente que sí puede sigue siendo experimental, y los niveles de razonamiento nombrados del SDK se quedan cortos frente a lo que documenta el modelo."
date: "2026-09-06"
tags: ["dotnet", "csharp", "ai", "openai", "chatgpt", "llm", "microsoft-extensions-ai"]
heroImage: "Astra.png"
draft: false
---

![GPT-6 Astra para .NET: qué cambia en la API, y dónde el SDK todavía no se ha puesto al día – por Adrian Bailador Panero](Astra.png)

OpenAI lanzó GPT-6 Astra el 3 de septiembre de 2026 — descrito como un "nuevo nivel de capacidad" para uso de ordenador, navegación, programación y trabajo agéntico de larga duración. Se está desplegando por fases: primero a un conjunto limitado de empresas dentro del programa de ciberseguridad Daybreak de OpenAI, luego a ChatGPT Plus/Pro/Business/Enterprise, la API de OpenAI, Microsoft Foundry (Azure), y AWS Bedrock.

Los posts de anuncio no te dicen qué se rompe de verdad cuando apuntas tu código .NET a un nuevo model ID. Así que hice lo que hice con [Claude Fable 5](/blog/67-claude-fable-5-dotnet-evaluation) unas semanas antes: verifiqué el contrato real de la API del modelo contra la documentación en vivo de OpenAI, luego instalé el paquete real `OpenAI` de NuGet (versión 2.13.0, sea lo que sea que `dotnet add package OpenAI` dé hoy) e inspeccioné lo que realmente expone, en lugar de fiarme del ejemplo de código de un post de blog. La brecha entre ambos resultó ser la parte más útil de este post.

## Código

Los tres ejemplos de abajo son ejecutables de principio a fin en un repositorio complementario: [gpt-6-astra-dotnet](https://github.com/AdrianBailador/gpt-6-astra-dotnet) — un modo por cada forma de cliente (`chat`, `meai`, `responses`), mismo prompt en los tres. `meai` también fija el esfuerzo de razonamiento a través de la abstracción de más alto nivel cubierta más adelante en este post, así que no es una comparación estrictamente equivalente con las otras dos; el README del repositorio dice exactamente qué ejecuta cada modo.

## Qué hay realmente en el modelo

El model ID es `gpt-6-astra`. La ventana de contexto es de 1.050.000 tokens, la salida máxima es de 128.000 — dejando aproximadamente 922.000 para la entrada, aunque eso es mi resta, no una cifra que OpenAI afirme explícitamente. La entrada acepta texto e imágenes; la salida es solo texto. La fecha de corte de conocimiento es el 30 de abril de 2026. Es accesible a través de Chat Completions, Responses y Batch, con streaming, structured outputs, entrada de imagen y prompt caching soportados en todas partes. El esfuerzo de razonamiento acepta cinco valores: `low`, `medium`, `high`, `xhigh`, `max`.

### Precios, según la página de precios en vivo

![Precios de la API de GPT-6 Astra por 1M de tokens: $10 entrada, $1 entrada cacheada, $12.50 escrituras de caché, $50 salida](pricing.png)

Las peticiones que superan los 272K tokens de entrada se facturan al doble de la tarifa de entrada/caché y 1,5 veces la tarifa de salida para toda la petición — no solo el exceso. Batch y Flex funcionan ambos al 50% de las tarifas estándar. También hay un modo Fast, con precio al doble de las tarifas aplicables — la documentación se compromete con el precio, no con una aceleración concreta, así que yo tampoco voy a inventarme una.

## Llamarlo desde .NET: dos caminos, uno de ellos experimental

`dotnet add package OpenAI` instala actualmente la 2.13.0. Expone GPT-6 Astra a través de dos clientes distintos, y solo uno de ellos está disponible sin acogerte a una API experimental.

### El camino estable: Chat Completions

`OpenAI.Chat.ChatClient` no lleva ningún atributo experimental — ha sido el camino de producción durante bastante tiempo, y GPT-6 Astra funciona a través de él como cualquier otro modelo de chat:

```csharp
using OpenAI.Chat;

ChatClient client = new("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"));

ChatCompletion completion = await client.CompleteChatAsync(
    [new UserChatMessage("Refactor the DbContext lifetime across every endpoint in this project.")],
    new ChatCompletionOptions
    {
        ReasoningEffortLevel = ChatReasoningEffortLevel.High,
    });

Console.WriteLine(completion.Content[0].Text);
```

Y a través de `Microsoft.Extensions.AI` (un paquete separado, `Microsoft.Extensions.AI.OpenAI`), el puente es igualmente anodino, que es justo el punto si ya estás estandarizado sobre `IChatClient` como describí en [mi post de Microsoft.Extensions.AI](/blog/66-microsoft-extensions-ai-ichatclient):

```csharp
using OpenAI.Chat;
using Microsoft.Extensions.AI;

IChatClient client = new ChatClient("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"))
    .AsIChatClient();

var response = await client.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.");

Console.WriteLine(response);
```

`OpenAIClientExtensions.AsIChatClient(this ChatClient)` tampoco tiene ningún atributo `[Experimental]`. Esta es la forma a la que recurrir mientras Astra se limite a responder preguntas, sin llamar a ninguna tool.

Un detalle de empaquetado que vale la pena conocer antes de añadir ambos: `Microsoft.Extensions.AI.OpenAI` 10.9.0 declara una dependencia de `OpenAI >= 2.12.0 && < 2.13.0`. `dotnet add package OpenAI` por sí solo resuelve a 2.13.0, un patch fuera de ese rango — añade ambos paquetes de la forma ingenua y obtendrás un warning `NU1608` sobre una versión fuera del rango de la dependencia. Sigue restaurando y compilando, pero merece la pena fijar la versión de `OpenAI` explícitamente si quieres un log de restore limpio.

Esa advertencia sobre no llamar a tools no es menor. Las propias notas de la versión de Astra de OpenAI lo dicen sin rodeos: el tool calling requiere la Responses API, y si ya estás llamando a tools a través de Chat Completions contra otro modelo, hay una guía de migración dedicada para mover eso a Responses. Para Astra en concreto, function calling, web search, file search, code interpreter, computer use y MCP viven todos en el cliente que sigue vetado detrás de `OPENAI001` — el cliente estable responde preguntas, el experimental es donde realmente vive el comportamiento agéntico.

### El camino experimental: Responses API

`OpenAI.Responses.ResponsesClient`, la clase entera, está marcada `[Experimental("OPENAI001")]`. Eso no es un warning perdido en un método suelto; intenta instanciarla y el compilador te detiene en seco hasta que suprimas el diagnóstico:

```csharp
#pragma warning disable OPENAI001
using OpenAI.Responses;

ResponsesClient client = new(Environment.GetEnvironmentVariable("OPENAI_API_KEY"));

ResponseResult result = await client.CreateResponseAsync(
    "gpt-6-astra",
    "Refactor the DbContext lifetime across every endpoint in this project.",
    previousResponseId: null);

Console.WriteLine(result.GetOutputText());
```

Para cualquier cosa más allá del sobrecargado de conveniencia de tres strings (tools, opciones de razonamiento, structured output), construyes un `CreateResponseOptions` (no `ResponseCreationOptions`, que es lo que yo habría adivinado a partir de la prosa de la propia documentación antes de verificarlo):

```csharp
ResponseResult result = await client.CreateResponseAsync(new CreateResponseOptions
{
    Model = "gpt-6-astra",
    InputItems = { ResponseItem.CreateUserMessageItem("Refactor the DbContext lifetime across every endpoint in this project.") },
    ReasoningOptions = new ResponseReasoningOptions
    {
        ReasoningEffortLevel = ResponseReasoningEffortLevel.High,
    },
});
```

El mismo paquete `Microsoft.Extensions.AI.OpenAI` también publica `AsIChatClient(this ResponsesClient, string)` — y ese también es `[Experimental("OPENAI001")]`, de forma consistente.

## La brecha: los niveles de razonamiento nombrados se quedan en `High`

Esta es la parte que merece la pena conocer antes de planificar en torno a ella. Los valores documentados de `reasoning.effort` de GPT-6 Astra son `low`, `medium`, `high`, `xhigh`, `max` — y, vale la pena señalarlo por separado, Astra explícitamente *no* acepta `none`. Es una pequeña ironía dado lo que viene a continuación: ambos enums de conveniencia del SDK de .NET (`ChatReasoningEffortLevel` para Chat Completions, `ResponseReasoningEffortLevel` para Responses) exponen exactamente cinco miembros estáticos cada uno en la 2.13.0: `None`, `Minimal`, `Low`, `Medium`, `High`. El único valor nombrado al que es más rápido recurrir por costumbre es precisamente el valor que este modelo rechazará.

Ni `xhigh` ni `max` existen como miembro nombrado en ninguno de los dos tipos — pero eso no significa que el SDK de .NET no pueda enviarlos, solo que todavía no les ha dado nombre. Ambos tipos son envoltorios de string extensibles en lugar de enums C# reales, cada uno con un constructor `string` público, y encontré prueba directa de que el envoltorio está pensado para llevar exactamente esto: la propia integración de OpenAI de `Microsoft.Extensions.AI` ya lo hace internamente. `Microsoft.Extensions.AI.Abstractions` 10.9.0 define `ReasoningEffort` como `None`, `Low`, `Medium`, `High`, `ExtraHigh` en `ChatOptions.Reasoning`, y el mapeo dentro de `Microsoft.Extensions.AI.OpenAI` 10.9.0 envía `ExtraHigh` como `new ChatReasoningEffortLevel("xhigh")` — confirmé que la cadena literal UTF-16 `"xhigh"` está embebida en la DLL real 10.9.0 que tengo fijada en el repositorio complementario, no solo en una muestra más nueva de la rama `main` de GitHub. Así que esto funciona en la capa `IChatClient` sin escribir el string en crudo tú mismo:

```csharp
IChatClient client = new ChatClient("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"))
    .AsIChatClient();

var response = await client.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.",
    new ChatOptions { Reasoning = new ReasoningOptions { Effort = ReasoningEffort.ExtraHigh } });
```

`ReasoningEffort` se queda en `ExtraHigh`, eso sí — no hay equivalente a nivel de abstracción para `max`. Para alcanzar ese valor, o para usar `xhigh`/`max` directamente contra los tipos del SDK en crudo, vuelves a construir el string tú mismo:

```csharp
ReasoningEffortLevel = new ChatReasoningEffortLevel("max"),
```

Lo que no he hecho es disparar eso contra un endpoint real de GPT-6 Astra en producción para confirmar que la API acepta `max` de vuelta con un 200 en lugar de un error de validación. Confirmar que el SDK está dispuesto a *enviar* un string arbitrario y confirmar que Astra está dispuesto a *aceptarlo* son dos afirmaciones distintas, y solo la primera está verificada aquí. Si lo probáis antes de que yo haga seguimiento, me gustaría saberlo de verdad.

## Lo que sigue abierto

Todo lo anterior (las especificaciones del modelo, la tarjeta de precios, los nombres de clase, el atributo `[Experimental]`, el string `"xhigh"` embebido en la DLL publicada de `Microsoft.Extensions.AI.OpenAI`) está verificado contra la documentación en vivo y la superficie compilada real del SDK, no contra el post de anuncio ni el fragmento de blog de otra persona. Lo que todavía no está verificado: si la API de GPT-6 Astra realmente acepta `max` de vuelta con un 200, y una tarea real ejecutada a través de `high` frente a `xhigh` mediante el cliente experimental Responses para ver si el esfuerzo extra merece el coste de tokens al doble en una carga de trabajo .NET real — el mismo seguimiento que todavía debo del post de Fable 5. Esa comparación es lo siguiente, en cuanto GPT-6 Astra salga del despliegue por fases y sea accesible sin una invitación a Daybreak.
