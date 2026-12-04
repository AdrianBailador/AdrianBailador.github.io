---
title: "Es gibt kein offizielles Claude Agent SDK für C#. Das sollte man statt dessen benutzen"
summary: "Das Claude Agent SDK (das Paket, das Claude in einen autonomen Coding-Agenten mit Tools, Berechtigungen und einer Konversationsschleife verwandelt) wird offiziell nur für Python und TypeScript veröffentlicht. In C# steckt das Nächstliegende tief im regulären Anthropic-SDK: ein `ToolRunner`-Helper, der die Tool-Use-Schleife für einen übernimmt. So baut man damit einen echten Agenten, der Dateien bearbeitet und Befehle ausführt, und wo die inoffiziellen Alternativen hinpassen."
date: "2026-09-19"
tags: ["dotnet", "csharp", "ai", "anthropic", "claude", "llm", "agents", "microsoft-extensions-ai"]
heroImage: "hero.png"
---

![Es gibt kein offizielles Claude Agent SDK für C#. Das sollte man statt dessen benutzen – von Adrian Bailador Panero](hero.png)

Ich habe nach dem C#-Äquivalent des [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) gesucht: dem Paket, das Anthropic für Python und TypeScript veröffentlicht und das die Tool-Use-Schleife, das Berechtigungssystem und die Subagents von Claude Code in etwas verpackt, das man in die eigene App einbetten kann. Es gibt keines, und Anthropics eigene Doku sagt das ohne Umschweife: "Das SDK ist als Library nur für Python und TypeScript verfügbar. Um dieselbe Agent-Schleife aus einer anderen Sprache zu steuern, startet man die CLI als Subprozess." C# bekommt keine abgespeckte Version des Agent SDK. Es bekommt etwas ganz anderes: Anthropics eigene [SDK-Vergleichsseite](https://platform.claude.com/docs/en/cli-sdks-libraries/overview) führt das NuGet-Paket `Anthropic` unter "Client SDK", derselben Kategorie wie Python, TypeScript, Go, Java, PHP und Ruby — ein allgemeiner Messages-API-Client, keine Agent-Runtime.

Diese Unterscheidung ist der Grund, warum dieser Beitrag existiert. Was ich nicht erwartet hatte: Das Client SDK für C# enthält bereits das Teil, das wirklich zählt. Tief in den eigenen Beispielen von `anthropic-sdk-csharp` versteckt sich `client.Beta.Messages.ToolRunner`: ein Helper, der die komplette agentische Schleife für einen ausführt (Nachrichten senden → Modell fragt nach einer Tool → man führt sie aus → gibt das Ergebnis zurück → wiederholt), gegen selbst definierte Tools. Es landete im April 2026 (v12.16.0) im SDK und bekommt zum Zeitpunkt dieses Schreibens im aktuellsten Release (v12.49.0, vom Tag vor diesem Beitrag) noch immer Feature-Arbeit, ist also keine verlassene Ecke des Beta-Namespace, in dem es lebt. Die These hier lautet nicht "hier ist ein Workaround für ein fehlendes SDK". Sie lautet: Man braucht kein Agent SDK, um in C# einen Agenten zu bauen, weil das Client SDK, das man ohnehin installieren würde, die Schleife bereits bereitstellt.

Dieser Beitrag baut darauf einen kleinen, aber echten Coding-Agenten auf (einer, der Dateien lesen, ein Verzeichnis auflisten, Dateien schreiben und Shell-Befehle gegen einen Workspace ausführen kann), und vergleicht diesen Weg dann mit den zwei anderen heute existierenden Optionen: dieselbe Schleife in `Microsoft.Extensions.AI` einzupacken, und die inoffiziellen .NET-Ports der Claude-Code-CLI selbst.

## Code

Beide unten gebauten Versionen sind durchgängig in einem begleitenden Repo lauffähig: [claude-agent-csharp](https://github.com/AdrianBailador/claude-agent-csharp). Es enthält `ToolRunnerAgent` für die rohe SDK-Schleife und `MeaiAgent` für die `Microsoft.Extensions.AI`-Version, dieselben vier Tools, derselbe eingeschränkte Workspace, dieselben Bestätigungs-Gates. Beide kompilieren saubar auf .NET 10, festgenagelt auf `Anthropic` 12.49.0 und `Microsoft.Extensions.AI` 10.10.0, was `dotnet add package` heute auch immer auflöst; man braucht nur einen `ANTHROPIC_API_KEY`, um sie auszuführen.

## Was "Agent" hier bedeutet

Ein Chat-Client beantwortet Fragen. Ein Agent entscheidet, welche von *euren* Funktionen er in welcher Reihenfolge aufruft, basierend auf dem, was vorherige Aufrufe zurückgegeben haben, bis er die Aufgabe für erledigt hält — ohne dass man diese Verzweigungslogik selbst schreiben muss.

Die Mechanik hinter jeder Umsetzung dieser Idee sind dieselben drei Schritte, wiederholt:

1. Die Konversation an das Modell senden, zusammen mit einer Liste von Tools, die es nutzen darf.
2. Enthält die Antwort des Modells einen `tool_use`-Block statt (oder neben) Text, die Tool lokal ausführen und das Ergebnis als `tool_result`-Block zurücksenden.
3. Wiederholen, bis das Modell mit `stop_reason: "end_turn"` antwortet (keine weiteren Tools angefragt).

`ToolRunner` implementiert genau diese Schleife. Man gibt ihm die ursprüngliche Anfrage und eine Liste von Tools; er liefert eine Nachricht pro Zug als `IAsyncEnumerable` zurück und führt dazwischen den eigenen Tool-Code aus.

## Eine Tool definieren

Eine Tool für `ToolRunner` ist ein `BetaRunnableTool`: eine JSON-Schema-Beschreibung, die das Modell liest, plus ein `Run`-Delegate, das ausgeführt wird, wenn das Modell danach fragt. Hier ist `read_file`, auf ein Workspace-Verzeichnis eingeschränkt, damit der Agent keine beliebigen Pfade auf dem Host lesen kann:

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

`list_directory` folgt derselben Form (eine String-Eingabe, ein String-Ergebnis):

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

Die zwei Tools, auf die es wirklich ankommt, sind die, die etwas verändern.

## Die Tools, die Dateisystem und Shell berühren, brauchen ein Gate

Alles, was nur liest, lässt sich gefahrlos automatisch ausführen. Alles, was eine Datei schreibt oder einen Befehl ausführt, nicht. Nicht weil dem Modell nicht zu vertrauen wäre, sondern weil eine falsche Vermutung (ein falscher Pfad, ein destruktiver One-Liner) genau die Art von Sache ist, die nicht ohne einen Menschen in der Schleife passieren sollte — dasselbe Prinzip, das auch hinter [sicherem Scheitern bei Exceptions](/blog/51-Exception-Security) steht, statt Eingaben standardmäßig zu vertrauen.

`write_file` fragt vor dem Schreiben nach Bestätigung:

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

`run_command` fügt neben der Bestätigung ein zweites Gate hinzu: eine Allowlist, damit das Modell nicht einmal etwas außerhalb einer bekannten Menge von Programmen vorschlagen kann.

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

Keines der beiden Gates ist in der Praxis optional. Die Allowlist verhindert, dass das Modell `rm -rf` überhaupt erst vorschlagen kann; die Bestätigung verhindert, dass ein legitim aussehender `git`- oder `dotnet`-Befehl unbeaufsichtigt läuft, bevor man ihn gelesen hat. Das ist auch genau die Lücke, die die CLI-Wrapper-SDKs aus dem letzten Abschnitt automatisch für einen füllen: Claude Codes eigenes Berechtigungssystem macht das schon, mit Hooks und einer `allowedTools`-Konfiguration, sodass man es nicht selbst zusammenbauen muss. Direkt auf `ToolRunner` aufzubauen bedeutet, dass diese Schicht in der eigenen Verantwortung liegt.

## Einbindung in die Schleife

Mit definierten Tools ist das Ausführen des Agenten der Teil, für den `ToolRunner` gebaut wurde:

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

Jede Iteration von `await foreach` ist ein vollständiger Zug des Modells. Im Hintergrund wird jeder `tool_use`-Block dieses Zugs per Name der passenden Tool zugeordnet, ausgeführt, und sein Ergebnis als `tool_result` angehängt, bevor die nächste Anfrage hinausgeht. Die Schleife läuft von selbst weiter, bis das Modell nichts mehr anzufragen hat.

## Dieselbe Schleife über Microsoft.Extensions.AI

Wer bereits auf der `IChatClient`-Abstraktion aus [dem MEAI-Beitrag](/blog/66-microsoft-extensions-ai-ichatclient) sitzt, braucht `ToolRunner` überhaupt nicht. `UseFunctionInvocation()` liefert dieselbe Schleife, angetrieben von C#-Methoden statt von handgeschriebenem JSON Schema:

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

`AIFunctionFactory.Create` reflektiert über die Methodensignatur und die `[Description]`-Attribute, um das Schema zu bauen, das man bei `ToolRunner` von Hand schreiben musste. Der Trade-off liegt in der Sichtbarkeit: `ToolRunner` liefert jeden Zwischenzug, während man iteriert; `FunctionInvokingChatClient` führt die gesamte Schleife intern aus und gibt die endgültige Antwort zurück, wobei die dazwischenliegenden Tool-Call- und Tool-Result-Nachrichten erst danach auf der Antwort verfügbar sind, statt live gestreamt zu werden. `ToolRunner` wählt man, wenn man die Schleife Zug für Zug beobachten oder unterbrechen will; MEAI, wenn man die Abstraktion bereits im Einsatz hat und nur das Ergebnis will.

## Wo das nicht hinreicht: Managed Agents und die CLI-Wrapper

Es gibt zwei weitere Optionen, die zu kennen sich lohnt, auch wenn dieser Beitrag sie nicht verwendet.

### Managed Agents

Das ist Anthropics eigene gehostete Alternative, ebenfalls im Beta-Namespace des C#-SDK (`Anthropic.Models.Beta.Agents`, `.Environments`, `.Sessions`). Man erstellt ein `Environment`, einen `Agent` und eine `Session` und streamt dann Session-Events, bis der Agent inaktiv wird. Anthropic betreibt die Sandbox; man verwaltet überhaupt keinen lokalen Prozess oder Workspace-Ordner. Das ist eine schwerere Verpflichtung: serverseitiger Zustand, ein anderes mentales Modell (Sessions und Events, nicht Nachrichten und Tool-Calls), und immer noch eine Beta-Oberfläche — deshalb habe ich sie noch nicht vor eine echte Arbeitslast gestellt.

### Die inoffiziellen CLI-Wrapper

Diese verfolgen einen ganz anderen Ansatz: Sie shellen zur tatsächlichen Claude-Code-CLI aus und legen deren Ausgabe als .NET-API frei. Es gibt mindestens drei separate Projekte in dieser Richtung, `claude-agent-sdk-dotnet` (Varianten dieses Namens von `gunpal5`, `0xeb` und `AJGit`) und `claude-code-sdk-csharp` (von `zxyao145` und `VeyDlin`). Das verschafft einem Claude Codes vollen Tool-Satz (Dateibearbeitung, Bash, Web Fetch, Subagents) und dessen Berechtigungssystem umsonst, auf Kosten einer CLI-Abhängigkeit und des Vertrauens in einen Drittanbieter-Wrapper darum. Ich habe keines davon gegen eine echte Aufgabe laufen lassen, also als Hinweis zur Prüfung behandeln, nicht als Empfehlung: vor einer Abhängigkeit Aktivität und Issue-Historie checken.

![Vergleich von ToolRunner, Microsoft.Extensions.AI, Managed Agents und inoffiziellen CLI-Wrappern zum Bau eines Claude-Coding-Agenten in C#, nach dem, was man bekommt, was man selbst verwaltet, wofür jeder passt, und dem Trade-off zwischen Kontrolle und Komplexität](comparison-table.png)

## Fazit

Das Fehlen eines offiziellen "Claude Agent SDK"-Pakets für C# ist nicht die Lücke, die es auf den ersten Blick zu sein scheint. Die Schleife, die dieses Paket verstecken soll, sind ein paar Dutzend Zeilen gegen `ToolRunner`, und das Primitiv steckt bereits im SDK, das man ohnehin installieren würde. Was C# noch nicht hat, ist die höhere Schicht, die Python und TypeScript gratis bekommen: eingebaute Permission-Modi, Hooks und Subagents — die Teile, die aus einer Tool-Use-Schleife etwas wie Claude Code selbst machen. Bis Anthropic sich entschließt, das zu veröffentlichen, lautet die ehrliche Antwort: Man baut es selbst — und weiß jetzt genau, wie viel davon man selbst bauen müsste.
