---
title: "KI-fähige Anwendungen mit Model Context Protocol in C# bauen"
summary: "Lernen Sie, wie man mit dem offiziellen SDK MCP-Server und -Clients in C# baut und .NET-Anwendungen auf standardisierte, skalierbare Weise mit KI-Modellen verbindet."
date: "2025-12-22"
tags: ["C#", ".NET", "MCP", "Model Context Protocol", "ai", "llm", "anthropic", "Microsoft", "SDK", "Visual Studio Code", "GitHub Copilot"]
---

![TBuilding AI-Ready Applications with Model Context Protocol in C# – by Adrian Bailador Panero](MCP.png)

Bei KI-gestützten Anwendungen geht es längst nicht mehr nur darum, ein Modell aufzurufen und eine Antwort zu erhalten. Reale KI-Systeme brauchen **Kontext**: Zugriff auf Datenbanken, APIs, interne Tools und Geschäftslogik. Die Herausforderung besteht darin, das **standardisiert, wiederverwendbar und modellunabhängig** zu tun.

Genau hier kommt das **Model Context Protocol (MCP)** ins Spiel.

MCP ist ein offenes Protokoll, das definiert, wie KI-Anwendungen Tools entdecken und aufrufen, kontextbezogene Daten laden und geführte Workflows ausführen können — ohne für jedes Modell oder jede Plattform eine eigene Integration hart zu codieren.

Mit der Veröffentlichung des **offiziellen MCP C# SDK**, das in Zusammenarbeit mit Microsoft gepflegt wird, können .NET-Entwickler nun MCP-Server und -Clients mit vertrauten Patterns wie Dependency Injection, Hosting und Middleware bauen.

In diesem Artikel schauen wir uns an, was MCP ist, wann sein Einsatz sinnvoll ist und wie man praxisnahe MCP-Server und -Clients in C# implementiert.

---

## Was ist Model Context Protocol?

Model Context Protocol (MCP) wurde im November 2024 von Anthropic als **offener Standard** zur Anbindung von KI-Assistenten an externe Systeme vorgestellt.

Es adressiert ein typisches architektonisches Problem bei KI-Integrationen: das **M×N-Problem**.

- **M** Modelle
- **N** Tools oder Datenquellen
- **M × N** maßgeschneiderte Integrationen

Mit wachsender Zahl von Modellen oder Tools wird der Integrationsaufwand schnell unbeherrschbar.

MCP löst das, indem es ein **standardisiertes Protokoll** einführt, auf das sich sowohl KI-Clients als auch -Server einigen können.

> Ein nützliches Gedankenmodell: MCP als **USB-C-Anschluss für KI-Anwendungen**.  
> Tools und Datenquellen bieten eine standardisierte Schnittstelle, und KI-Anwendungen können sich ohne individuelle Verdrahtung daran anschließen.

---

## Wann sollte man MCP einsetzen?

MCP ist besonders nützlich, wenn:

- Sie **bestehende Systeme** (Datenbanken, APIs, Services) für KI-Modelle zugänglich machen wollen
- Sie **KI-gestützte Entwicklertools** bauen (IDEs, CLIs, interne Assistenten)
- Sie **modellunabhängige Integrationen** benötigen (Claude, OpenAI, lokale Modelle, künftige Anbieter)
- Sie **agentenartige Workflows** bauen, die Tools wiederholt aufrufen
- Sie **klarere Grenzen** zwischen KI-Reasoning und Geschäftslogik wollen

Wenn Sie nur einfache Prompt-und-Antwort-Aufrufe machen, kann MCP übertrieben wirken.  
Sobald aber Tools, Datenzugriff oder Workflows ins Spiel kommen, wird MCP sehr überzeugend.

---

## MCP vs. Function Calling

Auf den ersten Blick wirkt MCP ähnlich wie die *Function-Calling*-Funktionen, die LLM-APIs anbieten. Der Unterschied liegt in der Architektur:

**Function Calling:**

- Modellspezifisch
- Eng an einen einzigen Anbieter gekoppelt
- Inline mit Prompts definiert

**MCP:**

- Anbieterunabhängig
- Standardisiertes Protokoll
- Tools existieren außerhalb des Modells
- Zur Laufzeit entdeckbar

MCP behandelt Tools und Kontext als **Infrastruktur**, nicht als Prompt-Tricks.

---

## Grundkonzepte

Ein MCP-Server kann drei Arten von Capabilities bereitstellen:

### Tools

Tools sind ausführbare Funktionen, die die KI aufrufen kann.  
Sie ähneln **POST-Endpunkten** in einer REST-API.

- Eingabe → Ausführung → Ausgabe
- Können Nebenwirkungen verursachen
- Oft von Geschäftslogik unterlegt

### Resources

Resources liefern dem Modell **strukturierte Nur-Lese-Daten**.  
Sie ähneln **GET-Endpunkten**.

- Keine Nebenwirkungen
- Werden genutzt, um Referenzinformationen in den Kontext zu laden

### Prompts

Prompts sind wiederverwendbare Vorlagen, die komplexe Interaktionen leiten.

- Standardisieren Workflows
- Reduzieren Prompt-Duplizierung
- Verbessern die Konsistenz über Clients hinweg

---

## MCP-Architektur

MCP verwendet ein **Client-Server-Modell** auf Basis von JSON-RPC 2.0.

![Architecture – by Adrian Bailador Panero](Architecture.jpg)

Jeder MCP-Server stellt Capabilities bereit, und Clients können sie dynamisch entdecken und aufrufen.

---

## Erste Schritte mit dem MCP C# SDK

Das MCP C# SDK wird über NuGet verteilt.  
Beginnen wir mit dem Aufbau eines einfachen MCP-Servers.

---

## Einen einfachen MCP-Server erstellen

Erstellen Sie eine neue Konsolenanwendung und installieren Sie die benötigten Pakete:

```bash
dotnet new console -n MyFirstMcpServer
cd MyFirstMcpServer
dotnet add package ModelContextProtocol --prerelease
dotnet add package Microsoft.Extensions.Hosting
```

Erstellen wir nun einen minimalen MCP-Server mit ein paar Tools:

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

Das SDK durchsucht das Assembly nach Klassen mit `[McpServerToolType]` und registriert automatisch alle Methoden, die mit `[McpServerTool]` versehen sind.

---

## Den Server mit VS Code und GitHub Copilot testen

Um Ihren MCP-Server für VS Code verfügbar zu machen, erstellen Sie eine Datei `.vscode/mcp.json`:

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

Nach der Konfiguration kann GitHub Copilot (Agent-Modus) Ihre Tools entdecken und aufrufen:

```
User: Can you reverse this message for me: "Hello MCP World"

Copilot: [Uses ReverseEcho tool]
Result: dlroW PCM olleH
```

---

## Einen realistischen MCP-Server bauen

Gehen wir über Spielzeugbeispiele hinaus und bauen einen kleinen Produktkatalog-Server.

```csharp
public record Product(
    int Id,
    string Name,
    string Category,
    decimal Price,
    int Stock);
```

### Service-Schicht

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

### Tools-Schicht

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

Diese klare Trennung hält die Geschäftslogik unabhängig von MCP-spezifischen Belangen.

---

## Prompts hinzufügen

Prompts helfen, komplexe Interaktionen zu standardisieren:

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

## Einen MCP-Client erstellen

Das SDK erlaubt es auch, MCP-Server zu konsumieren:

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

## MCP-Tools mit KI-Chat-Clients nutzen

MCP-Tools lassen sich direkt mit `IChatClient` integrieren:

```csharp
IList<McpClientTool> tools = await client.ListToolsAsync();

var response = await chatClient.GetResponseAsync(
    "Which electronics products are low in stock?",
    new ChatOptions { Tools = [.. tools] });

Console.WriteLine(response);
```

---

## Transport-Optionen

MCP unterstützt:

- **STDIO** — ideal für lokale Tools und IDE-Integrationen
- **HTTP/SSE** — ideal für entfernte oder cloud-gehostete Server

Beispiel mit ASP.NET Core:

```csharp
builder.Services
    .AddMcpServer()
    .WithHttpTransport()
    .WithToolsFromAssembly();

app.MapMcp();
```

---

## Best Practices

- **Entwerfen Sie idempotente Tools** — LLM-Agenten können Tool-Aufrufe wiederholen
- **Halten Sie Ein- und Ausgaben einfach und explizit** — verwenden Sie JSON-serialisierbare DTOs
- **Nutzen Sie Dependency Injection** — macht Testen und den Austausch von Implementierungen einfach
- **Schreiben Sie aussagekräftige Metadaten** — hilft KI-Modellen zu verstehen, wann welches Tool eingesetzt werden soll
- **Geben Sie maschinenlesbare Fehlermeldungen zurück** — strukturierte Fehler lassen sich leichter verarbeiten

---

## Fazit

Model Context Protocol bietet eine saubere, standardisierte Möglichkeit, KI-Modelle mit realen Systemen zu verbinden. Statt Geschäftslogik in Prompts oder modellspezifische APIs einzubetten, behandelt MCP Kontext und Tools als erstklassige Infrastruktur.

Mit dem offiziellen C# SDK können .NET-Entwickler KI-fähige Anwendungen mit vertrauten Patterns und bestehenden Systemen bauen — und bleiben dabei modellunabhängig und zukunftssicher.

Das SDK entwickelt sich noch weiter, aber die Kernkonzepte sind solide. Wer KI-gestützte Tools baut, sollte MCP sich definitiv genauer ansehen.

---

## Weiterführende Links

- [Model Context Protocol Specification](https://modelcontextprotocol.io/)
- [MCP C# SDK on GitHub](https://github.com/modelcontextprotocol/csharp-sdk)
- [.NET Blog: Build an MCP Server in C#](https://devblogs.microsoft.com/dotnet/build-a-model-context-protocol-mcp-server-in-csharp/)

---
