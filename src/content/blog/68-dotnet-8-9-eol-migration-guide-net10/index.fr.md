---
title: "Migrer vers .NET 10 : les breaking changes invisibles à la compilation"
summary: ".NET 8 et .NET 9 arrêtent tous les deux de recevoir des correctifs de sécurité le 10 novembre 2026 — la même date, malgré le fait que l'un soit LTS et l'autre STS. Monter le TargetFramework prend cinq secondes. Découvrir ce qui a changé en dessous prend plus de temps : la traduction des requêtes d'EF Core, si un BackgroundService qui échoue bloque le démarrage de tous les autres, et comment SQLite réinterprète un DateTimeOffset qu'il n'a jamais vu. J'ai exécuté moi-même chaque point de cette liste, sur les deux SDK en parallèle, avant d'en écrire la moindre ligne."
date: "2026-08-14"
tags: ["dotnet", "dotnet10", "aspnetcore", "efcore", "migration", "csharp", "breaking-changes"]
heroImage: "dotnet10-migration.png"
---

![Migrer vers .NET 10 : les breaking changes invisibles à la compilation – par Adrian Bailador Panero](dotnet10-migration.png)

.NET 8 et .NET 9 atteignent tous les deux leur fin de support le **10 novembre 2026**, ce qui est une coïncidence assez étrange étant donné que .NET 8 est LTS (36 mois depuis sa sortie en novembre 2023) et que .NET 9 n'est que STS, même avec cette fenêtre étendue à 24 mois au lieu des 18 habituels. Après cette date, Microsoft arrête de livrer des correctifs de sécurité pour l'un comme pour l'autre — les applications ne s'arrêtent pas de fonctionner, elles cessent simplement, en silence, d'être le problème de quelqu'un à corriger.

Donc si vous êtes encore sur la 8 ou la 9, il vous reste moins de trois mois. La partie migration en elle-même n'est rien : monter `TargetFramework` à `net10.0`, `dotnet restore`, terminé en trente secondes. Ce qui demande réellement du travail, c'est tout ce qui change en dessous sans qu'une seule ligne de votre propre code ne bouge : comment EF Core traduit une requête `.Contains()`, si un `BackgroundService` qui échoue au démarrage entraîne tous les autres services hébergés avec lui, comment `Microsoft.Data.Sqlite` analyse un `DateTimeOffset` qu'il n'a jamais vu. J'ai parcouru la documentation des breaking changes de Microsoft pour .NET 10, ASP.NET Core 10 et EF Core 10, puis, plutôt que de simplement faire confiance au changelog, j'ai exécuté chaque point moi-même sur les deux SDK.

Chaque instruction SQL, valeur `DateTimeOffset` et ligne de log de démarrage ci-dessous provient de là — le même projet ASP.NET Core + EF Core, exécuté une fois sur le SDK .NET 9 et une fois sur .NET 10. Le projet lui-même, migrations incluses, est un dépôt compagnon si vous voulez l'examiner vous-même : [DotNet10MigrationChecklist](https://github.com/AdrianBailador/DotNet10MigrationChecklist).

La majeure partie de la liste plus large des breaking changes de .NET 10, vous pouvez la sauter. C'est soit vraiment obscur (chargements non-fautifs Arm64 SVE, l'analyse `DirectoryControl` de LDAP), soit une dépréciation incompatible au niveau source que le compilateur signale directement — `WebHostBuilder`, `IWebHost` et `WebHost` sont désormais obsolètes, non pas que quiconque ait écrit `Program.cs` de cette façon depuis l'arrivée du minimal hosting, et `IActionContextAccessor` aussi. Si votre projet compile déjà sans warning sur .NET 9, la plupart de tout ça ne vous touchera simplement pas. Ce qui suit, c'est ce qui ne s'annonce pas à la compilation.

## EF Core 10

Commençons par `Contains()`. Une requête comme `context.Blogs.Where(b => ids.Contains(b.Id))` se traduisait, dans EF 9, en un unique paramètre de tableau JSON passé via `OPENJSON`. Dans EF 10, elle devient plusieurs paramètres scalaires par défaut :

