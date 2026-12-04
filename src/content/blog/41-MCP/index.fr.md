---
title: "Construire des applications prêtes pour l'IA avec Model Context Protocol en C#"
summary: "Apprenez à construire des serveurs et des clients MCP en C# avec le SDK officiel, et à connecter vos applications .NET à des modèles d'IA de manière standardisée et évolutive."
date: "2025-12-22"
tags: ["C#", ".NET", "MCP", "Model Context Protocol", "ai", "llm", "anthropic", "Microsoft", "SDK", "Visual Studio Code", "GitHub Copilot"]
---

![TBuilding AI-Ready Applications with Model Context Protocol in C# – by Adrian Bailador Panero](MCP.png)

Les applications pilotées par l'IA ne se limitent plus à appeler un modèle et à récupérer une réponse. Les systèmes d'IA en production ont besoin de **contexte** : accès aux bases de données, aux APIs, aux outils internes et à la logique métier. Le défi consiste à le faire de manière **standardisée, réutilisable et agnostique du modèle**.

C'est précisément le rôle du **Model Context Protocol (MCP)**.

MCP est un protocole ouvert qui définit comment les applications d'IA peuvent découvrir et invoquer des outils, charger des données contextuelles et exécuter des workflows guidés, sans avoir à coder une intégration spécifique pour chaque modèle ou plateforme.

Avec la sortie du **SDK officiel MCP pour C#**, maintenu en collaboration avec Microsoft, les développeurs .NET peuvent désormais construire des serveurs et des clients MCP en utilisant des patterns familiers comme l'injection de dépendances, le hosting et les middlewares.

Dans cet article, nous allons explorer ce qu'est MCP, dans quels cas il a du sens, et comment implémenter des serveurs et clients MCP concrets en C#.

---

## Qu'est-ce que le Model Context Protocol ?

Le Model Context Protocol (MCP) a été annoncé par Anthropic en novembre 2024 comme un **standard ouvert** pour connecter des assistants d'IA à des systèmes externes.

Il répond à un problème architectural courant dans les intégrations d'IA : le **problème M×N**.

- **M** modèles
- **N** outils ou sources de données
- **M × N** intégrations sur mesure

À mesure que le nombre de modèles ou d'outils augmente, le coût d'intégration devient rapidement ingérable.

MCP résout ce problème en introduisant un **protocole standard** que les clients et serveurs d'IA peuvent adopter en commun.

> Une bonne façon de visualiser MCP est de le voir comme un **port USB-C pour les applications d'IA**.  
> Les outils et sources de données exposent une interface standard, et les applications d'IA peuvent s'y brancher sans câblage sur mesure.

---

## Quand utiliser MCP ?

MCP est particulièrement utile lorsque :

- Vous voulez exposer des **systèmes existants** (bases de données, APIs, services) à des modèles d'IA
- Vous construisez des **outils de développement pilotés par l'IA** (IDEs, CLIs, assistants internes)
- Vous avez besoin d'**intégrations agnostiques du modèle** (Claude, OpenAI, modèles locaux, futurs fournisseurs)
- Vous construisez des **workflows de type agent** qui invoquent des outils de façon répétée
- Vous voulez des **frontières plus nettes** entre le raisonnement de l'IA et la logique métier

Si vous vous contentez d'appels simples prompt + réponse, MCP peut être superflu.  
Mais dès que des outils, de l'accès aux données ou des workflows entrent en jeu, MCP devient très pertinent.

---

## MCP vs Function Calling

À première vue, MCP peut sembler proche des fonctionnalités de *function calling* proposées par les APIs des LLM. La différence est architecturale :

**Function calling :**

- Spécifique au modèle
- Fortement couplé à un seul fournisseur
- Défini en ligne avec les prompts

**MCP :**

- Agnostique du fournisseur
- Protocole standardisé
- Les outils vivent en dehors du modèle
- Découvrables à l'exécution

MCP traite les outils et le contexte comme de l'**infrastructure**, pas comme des astuces de prompt.

---

## Concepts fondamentaux

Un serveur MCP peut exposer trois types de capacités :

### Tools

Les tools sont des fonctions exécutables que l'IA peut invoquer.  
Elles ressemblent aux **endpoints POST** d'une API REST.

- Entrée → exécution → sortie
- Peuvent provoquer des effets de bord
- Souvent adossées à de la logique métier

### Resources

Les resources fournissent des **données structurées en lecture seule** au modèle.  
Elles ressemblent aux **endpoints GET**.

- Aucun effet de bord
- Utilisées pour charger des informations de référence dans le contexte

### Prompts

Les prompts sont des templates réutilisables qui guident des interactions complexes.

- Standardisent les workflows
- Réduisent la duplication de prompts
- Améliorent la cohérence entre clients

---

## Architecture de MCP

MCP utilise un **modèle client-serveur** construit sur JSON-RPC 2.0.

![Architecture – by Adrian Bailador Panero](Architecture.jpg)

Chaque serveur MCP expose des capacités, et les clients peuvent les découvrir et les invoquer dynamiquement.

---

## Premiers pas avec le SDK MCP pour C#

Le SDK MCP pour C# est distribué via NuGet.  
Commençons par construire un serveur MCP simple.

---

## Créer un serveur MCP basique

Créez une nouvelle application console et installez les packages nécessaires :

```bash
dotnet new console -n MyFirstMcpServer
cd MyFirstMcpServer
dotnet add package ModelContextProtocol --prerelease
dotnet add package Microsoft.Extensions.Hosting
```

Créons maintenant un serveur MCP minimal avec quelques tools :

```csharp
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ModelContextProtocol.Server;
using System.ComponentModel;

var builder = Host.CreateApplicationBuilder(args);

builder.Logging.AddConsole(options =>
{
    options.LogToStandardErrorThreshold = LogLevel.Trace;
});

builder.Services
    .AddMcpServer()
    .WithStdioServerTransport()
    .WithToolsFromAssembly();

await builder.Build().RunAsync();

[McpServerToolType]
public static class EchoTools
{
    [McpServerTool, Description("Echoes the message back to the client.")]
    public static string Echo(string message) =>
        $"Hello from C#: {message}";

    [McpServerTool, Description("Echoes the message in reverse.")]
    public static string ReverseEcho(string message) =>
        new string(message.Reverse().ToArray());
}
```

Le SDK scanne l'assembly à la recherche de classes `[McpServerToolType]` et enregistre automatiquement toutes les méthodes décorées avec `[McpServerTool]`.

---

## Tester le serveur avec VS Code et GitHub Copilot

Pour exposer votre serveur MCP à VS Code, créez un fichier `.vscode/mcp.json` :

```json
{
  "inputs": [],
  "servers": {
    "MyFirstMcpServer": {
      "type": "stdio",
      "command": "dotnet",
      "args": [
        "run",
        "--project",
        "path/to/MyFirstMcpServer.csproj"
      ]
    }
  }
}
```

Une fois configuré, GitHub Copilot (mode Agent) peut découvrir et invoquer vos tools :

```
User: Can you reverse this message for me: "Hello MCP World"

Copilot: [Uses ReverseEcho tool]
Result: dlroW PCM olleH
```

---

## Construire un serveur MCP concret

Dépassons les exemples jouets et construisons un petit serveur de catalogue de produits.

```csharp
public record Product(
    int Id,
    string Name,
    string Category,
    decimal Price,
    int Stock);
```

### Couche de service

```csharp
public class ProductService
{
    private readonly List<Product> _products =
    [
        new(1, "Mechanical Keyboard", "Electronics", 149.99m, 50),
        new(2, "Ergonomic Mouse", "Electronics", 79.99m, 100),
        new(3, "USB-C Hub", "Accessories", 49.99m, 200),
        new(4, "Monitor Stand", "Furniture", 89.99m, 30),
        new(5, "Desk Lamp", "Furniture", 45.99m, 75)
    ];

    public IReadOnlyList<Product> GetAll() => _products;

    public Product? GetById(int id) =>
        _products.FirstOrDefault(p => p.Id == id);

    public IReadOnlyList<Product> Search(string query) =>
        _products.Where(p =>
            p.Name.Contains(query, StringComparison.OrdinalIgnoreCase) ||
            p.Category.Contains(query, StringComparison.OrdinalIgnoreCase))
        .ToList();
}
```

### Couche de tools

```csharp
[McpServerToolType]
public class ProductTools(ProductService productService)
{
    [McpServerTool, Description("Gets all products.")]
    public string GetAllProducts() =>
        JsonSerializer.Serialize(productService.GetAll(),
            new JsonSerializerOptions { WriteIndented = true });

    [McpServerTool, Description("Gets a product by ID.")]
    public string GetProduct(int productId)
    {
        var product = productService.GetById(productId);
        return product is null
            ? "Product not found"
            : JsonSerializer.Serialize(product);
    }

    [McpServerTool, Description("Searches products by name or category.")]
    public string SearchProducts(string searchTerm) =>
        JsonSerializer.Serialize(productService.Search(searchTerm),
            new JsonSerializerOptions { WriteIndented = true });
}
```

Cette séparation nette garde la logique métier indépendante des préoccupations propres à MCP.

---

## Ajouter des Prompts

Les prompts aident à standardiser des interactions complexes :

```csharp
[McpServerPromptType]
public static class ProductPrompts
{
    [McpServerPrompt, Description("Analyses inventory levels.")]
    public static ChatMessage AnalyseInventory(int threshold = 50) =>
        new(ChatRole.User,
            $"Identify products with stock below {threshold} units " +
            $"and recommend restocking actions.");
}
```

---

## Créer un client MCP

Le SDK permet également de consommer des serveurs MCP :

```csharp
var transport = new StdioClientTransport(new()
{
    Name = "ProductServer",
    Command = "dotnet",
    Arguments = ["run", "--project", "path/to/ProductServer.csproj"]
});

var client = await McpClient.CreateAsync(transport);

foreach (var tool in await client.ListToolsAsync())
{
    Console.WriteLine($"{tool.Name}: {tool.Description}");
}
```

---

## Utiliser les tools MCP avec des clients de chat IA

Les tools MCP s'intègrent directement avec `IChatClient` :

```csharp
IList<McpClientTool> tools = await client.ListToolsAsync();

var response = await chatClient.GetResponseAsync(
    "Which electronics products are low in stock?",
    new ChatOptions { Tools = [.. tools] });

Console.WriteLine(response);
```

---

## Options de transport

MCP prend en charge :

- **STDIO** — idéal pour les outils locaux et les intégrations IDE
- **HTTP/SSE** — idéal pour les serveurs distants ou hébergés dans le cloud

Exemple avec ASP.NET Core :

```csharp
builder.Services
    .AddMcpServer()
    .WithHttpTransport()
    .WithToolsFromAssembly();

app.MapMcp();
```

---

## Bonnes pratiques

- **Concevez des tools idempotentes** — les agents LLM peuvent réessayer des invocations de tools
- **Gardez les entrées et sorties simples et explicites** — utilisez des DTOs sérialisables en JSON
- **Utilisez l'injection de dépendances** — facilite les tests et le remplacement d'implémentations
- **Rédigez des métadonnées descriptives** — aide les modèles d'IA à comprendre quand utiliser chaque tool
- **Renvoyez des messages d'erreur exploitables par une machine** — des erreurs structurées sont plus faciles à gérer

---

## Conclusion

Model Context Protocol offre une façon propre et standardisée de connecter des modèles d'IA à des systèmes réels. Plutôt que d'incruster la logique métier dans des prompts ou des APIs spécifiques à un modèle, MCP traite le contexte et les outils comme une infrastructure à part entière.

Avec le SDK officiel C#, les développeurs .NET peuvent construire des applications prêtes pour l'IA en s'appuyant sur des patterns familiers et des systèmes existants — tout en restant agnostiques du modèle et pérennes.

Le SDK continue d'évoluer, mais les concepts fondamentaux sont déjà solides. Si vous construisez des outils pilotés par l'IA, MCP vaut vraiment la peine d'être exploré.

---

## Pour aller plus loin

- [Model Context Protocol Specification](https://modelcontextprotocol.io/)
- [MCP C# SDK on GitHub](https://github.com/modelcontextprotocol/csharp-sdk)
- [.NET Blog: Build an MCP Server in C#](https://devblogs.microsoft.com/dotnet/build-a-model-context-protocol-mcp-server-in-csharp/)

---
