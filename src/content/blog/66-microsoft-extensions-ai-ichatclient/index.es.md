---
title: "Microsoft.Extensions.AI: una sola interfaz IChatClient, cualquier proveedor de LLM"
summary: "Cada SDK de proveedor — OpenAI, Azure OpenAI, Ollama, Anthropic — tiene su propio cliente, sus propios tipos de mensaje, su propia forma de hacer tool calling. Microsoft.Extensions.AI reduce todo eso a una única interfaz IChatClient, con middleware compatible con DI para caché, telemetría e invocación de funciones ya integrado. Así es como funciona realmente la abstracción."
date: "2026-07-29"
tags: ["dotnet", "csharp", "ai", "microsoft-extensions-ai", "llm", "dependency-injection", "aspnetcore"]
heroImage: "Microsoft.Extensions.AI.png"
---

![Microsoft.Extensions.AI: una sola interfaz IChatClient, cualquier proveedor de LLM – por Adrian Bailador Panero](Microsoft.Extensions.AI.png)

Hace un tiempo construí una API de búsqueda semántica sobre llamadas en crudo a embeddings de OpenAI, y unos meses después un asistente local-first sobre Ollama. Ambos proyectos necesitaban las mismas cosas: enviar mensajes, recibir una respuesta, a veces transmitirla en streaming, a veces dejar que el modelo llame a una función. Ambos proyectos terminaron con código completamente distinto para hacerlo, porque `OpenAIClient` y `OllamaApiClient` no comparten forma. Cambiar de proveedor más adelante (dev en Ollama, staging en Azure OpenAI, un fallback a Anthropic) significaba reescribir los call sites, no cambiar un valor de configuración.

Ese es exactamente el problema que `Microsoft.Extensions.AI` (MEAI) existe para cerrar. No es un SDK nuevo que compite con los SDKs de los proveedores: es una interfaz delgada, agnóstica del proveedor, que se sitúa delante de ellos, más un conjunto de componentes de middleware compatibles con DI (caché, logging, telemetría, invocación automática de herramientas) que funcionan de forma idéntica sin importar qué modelo responda al otro lado.

## Código

