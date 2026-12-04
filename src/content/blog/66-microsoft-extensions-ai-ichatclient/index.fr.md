---
title: "Microsoft.Extensions.AI : une seule interface IChatClient, n'importe quel fournisseur de LLM"
summary: "Chaque SDK de fournisseur — OpenAI, Azure OpenAI, Ollama, Anthropic — a son propre client, ses propres types de message, sa propre façon de faire du tool calling. Microsoft.Extensions.AI fait disparaître tout cela derrière une seule interface IChatClient, avec un middleware compatible DI pour le cache, la télémétrie et l'invocation de fonctions intégré d'emblée. Voici comment l'abstraction fonctionne réellement."
date: "2026-07-29"
tags: ["dotnet", "csharp", "ai", "microsoft-extensions-ai", "llm", "dependency-injection", "aspnetcore"]
heroImage: "Microsoft.Extensions.AI.png"
---

![Microsoft.Extensions.AI : une seule interface IChatClient, n'importe quel fournisseur de LLM – par Adrian Bailador Panero](Microsoft.Extensions.AI.png)

J'ai construit il y a quelque temps une API de recherche sémantique au-dessus d'appels bruts aux embeddings d'OpenAI, puis un assistant local-first au-dessus d'Ollama quelques mois plus tard. Les deux projets avaient besoin des mêmes choses — envoyer des messages, obtenir une réponse, parfois la streamer, parfois laisser le modèle appeler une fonction. Les deux projets se sont retrouvés avec du code complètement différent pour le faire, parce qu'`OpenAIClient` et `OllamaApiClient` n'ont pas la même forme. Changer de fournisseur plus tard — dev sur Ollama, staging sur Azure OpenAI, un fallback vers Anthropic — signifiait réécrire les call sites, pas changer une valeur de configuration.

C'est exactement le problème que `Microsoft.Extensions.AI` (MEAI) existe pour résoudre. Ce n'est pas un nouveau SDK qui concurrence les SDK des fournisseurs — c'est une interface fine, agnostique du fournisseur, qui se place devant eux, plus un ensemble de composants middleware compatibles DI (cache, logging, télémétrie, invocation automatique d'outils) qui fonctionnent de façon identique quel que soit le modèle qui répond à l'autre bout.

## Code

