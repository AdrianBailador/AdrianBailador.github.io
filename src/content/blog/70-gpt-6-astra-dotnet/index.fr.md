---
title: "GPT-6 Astra pour .NET : ce qui change dans l'API, et là où le SDK n'a pas encore rattrapé le retard"
summary: "OpenAI a lancé GPT-6 Astra le 3 septembre 2026. Avant de le brancher sur un projet .NET, voici le véritable contrat d'API — fenêtre de contexte, tarification, effort de raisonnement — vérifié contre la documentation en direct, plus ce que j'ai trouvé en installant le vrai package NuGet OpenAI : le client stable ne peut pas du tout faire de tool calling avec Astra, le client qui le peut est encore expérimental, et les niveaux de raisonnement nommés du SDK s'arrêtent avant ce que le modèle documente."
date: "2026-09-06"
tags: ["dotnet", "csharp", "ai", "openai", "chatgpt", "llm", "microsoft-extensions-ai"]
heroImage: "Astra.png"
draft: false
---

![GPT-6 Astra pour .NET : ce qui change dans l'API, et là où le SDK n'a pas encore rattrapé le retard – par Adrian Bailador Panero](Astra.png)

OpenAI a sorti GPT-6 Astra le 3 septembre 2026 — décrit comme un "nouveau niveau de capacité" pour l'utilisation d'ordinateur, la navigation, le code, et le travail agentique de longue durée. Le déploiement se fait par phases : d'abord à un ensemble limité d'entreprises du programme de cybersécurité Daybreak d'OpenAI, puis à ChatGPT Plus/Pro/Business/Enterprise, à l'API OpenAI, à Microsoft Foundry (Azure), et à AWS Bedrock.

Les articles d'annonce ne disent jamais ce qui casse réellement quand on pointe son code .NET vers un nouvel ID de modèle. J'ai donc fait ce que j'avais fait pour [Claude Fable 5](/blog/67-claude-fable-5-dotnet-evaluation) quelques semaines plus tôt : vérifier le véritable contrat d'API du modèle contre la documentation en direct d'OpenAI, puis installer le vrai package NuGet `OpenAI` (version 2.13.0, quoi que `dotnet add package OpenAI` donne aujourd'hui) et inspecter ce qu'il expose réellement, plutôt que de me fier à l'exemple de code d'un article de blog. L'écart entre les deux s'est révélé être la partie la plus utile de cet article.

## Code