Los ejemplos de este artículo son ejecutables de principio a fin en un repositorio complementario: [MicrosoftExtensionsAiDotnet](https://github.com/AdrianBailador/MicrosoftExtensionsAiDotnet) — una minimal API contra un modelo local de Ollama, sin necesidad de claves de API, con un endpoint por cada sección de abajo (caché, streaming, clientes con clave, tool calling, estado de conversación).

## Dos paquetes, tres interfaces

`Microsoft.Extensions.AI.Abstractions` define los contratos y nada más: `IChatClient`, `IEmbeddingGenerator<TInput,TEmbedding>`, y el experimental `IImageGenerator`. Los autores de librerías implementan contra este paquete: es lo que un SDK de proveedor necesita para conectarse al ecosistema.

`Microsoft.Extensions.AI` es el paquete que referencia tu aplicación. Incorpora las abstracciones y añade la parte útil: la pipeline de middleware, las extensiones de registro de DI, y la maquinaria automática de function-calling.

```bash
dotnet add package Microsoft.Extensions.AI
dotnet add package Microsoft.Extensions.AI.Ollama    # o .OpenAI, o la extensión del SDK de Azure
```

Cada proveedor que se conecta (OpenAI, Azure OpenAI, Azure AI Inference, Ollama vía `OllamaSharp`) expone un `IChatClient` y/o `IEmbeddingGenerator` para la misma abstracción. Cambia el constructor, mantén cada call site.

## IChatClient: envía mensajes, recibe una respuesta

En su forma más simple, esta es toda la superficie:

```csharp
using Microsoft.Extensions.AI;
using OllamaSharp;

IChatClient client = new OllamaApiClient(new Uri("http://localhost:11434/"), "phi3:mini");

Console.WriteLine(await client.GetResponseAsync("What is AI?"));
```

Las conversaciones reales son una lista de `ChatMessage`, y la respuesta vuelve con los mensajes que generó el modelo añadidos al final; esos los realimentas en el siguiente turno:

```csharp
List<ChatMessage> history = [];
while (true)
{
    Console.Write("Q: ");
    history.Add(new(ChatRole.User, Console.ReadLine()!));

    ChatResponse response = await client.GetResponseAsync(history);
    Console.WriteLine(response);

    history.AddMessages(response); // añade la respuesta del asistente al historial
}
```

El streaming tiene la misma forma, solo que es un `IAsyncEnumerable<ChatResponseUpdate>` en lugar de un único `ChatResponse`; el ajuste natural para el `await foreach` que C# tiene desde que llegó `IAsyncEnumerable<T>`:

```csharp
await foreach (ChatResponseUpdate update in client.GetStreamingResponseAsync("What is AI?"))
{
    Console.Write(update);
}
```

Nada de esto es específico de un proveedor. Apunta `client` a `OllamaApiClient`, `AzureOpenAIClient.AsChatClient(...)`, o un wrapper de Anthropic, y cada línea de arriba queda igual.

## El valor real: middleware que no tienes que escribir

Cualquier app real necesita más que "llamar al modelo". Necesita caché para que prompts idénticos no vuelvan a golpear una API de pago, telemetría para poder ver latencia y conteo de tokens en tu stack de observabilidad, y a menudo invocación automática de herramientas. MEAI envía los tres como decoradores sobre `IChatClient`, compuestos con un builder fluido:

```csharp
IChatClient client = new ChatClientBuilder(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache(new MemoryDistributedCache(Options.Create(new MemoryDistributedCacheOptions())))
    .UseFunctionInvocation()
    .UseOpenTelemetry(sourceName: "MyApp.Chat", configure: c => c.EnableSensitiveData = true)
    .Build();
```

Cada llamada `Use*` envuelve al cliente anterior: `DistributedCachingChatClient` alrededor de `FunctionInvokingChatClient` alrededor de `OpenTelemetryChatClient` alrededor de tu proveedor real. El orden importa: la capa más externa ve la petición primero. Pon la caché fuera de la invocación de funciones y una respuesta cacheada se saltará por completo cualquier re-ejecución de llamadas a herramientas; ponla dentro y estarías cacheando antes de que las herramientas siquiera se ejecuten. Para la mayoría de apps, caché en la capa más externa, telemetría en la más interna: quieres *ver* cada llamada real al modelo, pero no quieres pagar por, ni esperar a, las que una caché ya respondió.

Este es precisamente el patrón que este blog ha usado para [HybridCache](/blog/61-hybrid-cache-dotnet) y [rate limiting](/blog/52-supabase-rate-limiting): envolver una preocupación transversal alrededor de una llamada que no quieres reimplementar en cada call site, una sola vez, en una pipeline.

## Conectándolo a DI

Para una app de ASP.NET Core, registra la pipeline una vez con `AddChatClient` y resuelve `IChatClient` en cualquier parte:

```csharp
builder.Services.AddDistributedMemoryCache();
builder.Services.AddChatClient(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache()
    .UseOpenTelemetry();

// En cualquier otro lugar de la app
public class SupportEndpoint(IChatClient chatClient)
{
    public Task<ChatResponse> Handle(string question) => chatClient.GetResponseAsync(question);
}
```

Si necesitas más de un modelo en la misma app (uno barato y rápido para clasificación, otro más potente para generación), `AddKeyedChatClient` registra cada uno bajo una clave, resuelta con `[FromKeyedServices("classifier")]` o `IServiceProvider.GetRequiredKeyedService<IChatClient>("classifier")`, el mismo patrón de DI con clave que .NET 8 introdujo en todas partes.

## Tool calling sin escribir tú mismo el bucle

El function/tool calling solía significar: describir a mano el esquema de tu función, parsear la respuesta de function-call del modelo, invocar el método, serializar el resultado de vuelta en la conversación, repetir hasta que el modelo deje de preguntar. `UseFunctionInvocation()` colapsa todo ese bucle:

```csharp
string GetCurrentWeather() => Random.Shared.NextDouble() > 0.5 ? "It's sunny" : "It's raining";

IChatClient client = new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1")
    .AsBuilder()
    .UseFunctionInvocation()
    .Build();

ChatOptions options = new() { Tools = [AIFunctionFactory.Create(GetCurrentWeather)] };

await foreach (var update in client.GetStreamingResponseAsync("Should I wear a rain coat?", options))
{
    Console.Write(update);
}
```

`AIFunctionFactory.Create` reflexiona sobre el método (nombre, parámetros, doc comments si los hay) y construye la descripción del esquema que el modelo necesita. Cuando el modelo decide llamar a `GetCurrentWeather`, `FunctionInvokingChatClient` lo invoca, realimenta el resultado, y solo te devuelve el control una vez que el modelo ha producido su respuesta real. Nunca ves el mensaje intermedio de function-call a menos que vayas a buscarlo expresamente.

Este es también el punto de entrada para las [herramientas MCP](/blog/41-MCP) dentro de un `IChatClient`: un `McpClientTool` de un servidor Model Context Protocol implementa el mismo contrato `AIFunction`, así que una herramienta expuesta vía MCP y un método local de C# conviven en exactamente la misma lista `Tools`.

> **Una nota rápida sobre las salidas estructuradas.** El tool calling consigue que el modelo invoque *tu* código; la salida estructurada consigue que la *respuesta final* del modelo vuelva como tu tipo en lugar de prosa que luego tienes que desentrañar con una regex. `Microsoft.Extensions.AI` lo entrega como `GetResponseAsync<T>`, un método de extensión que acepta un record o una class y devuelve un `ChatResponse<T>`:
>
> ```csharp
> record TicketClassification(string Category, string Priority, string Summary);
>
> ChatResponse<TicketClassification> response =
>     await chatClient.GetResponseAsync<TicketClassification>(
>         $"Classify this support ticket: {ticketBody}");
>
> Console.WriteLine(response.Result.Category); // fuertemente tipado, sin parseo manual de JSON
> ```
>
> Por debajo, esto construye un esquema JSON a partir de `T` y lo fija en `ChatOptions.ResponseFormat` vía `ChatResponseFormat.ForJsonSchema`, y luego deserializa el resultado por ti. El parámetro opcional `useJsonSchemaResponseFormat` (por defecto `true`) es lo que decide si ese esquema se entrega al modo de salida estructurada nativo del proveedor (el modelo queda restringido a emitir JSON válido para tu forma) o si MEAI recurre a pedirlo amablemente vía el prompt para proveedores que no soportan salida restringida por esquema. Esta es la pieza que convierte "parsear el texto del modelo y confiar" en una llamada C# normal y tipada, y es a lo que la mayoría de gente recurre con `Microsoft.Extensions.AI` en producción una vez que la demo de chat funciona.

## Escribiendo tu propio middleware

Los métodos `Use*` no están tratados como caso especial dentro de la librería: son el mismo punto de extensibilidad que puedes usar tú mismo, vía `DelegatingChatClient`:

```csharp
public sealed class RateLimitingChatClient(IChatClient inner, RateLimiter limiter)
    : DelegatingChatClient(inner)
{
    public override async Task<ChatResponse> GetResponseAsync(
        IEnumerable<ChatMessage> messages, ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        using var lease = await limiter.AcquireAsync(1, cancellationToken);
        if (!lease.IsAcquired)
            throw new InvalidOperationException("Rate limit exceeded.");

        return await base.GetResponseAsync(messages, options, cancellationToken);
    }
}
```

`DelegatingChatClient` reenvía todo por defecto; tú solo sobrescribes lo que necesitas cambiar. Empaquétalo como una extensión `Use*` sobre `ChatClientBuilder` y se compone con el middleware integrado exactamente igual que lo hace `UseOpenTelemetry`.

## Historial sin estado vs. conversaciones con estado

No todos los proveedores funcionan igual por debajo, y `IChatClient` está construido deliberadamente para cubrir ambos casos. Los servicios sin estado (la mayoría de modelos autohospedados) necesitan que se reenvíe el historial completo de mensajes en cada llamada: ese es el patrón `history.AddMessages(response)` de arriba. Los servicios con estado (algunas APIs hospedadas soportan estado de hilo/conversación en el servidor) te permiten pasar un `ChatOptions.ConversationId` en su lugar y evitar reenviar el historial:

```csharp
ChatOptions options = new() { ConversationId = "conversation-123" };
var response = await client.GetResponseAsync(new(ChatRole.User, "Continue where we left off"), options);
```

Si no sabes con qué tipo de servicio estás hablando, comprueba `ChatResponse.ConversationId` después de la primera llamada: si está fijado, cambia al patrón basado en ID y deja de reenviar el historial; si es null, sigue acumulando mensajes tú mismo.

## Lo que esto no sustituye

MEAI es una capa de abstracción, no un framework de orquestación. No te da agentes, planificación, ni grafos de razonamiento multi-paso; eso es [Semantic Kernel](https://github.com/microsoft/semantic-kernel) o el Microsoft Agent Framework, ambos construidos ahora *sobre* `IChatClient` en lugar de definir su propia abstracción de cliente. Si ya tienes un bucle de agente como el del [post de la pipeline de Uncle Bob](/blog/62-unclebob-agent-pipeline-dotnet), MEAI es lo que pondrías debajo para que el bucle no tenga que preocuparse de qué modelo está respondiendo.

Tampoco se detiene en el chat. `IEmbeddingGenerator<string, Embedding<float>>` es la misma idea aplicada a las llamadas de embeddings del [post de búsqueda semántica](/blog/29-Embeddings-and-AI): una sola interfaz, intercambiable entre `OpenAIClient.AsEmbeddingGenerator("text-embedding-3-small")` y un `OllamaEmbeddingGenerator` local. Y la reducción de chat (recortar o resumir el historial una vez que una conversación se alarga, vía `MessageCountingChatReducer` o `SummarizingChatReducer`) también está disponible, aunque todavía marcada como experimental en el momento de escribir esto.

## Conclusión

El problema de la fragmentación nunca fue realmente sobre funcionalidades que faltaran: cada SDK de proveedor ya podía hacer chat, streaming y tool calling. El problema era que "cambiar de proveedor" significaba "reescribir call sites", lo que hacía caro cada experimento y daba a cada decisión de proveedor una sensación de permanencia. `Microsoft.Extensions.AI` arregla eso haciendo lo que `Microsoft.Extensions.*` siempre ha hecho para logging, caché y DI: definir la interfaz una vez, dejar que el ecosistema la implemente, y darte una pipeline de middleware para que las preocupaciones transversales se configuren una vez en lugar de copiarse y pegarse en cada call site. Empieza un proyecto contra `IChatClient` y Ollama en tu portátil; envíalo a producción contra Azure OpenAI sin tocar un solo método que llame al modelo.
