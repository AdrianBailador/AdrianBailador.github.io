---
title: "Claude Fable 5 pour .NET : ce qui change vraiment dans l'API, et ce que ça coûte"
summary: "Fable 5 est le modèle le plus capable d'Anthropic, facturé au-dessus d'Opus 5, avec un thinking qu'on ne peut pas désactiver et une rétention des données de 30 jours imposée comme exigence stricte. Avant de décider s'il a sa place dans une stack .NET, voici exactement ce qui change dans la forme de la requête — vérifié contre la documentation en direct d'Anthropic et le code source même du SDK C# — et comment le câbler, aussi bien avec le SDK brut qu'au travers de Microsoft.Extensions.AI."
date: "2026-08-12"
tags: ["dotnet", "csharp", "ai", "anthropic", "claude", "llm", "microsoft-extensions-ai"]
draft: true
---

Quelques semaines après avoir écrit sur [Microsoft.Extensions.AI et `IChatClient`](/blog/microsoft-extensions-ai-ichatclient), Anthropic a sorti Claude Fable 5 — leur modèle le plus capable largement disponible, situé au-dessus d'Opus 5 à la fois en prix et en surface d'API. Ce n'est pas une révision d'Opus qu'on branche avec un simple changement de chaîne : trois de ses règles de forme de requête sont des contraintes strictes, pas des réglages fins, et les rater donne un 400, pas un avertissement.

Avant de câbler quoi que ce soit dans un projet .NET, je voulais le contrat réel, pas le billet de blog d'annonce. Tout ce qui suit est vérifié contre la documentation actuelle des modèles d'Anthropic et, pour les spécificités C#, contre le code source même d'`anthropic-sdk-csharp`, pas seulement son README. Je n'ai pas encore fait de comparaison coût/qualité directe face à Opus 5 ou Sonnet 5 ; ce sera un suivi une fois que j'aurai une charge de travail qui mérite d'être chronométrée correctement. Cet article porte sur le contrat d'API et le chemin d'intégration .NET — ce qui est vrai dès maintenant, pas un verdict sur la rentabilité du prix pour votre charge de travail.

## Ce qui est réellement différent avec Fable 5

**Le thinking est toujours actif, et on ne peut pas le désactiver.** Tout autre modèle Claude actuel permet de désactiver le thinking ou de l'exécuter de façon adaptative. Fable 5 n'a pas cet interrupteur : omettez le paramètre `thinking` et il réfléchit quand même ; envoyez `{"type": "disabled"}` et l'API le rejette avec un 400, à n'importe quel niveau d'effort. Vous contrôlez la *profondeur*, pas le *si*, via `output_config.effort` (de `low` à `max`).

**Vous ne voyez jamais le raisonnement brut.** Fable 5 renvoie des blocs `thinking` comme tout autre modèle actuel, mais la chaîne de pensée elle-même n'est jamais exposée — `display: "summarized"` vous donne une paraphrase, et la valeur par défaut (`"omitted"`) diffuse un bloc `thinking` avec un texte vide. Si votre produit expose le raisonnement aux utilisateurs pour des raisons de confiance ou de débogage, c'est un écart comportemental à concevoir autour, pas un simple réglage.

**Une rétention des données de 30 jours est obligatoire.** Fable 5 n'est pas disponible sous rétention zéro des données. Si votre organisation est configurée en ZDR, chaque requête renvoie `400 invalid_request_error` — un message qui ressemble à un problème de payload mais qui est en réalité un paramètre au niveau du compte, qu'il vaut la peine de vérifier avant de passer du temps à déboguer votre JSON.

La fenêtre de contexte est de 1M tokens — le maximum *est* la valeur par défaut, aucun en-tête bêta n'est nécessaire. La sortie maximale est de 128K, comme Opus 5.

### Tarification, vérifiée contre la page de prix en direct

| | Sonnet 5 | Opus 5 | Fable 5 |
|---|---|---|---|
| Entrée par MTok | $2 | $5 | $10 |
| Sortie par MTok | $10 | $25 | $50 |
| Fenêtre de contexte | 1M | 1M (par défaut et max) | 1M (par défaut et max) |
| Sortie maximale | 128K | 128K | 128K |
| Thinking | Adaptatif, actif par défaut | Actif par défaut ; désactivable à un effort ≤ `high` | Toujours actif, non désactivable |
| Rétention des données | Configuration standard de l'organisation | Configuration standard de l'organisation | Minimum de 30 jours obligatoire |

Une correction par rapport à ce que j'avais initialement supposé : le tarif de $2/$10 de Sonnet 5 avait été signalé en interne comme un tarif d'introduction censé expirer le 2026-08-31. La page de prix actuelle d'Anthropic indique explicitement que l'augmentation prévue à $3/$15 **n'aura pas lieu** — $2/$10 est le tarif permanent. Bon à savoir avant de budgétiser autour d'une hausse de prix qui n'arrive pas.

