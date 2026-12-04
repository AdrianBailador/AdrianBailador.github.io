---
title: "Extension Members en C# 14 : Le Bug de Shadowing que le Compilateur ne vous Signalera Pas"
summary: "C# 14 permet aux blocs extension de déclarer des properties et des membres statiques — pas seulement des méthodes. Cette nouvelle surface apporte un risque ancien vu sous un angle différent : quand un membre réel et un extension member partagent le même nom, le membre réel gagne silencieusement, sans le moindre avertissement du compilateur. Vérifié sur le SDK .NET 10, y compris les diagnostics exacts (CS9296, CS9339) que vérifie une suite de tests basée sur Roslyn."
date: "2026-11-01"
tags: ["csharp", "dotnet", "csharp-14", "language-features", "roslyn"]
heroImage: "hero.png"
---

![Extension Members en C# 14 : Le Bug de Shadowing que le Compilateur ne vous Signalera Pas – par Adrian Bailador Panero](hero.png)

## Code

Chaque affirmation ci-dessous est étayée par un test — la syntaxe complète des extensions, les deux diagnostics du compilateur et le comportement de shadowing silencieux, chacun vérifié sur le SDK .NET 10 plutôt que cité depuis la documentation : [csharp14-extension-members-dotnet10](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10). 8 tests passent, et `dotnet build` produit 0 warning — ce qui fait en soi partie du propos.

## Une Property qui a Cessé d'Être Appelée, et Rien ne l'a Signalé

Une équipe étend `Order`, un record qu'elle ne veut pas modifier directement car il est partagé entre trois services, avec une property calculée pour une promotion de livraison :

```csharp
extension(Order order)
{
    public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";
}
```

Elle part en production. Elle est utilisée sur une douzaine de sites d'appel, se lisant exactement comme une vraie property parce que, syntaxiquement, c'en est une maintenant. C'est tout l'attrait des extension members de C# 14 par rapport aux anciennes extension methods à paramètre `this`.

Des semaines plus tard, un autre ingénieur promeut cette même règle en un membre réel directement sur `Order`, dans une PR sans rapport qui n'a rien à voir avec la livraison. Il migre des règles métier d'une couche de service vers le modèle de domaine, et `IsEligibleForFreeShipping` fait partie des dizaines de properties déplacées. La règle elle-même a aussi légèrement changé : elle exige désormais au moins deux line items, fermant une faille où un seul article cher déclenchait une livraison gratuite qu'il n'aurait pas dû déclencher.

La PR est mergée proprement. La CI est verte. Personne n'a touché le bloc extension original, et rien dans la sortie du build ne le mentionne. Mais chaque site d'appel qui passait auparavant par l'extension appelle désormais silencieusement le membre réel à la place : logique différente, même nom, zéro avertissement, zéro erreur. J'ai reproduit ce scénario exact sur le SDK .NET 10 avant d'écrire cet article : `dotnet build` sur [le repo compagnon](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10) se termine avec **0 Warning(s), 0 Error(s)**, tandis qu'un extension member entier reste là, définitivement inatteignable.

Ce n'est pas nouveau dans sa nature. [La règle de précédence des extension methods de C#](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/extension-methods) a toujours dit qu'un membre propre d'un type l'emporte sur une extension method de même signature, et Microsoft Learn confirme que la syntaxe des extension members de C# 14 suit cette même règle. Je n'ai pas retrouvé un projet précis qui se soit cassé de cette façon, donc prenez la phrase suivante comme une illustration, pas comme un cas démontré — le cas démontré est celui que cet article reproduit, ci-dessous. L'ajout par .NET 6 de `MinBy`, `MaxBy` et `Chunk` à `IEnumerable<T>` est le type de changement que couvre cette règle : toute extension method préexistante portant exactement ces noms et signatures aurait été silencieusement supplantée lors de la mise à jour, sans rien dans la sortie du build pour marquer le basculement.

Ce qui est nouveau en C# 14, c'est la surface que la règle couvre désormais. Avant, cela ne s'appliquait qu'aux méthodes — quelque chose que l'on voyait au moins comme un appel avec des parenthèses, souvent avec sa propre signature à comparer. Maintenant, cela s'applique aussi aux properties et aux membres statiques, chacun se lisant exactement comme un vrai membre au site d'appel, sans rien pour distinguer « défini ici » de « résolu depuis un bloc extension trois fichiers plus loin ».

## Où se Situent les Extension Members

Un bloc `extension` en C# 14 permet à une `static class` de déclarer des membres (méthodes d'instance ou statiques, properties et opérateurs) sur un type récepteur qu'elle ne possède pas :

```csharp
public static class OrderExtensions
{
    extension(Order order)
    {
        public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";

        public Order WithDiscount(decimal percent) =>
            order with { Total = order.Total * (1 - percent / 100m) };
    }
}
```

Architecturalement, cela se situe exactement là où se sont toujours trouvées les extension methods classiques : une couche d'ergonomie par-dessus des types qu'on ne peut pas ou ne devrait pas modifier — types de la BCL, types sealed, contrats générés, une bibliothèque partagée possédée par une autre équipe. Ce n'est pas une couche, ce n'est pas une frontière de dépendance, et cela ne porte aucune identité de type propre ; `order.IsEligibleForFreeShipping` et un véritable `Order.IsEligibleForFreeShipping` sont indistinguables à chaque site d'appel, ce qui est précisément la propriété qui les rend pratiques et la propriété qui rend le shadowing invisible.

Que vous possédiez le type ou non compte, mais ce n'est pas une règle stricte en soi. Les extension members sont aussi un choix légitime sur des types que vous possédez — pour garder une logique spécifique à la présentation ou à une couche hors d'un modèle de domaine partagé, ou pour ajouter un helper qui n'a de sens que dans un projet (une extension de mapping qui appartient à la couche API, pas à l'entité). Le compromis est le sujet du reste de cet article : un vrai membre d'instance ne peut pas être shadowé par lui-même, apparaît dans le fichier propre du type, et participe normalement aux interfaces et à l'héritage — rien de tout cela pour les extension members. Plus un morceau de logique est central pour les invariants propres du type — le genre de chose qui devrait être vraie partout où le type est utilisé — plus ce compromis favorise un vrai membre plutôt qu'une extension, quel que soit le propriétaire du type.

