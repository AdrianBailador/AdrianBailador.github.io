---
title: "No existe un Claude Agent SDK oficial para C#. Esto es lo que usar en su lugar"
summary: "El Claude Agent SDK (el paquete que convierte a Claude en un agente de codificación autónomo con tools, permisos y un bucle de conversación) solo se publica oficialmente para Python y TypeScript. En C#, lo más parecido está enterrado dentro del SDK normal de Anthropic: un helper `ToolRunner` que te gestiona el bucle de uso de tools. Así se construye un agente real que edita archivos y ejecuta comandos con él, y dónde encajan las alternativas no oficiales."
date: "2026-09-19"
tags: ["dotnet", "csharp", "ai", "anthropic", "claude", "llm", "agents", "microsoft-extensions-ai"]
heroImage: "hero.png"
---

![No existe un Claude Agent SDK oficial para C#. Esto es lo que usar en su lugar – por Adrian Bailador Panero](hero.png)

Fui a buscar el equivalente en C# del [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview): el paquete que Anthropic publica para Python y TypeScript y que envuelve el bucle de uso de tools de Claude Code, el sistema de permisos y los subagentes en algo que puedes embeber en tu propia app. No existe, y la propia documentación de Anthropic lo dice sin rodeos: "El SDK está disponible como librería solo para Python y TypeScript. Para ejecutar el mismo bucle de agente desde otro lenguaje, lanza la CLI como subproceso." C# no recibe una versión reducida del Agent SDK. Recibe algo completamente distinto: la [página de comparación de SDKs](https://platform.claude.com/docs/en/cli-sdks-libraries/overview) de Anthropic clasifica el paquete NuGet `Anthropic` bajo "Client SDK", la misma categoría que Python, TypeScript, Go, Java, PHP y Ruby — un cliente de propósito general para la Messages API, no un runtime de agentes.

Esa distinción es la razón de ser de este post. Lo que no esperaba es que el Client SDK para C# ya contiene la pieza que importa. Enterrado en los propios ejemplos de `anthropic-sdk-csharp` está `client.Beta.Messages.ToolRunner`: un helper que ejecuta por ti el bucle agéntico completo (enviar mensajes → el modelo pide una tool → tú la ejecutas → devuelves el resultado → repites), contra las tools que definas. Se publicó en el SDK en abril de 2026 (v12.16.0) y sigue recibiendo trabajo de funcionalidad en la última versión a fecha de escribir esto (v12.49.0, del día anterior a este post), así que no es ningún rincón abandonado del namespace beta en el que vive. La tesis aquí no es "esto es un workaround para un SDK que falta". Es que no necesitas un Agent SDK para construir un agente en C#, porque el Client SDK que instalarías de todas formas ya expone el bucle.

Este post construye un agente de codificación pequeño pero real encima de él (uno que puede leer archivos, listar un directorio, escribir archivos, y ejecutar comandos de shell contra un workspace), y luego compara ese camino contra las otras dos opciones que existen hoy: envolver el mismo bucle en `Microsoft.Extensions.AI`, y los ports no oficiales en .NET de la propia CLI de Claude Code.

## Código

Ambas versiones construidas más abajo son ejecutables de principio a fin en un repositorio complementario: [claude-agent-csharp](https://github.com/AdrianBailador/claude-agent-csharp). Tiene `ToolRunnerAgent` para el bucle del SDK en crudo y `MeaiAgent` para la versión de `Microsoft.Extensions.AI`, mismas cuatro tools, mismo workspace acotado, mismas puertas de confirmación. Ambos compilan limpio contra .NET 10, fijados a `Anthropic` 12.49.0 y `Microsoft.Extensions.AI` 10.10.0, sea lo que sea que resuelva `dotnet add package` hoy; solo necesitas una `ANTHROPIC_API_KEY` para ejecutarlos.

## Qué significa "agente" aquí

Un cliente de chat responde preguntas. Un agente decide a cuáles de *tus* funciones llamar, en qué orden, basándose en lo que devolvieron las llamadas anteriores, hasta que considera que la tarea está terminada, sin que tú escribas esa lógica de ramificación tú mismo.

La mecánica detrás de toda implementación de esa idea son los mismos tres pasos, repetidos:

1. Enviar la conversación al modelo, junto con una lista de tools que puede usar.
2. Si la respuesta del modelo contiene un bloque `tool_use` en vez de (o junto a) texto, ejecuta la tool localmente y devuelve el resultado como un bloque `tool_result`.
3. Repetir hasta que el modelo responda con `stop_reason: "end_turn"` (ya no pide más tools).

`ToolRunner` implementa exactamente ese bucle. Le das la petición inicial y una lista de tools; te devuelve un mensaje por turno como `IAsyncEnumerable`, ejecutando tu código de tools entre medias.

## Definiendo una tool

Una tool para `ToolRunner` es un `BetaRunnableTool`: una descripción en JSON Schema que lee el modelo, más un delegado `Run` que se ejecuta cuando el modelo la pide. Aquí está `read_file`, acotada a un directorio de workspace para que el agente no pueda leer rutas arbitrarias en el host:

```csharp
using System.Text.Json;
using Anthropic;
using Anthropic.Helpers.Beta;
using Anthropic.Models.Beta.Messages;

var client = new AnthropicClient();
var workspaceRoot = Path.GetFullPath("./workspace");

string ResolveInWorkspace(string relativePath)
{
    var fullPath = Path.GetFullPath(Path.Combine(workspaceRoot, relativePath));
    if (!fullPath.StartsWith(workspaceRoot, StringComparison.Ordinal))
        throw new UnauthorizedAccessException($"'{relativePath}' escapes the workspace.");
    return fullPath;
}

var readFileTool = new BetaRunnableTool
{
    Name = "read_file",
    Definition = new BetaTool
    {
        Name = "read_file",
        Description = "Reads a UTF-8 text file from the workspace and returns its contents.",
        InputSchema = new InputSchema
        {
            Properties = new Dictionary<string, JsonElement>
            {
                ["path"] = JsonSerializer.SerializeToElement(
                    new { type = "string", description = "Path relative to the workspace root" }),
            },
            Required = ["path"],
        },
    },
    Run = (toolUse, _) =>
    {
        var path = toolUse.Input["path"].GetString()!;
        var content = File.ReadAllText(ResolveInWorkspace(path));
        return Task.FromResult<BetaToolResultBlockParamContent>(content);
    },
};
```

`list_directory` sigue la misma forma (una entrada string, un resultado string):

```csharp
var listDirectoryTool = new BetaRunnableTool
{
    Name = "list_directory",
    Definition = new BetaTool
    {
        Name = "list_directory",
        Description = "Lists files and subdirectories at a path inside the workspace.",
        InputSchema = new InputSchema
        {
            Properties = new Dictionary<string, JsonElement>
            {
                ["path"] = JsonSerializer.SerializeToElement(
                    new { type = "string", description = "Path relative to the workspace root, or \".\" for the root" }),
            },
            Required = ["path"],
        },
    },
    Run = (toolUse, _) =>
    {
        var path = toolUse.Input["path"].GetString()!;
        var entries = Directory.GetFileSystemEntries(ResolveInWorkspace(path))
            .Select(Path.GetFileName);
        return Task.FromResult<BetaToolResultBlockParamContent>(string.Join("\n", entries));
    },
};
```

Las dos tools que importan más son las que cambian algo.

## Las tools que tocan el sistema de archivos y la shell necesitan una puerta

Cualquier cosa que lee es segura para ejecutarse automáticamente. Cualquier cosa que escribe un archivo o ejecuta un comando no lo es. No porque el modelo no sea de confianza, sino porque una suposición equivocada (una ruta mala, un one-liner destructivo) es exactamente el tipo de cosa que no debería ocurrir sin un humano en el bucle, el mismo principio detrás de [fallar de forma segura ante excepciones](/blog/51-Exception-Security) en vez de confiar en la entrada por defecto.

`write_file` pide confirmación antes de escribir:

```csharp
var writeFileTool = new BetaRunnableTool
{
    Name = "write_file",
    Definition = new BetaTool
    {
        Name = "write_file",
        Description = "Writes UTF-8 text to a file in the workspace, creating directories as needed.",
        InputSchema = new InputSchema
        {
            Properties = new Dictionary<string, JsonElement>
            {
                ["path"] = JsonSerializer.SerializeToElement(new { type = "string" }),
                ["content"] = JsonSerializer.SerializeToElement(new { type = "string" }),
            },
            Required = ["path", "content"],
        },
    },
    Run = async (toolUse, ct) =>
    {
        var path = toolUse.Input["path"].GetString()!;
        var content = toolUse.Input["content"].GetString()!;
        var fullPath = ResolveInWorkspace(path);

        Console.WriteLine($"\n  [confirm] write {content.Length} chars to '{path}'? (y/n)");
        if (Console.ReadLine()?.Trim().ToLowerInvariant() != "y")
            return "The user declined this write.";

        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        await File.WriteAllTextAsync(fullPath, content, ct);
        return $"Wrote {content.Length} characters to {path}.";
    },
};
```

`run_command` añade una segunda puerta encima de la confirmación: una allowlist, para que el modelo ni siquiera pueda proponer algo fuera de un conjunto conocido de programas.

```csharp
using System.Diagnostics;

var allowedPrograms = new HashSet<string> { "dotnet", "git", "ls" };

var runCommandTool = new BetaRunnableTool
{
    Name = "run_command",
    Definition = new BetaTool
    {
        Name = "run_command",
        Description = "Runs an allowlisted shell command inside the workspace and returns its output.",
        InputSchema = new InputSchema
        {
            Properties = new Dictionary<string, JsonElement>
            {
                ["command"] = JsonSerializer.SerializeToElement(new { type = "string" }),
            },
            Required = ["command"],
        },
    },
    Run = async (toolUse, ct) =>
    {
        var command = toolUse.Input["command"].GetString()!;
        var program = command.Split(' ', 2)[0];
        if (!allowedPrograms.Contains(program))
            return $"Blocked: '{program}' is not on the allowlist.";

        Console.WriteLine($"\n  [confirm] run '{command}' in {workspaceRoot}? (y/n)");
        if (Console.ReadLine()?.Trim().ToLowerInvariant() != "y")
            return "The user declined this command.";

        var psi = new ProcessStartInfo(OperatingSystem.IsWindows() ? "cmd.exe" : "/bin/sh")
        {
            ArgumentList = { OperatingSystem.IsWindows() ? "/c" : "-c", command },
            WorkingDirectory = workspaceRoot,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };

        using var process = Process.Start(psi)!;
        var stdout = await process.StandardOutput.ReadToEndAsync(ct);
        var stderr = await process.StandardError.ReadToEndAsync(ct);
        await process.WaitForExitAsync(ct);
        return $"{stdout}\n{stderr}".Trim();
    },
};
```

Ninguna de las dos puertas es opcional en la práctica. La allowlist impide que el modelo llegue a proponer `rm -rf` en primer lugar; la confirmación impide que un comando `git` o `dotnet` de apariencia legítima se ejecute sin vigilancia antes de que lo hayas leído. Este es también exactamente el hueco que los SDKs envoltorio de CLI de la última sección te rellenan automáticamente: el propio sistema de permisos de Claude Code ya hace esto, con hooks y una configuración `allowedTools`, así que no tienes que montarlo a mano. Construir directamente sobre `ToolRunner` significa que esta capa es cosa tuya.

## Conectándolo al bucle

Con las tools definidas, ejecutar el agente es la parte para la que `ToolRunner` fue construido:

```csharp
var runner = client.Beta.Messages.ToolRunner(
    new MessageCreateParams
    {
        Model = Anthropic.Models.Messages.Model.ClaudeSonnet5,
        MaxTokens = 4096,
        Messages =
        [
            new()
            {
                Role = Role.User,
                Content = "Add a .gitignore for a .NET project to the workspace, then run `git status`.",
            },
        ],
    },
    [readFileTool, listDirectoryTool, writeFileTool, runCommandTool]
);

await foreach (var message in runner)
{
    foreach (var block in message.Content)
    {
        if (block.TryPickText(out var text))
            Console.WriteLine(text.Text);
    }
}
```

Cada iteración de `await foreach` es un turno completo del modelo. Por detrás, cada bloque `tool_use` de ese turno se empareja con la tool por nombre, se ejecuta, y su resultado se añade como `tool_result` antes de que salga la siguiente petición. El bucle sigue avanzando solo hasta que al modelo no le queda nada que pedir.

## El mismo bucle a través de Microsoft.Extensions.AI

Si ya estás sobre la abstracción `IChatClient` de [el post de MEAI](/blog/66-microsoft-extensions-ai-ichatclient), no necesitas `ToolRunner` en absoluto. `UseFunctionInvocation()` te da el mismo bucle, impulsado por métodos C# en vez de JSON Schema escrito a mano:

```csharp
using System.ComponentModel;
using Anthropic;
using Microsoft.Extensions.AI;

[Description("Reads a UTF-8 text file from the workspace and returns its contents.")]
string ReadFile([Description("Path relative to the workspace root")] string path) =>
    File.ReadAllText(ResolveInWorkspace(path));

[Description("Writes UTF-8 text to a file in the workspace, after confirmation.")]
string WriteFile(string path, string content)
{
    Console.WriteLine($"\n  [confirm] write {content.Length} chars to '{path}'? (y/n)");
    if (Console.ReadLine()?.Trim().ToLowerInvariant() != "y")
        return "The user declined this write.";

    var fullPath = ResolveInWorkspace(path);
    Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
    File.WriteAllText(fullPath, content);
    return $"Wrote {content.Length} characters to {path}.";
}

IChatClient chatClient = new AnthropicClient()
    .AsIChatClient("claude-sonnet-5")
    .AsBuilder()
    .UseFunctionInvocation()
    .Build();

ChatOptions options = new() { Tools = [AIFunctionFactory.Create(ReadFile), AIFunctionFactory.Create(WriteFile)] };

var response = await chatClient.GetResponseAsync(
    "Add a .gitignore for a .NET project to the workspace, then show me its contents.", options);

Console.WriteLine(response);
```

`AIFunctionFactory.Create` reflexiona sobre la firma del método y los atributos `[Description]` para construir el schema que `ToolRunner` necesitaba que escribieras a mano. El trade-off es visibilidad: `ToolRunner` te entrega cada turno intermedio mientras iteras; `FunctionInvokingChatClient` ejecuta todo el bucle internamente y te da la respuesta final, con los mensajes intermedios de tool-call y tool-result disponibles en la respuesta después, en lugar de transmitidos a medida que ocurren. Elige `ToolRunner` cuando quieras observar o interrumpir el bucle turno a turno; elige MEAI cuando ya tengas la abstracción montada y solo quieras el resultado.

## Hasta donde esto no llega: Managed Agents y los wrappers de CLI

Existen otras dos opciones, que merece la pena conocer aunque este post no las use.

### Managed Agents

Esta es la alternativa gestionada propia de Anthropic, también en el namespace beta del SDK de C# (`Anthropic.Models.Beta.Agents`, `.Environments`, `.Sessions`). Creas un `Environment`, un `Agent` y una `Session`, y luego vas transmitiendo eventos de sesión hasta que el agente queda inactivo. Anthropic ejecuta el sandbox; no gestionas ningún proceso local ni directorio de workspace en absoluto. Es un compromiso más pesado: estado en el servidor, un modelo mental distinto (sesiones y eventos, no mensajes y llamadas a tools), y todavía una superficie beta, así que todavía no la he puesto delante de una carga de trabajo real.

### Los wrappers no oficiales de CLI

Estos adoptan un enfoque completamente distinto: hacen shell out a la propia CLI de Claude Code y expone su salida como una API .NET. Existen al menos tres proyectos distintos en esta línea, `claude-agent-sdk-dotnet` (variaciones de ese nombre de `gunpal5`, `0xeb` y `AJGit`) y `claude-code-sdk-csharp` (de `zxyao145` y `VeyDlin`). Eso te da gratis el conjunto completo de tools de Claude Code (edición de archivos, bash, web fetch, subagentes) y su sistema de permisos, al coste de una dependencia de CLI y de confiar en un wrapper de terceros alrededor de ella. No he ejecutado ninguno de ellos contra una tarea real, así que trátalo como una pista que evaluar y no como una recomendación: revisa la actividad y el historial de issues antes de depender de uno.

![Comparación de ToolRunner, Microsoft.Extensions.AI, Managed Agents y los wrappers no oficiales de CLI para construir un agente de codificación de Claude en C#, por lo que obtienes, lo que gestionas tú, para qué sirve cada uno, y el trade-off entre control y complejidad](comparison-table.png)

## Conclusión

La ausencia de un paquete oficial "Claude Agent SDK" para C# no es el hueco que parece a primera vista. El bucle que ese paquete existe para ocultar son unas pocas decenas de líneas contra `ToolRunner`, y la pieza básica ya está en el SDK que instalarías de todas formas. Lo que C# todavía no tiene es la capa de más alto nivel que Python y TypeScript obtienen gratis: modos de permisos integrados, hooks y subagentes, las partes que convierten un bucle de uso de tools en algo parecido al propio Claude Code. Hasta que Anthropic decida publicar eso, la respuesta honesta es que eres tú quien lo construye, y ahora sabes exactamente cuánto de ello tendrías que construir.
