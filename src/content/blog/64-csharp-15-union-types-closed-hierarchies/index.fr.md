---
title: "C# 15 Preview : les Union Types et les hiérarchies fermées, enfin"
summary: "C# obtient enfin des union types. Après une décennie de contournements à base de classes sealed et de packages comme OneOf, C# 15 livre de vraies unions et des hiérarchies fermées dans la preview de .NET 11. Voici à quoi elles ressemblent, quand choisir l'une ou l'autre, et les pièges que les articles d'annonce ne vous diront pas."
date: "2026-07-08"
tags: ["csharp", "dotnet", "csharp-15", "dotnet-11", "language-features", "pattern-matching", "preview"]
heroImage: "Union.png"
---

![C# 15 Preview : les Union Types et les hiérarchies fermées, enfin – par Adrian Bailador Panero](Union.png)

L'année dernière, j'ai construit une intégration de passerelle de paiement qui avait besoin d'un type de résultat à trois formes : `Approved(string TransactionId)`, `Declined(string Reason)`, et `RequiresReview(string CaseId)`. Aucune ne partage de champs. Aucune n'appartient à une hiérarchie d'héritage — un paiement refusé n'est pas une sorte de paiement approuvé, peu importe l'angle sous lequel on regarde le diagramme de classes. Ce que je voulais réellement était simple à formuler et impossible à exprimer : *exactement une de ces trois, et le compilateur me crie dessus si j'oublie d'en gérer une.*

C# n'avait pas ça. Alors on a fait ce que fait toute équipe .NET. On a débattu pendant vingt minutes, puis choisi entre les deux contournements habituels : un record de base `PaymentResult` avec trois sous-classes et un bras `default` dans chaque switch "juste au cas où", ou une dépendance au package communautaire `OneOf`. On a opté pour le record de base. Le bras `default` levait une `UnreachableException` qui, bien sûr, a été atteinte huit mois plus tard quand quelqu'un a ajouté un quatrième cas.

[C# 15](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-15), livré dans les previews de .NET 11, referme enfin cette brèche. De vrais union types. Plus des hiérarchies fermées, qui résolvent un problème proche mais distinct, et la première étape d'une refonte multi-versions de ce que signifie `unsafe`. Rien de tout cela n'est définitif — .NET 11 passe en GA en novembre 2026 et le design se débat encore ouvertement sur GitHub — mais la forme que vous apprenez aujourd'hui est proche de ce qui sera livré, et ça vaut le coup de l'apprendre maintenant.

## Dix ans à le demander

Les discriminated unions sont l'une des fonctionnalités les plus demandées de C# depuis que la conception du langage se fait en public. F# les a depuis sa toute première version. Rust et TypeScript les traitent comme une évidence. C# a passé une décennie à les approximer avec des hiérarchies de classes sealed et le pattern matching, ce qui fonctionne — jusqu'au moment où vous devez combiner deux types qui n'ont rien à voir l'un avec l'autre.

```csharp
// L'ancien contournement : forcer des formes non liées dans une hiérarchie
public abstract record PaymentResult;
public sealed record Approved(string TransactionId) : PaymentResult;
public sealed record Declined(string Reason) : PaymentResult;
public sealed record RequiresReview(string CaseId) : PaymentResult;
```

C'est correct. Vraiment — je l'ai livré en production de nombreuses fois, et ça continuera de l'être après l'arrivée de C# 15. Mais ça a deux modes d'échec qui n'apparaissent que plus tard.

Le premier est celui qui a mordu mon équipe : quelqu'un ajoute une quatrième sous-classe, peut-être dans un autre assembly, et tous les switch "exhaustifs" du code cessent silencieusement de l'être. Aucun avertissement. Le compilateur n'a aucun moyen de savoir que la hiérarchie était censée être complète, parce que C# n'a jamais eu de moyen de le préciser.

Le second est plus subtil : le contournement ne fonctionne que lorsque les cas forment plausiblement une famille. Dès que vous voulez une valeur qui est soit un `string` soit une `Exception`, ou un `int` soit un `IEnumerable<T>`, l'héritage n'a rien à offrir. Vous finissez avec `object` et des vérifications de type à l'exécution, et le système de types vous dit adieu.

## Les Union Types : la syntaxe réelle

Une union déclare un ensemble fixe et fermé de types de cas avec le mot-clé `union`. Les types de cas n'ont besoin d'aucune relation entre eux :

```csharp
public record class Cat(string Name);
public record class Dog(string Name);
public record class Bird(string Name);

public union Pet(Cat, Dog, Bird);
```

Cette dernière ligne, c'est toute la fonctionnalité. `Pet` n'est pas une classe de base, et `Cat` ne sait même pas que `Pet` existe. L'union compose des types existants en un ensemble fermé d'alternatives, et le compilateur fournit des conversions implicites depuis chaque type de cas, si bien que l'affectation se lit comme on l'espère :

```csharp
Pet pet = new Dog("Rex");
```

Le vrai gain se trouve dans le `switch`. Les expressions sur une union sont vérifiées pour exhaustivité sur tous les types de cas — pas de `_` discard, pas de bras `default`, pas de trou silencieux :

```csharp
string name = pet switch
{
    Dog d => d.Name,
    Cat c => c.Name,
    Bird b => b.Name,
    // Retirez n'importe quel bras et le compilateur signale le switch comme non exhaustif.
};
```

C'est la différence de comportement qui compte vraiment. Avec le contournement par hiérarchie, l'exhaustivité était une convention qu'on maintenait à la main en espérant que personne ne la casse. Avec une union, c'est structurel — l'ensemble des cas fait partie du type, et le compilateur l'impose sur chaque switch, dans chaque fichier, pour toujours.

## Le résultat de paiement, fait correctement

Retour à ma passerelle. Avec les union types, le résultat à trois formes devient :

```csharp
public record class Approved(string TransactionId);
public record class Declined(string Reason);
public record class RequiresReview(string CaseId);

public union PaymentResult(Approved, Declined, RequiresReview);
```

Vous pouvez attacher des membres utilitaires directement dans le corps de l'union — utile pour la logique qui appartient au type plutôt que d'être copiée-collée à chaque site d'appel :

```csharp
public union PaymentResult(Approved, Declined, RequiresReview)
{
    public bool NeedsHumanAttention => Value switch
    {
        RequiresReview => true,
        _ => false
    };
}
```

Et sa consommation ressemble exactement au pattern matching que vous écrivez déjà, moins le bras auquel vous n'avez jamais vraiment fait confiance :

```csharp
PaymentResult result = ProcessPayment(order);

string message = result switch
{
    Approved a => $"Payment {a.TransactionId} confirmed.",
    Declined d => $"Payment declined: {d.Reason}",
    RequiresReview r => $"Case {r.CaseId} flagged for manual review.",
};
```

Pas de classe de base. Pas de membres partagés imposés à des types qui n'en ont pas besoin. Pas de bras `default` qui avale silencieusement le cas pour lequel personne n'a écrit de gestionnaire. Quand le quatrième cas inévitable arrive — `Refunded`, c'est toujours `Refunded` — chaque switch du code cesse de compiler jusqu'à ce que quelqu'un le gère. Ce n'est pas un désagrément. C'est la fonctionnalité.

## Le piège : comment les unions stockent réellement les données

Voici la partie que les articles d'annonce ont tendance à enterrer. Dans la preview actuelle, une instance d'union stocke son contenu comme une unique référence `object?` en interne, et les types valeur sont boxés pour y entrer. Le [billet technique du blog .NET lui-même](https://devblogs.microsoft.com/dotnet/csharp-15-union-types/) l'assume ouvertement. `Pet` ci-dessus ne vous coûte rien de plus parce que `Cat`, `Dog` et `Bird` sont déjà des types référence — mais une union sur `int` et `bool` boxe les deux, à chaque affectation.

Cela fait des unions un mauvais choix pour les chemins critiques où vous choisiriez un `struct` spécifiquement pour éviter l'allocation — une boucle serrée qui classe des millions de résultats numériques, par exemple. Pour des types à portée de requête comme `PaymentResult`, une allocation par paiement est du bruit et vous ne devriez pas y penser deux fois. Sachez dans laquelle des deux situations vous êtes avant de choisir une union comme remplacement d'un `readonly struct`, parce que ça n'en est pas un.

Il y a aussi un trou en forme de null à connaître : la valeur par défaut d'une union a une `Value` à `null`, qui ne correspondra à aucun de vos bras de type de cas. Si une union peut rester non initialisée dans un champ ou un tableau, ajoutez un bras `null` explicite ou protégez-vous contre ce cas — la vérification d'exhaustivité ne peut pas couvrir un état qui n'est pas l'un des cas déclarés.

## Les hiérarchies fermées : l'autre moitié de la réponse

Les unions servent à combiner des types non liés. Les hiérarchies fermées résolvent le cas inverse : des types qui *ont* réellement une relation d'héritage, où ce qui manquait était de dire au compilateur que la famille est complète.

```csharp
public closed record class GateState;
public record class Closed : GateState;
public record class Open(float Percent) : GateState;
```

Le modificateur `closed` signifie que la classe ne peut être dérivée que depuis son assembly de déclaration — l'ensemble des descendants directs est fixé à la compilation. Et une fois que le compilateur connaît chaque sous-classe, il peut faire pour les hiérarchies ce qu'il fait pour les unions :

```csharp
string Describe(GateState state) => state switch
{
    Closed => "closed",
    Open(var percent) => $"{percent}% open",
    // Aucun avertissement : chaque descendant direct de 'GateState' est géré.
};
```

C'est le correctif pour le bug exact qui a mordu ma passerelle de paiement. Si `PaymentResult` avait été un record `closed`, la quatrième sous-classe aurait cassé le build au lieu d'atteindre l'exception "unreachable" en production.

Deux détails à connaître avant de l'utiliser. D'abord, `closed` est implicitement `abstract`, et ne peut pas se combiner avec `sealed`, `static`, ni avec un modificateur `abstract` explicite — vous déclarez la *hiérarchie* fermée, pas le type de base instanciable. Ensuite, la fermeture n'est pas transitive : une sous-classe non fermée d'une classe fermée peut toujours être dérivée depuis n'importe où. Si vous voulez que l'exhaustivité tienne sur deux niveaux, marquez aussi `closed` les classes intermédiaires.

Une aspérité de preview : à partir de la Preview 5, le runtime ne livre pas encore `ClosedAttribute`, donc chaque projet utilisant le modificateur doit déclarer l'attribut lui-même :

```csharp
namespace System.Runtime.CompilerServices;

[AttributeUsage(AttributeTargets.Class, AllowMultiple = false, Inherited = false)]
public sealed class ClosedAttribute : Attribute { }
```

Ce n'est pas un bug que vous contournez — c'est une preview de langage qui sort légèrement en avance sur son propre support runtime. Attendez-vous à voir ce contournement disparaître dans une preview ultérieure.

## Lequel choisir ?

La distinction porte sur la relation, pas sur la préférence :

- **Choisissez une union** quand les types de cas ne sont pas liés, ou que vous ne les contrôlez pas tous — `string | Exception`, ou trois DTO qui existent déjà pour d'autres raisons et ne devraient pas être forcés dans une classe de base commune.
- **Choisissez une hiérarchie fermée** quand les cas forment réellement une famille avec un comportement partagé, et que vous auriez écrit une classe de base de toute façon — `GateState`, une hiérarchie de nœuds AST, une machine à états de domaine.

Mon `PaymentResult` fonctionne comme les deux, ce qui s'avère être un test utile : si vos cas d'union hypothétiques continuent d'accumuler des membres partagés, vous modélisez en réalité une hiérarchie fermée et devriez basculer. Si la classe de base de votre hiérarchie fermée reste vide indéfiniment, elle voulait être une union.

## La troisième fonctionnalité discrète : `unsafe` redéfini

Loin des projecteurs du pattern matching, C# 15 lance aussi un projet multi-versions pour changer ce que `unsafe` contrôle réellement. Aujourd'hui, le simple fait de déclarer un *type* pointeur exige un contexte unsafe, même si vous ne le déréférencez jamais. Le nouveau modèle lie l'exigence aux opérations qui touchent réellement la mémoire non managée — car c'est là que vivent les vulnérabilités, et c'est ce qu'un relecteur de sécurité doit trouver.

En compilant avec `<LangVersion>preview</LangVersion>`, ceci ne nécessite plus `unsafe` :

- Déclarer un type pointeur et prendre une adresse avec `&`
- L'instruction `fixed` qui épingle une variable
- Convertir une expression `stackalloc` en pointeur
- `sizeof` sur n'importe quel type non managé

```csharp
int number = 42;
int* pointer = &number;

int[] numbers = [10, 20, 30];
fixed (int* first = numbers)
{
    // Déréférencer le pointeur nécessite toujours un contexte unsafe.
}
```

Le déréférencement (`*p`), l'accès membre via un pointeur (`p->member`), l'indexation (`p[i]`), et l'invocation de pointeurs de fonction restent tous contrôlés — tout l'intérêt de la refonte est précisément que ceux-ci se démarquent tandis que les déclarations anodines ne le font pas. Le modèle complet va plus loin : `unsafe` sur un membre signifiera à terme *requires-unsafe*, reportant l'obligation d'audit sur les appelants, avec un nouveau mot-clé `safe` pour les membres `extern` et les champs à disposition explicite qui sont démontrablement sûrs. Les deux arrivent dans une preview ultérieure.

Si vous maintenez une librairie avec du code de buffers bas niveau, suivez ça même avant que ce ne soit définitif. Ça change où commencent et se terminent vos blocs `unsafe` dans du code qui, aujourd'hui, les surdimensionne juste pour déclarer une variable pointeur.

## Devriez-vous toucher à tout ça aujourd'hui ?

En production ? Non. Il faut le SDK preview de .NET 11 ou Visual Studio 2026 Insiders, `<LangVersion>preview</LangVersion>` dans le `.csproj`, et une tolérance pour une syntaxe qui peut encore changer avant le GA. Les types runtime `UnionAttribute` et `IUnion` ne sont arrivés qu'en Preview 5, le contournement `ClosedAttribute` est un palliatif par définition, et la documentation de Microsoft elle-même note que certaines parties de la [proposition d'unions](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/union) ne sont pas encore implémentées.

Mais si vous concevez un type de résultat, un payload d'événement, ou une hiérarchie d'états *en ce moment même*, et que vous êtes sur le point d'écrire un `OneOf<A, B, C>` ou encore un contournement classe-sealed-plus-bras-default — ça change le calcul. Gardez le contournement léger. Isolez-le derrière un type que vous pourrez remplacer. La réponse native est à quelques mois, pas à quelques années.

## Le quatrième cas

Cette passerelle de paiement est toujours en production, fait toujours tourner la hiérarchie de records sealed, porte toujours le bras `default` qui a levé l'exception "unreachable" le jour où `Refunded` a été ajouté. Elle a eu droit à un vrai gestionnaire et à un post-mortem, et le bras est redevenu inatteignable — on croit.

Quand .NET 11 passera en GA en novembre, l'une des premières pull requests que je veux ouvrir est celle qui transforme cette hiérarchie en union et supprime ce bras. Pas parce que le code est cassé aujourd'hui, mais parce que je préfère que le compilateur me parle du cinquième cas plutôt qu'un autre post-mortem.

Dix ans à le demander. Ça valait l'attente.