Les extension members statiques sont l'arête la plus vive de ce compromis. Ils s'appellent comme s'ils étaient déclarés sur le type lui-même :

```csharp
extension(Order)
{
    public static Order Empty(string region) => new("empty", 0m, region, 0);
}
```

```csharp
var order = Order.Empty("US");
```

`Order.Empty(...)` se lit exactement comme une vraie méthode factory statique, car rien dans la syntaxe de C# ne marque un appel statique comme résolu via une extension. Si `Order` est un type venant d'un package NuGet que vous ne contrôlez pas, et qu'une future version de ce package ajoute un vrai membre statique `Empty`, votre code continue de compiler. Il se met simplement à appeler silencieusement le leur.

## Avant/Après

### Avant ❌
```csharp
public static class OrderExtensions
{
    extension(Order order)
    {
        // Rien ici ne signale que "IsEligibleForFreeShipping" est un nom
        // qu'Order pourrait revendiquer pour lui-même plus tard. Aucun test ne fixe ce que ça renvoie actuellement.
        public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";
    }
}
```

### Après ✅
```csharp
// Si vous possédez Order : faites-en un vrai membre. Il ne peut pas être
// shadowé par lui-même, et il est visible dans le propre fichier du type pour quiconque le lit.
public sealed record Order(string Id, decimal Total, string Region, int LineItemCount)
{
    public bool IsEligibleForFreeShipping =>
        Total >= 50m && Region == "EU" && LineItemCount >= 2;
}
```

```csharp
// Si vous ne le possédez pas : gardez l'extension, mais figez son comportement actuel avec
// un test qui vérifie la valeur — le compilateur n'avertira pas d'un changement silencieux
// de résolution, donc un test qui vérifie la valeur retournée est le signal
// délibéré le plus fiable disponible.
[Fact]
public void Real_member_rule_differs_from_the_stale_extension_for_single_item_orders()
{
    var order = new OrderV2("1", 75m, "EU", 1);

    Assert.False(order.IsEligibleForFreeShipping);
}
```