Les exemples de cet article sont exécutables de bout en bout dans un dépôt compagnon : [MicrosoftExtensionsAiDotnet](https://github.com/AdrianBailador/MicrosoftExtensionsAiDotnet) — une minimal API contre un modèle Ollama local, sans clé d'API nécessaire, avec un endpoint par section ci-dessous (cache, streaming, clients à clé, tool calling, état de conversation).

## Deux paquets, trois interfaces

`Microsoft.Extensions.AI.Abstractions` définit les contrats et rien d'autre : `IChatClient`, `IEmbeddingGenerator<TInput,TEmbedding>`, et l'expérimental `IImageGenerator`. Les auteurs de bibliothèques implémentent contre ce paquet — c'est ce dont dépend un SDK de fournisseur pour se brancher dans l'écosystème.

`Microsoft.Extensions.AI` est le paquet que votre application référence. Il intègre les abstractions et ajoute la partie utile : le pipeline de middleware, les extensions d'enregistrement DI, et la machinerie automatique de function-calling.

```bash
dotnet add package Microsoft.Extensions.AI
dotnet add package Microsoft.Extensions.AI.Ollama    # or .OpenAI, or Azure's SDK extension
```

Chaque fournisseur qui se branche — OpenAI, Azure OpenAI, Azure AI Inference, Ollama (via `OllamaSharp`) — expose un `IChatClient` et/ou un `IEmbeddingGenerator` pour la même abstraction. Changez le constructeur, gardez chaque call site.

## IChatClient : envoyer des messages, obtenir une réponse

Dans sa forme la plus simple, voici toute la surface :

```csharp
using Microsoft.Extensions.AI;
using OllamaSharp;

IChatClient client = new OllamaApiClient(new Uri("http://localhost:11434/"), "phi3:mini");

Console.WriteLine(await client.GetResponseAsync("What is AI?"));
```

Les vraies conversations sont une liste de `ChatMessage`, et la réponse revient avec les messages générés par le modèle ajoutés à la suite — vous les réinjectez au tour suivant :

```csharp
List<ChatMessage> history = [];
while (true)
{
    Console.Write("Q: ");
    history.Add(new(ChatRole.User, Console.ReadLine()!));

    ChatResponse response = await client.GetResponseAsync(history);
    Console.WriteLine(response);

    history.AddMessages(response); // ajoute la réponse de l'assistant à l'historique
}
```

Le streaming a la même forme, juste un `IAsyncEnumerable<ChatResponseUpdate>` au lieu d'un unique `ChatResponse` — l'usage naturel pour le `await foreach` que C# possède depuis l'arrivée d'`IAsyncEnumerable<T>` :

```csharp
await foreach (ChatResponseUpdate update in client.GetStreamingResponseAsync("What is AI?"))
{
    Console.Write(update);
}
```

Rien ici n'est spécifique à un fournisseur. Pointez `client` vers `OllamaApiClient`, `AzureOpenAIClient.AsChatClient(...)`, ou un wrapper Anthropic, et chaque ligne ci-dessus reste inchangée.

## La vraie valeur : le middleware que vous n'avez pas à écrire

Toute application réelle a besoin de plus qu'"appeler le modèle". Elle a besoin de cache pour que des prompts identiques ne retapent pas une API payante, de télémétrie pour voir latence et nombre de tokens dans votre stack d'observabilité, et souvent d'invocation automatique d'outils. MEAI livre les trois comme des décorateurs au-dessus d'`IChatClient`, composés avec un builder fluide :

```csharp
IChatClient client = new ChatClientBuilder(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache(new MemoryDistributedCache(Options.Create(new MemoryDistributedCacheOptions())))
    .UseFunctionInvocation()
    .UseOpenTelemetry(sourceName: "MyApp.Chat", configure: c => c.EnableSensitiveData = true)
    .Build();
```

Chaque appel `Use*` enveloppe le client précédent — `DistributedCachingChatClient` autour de `FunctionInvokingChatClient` autour d'`OpenTelemetryChatClient` autour de votre fournisseur réel. L'ordre compte : la couche la plus externe voit la requête en premier. Mettez le cache à l'extérieur de l'invocation de fonctions, et une réponse mise en cache sautera complètement la ré-exécution de tout appel d'outil ; mettez-le à l'intérieur, et vous mettriez en cache avant même que les outils s'exécutent. Pour la plupart des applications, cache à l'extérieur, télémétrie à l'intérieur — vous voulez *voir* chaque vrai appel au modèle, mais vous ne voulez pas payer pour, ni attendre, ceux qu'un cache a déjà répondu.

C'est précisément le pattern que ce blog a utilisé pour [HybridCache](/blog/61-hybrid-cache-dotnet) et le [rate limiting](/blog/52-supabase-rate-limiting) — envelopper une préoccupation transversale autour d'un appel que vous ne voulez pas réimplémenter à chaque call site, une seule fois, dans un pipeline.

## Le câbler dans la DI

Pour une application ASP.NET Core, enregistrez le pipeline une seule fois avec `AddChatClient` et résolvez `IChatClient` n'importe où :

```csharp
builder.Services.AddDistributedMemoryCache();
builder.Services.AddChatClient(new OllamaApiClient(new Uri("http://localhost:11434"), "llama3.1"))
    .UseDistributedCache()
    .UseOpenTelemetry();

// N'importe où ailleurs dans l'application
public class SupportEndpoint(IChatClient chatClient)
{
    public Task<ChatResponse> Handle(string question) => chatClient.GetResponseAsync(question);
}
```

Si vous avez besoin de plus d'un modèle dans la même application — un modèle rapide et bon marché pour la classification, un plus puissant pour la génération — `AddKeyedChatClient` enregistre chacun sous une clé, résolue avec `[FromKeyedServices("classifier")]` ou `IServiceProvider.GetRequiredKeyedService<IChatClient>("classifier")`, le même pattern de DI à clé que .NET 8 a introduit partout ailleurs.

## Tool calling sans écrire la boucle vous-même

Le function/tool calling signifiait autrefois : décrire le schéma de votre fonction à la main, parser la réponse de function-call du modèle, invoquer la méthode, sérialiser le résultat dans la conversation, répéter jusqu'à ce que le modèle arrête de demander. `UseFunctionInvocation()` fait disparaître toute cette boucle :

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

`AIFunctionFactory.Create` fait de la réflexion sur la méthode — nom, paramètres, doc comments si présents — et construit la description de schéma dont le modèle a besoin. Quand le modèle décide d'appeler `GetCurrentWeather`, `FunctionInvokingChatClient` l'invoque, réinjecte le résultat, et ne vous rend le contrôle qu'une fois que le modèle a produit sa vraie réponse. Vous ne voyez jamais le message intermédiaire de function-call, sauf si vous allez spécifiquement le chercher.

C'est aussi le point d'entrée pour les [outils MCP](/blog/41-MCP) à l'intérieur d'un `IChatClient` — un `McpClientTool` provenant d'un serveur Model Context Protocol implémente le même contrat `AIFunction`, si bien qu'un outil exposé via MCP et une méthode C# locale cohabitent dans exactement la même liste `Tools`.

> **Une note rapide sur les sorties structurées.** Le tool calling fait en sorte que le modèle invoque *votre* code — la sortie structurée fait en sorte que la *réponse finale* du modèle revienne sous votre type au lieu d'une prose que vous devez ensuite décortiquer avec une regex. `Microsoft.Extensions.AI` livre cela sous forme de `GetResponseAsync<T>`, une méthode d'extension qui accepte un record ou une class et renvoie un `ChatResponse<T>` :
>
> ```csharp
> record TicketClassification(string Category, string Priority, string Summary);
>
> ChatResponse<TicketClassification> response =
>     await chatClient.GetResponseAsync<TicketClassification>(
>         $"Classify this support ticket: {ticketBody}");
>
> Console.WriteLine(response.Result.Category); // fortement typé, aucun parsing JSON manuel
> ```
>
> Sous le capot, cela construit un schéma JSON à partir de `T` et le fixe sur `ChatOptions.ResponseFormat` via `ChatResponseFormat.ForJsonSchema`, puis désérialise le résultat pour vous. Le paramètre optionnel `useJsonSchemaResponseFormat` (par défaut `true`) décide si ce schéma est transmis au mode de sortie structurée natif du fournisseur — le modèle est contraint d'émettre du JSON valide pour votre forme — ou si MEAI se replie sur une simple demande via le prompt pour les fournisseurs qui ne supportent pas la sortie contrainte par schéma. C'est la pièce qui transforme "parser le texte du modèle et espérer" en un appel C# typé normal, et c'est ce vers quoi la plupart des gens se tournent avec `Microsoft.Extensions.AI` en production une fois que la démo de chat fonctionne.

## Écrire votre propre middleware

Les méthodes `Use*` ne sont pas traitées comme un cas spécial dans la bibliothèque — c'est le même point d'extensibilité que vous pouvez utiliser vous-même, via `DelegatingChatClient` :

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

`DelegatingChatClient` transmet tout par défaut ; vous ne surchargez que ce que vous avez besoin de changer. Packagez-le comme une extension `Use*` sur `ChatClientBuilder`, et il se compose avec le middleware intégré exactement comme le fait `UseOpenTelemetry`.

## Historique sans état vs. conversations avec état

Tous les fournisseurs ne fonctionnent pas de la même façon en dessous, et `IChatClient` est délibérément construit pour couvrir les deux cas. Les services sans état (la plupart des modèles auto-hébergés) ont besoin que tout l'historique des messages soit renvoyé à chaque appel — c'est le pattern `history.AddMessages(response)` ci-dessus. Les services avec état (certaines API hébergées supportent un état de thread/conversation côté serveur) vous permettent de passer un `ChatOptions.ConversationId` à la place et d'éviter de renvoyer l'historique :

```csharp
ChatOptions options = new() { ConversationId = "conversation-123" };
var response = await client.GetResponseAsync(new(ChatRole.User, "Continue where we left off"), options);
```

Si vous ne savez pas à quel type de service vous parlez, vérifiez `ChatResponse.ConversationId` après le premier appel — s'il est défini, passez au pattern basé sur l'ID et arrêtez de renvoyer l'historique ; s'il est null, continuez à accumuler les messages vous-même.

## Ce que ça ne remplace pas

MEAI est une couche d'abstraction, pas un framework d'orchestration. Elle ne vous donne pas d'agents, de planification, ni de graphes de raisonnement multi-étapes — c'est [Semantic Kernel](https://github.com/microsoft/semantic-kernel) ou le Microsoft Agent Framework, qui tous deux se construisent désormais *au-dessus* d'`IChatClient` plutôt que de définir leur propre abstraction de client. Si vous avez déjà une boucle d'agent comme celle du [post sur le pipeline Uncle Bob](/blog/62-unclebob-agent-pipeline-dotnet), MEAI est ce que vous mettriez en dessous pour que la boucle ne se préoccupe pas de quel modèle répond.

Elle ne s'arrête pas non plus au chat. `IEmbeddingGenerator<string, Embedding<float>>` est la même idée appliquée aux appels d'embeddings du [post sur la recherche sémantique](/blog/29-Embeddings-and-AI) — une seule interface, interchangeable entre `OpenAIClient.AsEmbeddingGenerator("text-embedding-3-small")` et un `OllamaEmbeddingGenerator` local. Et la réduction de chat — tronquer ou résumer l'historique une fois qu'une conversation s'allonge, via `MessageCountingChatReducer` ou `SummarizingChatReducer` — est également disponible, bien qu'encore marquée expérimentale au moment d'écrire ces lignes.

## Conclusion

Le problème de fragmentation n'a jamais vraiment été une question de fonctionnalités manquantes — chaque SDK de fournisseur pouvait déjà faire du chat, du streaming et du tool calling. Le problème, c'est que "changer de fournisseur" signifiait "réécrire les call sites", ce qui rendait chaque expérimentation coûteuse et chaque décision de fournisseur à l'allure permanente. `Microsoft.Extensions.AI` corrige ça en faisant ce que `Microsoft.Extensions.*` a toujours fait pour le logging, le cache et la DI : définir l'interface une fois, laisser l'écosystème l'implémenter, et vous donner un pipeline de middleware pour que les préoccupations transversales soient configurées une fois au lieu d'être copiées-collées dans chaque call site. Démarrez un projet contre `IChatClient` et Ollama sur votre portable ; livrez-le contre Azure OpenAI sans toucher une seule méthode qui appelle le modèle.
