---
title: "Récap .NET Conf 2026 : .NET 11 passe en GA avec Runtime Async, les Union Types et un SDK pensé pour l'IA"
summary: ".NET Conf 2026 a livré .NET 11 en version Standard Term Support le 10 novembre. Voici le résumé côté architecte de ce qui a vraiment changé depuis les previews — Runtime Async sort de preview, les union types de C# 15 passent en GA, et pourquoi la date de fin de support de .NET 8/9 compte plus que n'importe quelle fonctionnalité isolée."
date: "2026-11-18"
tags: ["dotnet", "dotnet-11", "csharp-15", "netconf", "aspnet-core"]
heroImage: "hero.png"
---

![Récap .NET Conf 2026 : .NET 11 passe en GA avec Runtime Async, les Union Types et un SDK pensé pour l'IA – par Adrian Bailador Panero](hero.png)

.NET Conf 2026 s'est tenue du 10 au 12 novembre, et le keynote — Scott Hanselman et Damian Edwards — a fait ce que fait chaque keynote .NET Conf : trente minutes de "voici ce qui est sorti" enveloppées dans quatre-vingt-dix minutes de "voici comment Copilot et les agents s'intègrent maintenant dans votre workflow". Si vous préférez une version condensée plutôt que les trois jours complets, [ce récap de 26 minutes](https://youtu.be/QJC5CXtVIZ0) couvre .NET 11, C# 15 et l'outillage côté Aspire sans le remplissage habituel du keynote.

J'ai suivi les sessions qui comptent vraiment pour le travail en production — pas celles tournées vers les démos — et j'ai recoupé chaque affirmation ci-dessous avec [la page officielle « What's new in .NET 11 » de Microsoft](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview) et [l'annonce de GA](https://devblogs.microsoft.com/dotnet/?p=61205), parce que le discours d'une conférence et la réalité de ce qui est vraiment livré ne correspondent pas toujours. Ce n'est pas une liste de fonctionnalités. C'est ce qui a changé depuis les previews, ce qui reste à moitié prêt, et ce qui devrait réellement faire bouger votre calendrier de migration.

## Le fait qui compte plus que n'importe quelle fonctionnalité

.NET 8 et .NET 9 ont tous les deux atteint leur fin de support le 10 novembre 2026 — le jour même où .NET 11 est sorti. Si vous faites tourner l'un des deux en production, cette conférence n'était pas facultative ; c'était une échéance. .NET 11 est une version **Standard Term Support (STS)** : deux ans de support, la même qualité de maintenance qu'une LTS, mais avec moins de marge. .NET 10 reste l'option LTS si vous voulez trois ans et préférez sauter une version.

C'est le vrai choix : migrer à nouveau dans deux ans sur la voie STS, ou rester sur .NET 10 LTS et ignorer .NET 11 complètement. Tout ce qui suit est ce qui détermine lequel a du sens pour vous.

## C# 15 est finalisé — et l'écart entre preview et GA compte

[J'avais déjà couvert en détail les union types et les hiérarchies fermées de C# 15 en juillet](/blog/64-csharp-15-union-types-closed-hierarchies), quand ils étaient encore en preview et que le design se débattait en direct sur GitHub. C'est sorti. C# 15 est maintenant la version de langage par défaut pour tout projet ciblant `net11.0`, et les deux fonctionnalités phares — les union types avec vérification d'exhaustivité, et les hiérarchies fermées restreintes à l'assembly qui les déclare — sont arrivées exactement comme prévu, avec en plus les arguments dans les expressions de collection, les indexeurs d'extension, et les `break`/`continue` étiquetés.

Un point a changé entre la preview et la GA et il est facile de le manquer : **la sécurité mémoire est restée en preview**. Si vous lisez quelque part « C# 15 apporte la sécurité mémoire », c'est aspirationnel, pas livré — la page de GA de Microsoft la liste toujours comme un travail en preview. Ne rédigez pas encore de documentation de migration en comptant dessus.

L'autre point à signaler pour les équipes qui ont déjà adopté la preview : `System.Text.Json` sérialise désormais nativement les unions C# et F#, et le model binding d'ASP.NET Core comprend les union types dans les corps de requête/réponse. Si vous aviez bricolé un `JsonConverter` maison pour vos union types pendant la période de preview, c'est du code mort maintenant — supprimez-le avant que quelqu'un ne « corrige » un bug dedans dans six mois.

## Runtime Async n'est plus un feature flag

C'est le changement que je mettrais en tête de n'importe quel rapport interne « devrait-on migrer », et c'est celui que le keynote a sous-estimé.

Pendant les previews de .NET 11, Runtime Async — qui sort la suspension et la reprise de l'async des machines à états générées par Roslyn pour les placer directement dans le runtime — nécessitait `<EnablePreviewFeatures>true</EnablePreviewFeatures>`. En GA, cette exigence disparaît pour tout ce qui cible `net11.0`. La BCL elle-même est compilée avec `runtime-async=on`. Ce n'est plus une option ; c'est le terrain sur lequel repose votre code `async`/`await` par défaut.

Concrètement, cela signifie :

- **Des stack traces plus propres.** Fini le bruit de `MoveNext()` sur six frames de machine à états générée par le compilateur quand une exception se propage à travers des `await` imbriqués.
- **Moins de surcharge d'allocation sur le chemin chaud.** La session runtime (Richard Lander et Andy Gocke, jour 1) a montré des versions JIT en runtime-async de méthodes synchrones retournant des tasks, la capture d'`ExecutionContext` sautée quand il n'y a pas d'état ambiant, et des points de suspension fusionnés qui réduisent la taille du code généré.
- **Une vraie question de migration pour les bibliothèques.** Si vous distribuez un package NuGet avec des chemins async basés sur `ValueTask` ajustés à la main pour éviter l'allocation de machine à états, re-benchmarkez sur .NET 11 avant de supposer que votre contournement vaut toujours le coup. Une partie de ce travail, c'est désormais le runtime qui s'en charge.

C'est le genre de changement qui ne paraît pas spectaculaire dans une ligne de changelog, mais qui représente un virage plus important dans la façon dont le code async s'exécute que tout ce que C# 15 a livré au niveau du langage.

## Numérique dans .NET 11 : flottants décimaux et nombres complexes génériques

La session de Tanner Gooding sur le numérique a couvert trois ajouts à connaître même si vous ne les touchez pas ce trimestre :

```csharp
// Flottant décimal IEEE 754 — nouveau dans .NET 11
Decimal32 price = Decimal32.Parse("19.99");
Decimal64 total = Decimal64.Parse("1999999.995");

// Nombres complexes génériques — plus limités à double
Complex<float> signal = new(3.0f, 4.0f);
```

`Decimal32`, `Decimal64` et `Decimal128` offrent une virgule flottante décimale conforme IEEE, distincte du `System.Decimal` existant — pertinent si vous interagissez avec des systèmes (financiers, scientifiques) qui exigent la sémantique décimale IEEE plutôt que le type à virgule fixe en base 10 de .NET. `Complex<T>` rend enfin les calculs sur les nombres complexes génériques au lieu de les figer sur `double`. Aucun des deux n'est quelque chose que la plupart des équipes métier vont utiliser, mais si vous simulez le comportement décimal IEEE avec des arrondis manuels, vérifiez si ça peut le remplacer.

## ASP.NET Core et Blazor : la validation asynchrone arrive enfin

La session web de Daniel Roth est celle qui mérite vraiment d'être lue si vous faites tourner ASP.NET Core en production :

- **Validation asynchrone** via `AsyncValidationAttribute`, `IAsyncValidatableObject` et `Validator.ValidateObjectAsync` — ce que chaque équipe a bricolé à la main au moins une fois pour vérifier « cet email existe-t-il déjà » sans bloquer un thread.
- **OpenAPI 3.2 par défaut** pour les documents d'API générés. Si votre outillage est figé sur le format de sortie 3.0/3.1, vérifiez-le avant de migrer — c'est un changement par défaut, pas une option.
- **Les Minimal APIs comprennent les unions C#** directement dans les corps de requête et de réponse, ce qui boucle avec le support des unions dans `System.Text.Json` mentionné plus haut.
- **Blazor Server** ajoute un état de composant persistant et la pause/reprise de circuit — pertinent si vous luttez contre l'expérience de reconnexion de circuit sur des connexions instables.
- **Travail expérimental sur l'UI agentique** — support du protocole AG-UI et composants Blazor AI en prerelease, construits sur le Microsoft Agent Framework. C'est réellement expérimental ; ne planifiez pas une roadmap Q1 dessus.

EF Core 11 est sorti en parallèle, avec moins de jointures inutiles, une meilleure traduction de `GroupBy` en SQL, et une recherche vectorielle expérimentale sur SQL Server — cette dernière visant directement les équipes qui construisent des pipelines RAG et préfèrent ne pas monter un magasin de vecteurs séparé.

## Le discours IA n'était pas que du remplissage de keynote

Chaque keynote .NET Conf depuis 2024 a eu son segment IA, et on est tenté de décrocher. Celui de cette année mérite quelques minutes, précisément parce que c'est le SDK qui a changé, pas seulement les démos : le SDK de .NET 11 inclut d'office un template de serveur MCP, et la v2.0 du SDK officiel MCP pour C# est sortie en même temps — avec une gestion du protocole sans état par défaut. Combiné à `Microsoft.Extensions.AI` et au Microsoft Agent Framework, c'est Microsoft qui consolide « comment exposer mon service .NET à un agent » en une réponse propre, avec scaffolding, plutôt qu'un empilement de packages communautaires. Si vous construisez des serveurs MCP sur le SDK 1.x, lisez le changement vers le sans-état-par-défaut avant de migrer — ça change ce que vous pouvez supposer sur la durée de vie d'une requête.

## Ce que le keynote n'a pas détaillé

- **Les cas limites de Runtime Async ne sont pas gratuits.** Les points de suspension fusionnés et la capture d'`ExecutionContext` sautée sont des gains de performance précisément parce qu'ils changent le comportement en marge. Si votre code dépend du fait que l'état ambiant d'`ExecutionContext` circule à travers chaque `await` — un traçage personnalisé avec `AsyncLocal`, par exemple — testez-le explicitement. L'optimisation ne saute la capture que « quand aucun état ambiant n'est utilisé », ce qui veut dire que c'est *votre* code qui détermine si vous bénéficiez du chemin rapide.
- **Le CLI Native AOT change votre temps de démarrage d'outillage, pas celui de votre app.** Le nouveau point d'entrée NativeAOT CLI du SDK accélère l'invocation de la commande `dotnet` elle-même (utile en CI, utile dans les boucles `dotnet watch`). Ça n'a rien à voir avec le fait que votre application soit publiée en Native AOT ou non — ne confondez pas les deux en l'expliquant à une équipe qui demande « est-ce qu'on est plus rapides maintenant ».
- **La sécurité mémoire est toujours en preview.** Dit plus haut, mais ça vaut la peine de le répéter vu la fréquence à laquelle « C# 15 apporte la sécurité mémoire » circule comme une affirmation définitive.

## Devriez-vous migrer maintenant ?

1. **Sur .NET 8 ou .NET 9 aujourd'hui :** vous n'êtes déjà plus supportés depuis le 10 novembre. Ce n'est pas un « devrais-je » ; passez à .NET 10 (LTS) ou .NET 11 (STS) sur votre cadence de correctifs habituelle, maintenant.
2. **Sur .NET 10 et stable :** .NET 10 est LTS jusqu'en 2028. Rien dans cette version — ni les union types, ni Runtime Async qui sort de preview — ne justifie de sauter vers une version STS un an trop tôt. Restez, à moins d'avoir spécifiquement besoin de quelque chose dans la liste ci-dessus (validation asynchrone, les types numériques, le SDK MCP v2).
3. **Si vous construisez une bibliothèque ou un package partagé :** ciblez `net11.0` sur une branche à part dès maintenant et re-benchmarkez vos chemins async les plus sollicités face à Runtime Async. C'est la version où les contournements faits main contre la surcharge des machines à états commencent à devenir redondants, et il vaut mieux le savoir avant qu'un consommateur de votre package ne demande pourquoi vous livrez encore l'ancien contournement.
4. **Si vous livrez quelque chose avec MCP :** lisez le changement vers le sans-état-par-défaut du SDK v2.0 avant de toucher à la migration. C'est un changement de comportement, pas juste un numéro de version.

Même schéma que depuis .NET 6 : le keynote vend l'IA, les sessions techniques livrent la vraie infrastructure. Runtime Async qui perd discrètement son flag de preview est la plus grande nouvelle ici, pas ce qui a été démontré en direct. Basez votre décision de migration sur le tableau de support ci-dessus, pas sur la façon dont le keynote l'a présenté.

**Sources :** [What's new in .NET 11 (Microsoft Learn)](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview) · [Annonce de GA de .NET 11](https://devblogs.microsoft.com/dotnet/?p=61205) · [Agenda de .NET Conf 2026](https://dotnet.microsoft.com/en-us/conf/2026/agenda) · [NetConf 2026 en 26 minutes (YouTube)](https://youtu.be/QJC5CXtVIZ0)
