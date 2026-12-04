---
title: "Microsoft.Extensions.AI: Eine IChatClient-Schnittstelle, jeder LLM-Anbieter"
summary: "Jedes Anbieter-SDK — OpenAI, Azure OpenAI, Ollama, Anthropic — hat seinen eigenen Client, eigene Message-Typen, seine eigene Art, Tool Calling zu machen. Microsoft.Extensions.AI fasst das alles hinter einer einzigen IChatClient-Schnittstelle zusammen, mit DI-freundlicher Middleware für Caching, Telemetrie und Funktionsaufrufe gleich mit dabei. So funktioniert die Abstraktion tatsächlich."
date: "2026-07-29"
tags: ["dotnet", "csharp", "ai", "microsoft-extensions-ai", "llm", "dependency-injection", "aspnetcore"]
heroImage: "Microsoft.Extensions.AI.png"
---

![Microsoft.Extensions.AI: Eine IChatClient-Schnittstelle, jeder LLM-Anbieter – von Adrian Bailador Panero](Microsoft.Extensions.AI.png)

Ich habe vor einiger Zeit eine semantische Such-API auf rohen OpenAI-Embedding-Calls aufgebaut, und ein paar Monate später einen local-first Assistant auf Ollama. Beide Projekte brauchten dasselbe — Nachrichten senden, eine Antwort bekommen, manchmal gestreamt, manchmal den Modellaufruf einer Funktion erlauben. Beide Projekte endeten mit völlig unterschiedlichem Code dafür, weil `OpenAIClient` und `OllamaApiClient` keine gemeinsame Form haben. Den Anbieter später zu wechseln — Dev auf Ollama, Staging auf Azure OpenAI, ein Fallback auf Anthropic — bedeutete, die Call-Sites umzuschreiben, nicht einen Konfigurationswert zu ändern.

Genau dieses Problem soll `Microsoft.Extensions.AI` (MEAI) lösen. Es ist kein neues SDK, das mit den Anbieter-SDKs konkurriert — es ist eine dünne, anbieterunabhängige Schnittstelle, die sich vor sie stellt, plus eine Reihe von DI-freundlichen Middleware-Komponenten (Caching, Logging, Telemetrie, automatische Tool-Invocation), die identisch funktionieren, egal welches Modell am anderen Ende antwortet.

## Code