```csharp
// EF 9 : un unique paramètre JSON
// WHERE [b].[Id] IN (SELECT [value] FROM OPENJSON(@__ids_0))

// EF 10 : plusieurs paramètres scalaires, même requête, aucun changement de code
// WHERE [b].[Id] IN (@ids1, @ids2, @ids3)
```

Fonctionnellement identique, mais le texte SQL ne l'est pas, et le cache de plans de SQL Server est indexé sur le texte exact. Cela signifie que tout plan en cache pour cette requête devient obsolète dès le déploiement et sera recompilé au prochain usage — pour la plupart des charges de travail, c'est un coût ponctuel, invisible après la première requête. Si la requête tourne constamment sous charge, ou si la taille des collections varie suffisamment pour que vous comptiez sur les caractéristiques de réutilisation de plan de l'ancienne traduction, cela vaut la peine de vraiment surveiller plutôt que de supposer que tout va bien. Retestez si vous vous appuyiez sur l'ancienne traduction `OPENJSON` pour une raison précise. Sur SQLite, le même changement apparaît sous la forme de `json_each(@__ids_0)` devenant `IN (@ids1, @ids2)`. J'ai exécuté la même requête LINQ contre la même base de données SQLite sur les deux versions d'EF Core dans le dépôt compagnon, et [EFCORE.md](https://github.com/AdrianBailador/DotNet10MigrationChecklist/blob/main/EFCORE.md#contains) contient les deux sorties collées directement depuis le terminal. Si une requête précise régresse, vous pouvez figer l'ancien comportement :

```csharp
optionsBuilder.UseSqlServer(connectionString,
    o => o.UseParameterizedCollectionMode(ParameterTranslationMode.Parameter));
```

Les noms de paramètres ont changé de forme pour la même raison sous-jacente. `@__city_0` devient simplement `@city`. Inoffensif pour la base de données elle-même, mais cela cassera tout ce qui fait du snapshot-testing sur le SQL généré, ou un intercepteur qui analyse `DbCommand.CommandText` à la recherche d'un nom précis.

`ExecuteUpdateAsync` n'accepte plus non plus un arbre d'expression. Si votre code construisait l'argument des column-setters avec `Expression.Lambda<Func<...>>` pour rendre les appels à `SetProperty` conditionnels, ça ne compile plus maintenant — le paramètre est un `Func<...>` tout simple, ce qui est honnêtement plus facile à écrire de toute façon. Vous n'avez même pas besoin du cas d'expression dynamique pour voir la différence. Mettez un `if` nu dans un lambda `ExecuteUpdateAsync` sur EF Core 9, et ça échoue d'emblée :

```
error CS1643: Not all code paths return a value in lambda expression of type
'Func<SetPropertyCalls<Blog>, SetPropertyCalls<Blog>>'
```

Le type du paramètre est un véritable arbre d'expression, et les arbres d'expression C# ne peuvent pas contenir un `if`, point final. Le même code compile sans problème sur EF Core 10, où le paramètre est un vrai délégué :

```csharp
// EF 10 — setters conditionnels, sans acrobaties d'arbre d'expression
await context.Blogs.ExecuteUpdateAsync(s =>
{
    s.SetProperty(b => b.Views, 8);
    if (nameChanged)
        s.SetProperty(b => b.Name, "foo");
});
```

Les noms de colonnes des types complexes sont également devenus plus sûrs — une autre façon de dire que votre prochaine migration ne sera peut-être pas vide. EF 10 rend uniques les noms de colonnes pour les types complexes qui entraient en collision auparavant, et les propriétés de types complexes imbriqués utilisent désormais le chemin complet dans le nom de colonne (`Complex_NestedComplex_Property` plutôt que juste `NestedComplex_Property`). Si vous utilisez des types owned ou complex, exécutez `dotnet ef migrations add` après la mise à jour et lisez vraiment le diff avant de l'appliquer. Il pourrait renommer des colonnes que personne n'a demandées.

Un autre point facile à manquer parce qu'il n'apparaît que dans le terminal, pas dans le code : `dotnet-ef` exige désormais `--framework` sur tout projet multi-cible (`<TargetFrameworks>`, au pluriel, plutôt que `<TargetFramework>`). Si vous êtes à cheval entre `net9.0` et `net10.0` pendant la migration elle-même — ce qui est exactement le moment où vous voudriez continuer à exécuter des migrations — chaque commande `dotnet ef` a besoin de `--framework net10.0` en plus, sinon elle refuse tout simplement avec "the project targets multiple frameworks".

Celui que je vérifierais en premier, c'est `Microsoft.Data.Sqlite`. Microsoft le marque comme impact Élevé, pas Faible, et pour de bonnes raisons : `GetDateTimeOffset` sur un timestamp sans offset suppose désormais UTC au lieu du fuseau horaire local de la machine, écrire un `DateTimeOffset` dans une colonne `REAL` convertit désormais en UTC avant l'écriture, et `GetDateTime` sur un timestamp qui *porte* un offset revient désormais en `DateTimeKind.Utc` plutôt qu'en `DateTimeKind.Local`. Que cela vous morde réellement dépend de la façon dont ces valeurs ont été écrites et de l'endroit où elles sont relues. Une application mono-serveur qui a toujours écrit et relu des timestamps sans offset sous le fuseau horaire de la même machine reste cohérente en interne dans les deux cas — rien à réinterpréter si l'écrivain et le lecteur se sont toujours accordés. Le vrai risque, c'est des lignes écrites sous une hypothèse et relues sous l'autre : des données historiques datant d'avant la mise à jour, ou une flotte de machines dans des fuseaux horaires différents qui résolvaient auparavant chacune "local" différemment. C'est ce cas-là qu'il faut aller chercher, pas supposer.

Je ne voulais pas prendre ça pour argent comptant, donc je l'ai vérifié directement. J'ai écrit la même chaîne de timestamp sans offset dans le même fichier de base de données SQLite, l'ai relue une fois sur .NET 9 et une fois sur .NET 10 — même ligne, même fichier, seul le SDK a changé. Sur .NET 9, elle revenait en `+01:00`, l'offset local de ma machine à ce moment précis. Sur .NET 10, `+00:00`. [SQLITE.md](https://github.com/AdrianBailador/DotNet10MigrationChecklist/blob/main/SQLITE.md) contient la démonstration complète si vous voulez la reproduire vous-même. Pendant que vous auditez ce qui se trouve réellement dans votre base de données, il existe une échappatoire temporaire :

```csharp
AppContext.SetSwitch("Microsoft.Data.Sqlite.Pre10TimeZoneHandling", isEnabled: true);
```

## ASP.NET Core 10

Même schéma qu'avec EF Core : la majorité est une dépréciation propre que le compilateur vous signalera (`WithOpenApi`, la compilation Razor à l'exécution, le paquet `Microsoft.Extensions.ApiDescription.Client`), sauf une chose qui change le comportement à l'exécution sans aucun signal à la compilation. Les redirections de connexion par cookie sont désormais désactivées pour les endpoints d'API connus. Mélangez l'authentification par cookie avec des endpoints de minimal API dans la même application, et ASP.NET Core 9 redirigeait un appel non authentifié vers une page de connexion, ce qui n'est presque jamais ce que vous voulez vraiment pour quelque chose qui retourne du JSON. .NET 10 retourne 401 à la place. Un comportement correct, sincèrement, mais si quelque chose en aval — un frontend, un test — dépendait silencieusement de cette redirection, ça se manifeste simplement par un code de statut différent, sans rien qui lève d'exception pour le signaler.

## BackgroundService et configuration

Deux autres cas dans la même catégorie — rien qui échoue à la compilation, rien qui fasse échouer un build, juste un comportement différent à l'exécution une fois l'application déjà en vie. `BackgroundService` exécute désormais l'intégralité d'`ExecuteAsync` sur un thread d'arrière-plan, ce qu'il ne faisait pas auparavant. La portion synchrone — tout ce qui précède le premier `await` — s'exécutait sur le thread principal dans le cadre du démarrage de l'hôte et bloquait le démarrage de tous les autres `IHostedService` jusqu'à ce qu'elle retourne. Personne ne s'en rendait compte la plupart du temps parce que cette portion se limite généralement à deux affectations de champs. Mais si un service fait quelque chose de lent, ou lève une exception, avant son premier `await`, tout ce qui est enregistré après reste simplement en attente. Ou ne démarre jamais du tout.

J'ai vérifié ça correctement : j'ai enregistré deux services hébergés, fait lever une exception synchrone au premier avant tout `await`. Sur .NET 9, l'`ExecuteAsync` du second service ne s'exécute jamais — l'hôte échoue avant que ce soit son tour. Même code sur .NET 10, et le second service démarre et logge comme si rien ne s'était passé, parce que le corps entier de la méthode s'exécute désormais sur un thread d'arrière-plan dès le départ, et le throw synchrone du premier ne le bloque plus. L'hôte s'arrête toujours peu après dans les deux cas (`BackgroundServiceExceptionBehavior.StopHost` reste le comportement par défaut), mais les autres services ont maintenant une vraie chance de démarrer en premier, au lieu de ne jamais en avoir eu.

Un grep séparé mérite d'être fait : les valeurs null sont désormais préservées dans la configuration. Le code qui vérifie `IConfiguration["Key"] is null` pour distinguer "non présent" de "explicitement défini à null" dans un fichier JSON obtient maintenant une vraie distinction au lieu que les deux cas s'effondrent dans le même résultat. Vérifiez tout ce qui lit `appsettings.json` si une clé de configuration est légitimement nullable.

## SDK et CI

Un `PackageReference` sans version déclenche désormais `NU1015` au lieu de se résoudre silencieusement vers ce qui flotte, donc un `<PackageReference Include="SomePackage" />` nu qui comptait silencieusement sur une gestion centralisée des paquets que vous n'avez en fait jamais câblée va maintenant faire échouer le restore purement et simplement, plutôt que de choisir une version et d'espérer que ça marche. Les sources d'audit NuGet cessent également d'autoriser le HTTP non sécurisé par défaut, donc si votre CI tire depuis un flux interne en HTTP simple, `dotnet restore` échoue spécifiquement là — et ça ressemble à un problème réseau capricieux pendant un moment avant qu'on réalise que c'est l'URL du flux.

## Ordre de migration

1. Montez `TargetFramework` à `net10.0` sur une branche, restaurez, et lisez chaque warning. La plus grande partie de la liste "ça marche tout seul" se transforme en un warning du compilateur qui pointe exactement vers la correction.
2. Exécutez `dotnet ef migrations add CheckNet10` sur tout ce qui utilise des types complex ou owned, et lisez le diff avant de l'appliquer — si le projet multi-cible encore `net9.0` et `net10.0` en pleine migration, ajoutez `--framework net10.0`, sinon la commande refuse tout simplement de s'exécuter.
3. Faites un grep de `Microsoft.Data.Sqlite` à côté de `DateTimeOffset` ou `DateTime` si vous touchez SQLite où que ce soit. C'est le seul point de cette liste qui peut déplacer des données en dessous de vous en silence.
4. Déployez en staging et observez le comportement de vos requêtes basées sur `Contains()` les plus sollicitées sous charge — c'est là que la recompilation du cache de plans se manifesterait, et pour la plupart des charges de travail c'est un coût ponctuel, pas une régression soutenue, mais "la plupart des charges de travail" n'est pas "la vôtre" avant que vous n'ayez vraiment vérifié.
5. Si vous mélangez authentification par cookie et endpoints d'API dans la même application, frappez à la main une route d'API non authentifiée et confirmez que vous obtenez un 401, pas une redirection.

Rien de tout cela n'est exotique. C'est simplement l'écart entre "l'application compile" et "l'application se comporte comme sur .NET 9", et trois mois suffisent largement pour combler cet écart correctement — à condition d'aller le chercher maintenant plutôt que la semaine avant le 10 novembre.

## Code

Projet complet et exécutable, migrations incluses, avec chaque instruction SQL et ligne de log de cet article capturées directement depuis un vrai `dotnet run` sur les deux SDK : [DotNet10MigrationChecklist](https://github.com/AdrianBailador/DotNet10MigrationChecklist).