**Ligne d'impact :** Dans la reproduction ci-dessus, promouvoir `IsEligibleForFreeShipping` en vrai membre sur `OrderV2` en laissant le bloc extension correspondant intact produit un build avec 0 warning et 0 erreur — et chaque site d'appel bascule silencieusement de l'ancienne règle à deux conditions vers la nouvelle à trois conditions. Dans le repo compagnon précisément, la seule vérification qui détecte ce basculement est `ShadowingTests` — un test écrit pour affirmer la *valeur* retournée, pas seulement que le code compile ; une relecture générale du diff qui a ajouté le vrai membre le détecterait aussi, si le relecteur savait qu'il fallait chercher la collision de noms.

## Ordre de Résolution

![C# 14 extension member resolution: for order.IsEligibleForFreeShipping, the compiler first checks for a real member declared on Order — if found, it always wins silently with no warning, even if an extension member matches the same name. If not found, it looks for extension blocks declaring that name: exactly one match resolves normally, two or more matches fail to compile with CS9339. Independently of this flow, an extension property referenced inside an Expression<Func<T,...>>, such as an EF Core Where predicate, always fails to compile with CS9296.](extension-member-resolution.svg)

Les deux erreurs de compilation (`CS9339`, `CS9296`) sont les résultats sûrs : bruyants, immédiats, impossibles à livrer. La branche dangereuse est celle du haut, qui n'a aucun chemin d'erreur : un membre réel trouvé sur le type récepteur court-circuite entièrement la résolution des extensions, et le compilateur n'a rien à dire à ce sujet, même quand un bloc extension définit exactement le même nom un fichier plus loin.

## Ce Qu'on Ne Vous Dit Pas

- **Un membre réel l'emporte toujours sur un extension member du même nom — silencieusement, et il n'y a aucun diagnostic pour ça.** Observé directement dans [`ShadowingTests`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/ShadowingTests.cs) : un record avec une vraie property `IsEligibleForFreeShipping` et un bloc extension déclarant le même nom avec une logique délibérément différente compile avec 0 warning, et c'est la valeur du membre réel qui est retournée. Pas un avertissement, pas un message de niveau info — rien.
- **Deux blocs extension entrant en collision sur le même nom, c'est le cas inverse : bruyant, pas silencieux.** Deux static classes valides indépendamment, déclarant chacune `IsEligibleForFreeShipping` sur `Order`, échouent à la compilation dès que les deux sont dans le scope d'un site d'appel — `CS9339`, résolution d'extension ambiguë, affirmé dans [`Two_extension_blocks_declaring_the_same_member_name_fail_with_CS9339`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/CompilerDiagnosticsTests.cs). Le cas dangereux est spécifiquement *extension contre membre réel*, pas *extension contre extension* — le compilateur rattrape déjà le second.
- **Les extension properties ne peuvent pas apparaître dans les expression trees — une restriction au moment de la compilation, pas une surprise EF Core à l'exécution.** Documenté dans la [référence des déclarations `extension`](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) et reproduit dans [`Extension_property_inside_an_expression_tree_fails_with_CS9296`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/CompilerDiagnosticsTests.cs) : `order => order.IsEligibleForFreeShipping` dans un `Expression<Func<Order, bool>>` — ce vers quoi compile un prédicat `Where(...)` d'EF Core — échoue avec `CS9296` avant même que le code ne soit livré.
- **La syntaxe d'appel d'une extension statique est indistinguable d'un vrai membre statique au site d'appel.** `Order.Empty(...)` se lit identiquement, que `Empty` soit déclaré sur `Order` ou provienne d'un bloc extension. « Go to Definition » peut résoudre vers le bloc extension dans la plupart des IDE actuels, mais c'est un comportement d'outillage, pas une garantie du langage — et contrairement aux extension *methods*, que certains IDE marquent encore d'une icône distincte, rien dans la syntaxe elle-même ne signale qu'un appel statique provient d'une extension.
- **Le placement des paramètres de type génériques est un piège uniquement au moment de la compilation, mais un piège bien réel.** Selon la [même référence](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension#generic-extension-blocks) : un paramètre de type utilisé dans le récepteur va sur la déclaration `extension<T>(...)` ; un paramètre utilisé seulement par un membre spécifique va sur ce membre. Placez-le au mauvais endroit et l'erreur porte sur le paramètre, pas sur la déclaration à laquelle il appartient.

## Bonnes Pratiques

1. **Pesez la propriété du type comme un facteur, pas comme une règle.** Privilégiez un vrai membre à mesure que la logique se rapproche des invariants propres du type ; les blocs extension restent raisonnables pour les types de la BCL, les types sealed, les contrats partagés et les helpers spécifiques à une couche, y compris sur des types que vous possédez.
2. **Associez un test qui vérifie la valeur à une relecture de diff, pas l'un sans l'autre.** Un test ne vaut que par le cas qu'il exerce, et une suite qui passe n'exclut pas un cas de shadowing non couvert — relisez les diffs qui ajoutent un nom de membre déjà revendiqué par un bloc extension.
3. **Évitez de nommer un extension member d'après quelque chose que le mainteneur du récepteur pourrait plausiblement ajouter plus tard.** `IsValid`, `IsEmpty` et `Count` sont le genre de noms vers lesquels se tournent les auteurs de frameworks ; voir la règle de précédence ci-dessus pour comprendre pourquoi cela compte.
4. **Gardez les extension properties hors des prédicats `IQueryable<T>`.** `CS9296` l'impose, mais tomber sur cette erreur en plein sprint, c'est de l'itération gaspillée — écrivez d'emblée la logique orientée requêtes comme de vrais membres d'instance ou des factories explicites `Expression<Func<T, TResult>>`.
5. **Un seul bloc extension par récepteur par static class, pour les types partagés dans tout un codebase.** Cela réduit la probabilité que deux fichiers, ou deux équipes, entrent indépendamment en collision sur `CS9339` au moment du merge plutôt que pendant le développement local.
6. **Utilisez la compatibilité de migration délibérément, pas comme un mandat de réécriture.** Les extension methods classiques à paramètre `this` et les membres de bloc `extension` [compilent en IL identique et sont compatibles au niveau binaire et source](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) — modernisez de manière incrémentale là où cela en vaut la peine.
7. **Documentez le bloc `extension(...)` lui-même, pas seulement les membres à l'intérieur.** [Le compilateur copie les commentaires XML du bloc vers chaque membre généré](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension), et le bloc est le seul endroit du fichier qui déclare visiblement qu'un récepteur a des extensions.

## Conclusion

Les extension members sont du sucre syntaxique du compilateur par-dessus un dispatch statique, suivant [la même règle de précédence que les extension methods classiques ont toujours eue](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/extension-methods) : un membre réel gagne, silencieusement, sans diagnostic. Ce qui change en C# 14, c'est la surface que cette règle couvre désormais — properties et statiques, pas seulement des méthodes — écrite dans une syntaxe qu'un lecteur n'a aucun moyen de distinguer de la vraie.

C'est une raison d'être délibéré sur l'endroit où vous utilisez `extension`, pas une raison de l'éviter. Sur des types que vous ne possédez pas, ou pour une logique véritablement périphérique au comportement propre d'un type, le risque est proportionnel à la fréquence avec laquelle ce type change sous vos pieds — généralement assez rare pour qu'on puisse vivre avec. Plus un morceau de logique se rapproche des invariants propres d'un type, plus un vrai membre mérite sa place : c'est exactement le même code, simplement placé là où il ne peut pas être shadowé par lui-même et où un lecteur n'a pas besoin de connaître la règle de précédence pour faire confiance à ce qu'il voit.

C# 15 ajoute les extension indexers sous [les mêmes règles de résolution](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) documentées ici. La surface continue de croître ; la règle qui compte ne change pas.
