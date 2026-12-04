---
title: "Construyendo aplicaciones listas para IA con Model Context Protocol en C#"
summary: "Aprende a construir servidores y clientes MCP en C# usando el SDK oficial, y conecta tus aplicaciones .NET con modelos de IA de forma estándar y escalable."
date: "2025-12-22"
tags: ["C#", ".NET", "MCP", "Model Context Protocol", "ai", "llm", "anthropic", "Microsoft", "SDK", "Visual Studio Code", "GitHub Copilot"]
---

![TBuilding AI-Ready Applications with Model Context Protocol in C# – by Adrian Bailador Panero](MCP.png)

Las aplicaciones impulsadas por IA ya no consisten simplemente en llamar a un modelo y recibir una respuesta. Los sistemas de IA del mundo real necesitan **contexto**: acceso a bases de datos, APIs, herramientas internas y lógica de negocio. El reto está en hacerlo de una forma **estandarizada, reutilizable y agnóstica del modelo**.

Aquí es donde entra en juego **Model Context Protocol (MCP)**.

MCP es un protocolo abierto que define cómo las aplicaciones de IA pueden descubrir e invocar herramientas, cargar datos contextuales y ejecutar flujos de trabajo guiados, sin necesidad de codificar integraciones a medida para cada modelo o plataforma.

Con el lanzamiento del **SDK oficial de MCP para C#**, mantenido en colaboración con Microsoft, los desarrolladores .NET ya pueden construir servidores y clientes MCP utilizando patrones familiares como la inyección de dependencias, el hosting y los middleware.

En este artículo exploraremos qué es MCP, cuándo tiene sentido usarlo y cómo implementar servidores y clientes MCP prácticos en C#.

---

## ¿Qué es Model Context Protocol?

Model Context Protocol (MCP) fue anunciado por Anthropic en noviembre de 2024 como un **estándar abierto** para conectar asistentes de IA con sistemas externos.

Resuelve un problema arquitectónico habitual en las integraciones de IA: el **problema M×N**.

- **M** modelos
- **N** herramientas o fuentes de datos
- **M × N** integraciones a medida

A medida que crece el número de modelos o herramientas, el coste de integración se vuelve rápidamente inmanejable.

MCP soluciona esto introduciendo un **protocolo estándar** que tanto los clientes como los servidores de IA pueden adoptar.

> Un modelo mental útil es pensar en MCP como un **puerto USB-C para aplicaciones de IA**.  
> Las herramientas y fuentes de datos exponen una interfaz estándar, y las aplicaciones de IA pueden conectarse a ellas sin cableado personalizado.

---

## ¿Cuándo deberías usar MCP?

MCP resulta especialmente útil cuando:

- Quieres exponer **sistemas existentes** (bases de datos, APIs, servicios) a modelos de IA
- Estás construyendo **herramientas de desarrollo impulsadas por IA** (IDEs, CLIs, asistentes internos)
- Necesitas **integraciones agnósticas del modelo** (Claude, OpenAI, modelos locales, futuros proveedores)
- Estás construyendo **flujos de trabajo tipo agente** que invocan herramientas repetidamente
- Quieres **límites más claros** entre el razonamiento de la IA y la lógica de negocio

Si solo haces llamadas simples de prompt + respuesta, MCP puede resultar excesivo.  
Pero en el momento en que entran en juego herramientas, acceso a datos o flujos de trabajo, MCP se vuelve muy atractivo.

---

## MCP frente a Function Calling

A primera vista, MCP puede parecer similar a las funciones de *function calling* que ofrecen las APIs de los LLM. La diferencia es arquitectónica:

**Function calling:**

- Específico del modelo
- Fuertemente acoplado a un único proveedor
- Definido en línea junto con los prompts

**MCP:**

- Agnóstico del proveedor
- Protocolo estandarizado
- Las herramientas viven fuera del modelo
- Descubribles en tiempo de ejecución

MCP trata las herramientas y el contexto como **infraestructura**, no como trucos de prompt.

---

## Conceptos clave

Un servidor MCP puede exponer tres tipos de capacidades:

### Tools

Las tools son funciones ejecutables que la IA puede invocar.  
Son similares a los **endpoints POST** de una API REST.

- Entrada → ejecución → salida
- Pueden provocar efectos secundarios
- A menudo respaldadas por lógica de negocio

### Resources

Los resources proporcionan **datos estructurados de solo lectura** al modelo.  
Son similares a los **endpoints GET**.

- Sin efectos secundarios
- Se usan para cargar información de referencia en el contexto

### Prompts

Los prompts son plantillas reutilizables que guían interacciones complejas.

- Estandarizan flujos de trabajo
- Reducen la duplicación de prompts
- Mejoran la consistencia entre clientes

---

## Arquitectura de MCP

MCP utiliza un **modelo cliente-servidor** construido sobre JSON-RPC 2.0.

![Architecture – by Adrian Bailador Panero](Architecture.jpg)

Cada servidor MCP expone capacidades, y los clientes pueden descubrirlas e invocarlas dinámicamente.

---

## Primeros pasos con el SDK de MCP para C#

El SDK de MCP para C# se distribuye vía NuGet.  
Empecemos construyendo un servidor MCP sencillo.

---

## Creando un servidor MCP básico

Crea una nueva aplicación de consola e instala los paquetes necesarios:

```bash
dotnet new console -n MyFirstMcpServer
cd MyFirstMcpServer
dotnet add package ModelContextProtocol --prerelease
dotnet add package Microsoft.Extensions.Hosting
```

Ahora crea un servidor MCP mínimo con un par de tools:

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

El SDK escanea el assembly en busca de clases `[McpServerToolType]` y registra automáticamente todos los métodos decorados con `[McpServerTool]`.

---

## Probando el servidor con VS Code y GitHub Copilot

Para exponer tu servidor MCP a VS Code, crea un archivo `.vscode/mcp.json`:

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

Una vez configurado, GitHub Copilot (modo Agent) puede descubrir e invocar tus tools:

```
User: Can you reverse this message for me: "Hello MCP World"

Copilot: [Uses ReverseEcho tool]
Result: dlroW PCM olleH
```

---

## Construyendo un servidor MCP real

Vayamos más allá de los ejemplos de juguete y construyamos un pequeño servidor de catálogo de productos.

```csharp
public record Product(
    int Id,
    string Name,
    string Category,
    decimal Price,
    int Stock);
```

### Capa de servicio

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

### Capa de tools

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

Esta separación limpia mantiene la lógica de negocio independiente de las preocupaciones de MCP.

---

## Añadiendo Prompts

Los prompts ayudan a estandarizar interacciones complejas:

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

## Creando un cliente MCP

El SDK también permite consumir servidores MCP:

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

## Usando tools de MCP con clientes de chat de IA

Las tools de MCP se integran directamente con `IChatClient`:

```csharp
IList<McpClientTool> tools = await client.ListToolsAsync();

var response = await chatClient.GetResponseAsync(
    "Which electronics products are low in stock?",
    new ChatOptions { Tools = [.. tools] });

Console.WriteLine(response);
```

---

## Opciones de transporte

MCP admite:

- **STDIO** — ideal para herramientas locales e integraciones con IDEs
- **HTTP/SSE** — ideal para servidores remotos o alojados en la nube

Ejemplo con ASP.NET Core:

```csharp
builder.Services
    .AddMcpServer()
    .WithHttpTransport()
    .WithToolsFromAssembly();

app.MapMcp();
```

---

## Buenas prácticas

- **Diseña tools idempotentes** — los agentes LLM pueden reintentar invocaciones de tools
- **Mantén las entradas y salidas simples y explícitas** — usa DTOs serializables a JSON
- **Usa inyección de dependencias** — facilita las pruebas y el intercambio de implementaciones
- **Escribe metadatos descriptivos** — ayuda a los modelos de IA a entender cuándo usar cada tool
- **Devuelve mensajes de error legibles por máquina** — los errores estructurados son más fáciles de gestionar

---

## Conclusión

Model Context Protocol ofrece una forma limpia y estandarizada de conectar modelos de IA con sistemas del mundo real. En lugar de incrustar la lógica de negocio dentro de prompts o APIs específicas de un modelo, MCP trata el contexto y las herramientas como infraestructura de primera clase.

Con el SDK oficial de C#, los desarrolladores .NET pueden construir aplicaciones listas para IA usando patrones familiares y sistemas existentes, manteniéndose a la vez agnósticos del modelo y preparados para el futuro.

El SDK todavía está evolucionando, pero los conceptos centrales son sólidos. Si estás construyendo herramientas impulsadas por IA, MCP merece la pena explorarlo.

---

## Lecturas adicionales

- [Model Context Protocol Specification](https://modelcontextprotocol.io/)
- [MCP C# SDK on GitHub](https://github.com/modelcontextprotocol/csharp-sdk)
- [.NET Blog: Build an MCP Server in C#](https://devblogs.microsoft.com/dotnet/build-a-model-context-protocol-mcp-server-in-csharp/)

---