Fable 5 coûte tout simplement le double d'Opus 5, à la fois en entrée et en sortie. C'est le chiffre à peser face à ce que le thinking toujours actif et les tours plus longs vous apportent sur une tâche donnée — exactement la comparaison pour laquelle je veux de vrais chiffres avant d'écrire la moitié "est-ce que ça vaut le coup" de cet article.

## L'appeler depuis C#

### SDK brut

Le paquet NuGet officiel `Anthropic` gère Fable 5 comme n'importe quel autre modèle sur le chemin bêta des Messages — les différences se trouvent dans ce que vous *ne* configurez *pas*. Sautez `thinking` entièrement (il s'exécute de façon adaptative par défaut), fixez `effort` pour le contrôle de la profondeur, et vérifiez toujours `StopReason` avant de toucher `response.Content`, parce que les classificateurs de sécurité de Fable 5 peuvent refuser une requête purement et simplement.

La forme de repli ci-dessous est copiée directement depuis `examples/FallbacksExample/Program.cs` du SDK — y compris l'alias `Messages::`, qui existe parce que `Model` vit dans `Anthropic.Models.Messages` tandis que l'appel bêta a besoin d'`Anthropic.Models.Beta.Messages` dans la portée, et les deux entrent en collision :

```csharp
using Anthropic;
using Anthropic.Models.Beta;
using Anthropic.Models.Beta.Messages;
using Messages = Anthropic.Models.Messages;

AnthropicClient client = new();

BetaMessage response = await client.Beta.Messages.Create(new()
{
    Model = Messages::Model.ClaudeFable5,
    MaxTokens = 16000,
    OutputConfig = new BetaOutputConfig { Effort = Effort.High },
    Betas = [AnthropicBeta.ServerSideFallback2026_07_01],
    Fallbacks = new([new(Messages::Model.ClaudeOpus4_8)]),
    Messages =
    [
        new() { Role = Role.User, Content = "Refactor the DbContext lifetime across every endpoint in this project." }
    ],
});

if (response.StopReason == "refusal" && response.StopDetails is { } details)
{
    Console.WriteLine($"Declined — category: {details.Category}");
}
else
{
    foreach (var text in response.Content.Select(b => b.Value).OfType<BetaTextBlock>())
        Console.WriteLine(text.Text);
}
```

La ligne `Fallbacks` compte plus qu'il n'y paraît. Les classificateurs de Fable 5 ciblent spécifiquement le contenu lié à la biologie de recherche et à la cybersécurité, mais du travail légitime adjacent — outillage de sécurité, code en sciences de la vie — peut déclencher un faux positif. Sans fallback configuré, c'est une requête morte ; avec, un appel refusé est silencieusement re-servi par Opus 4.8 au sein du même aller-retour, et `response.Model` vous dit qui a réellement répondu.

### Via Microsoft.Extensions.AI

Si vous utilisez déjà l'abstraction `IChatClient` de mon dernier article, le SDK livre le pont directement inclus — aucun paquet séparé n'est nécessaire au-delà de `Microsoft.Extensions.AI` (le concret, pas `.Abstractions`) à côté du paquet de base `Anthropic`. Cet extrait est le propre `examples/ChatClientExample/Program.cs` du SDK, ajusté pour cibler Fable 5 :

```csharp
using Anthropic;
using Microsoft.Extensions.AI;

IChatClient chatClient = new AnthropicClient()
    .AsIChatClient("claude-fable-5")
    .AsBuilder()
    .UseFunctionInvocation()
    .Build();

var response = await chatClient.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.");

Console.WriteLine(response);
```

Deux choses valent la peine d'être connues avant de vous en servir en production. Premièrement, `AsIChatClient` est déclaré délibérément *à l'intérieur* du namespace `Microsoft.Extensions.AI` — comme une méthode d'extension sur `IAnthropicClient` — si bien qu'elle s'active dès que vous avez ce `using` dans la portée, avec le même enregistrement DI et le même pipeline de middleware que n'importe quel autre fournisseur. Deuxièmement, dans le code source du SDK, elle se trouve actuellement derrière `#pragma warning disable MEAI001` — le diagnostic que Microsoft utilise pour marquer la surface expérimentale de `Microsoft.Extensions.AI`. Ça fonctionne, et c'est la forme à laquelle je recourrais pour garder des call sites identiques entre Sonnet, Opus et Fable, mais traitez-la comme une API pas encore stable : attendez-vous à ce qu'elle bouge avant de devenir une garantie `1.0`, et épinglez la version du SDK si vous en dépendez.

## Ce qui reste ouvert

Les faits de tarification et de contrat d'API ci-dessus sont vérifiés, pas supposés. Ce qui n'est pas encore dans cet article, c'est une vraie comparaison coût/qualité — combien le thinking toujours actif et les tours plus longs de Fable 5 apportent réellement sur une tâche .NET authentique par rapport à Opus 5 à l'effort `xhigh` ou à Sonnet 5, sur le même prompt, avec de vrais chiffres. C'est la pièce qui mérite d'être exécutée proprement plutôt que devinée, et c'est la prochaine étape.
