---
title: "Il n'existe pas de Claude Agent SDK officiel pour C#. Voici quoi utiliser à la place"
summary: "Le Claude Agent SDK (le package qui transforme Claude en agent de codage autonome avec des tools, des permissions et une boucle de conversation) n'est publié officiellement que pour Python et TypeScript. En C#, ce qui s'en rapproche le plus est enfoui dans le SDK Anthropic classique : un helper `ToolRunner` qui gère la boucle d'utilisation des tools pour vous. Voici comment construire avec lui un véritable agent capable d'éditer des fichiers et d'exécuter des commandes, et où se situent les alternatives non officielles."
date: "2026-09-19"
tags: ["dotnet", "csharp", "ai", "anthropic", "claude", "llm", "agents", "microsoft-extensions-ai"]
heroImage: "hero.png"
---

![Il n'existe pas de Claude Agent SDK officiel pour C#. Voici quoi utiliser à la place – par Adrian Bailador Panero](hero.png)

Je suis parti à la recherche de l'équivalent C# du [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) : le package que publie Anthropic pour Python et TypeScript, qui enveloppe la boucle d'utilisation des tools de Claude Code, son système de permissions et ses subagents dans quelque chose qu'on peut embarquer dans sa propre application. Il n'y en a pas, et la documentation d'Anthropic elle-même le dit sans détour : "Le SDK est disponible en tant que librairie uniquement pour Python et TypeScript. Pour piloter la même boucle d'agent depuis un autre langage, lancez le CLI en tant que sous-processus." C# n'obtient pas une version réduite de l'Agent SDK. Il obtient quelque chose de totalement différent : la [page de comparaison des SDK](https://platform.claude.com/docs/en/cli-sdks-libraries/overview) d'Anthropic classe le package NuGet `Anthropic` sous "Client SDK", la même catégorie que Python, TypeScript, Go, Java, PHP et Ruby — un client généraliste pour la Messages API, pas un runtime d'agent.

Cette distinction est la raison d'être de cet article. Ce que je ne m'attendais pas à trouver, c'est que le Client SDK pour C# contient déjà la pièce qui compte. Enfoui dans les propres exemples d'`anthropic-sdk-csharp` se trouve `client.Beta.Messages.ToolRunner` : un helper qui exécute pour vous toute la boucle agentique (envoyer des messages → le modèle demande une tool → vous l'exécutez → vous renvoyez le résultat → vous répétez), sur les tools que vous définissez. Il est apparu dans le SDK en avril 2026 (v12.16.0) et reçoit encore des évolutions fonctionnelles dans la dernière version au moment où j'écris ceci (v12.49.0, datée de la veille de cet article), donc ce n'est pas un coin abandonné du namespace beta où il réside. La thèse ici n'est pas "voici une solution de contournement pour un SDK manquant". C'est que vous n'avez pas besoin d'un Agent SDK pour construire un agent en C#, parce que le Client SDK que vous installeriez de toute façon expose déjà la boucle.

Cet article construit par-dessus un agent de codage petit mais réel (capable de lire des fichiers, lister un répertoire, écrire des fichiers, et exécuter des commandes shell dans un workspace), puis compare cette approche aux deux autres options qui existent aujourd'hui : envelopper la même boucle dans `Microsoft.Extensions.AI`, et les ports .NET non officiels du CLI Claude Code lui-même.

## Code

Les deux versions construites ci-dessous sont exécutables de bout en bout dans un repo compagnon : [claude-agent-csharp](https://github.com/AdrianBailador/claude-agent-csharp). Il contient `ToolRunnerAgent` pour la boucle SDK brute et `MeaiAgent` pour la version `Microsoft.Extensions.AI`, avec les mêmes quatre tools, le même workspace restreint, les mêmes verrous de confirmation. Les deux compilent proprement sur .NET 10, épinglés sur `Anthropic` 12.49.0 et `Microsoft.Extensions.AI` 10.10.0, quelle que soit la version que `dotnet add package` résout aujourd'hui ; il vous faut seulement une `ANTHROPIC_API_KEY` pour les exécuter.

## Ce que "agent" signifie ici

Un client de chat répond à des questions. Un agent décide laquelle de *vos* fonctions appeler, dans quel ordre, en fonction de ce que les appels précédents ont renvoyé, jusqu'à ce qu'il estime la tâche terminée, sans que vous ayez à écrire vous-même cette logique de branchement.

La mécanique derrière chaque implémentation de cette idée tient aux trois mêmes étapes, répétées :

1. Envoyer la conversation au modèle, avec une liste de tools qu'il est autorisé à utiliser.
2. Si la réponse du modèle contient un bloc `tool_use` au lieu de (ou en plus de) du texte, exécuter la tool localement et renvoyer le résultat sous forme de bloc `tool_result`.
3. Répéter jusqu'à ce que le modèle réponde avec `stop_reason: "end_turn"` (plus aucune tool demandée).

`ToolRunner` implémente exactement cette boucle. Vous lui donnez la requête initiale et une liste de tools ; il vous renvoie un message par tour sous forme d'`IAsyncEnumerable`, en exécutant votre code de tool entre-temps.

## Définir une tool

Une tool pour `ToolRunner` est un `BetaRunnableTool` : une description JSON Schema que le modèle lit, plus un délégué `Run` qui s'exécute quand le modèle la demande. Voici `read_file`, restreinte à un répertoire de workspace afin que l'agent ne puisse pas lire des chemins arbitraires sur l'hôte :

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

`list_directory` suit la même forme (une entrée string, un résultat string) :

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

Les deux tools qui comptent le plus sont celles qui changent quelque chose.

## Les tools qui touchent au système de fichiers et au shell ont besoin d'un verrou

Tout ce qui lit peut s'exécuter automatiquement sans risque. Tout ce qui écrit un fichier ou exécute une commande ne le peut pas. Pas parce que le modèle n'est pas fiable, mais parce qu'une mauvaise estimation (un chemin erroné, un one-liner destructeur) est exactement le genre de chose qui ne devrait pas se produire sans un humain dans la boucle — le même principe qui sous-tend [l'échec sécurisé face aux exceptions](/blog/51-Exception-Security) plutôt que de faire confiance à l'entrée par défaut.

`write_file` demande confirmation avant d'écrire :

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

`run_command` ajoute un second verrou en plus de la confirmation : une allowlist, pour que le modèle ne puisse même pas proposer quoi que ce soit en dehors d'un ensemble connu de programmes.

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

Aucun des deux verrous n'est optionnel en pratique. L'allowlist empêche le modèle de ne même proposer un `rm -rf` au départ ; la confirmation empêche une commande `git` ou `dotnet` d'apparence légitime de s'exécuter sans surveillance avant que vous ne l'ayez lue. C'est aussi exactement le vide que les SDK wrappers de CLI de la dernière section comblent automatiquement pour vous : le système de permissions de Claude Code le fait déjà, avec des hooks et une configuration `allowedTools`, donc vous n'avez pas à le recoder à la main. Construire directement sur `ToolRunner` signifie que cette couche est à votre charge.

## Le connecter à la boucle

Les tools définies, exécuter l'agent est la partie pour laquelle `ToolRunner` a été conçu :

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

Chaque itération du `await foreach` est un tour complet du modèle. En arrière-plan, chaque bloc `tool_use` de ce tour est associé à la tool par son nom, exécuté, et son résultat ajouté sous forme de `tool_result` avant que la requête suivante ne parte. La boucle continue d'avancer d'elle-même jusqu'à ce que le modèle n'ait plus rien à demander.

## La même boucle via Microsoft.Extensions.AI

Si vous êtes déjà sur l'abstraction `IChatClient` décrite dans [l'article MEAI](/blog/66-microsoft-extensions-ai-ichatclient), vous n'avez pas besoin de `ToolRunner` du tout. `UseFunctionInvocation()` vous donne la même boucle, pilotée par des méthodes C# plutôt que par du JSON Schema écrit à la main :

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

`AIFunctionFactory.Create` fait de la réflexion sur la signature de la méthode et les attributs `[Description]` pour construire le schema que `ToolRunner` vous demandait d'écrire à la main. Le compromis se situe au niveau de la visibilité : `ToolRunner` vous livre chaque tour intermédiaire au fil de l'itération ; `FunctionInvokingChatClient` exécute toute la boucle en interne et vous donne la réponse finale, les messages intermédiaires de tool-call et tool-result étant disponibles sur la réponse après coup plutôt que diffusés au fur et à mesure. Choisissez `ToolRunner` quand vous voulez observer ou interrompre la boucle tour par tour ; choisissez MEAI quand vous avez déjà l'abstraction en place et voulez simplement le résultat.

## Là où cela ne va pas : Managed Agents et les wrappers de CLI

Deux autres options existent, qu'il vaut la peine de connaître même si cet article ne les utilise pas.

### Managed Agents

C'est l'alternative hébergée propre à Anthropic, également dans le namespace beta du SDK C# (`Anthropic.Models.Beta.Agents`, `.Environments`, `.Sessions`). Vous créez un `Environment`, un `Agent` et une `Session`, puis vous recevez en flux les événements de session jusqu'à ce que l'agent devienne inactif. Anthropic exécute le sandbox ; vous ne gérez ni processus local ni répertoire de workspace du tout. C'est un engagement plus lourd : état côté serveur, modèle mental différent (sessions et événements, pas messages et appels de tools), et toujours une surface beta, donc je ne l'ai pas encore mise face à une charge de travail réelle.

### Les wrappers de CLI non officiels

Ceux-ci adoptent une approche entièrement différente : ils font un shell out vers le vrai CLI Claude Code et exposent sa sortie comme une API .NET. Il existe au moins trois projets distincts dans cette veine, `claude-agent-sdk-dotnet` (des variations de ce nom chez `gunpal5`, `0xeb` et `AJGit`) et `claude-code-sdk-csharp` (chez `zxyao145` et `VeyDlin`). Cela vous donne gratuitement l'ensemble complet des tools de Claude Code (édition de fichiers, bash, web fetch, subagents) et son système de permissions, au prix d'une dépendance au CLI et de la confiance accordée à un wrapper tiers autour de lui. Je n'en ai exécuté aucun contre une tâche réelle, donc traitez cela comme une piste à évaluer plutôt qu'une recommandation : vérifiez l'activité et l'historique des issues avant d'en dépendre.

![Comparaison de ToolRunner, Microsoft.Extensions.AI, Managed Agents et des wrappers de CLI non officiels pour construire un agent de codage Claude en C#, selon ce que vous obtenez, ce que vous gérez vous-même, à quoi chacun convient, et le compromis entre contrôle et complexité](comparison-table.png)

## Conclusion

L'absence d'un package officiel "Claude Agent SDK" pour C# n'est pas le vide qu'elle paraît être au premier abord. La boucle que ce package existe pour masquer tient en quelques dizaines de lignes avec `ToolRunner`, et la primitive se trouve déjà dans le SDK que vous installeriez de toute façon. Ce que C# n'a pas encore, c'est la couche de plus haut niveau que Python et TypeScript obtiennent gratuitement : des modes de permission intégrés, des hooks, et des subagents — les éléments qui transforment une boucle d'utilisation de tools en quelque chose comme Claude Code lui-même. Jusqu'à ce qu'Anthropic décide de publier cela, la réponse honnête est que c'est vous qui le construisez, et maintenant vous savez exactement combien vous devriez en construire vous-même.