Les trois exemples ci-dessous sont exécutables de bout en bout dans un repo compagnon : [gpt-6-astra-dotnet](https://github.com/AdrianBailador/gpt-6-astra-dotnet) — un mode par forme de client (`chat`, `meai`, `responses`), même prompt pour les trois. `meai` fixe aussi l'effort de raisonnement via l'abstraction de plus haut niveau couverte plus loin dans cet article, donc ce n'est pas une comparaison strictement équivalente avec les deux autres ; le README du repo précise exactement ce que chaque mode exécute.

## Ce qu'il y a vraiment dans le modèle

L'ID du modèle est `gpt-6-astra`. La fenêtre de contexte est de 1 050 000 tokens, la sortie maximale est de 128 000 — laissant environ 922 000 pour l'entrée, bien que ce soit ma propre soustraction, pas un chiffre qu'OpenAI affirme explicitement. L'entrée accepte texte et images ; la sortie est uniquement textuelle. La date de coupure des connaissances est le 30 avril 2026. Le modèle est accessible via Chat Completions, Responses et Batch, avec streaming, structured outputs, entrée d'image et prompt caching pris en charge partout. L'effort de raisonnement accepte cinq valeurs : `low`, `medium`, `high`, `xhigh`, `max`.

### Tarification, selon la page de prix en direct

![Tarification de l'API GPT-6 Astra par 1M de tokens : 10$ en entrée, 1$ en entrée mise en cache, 12,50$ pour les écritures de cache, 50$ en sortie](pricing.png)

Les requêtes dépassant 272K tokens d'entrée sont facturées au double du tarif entrée/cache et à 1,5 fois le tarif de sortie pour la requête entière — pas seulement le dépassement. Batch et Flex fonctionnent tous les deux à 50% des tarifs standard. Il existe aussi un mode Fast, tarifé au double des tarifs applicables — la documentation s'engage sur le prix, pas sur une accélération précise, donc je ne vais pas en inventer une non plus.

## L'appeler depuis .NET : deux voies, l'une d'elles expérimentale

`dotnet add package OpenAI` installe actuellement la 2.13.0. Il expose GPT-6 Astra via deux clients différents, et un seul des deux est disponible sans adopter une API expérimentale.

### La voie stable : Chat Completions

`OpenAI.Chat.ChatClient` ne porte aucun attribut expérimental — c'est la voie de production depuis un certain temps, et GPT-6 Astra fonctionne à travers lui comme n'importe quel autre modèle de chat :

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

Et via `Microsoft.Extensions.AI` (un package séparé, `Microsoft.Extensions.AI.OpenAI`), le pont est tout aussi anodin, ce qui est précisément le but si vous êtes déjà standardisé sur `IChatClient` comme je l'ai décrit dans [mon article sur Microsoft.Extensions.AI](/blog/66-microsoft-extensions-ai-ichatclient) :

```csharp
using OpenAI.Chat;
using Microsoft.Extensions.AI;

IChatClient client = new ChatClient("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"))
    .AsIChatClient();

var response = await client.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.");

Console.WriteLine(response);
```

`OpenAIClientExtensions.AsIChatClient(this ChatClient)` n'a pas non plus d'attribut `[Experimental]`. C'est la forme vers laquelle se tourner tant qu'Astra se contente de répondre à des questions, sans appeler de tool.

Un piège de packaging qui vaut la peine de connaître avant d'ajouter les deux : `Microsoft.Extensions.AI.OpenAI` 10.9.0 déclare une dépendance à `OpenAI >= 2.12.0 && < 2.13.0`. `dotnet add package OpenAI` seul résout vers 2.13.0, un patch en dehors de cette plage — ajoutez les deux packages de façon naïve et vous obtiendrez un avertissement `NU1608` sur une version hors de la contrainte de dépendance. Ça restaure et compile quand même, mais ça vaut le coup d'épingler explicitement la version d'`OpenAI` si vous voulez un log de restore propre.

Cette mise en garde sur le fait de ne pas appeler de tools n'est pas anodine. Les notes de version d'Astra chez OpenAI le disent clairement : le tool calling nécessite la Responses API, et si vous appelez déjà des tools via Chat Completions contre un autre modèle, il existe un guide de migration dédié pour basculer vers Responses. Pour Astra spécifiquement, function calling, web search, file search, code interpreter, computer use et MCP vivent tous sur le client toujours verrouillé derrière `OPENAI001` — le client stable répond aux questions, l'expérimental est là où le comportement agentique vit réellement.

### La voie expérimentale : Responses API

`OpenAI.Responses.ResponsesClient`, la classe entière, est marquée `[Experimental("OPENAI001")]`. Ce n'est pas un avertissement isolé sur une méthode ; essayez de la construire et le compilateur vous arrête net jusqu'à ce que vous supprimiez le diagnostic :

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

Pour tout ce qui dépasse la surcharge de confort à trois strings (tools, options de raisonnement, structured output), vous construisez un `CreateResponseOptions` (pas `ResponseCreationOptions`, ce que j'aurais deviné d'après la prose de la documentation elle-même avant vérification) :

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

Le même package `Microsoft.Extensions.AI.OpenAI` publie aussi `AsIChatClient(this ResponsesClient, string)` — et celui-là aussi est `[Experimental("OPENAI001")]`, de façon cohérente.

## L'écart : les niveaux de raisonnement nommés s'arrêtent à `High`

Voilà la partie qui vaut la peine d'être connue avant de planifier quoi que ce soit autour. Les valeurs documentées de `reasoning.effort` pour GPT-6 Astra sont `low`, `medium`, `high`, `xhigh`, `max` — et, chose à souligner à part, Astra n'accepte explicitement *pas* `none`. C'est une petite ironie vu ce qui suit : les deux enums de confort du SDK .NET (`ChatReasoningEffortLevel` pour Chat Completions, `ResponseReasoningEffortLevel` pour Responses) exposent chacun exactement cinq membres statiques en 2.13.0 : `None`, `Minimal`, `Low`, `Medium`, `High`. La seule valeur nommée vers laquelle on se tournerait le plus vite par habitude est précisément celle que ce modèle rejettera.

Ni `xhigh` ni `max` n'existent comme membre nommé sur l'un ou l'autre type — mais cela ne signifie pas que le SDK .NET ne peut pas les envoyer, seulement qu'il ne leur a pas encore donné de nom. Les deux types sont des wrappers de string extensibles plutôt que de vrais enums C#, chacun avec un constructeur `string` public, et j'ai trouvé une preuve directe que le wrapper est fait précisément pour porter cela : l'intégration OpenAI de `Microsoft.Extensions.AI` le fait déjà elle-même en interne. `Microsoft.Extensions.AI.Abstractions` 10.9.0 définit `ReasoningEffort` comme `None`, `Low`, `Medium`, `High`, `ExtraHigh` sur `ChatOptions.Reasoning`, et le mapping à l'intérieur de `Microsoft.Extensions.AI.OpenAI` 10.9.0 envoie `ExtraHigh` sous la forme `new ChatReasoningEffortLevel("xhigh")` — j'ai confirmé que la chaîne littérale UTF-16 `"xhigh"` est bien incluse dans la vraie DLL 10.9.0 que j'ai épinglée dans le repo compagnon, pas seulement dans un échantillon plus récent de la branche `main` sur GitHub. Donc ceci fonctionne à la couche `IChatClient` sans avoir à écrire la chaîne brute soi-même :

```csharp
IChatClient client = new ChatClient("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"))
    .AsIChatClient();

var response = await client.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.",
    new ChatOptions { Reasoning = new ReasoningOptions { Effort = ReasoningEffort.ExtraHigh } });
```

`ReasoningEffort` s'arrête à `ExtraHigh`, cela dit — il n'y a pas d'équivalent au niveau de l'abstraction pour `max`. Pour atteindre cette valeur, ou pour utiliser `xhigh`/`max` directement contre les types bruts du SDK, il faut revenir à construire la chaîne soi-même :

```csharp
ReasoningEffortLevel = new ChatReasoningEffortLevel("max"),
```

Ce que je n'ai pas fait, c'est tirer cela contre un véritable endpoint GPT-6 Astra en production pour confirmer que l'API accepte `max` en retour avec un 200 plutôt qu'une erreur de validation. Confirmer que le SDK est disposé à *envoyer* une chaîne arbitraire et confirmer qu'Astra est disposé à l'*accepter* sont deux affirmations distinctes, et seule la première est vérifiée ici. Si vous le testez avant que je ne fasse ce suivi, j'aimerais vraiment le savoir.

## Ce qui reste ouvert

Tout ce qui précède (les spécifications du modèle, la carte tarifaire, les noms de classes, l'attribut `[Experimental]`, la chaîne `"xhigh"` incluse dans la DLL publiée de `Microsoft.Extensions.AI.OpenAI`) est vérifié contre la documentation en direct et la surface compilée réelle du SDK, pas contre l'article d'annonce ou l'extrait de blog de quelqu'un d'autre. Ce qui n'est pas encore vérifié : si l'API de GPT-6 Astra accepte réellement `max` en retour avec un 200, et une tâche réelle exécutée via `high` contre `xhigh` à travers le client expérimental Responses pour voir si l'effort supplémentaire justifie le coût doublé en tokens sur une charge de travail .NET réelle — le même suivi que je dois encore depuis l'article sur Fable 5. Cette comparaison est la prochaine étape, une fois que GPT-6 Astra sortira du déploiement par phases et sera accessible sans invitation Daybreak.