Die Beispiele in diesem Beitrag sind End-to-End lauffähig in einem begleitenden Repo: [MicrosoftExtensionsAiDotnet](https://github.com/AdrianBailador/MicrosoftExtensionsAiDotnet) — eine Minimal API gegen ein lokales Ollama-Modell, keine API-Keys nötig, mit je einem Endpunkt pro Abschnitt unten (Caching, Streaming, Keyed Clients, Tool Calling, Konversationsstatus).

## Zwei Pakete, drei Schnittstellen

`Microsoft.Extensions.AI.Abstractions` definiert die Verträge und nichts weiter: `IChatClient`, `IEmbeddingGenerator<TInput,TEmbedding>`, und das experimentelle `IImageGenerator`. Bibliotheksautoren implementieren gegen dieses Paket — es ist das, worauf ein Anbieter-SDK aufbaut, um sich in das Ökosystem einzuklinken.

`Microsoft.Extensions.AI` ist das Paket, das eure Anwendung referenziert. Es zieht die Abstractions hinein und fügt den nützlichen Teil hinzu: die Middleware-Pipeline, DI-Registrierungs-Extensions, und die automatische Function-Calling-Maschinerie.

```bash
dotnet add package Microsoft.Extensions.AI
dotnet add package Microsoft.Extensions.AI.Ollama    # oder .OpenAI, oder Azures SDK-Extension
```

Jeder Anbieter, der sich einklinkt — OpenAI, Azure OpenAI, Azure AI Inference, Ollama (via `OllamaSharp`) — exponiert einen `IChatClient` und/oder `IEmbeddingGenerator` für dieselbe Abstraktion. Konstruktor tauschen, jede Call-Site beibehalten.

## IChatClient: Nachrichten senden, eine Antwort bekommen

In seiner einfachsten Form ist das die gesamte Oberfläche:

```csharp
using Microsoft.Extensions.AI;
using OllamaSharp;

IChatClient client = new OllamaApiClient(new Uri("http://localhost:11434/"), "phi3:mini");

Console.WriteLine(await client.GetResponseAsync("What is AI?"));
```

Echte Konversationen sind eine Liste von `ChatMessage`, und die Antwort kommt mit den vom Modell generierten Nachrichten angehängt zurück — die speist man im nächsten Turn wieder ein:

```csharp
List<ChatMessage> history = [];
while (true)
{
    Console.Write("Q: ");
    history.Add(new(ChatRole.User, Console.ReadLine()!));

    ChatResponse response = await client.GetResponseAsync(history);
    Console.WriteLine(response);

    history.AddMessages(response); // hängt die Antwort des Assistenten an den Verlauf an
}
```

Streaming hat dieselbe Form, nur eben ein `IAsyncEnumerable<ChatResponseUpdate>` statt eines einzelnen `ChatResponse` — die natürliche Passform für das `await foreach`, das C# seit `IAsyncEnumerable<T>` hat:

```csharp
await foreach (ChatResponseUpdate update in client.GetStreamingResponseAsync("What is AI?"))
{
    Console.Write(update);
}
```

Nichts davon ist anbieterspezifisch. Zeigt `client` auf `OllamaApiClient`, `AzureOpenAIClient.AsChatClient(...)`, oder einen Anthropic-Wrapper, und jede Zeile oben bleibt unverändert.

## Der eigentliche Wert: Middleware, die man nicht selbst schreiben muss

Jede echte App braucht mehr als "das Modell aufrufen". Sie braucht Caching, damit identische Prompts nicht erneut eine kostenpflichtige API treffen, Telemetrie, damit man Latenz und Token-Zahlen im eigenen Observability-Stack sieht, und oft automatische Tool-Invocation. MEAI liefert alle drei als Decorators über `IChatClient`, zusammengesetzt mit einem fluent Builder:

```csharp
IChatClient client = new ChatClientBuilder(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache(new MemoryDistributedCache(Options.Create(new MemoryDistributedCacheOptions())))
    .UseFunctionInvocation()
    .UseOpenTelemetry(sourceName: "MyApp.Chat", configure: c => c.EnableSensitiveData = true)
    .Build();
```

Jeder `Use*`-Aufruf umhüllt den vorherigen Client — `DistributedCachingChatClient` um `FunctionInvokingChatClient` um `OpenTelemetryChatClient` um euren tatsächlichen Anbieter. Die Reihenfolge zählt: Die äußerste Schicht sieht die Anfrage zuerst. Setzt man Caching außerhalb der Function Invocation, überspringt eine gecachte Antwort das erneute Ausführen jeglicher Tool-Calls komplett; setzt man es innen, würde man cachen, bevor Tools überhaupt ausgeführt werden. Für die meisten Apps: Caching ganz außen, Telemetrie ganz innen — man will jeden echten Aufruf ans Modell *sehen*, aber nicht für die bezahlen oder auf die warten, die ein Cache schon beantwortet hat.

Genau dieses Muster hat dieser Blog schon für [HybridCache](/blog/61-hybrid-cache-dotnet) und [Rate Limiting](/blog/52-supabase-rate-limiting) verwendet — ein Querschnittsthema einmal, in einer Pipeline, um einen Aufruf herumwickeln, den man nicht an jeder Call-Site neu implementieren will.

## In die DI einbinden

Für eine ASP.NET-Core-App registriert man die Pipeline einmal mit `AddChatClient` und löst `IChatClient` überall auf:

```csharp
builder.Services.AddDistributedMemoryCache();
builder.Services.AddChatClient(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache()
    .UseOpenTelemetry();

// An jeder anderen Stelle in der App
public class SupportEndpoint(IChatClient chatClient)
{
    public Task<ChatResponse> Handle(string question) => chatClient.GetResponseAsync(question);
}
```

Braucht man mehr als ein Modell in derselben App — ein billiges, schnelles Modell für Klassifikation, ein stärkeres für Generierung — registriert `AddKeyedChatClient` jedes unter einem Key, aufgelöst mit `[FromKeyedServices("classifier")]` oder `IServiceProvider.GetRequiredKeyedService<IChatClient>("classifier")`, demselben Keyed-DI-Muster, das .NET 8 überall sonst eingeführt hat.

## Tool Calling, ohne die Schleife selbst zu schreiben

Function/Tool Calling bedeutete früher: das Schema der eigenen Funktion von Hand beschreiben, die Function-Call-Antwort des Modells parsen, die Methode aufrufen, das Ergebnis zurück in die Konversation serialisieren, wiederholen, bis das Modell aufhört zu fragen. `UseFunctionInvocation()` lässt diese ganze Schleife verschwinden:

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

`AIFunctionFactory.Create` reflektiert über die Methode — Name, Parameter, Doc-Comments, falls vorhanden — und baut die Schema-Beschreibung, die das Modell braucht. Entscheidet sich das Modell, `GetCurrentWeather` aufzurufen, ruft `FunctionInvokingChatClient` sie auf, speist das Ergebnis zurück, und gibt die Kontrolle erst zurück, wenn das Modell seine eigentliche Antwort produziert hat. Man sieht die Zwischen-Function-Call-Nachricht nie, außer man sucht gezielt danach.

Das ist auch der Einstiegspunkt für [MCP-Tools](/blog/41-MCP) innerhalb eines `IChatClient` — ein `McpClientTool` von einem Model-Context-Protocol-Server implementiert denselben `AIFunction`-Vertrag, sodass ein über MCP exponiertes Tool und eine lokale C#-Methode in genau derselben `Tools`-Liste nebeneinander stehen.

> **Eine kurze Anmerkung zu Structured Outputs.** Tool Calling bringt das Modell dazu, *euren* Code aufzurufen — Structured Output bringt die *finale Antwort* des Modells dazu, als euer Typ zurückzukommen, statt als Prosa, die man dann per Regex zerlegen muss. `Microsoft.Extensions.AI` liefert das als `GetResponseAsync<T>`, eine Extension-Methode, die einen record oder eine class entgegennimmt und einen `ChatResponse<T>` zurückgibt:
>
> ```csharp
> record TicketClassification(string Category, string Priority, string Summary);
>
> ChatResponse<TicketClassification> response =
>     await chatClient.GetResponseAsync<TicketClassification>(
>         $"Classify this support ticket: {ticketBody}");
>
> Console.WriteLine(response.Result.Category); // stark typisiert, kein manuelles JSON-Parsing
> ```
>
> Unter der Haube wird daraus ein JSON-Schema aus `T` gebaut und über `ChatResponseFormat.ForJsonSchema` auf `ChatOptions.ResponseFormat` gesetzt, dann wird das Ergebnis für euch deserialisiert. Der optionale Parameter `useJsonSchemaResponseFormat` (Standard `true`) entscheidet, ob dieses Schema an den nativen Structured-Output-Modus des Anbieters übergeben wird — das Modell wird gezwungen, gültiges JSON für eure Form zu produzieren — oder ob MEAI für Anbieter, die kein schemabeschränktes Output unterstützen, darauf zurückfällt, über den Prompt freundlich danach zu fragen. Das ist das Stück, das aus "den Modelltext parsen und hoffen" einen normalen, typisierten C#-Aufruf macht, und das ist es, wonach die meisten Leute bei `Microsoft.Extensions.AI` in Produktion greifen, sobald die Chat-Demo läuft.

## Eigene Middleware schreiben

Die `Use*`-Methoden sind in der Bibliothek kein Sonderfall — es ist derselbe Erweiterungspunkt, den man selbst nutzen kann, via `DelegatingChatClient`:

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

`DelegatingChatClient` leitet standardmäßig alles weiter; man überschreibt nur, was man ändern muss. Als `Use*`-Extension auf `ChatClientBuilder` verpackt, komponiert es sich mit der eingebauten Middleware genauso wie `UseOpenTelemetry`.

## Zustandsloser Verlauf vs. zustandsbehaftete Konversationen

Nicht jeder Anbieter funktioniert darunter gleich, und `IChatClient` ist bewusst so gebaut, dass er beides abdeckt. Zustandslose Services (die meisten selbst gehosteten Modelle) brauchen bei jedem Call den vollständigen Nachrichtenverlauf erneut gesendet — das ist das `history.AddMessages(response)`-Muster von oben. Zustandsbehaftete Services (manche gehostete APIs unterstützen serverseitigen Thread-/Konversationsstatus) erlauben, stattdessen eine `ChatOptions.ConversationId` zu übergeben und das erneute Senden des Verlaufs zu überspringen:

```csharp
ChatOptions options = new() { ConversationId = "conversation-123" };
var response = await client.GetResponseAsync(new(ChatRole.User, "Continue where we left off"), options);
```

Weiß man nicht, mit welcher Art von Service man spricht, prüft man `ChatResponse.ConversationId` nach dem ersten Call — ist sie gesetzt, wechselt man auf das ID-basierte Muster und hört auf, den Verlauf erneut zu senden; ist sie null, sammelt man die Nachrichten weiter selbst.

## Was das nicht ersetzt

MEAI ist eine Abstraktionsschicht, kein Orchestrierungs-Framework. Es gibt einem keine Agents, keine Planung, keine mehrstufigen Reasoning-Graphen — das ist [Semantic Kernel](https://github.com/microsoft/semantic-kernel) oder das Microsoft Agent Framework, beide bauen inzwischen *auf* `IChatClient` auf, statt eine eigene Client-Abstraktion zu definieren. Hat man bereits eine Agent-Loop wie die im [Beitrag zur Uncle-Bob-Pipeline](/blog/62-unclebob-agent-pipeline-dotnet), ist MEAI das, was man darunterlegen würde, damit sich die Loop nicht darum kümmern muss, welches Modell antwortet.

Es hört auch nicht beim Chat auf. `IEmbeddingGenerator<string, Embedding<float>>` ist dieselbe Idee, angewendet auf die Embedding-Calls aus dem [Beitrag zur semantischen Suche](/blog/29-Embeddings-and-AI) — eine Schnittstelle, austauschbar zwischen `OpenAIClient.AsEmbeddingGenerator("text-embedding-3-small")` und einem lokalen `OllamaEmbeddingGenerator`. Und Chat-Reduktion — Verlauf kürzen oder zusammenfassen, sobald eine Konversation lang wird, via `MessageCountingChatReducer` oder `SummarizingChatReducer` — ist ebenfalls verfügbar, wenn auch zum Zeitpunkt des Schreibens noch als experimentell markiert.

## Fazit

Das Fragmentierungsproblem war nie wirklich ein Problem fehlender Features — jedes Anbieter-SDK konnte schon Chat, Streaming und Tool Calling. Das Problem war, dass "Anbieter wechseln" bedeutete "Call-Sites umschreiben", was jedes Experiment teuer und jede Anbieterentscheidung dauerhaft wirken ließ. `Microsoft.Extensions.AI` behebt das, indem es das tut, was `Microsoft.Extensions.*` schon immer für Logging, Caching und DI getan hat: die Schnittstelle einmal definieren, das Ökosystem sie implementieren lassen, und eine Middleware-Pipeline geben, sodass Querschnittsthemen einmal konfiguriert werden, statt in jede Call-Site hineinkopiert zu werden. Startet ein Projekt gegen `IChatClient` und Ollama auf dem eigenen Laptop; liefert es gegen Azure OpenAI aus, ohne eine einzige Methode zu berühren, die das Modell aufruft.
