---
title: "Le pipeline d'agents d'Uncle Bob : des spécifications informelles au code .NET vérifié par mutation"
summary: "Uncle Bob a décrit un pipeline multi-agents où l'interaction humaine diminue à chaque étape — Specifier, Coder, Refactorer, Architect — transformant des exigences informelles en code vérifié par mutation et par propriétés. Voici ce que fait chaque étape et comment l'implémenter en .NET."
date: "2026-06-07"
tags: ["ai", "dotnet", "csharp", "testing", "agents", "architecture", "tdd", "mutation-testing"]
---

![Le pipeline d'agents d'Uncle Bob : des spécifications informelles au code .NET vérifié par mutation – par Adrian Bailador Panero](agent-pipeline.png)

Robert C. Martin a récemment décrit sur X un pipeline d'agents qui va à l'encontre de la façon dont la plupart des développeurs utilisent l'IA aujourd'hui. Plutôt qu'un seul agent omniscient qui reçoit une demande vague et produit du code, son système est une séquence de transformations disciplinées — chaque étape plus formelle que la précédente, chacune nécessitant moins de supervision humaine que celle d'avant.

L'objectif est une base de code où les spécifications sont précises, les tests ont du sens, la complexité est maîtrisée, et chaque ligne de code de production est vérifiée par mutation. Pas parce qu'un agent a promis qu'elle était correcte, mais parce que le système ne peut structurellement rien produire d'autre.

La puissance de calcul brute est le goulot d'étranglement, pas l'intelligence. Les passes de mutation sont intensives en CPU par conception.

## Le pipeline en un coup d'œil

![Le pipeline en un coup d'œil – par Adrian Bailador Panero](diagram.png)

C'est un pipeline de transformation de l'informel vers le formel. L'interaction humaine est la plus dense au début — vous relisez les specs formelles et faites du spot-checking sur le Gherkin. Le temps que l'Architect exécute les tests de mutation, le système tourne sans surveillance. Votre travail est de relire le résultat final, pas de superviser chaque étape.

## Étape 1 : vous écrivez des spécifications informelles

C'est la seule étape qui a besoin de vous. Vous écrivez les exigences comme vous pensez réellement — incomplètes, conversationnelles, ambiguës par endroits. Un paragraphe. Une liste à puces. Quelques notes manuscrites.

```
We need a discount system for the product catalogue.
Products can have one active discount at a time.
Discounts can be percentage-based or fixed amount.
They expire after a configurable number of days.
No discount can reduce a price below zero.
```

La qualité de tout ce qui suit dépend de la qualité de cette entrée — mais vous n'avez pas besoin de la formaliser vous-même. C'est le travail du Specifier.

## Étape 2 : agent Specifier — de l'informel aux spécifications formelles

Le Specifier convertit votre texte libre en spécifications structurées et sans ambiguïté, et les découpe en tâches discrètes. Vous relisez ce résultat.

**Entrée :** vos notes informelles
**Sortie :** une liste de tâches numérotées avec des critères d'acceptation précis
**Vous :** relisez et corrigez avant que quoi que ce soit n'avance

Pour l'exemple de la remise, le Specifier pourrait produire :

```
Task 1: ProductDiscount value object
  - Represents either a PercentageDiscount (0–100) or FixedAmountDiscount (> 0)
  - Invalid values are rejected at construction
  - PercentageDiscount cannot exceed 100
  - FixedAmountDiscount must be positive

Task 2: Apply discount to a product
  - A product may hold at most one active discount
  - Applying a second discount replaces the first
  - The discounted price = base price minus discount amount
  - The discounted price is never below 0.00

Task 3: Discount expiry
  - A discount has a configurable expiry duration in days
  - An expired discount is treated as absent
  - Retrieving the effective price checks for expiry at call time
```

C'est là que vous investissez le plus d'attention. Une tâche erronée ici se propage à travers chaque étape suivante. Le Specifier vous épargne le travail de formalisation ; vous apportez le jugement que la machine ne peut pas fournir.

## Étape 3 : agent Specifier — des tâches au Gherkin

Le Specifier prend chaque tâche approuvée et produit des fichiers de feature Gherkin : des scénarios `Given / When / Then` en langage clair, un fichier par tâche. Il élague aussi le Gherkin — il retire les scénarios redondants, qui se recoupent, ou impossibles. Vous faites du spot-checking.

**Entrée :** la liste de tâches approuvée
**Sortie :** des fichiers `.feature`, un par tâche
**Vous :** spot-checking des scénarios manquants, des edge cases erronés

`discount-value-object.feature` :

```gherkin
Feature: ProductDiscount value object

  Scenario: Create a valid percentage discount
    Given a percentage discount of 20
    When the discount is created
    Then the discount type is Percentage
    And the value is 20

  Scenario: Reject a percentage discount above 100
    Given a percentage discount of 101
    When the discount is created
    Then a domain exception is thrown

  Scenario: Reject a fixed amount discount of zero
    Given a fixed amount discount of 0.00
    When the discount is created
    Then a domain exception is thrown

  Scenario: Create a valid fixed amount discount
    Given a fixed amount discount of 15.00
    When the discount is created
    Then the discount type is FixedAmount
    And the value is 15.00
```

`apply-discount.feature` :

```gherkin
Feature: Apply discount to a product

  Scenario: Apply a percentage discount
    Given a product with a base price of 100.00
    And a percentage discount of 20
    When the discount is applied
    Then the effective price is 80.00

  Scenario: Price cannot go below zero
    Given a product with a base price of 10.00
    And a fixed amount discount of 50.00
    When the discount is applied
    Then the effective price is 0.00

  Scenario: Applying a second discount replaces the first
    Given a product with an active 10% discount
    When a 25% discount is applied
    Then the active discount is 25%
    And the previous discount is no longer active
```

En .NET, vous exécutez le Gherkin via **Reqnroll** (le successeur open source de SpecFlow). Ajoutez le package à votre projet de tests :

```bash
dotnet add package Reqnroll.xUnit
dotnet add package Reqnroll
```

## Étape 4 : agent Coder — tests d'acceptation, tests unitaires, code

Le Coder ne voit jamais vos notes informelles. Il ne voit que le Gherkin. C'est la contrainte qui rend le pipeline digne de confiance : le Coder ne peut pas combler des trous à partir d'un contexte qui ne lui a jamais été donné. Si le Gherkin est ambigu, le Coder demande une clarification plutôt que de deviner.

La séquence au sein de cette étape est fixe :

**1 — Tests d'acceptation à partir du Gherkin**

Le Coder écrit des step definitions Reqnroll qui se lient à chaque scénario. À ce stade, ce sont des corps de méthode vides — les bindings existent mais les assertions sont en attente.

```csharp
[Binding]
public class ProductDiscountSteps
{
    private ProductDiscount? _discount;
    private Exception? _thrownException;

    [Given(@"a percentage discount of (.*)")]
    public void GivenAPercentageDiscountOf(decimal value)
    {
        try { _discount = ProductDiscount.Percentage(value); }
        catch (Exception ex) { _thrownException = ex; }
    }

    [Then(@"a domain exception is thrown")]
    public void ThenADomainExceptionIsThrown() =>
        _thrownException.Should().BeOfType<DomainException>();

    [Then(@"the discount type is Percentage")]
    public void ThenTheDiscountTypeIsPercentage() =>
        _discount!.Type.Should().Be(DiscountType.Percentage);
}
```

**2 — Tests unitaires**

Avec les limites d'acceptation définies, le Coder écrit des tests unitaires qui couvrent la logique interne que le Gherkin n'atteint pas : calculs privés, conditions limites, transitions d'état internes.

```csharp
public class ProductDiscountTests
{
    [Theory]
    [InlineData(-1)]
    [InlineData(101)]
    public void Percentage_OutOfRange_ThrowsDomainException(decimal value) =>
        FluentActions.Invoking(() => ProductDiscount.Percentage(value))
            .Should().Throw<DomainException>();

    [Fact]
    public void FixedAmount_Zero_ThrowsDomainException() =>
        FluentActions.Invoking(() => ProductDiscount.FixedAmount(0))
            .Should().Throw<DomainException>();
}
```

**3 — Implémentation**

Ce n'est que maintenant que le Coder écrit du code de production. Les tests d'acceptation et les tests unitaires sont déjà définis — ils échouent tous. Le Coder écrit le code minimal pour les faire passer.

```csharp
public sealed record ProductDiscount
{
    public DiscountType Type { get; }
    public decimal Value { get; }

    private ProductDiscount(DiscountType type, decimal value)
    {
        Type = type;
        Value = value;
    }

    public static ProductDiscount Percentage(decimal value)
    {
        if (value <= 0 || value > 100)
            throw new DomainException($"Percentage discount must be between 1 and 100. Got: {value}");
        return new(DiscountType.Percentage, value);
    }

    public static ProductDiscount FixedAmount(decimal value)
    {
        if (value <= 0)
            throw new DomainException($"Fixed amount discount must be positive. Got: {value}");
        return new(DiscountType.FixedAmount, value);
    }
}
```

Le Coder ne livre que lorsque `dotnet test` passe au vert — chaque test d'acceptation, chaque test unitaire.

## Étape 5 : agent Refactorer — complexité, duplication, tests par propriétés

Le Refactorer n'a aucune connaissance des exigences d'origine. Il travaille uniquement avec le code et les tests. Son mandat est la qualité structurelle, pas la justesse fonctionnelle.

**Tâche 1 : réduire la complexité cyclomatique à 6 ou moins.**

Uncle Bob utilise le terme "crap" (Change Risk Anti-Patterns) — une métrique combinant complexité et couverture de tests. Le Refactorer identifie les méthodes où la complexité dépasse le seuil et refactorise jusqu'à ce que chaque méthode soit propre.

En .NET, vous pouvez imposer cela avec des analyseurs Roslyn ou avec un outil dédié :

```bash
dotnet tool install -g dotnet-crap
dotnet crap --threshold 6
```

Une méthode comme celle-ci :

```csharp
// complexity: 8
public decimal CalculateEffectivePrice(decimal basePrice, ProductDiscount? discount, DateTime now)
{
    if (discount is null) return basePrice;
    if (discount.ExpiresAt.HasValue && discount.ExpiresAt.Value < now) return basePrice;

    decimal amount = discount.Type switch
    {
        DiscountType.Percentage => basePrice * discount.Value / 100,
        DiscountType.FixedAmount => discount.Value,
        _ => throw new ArgumentOutOfRangeException()
    };

    decimal result = basePrice - amount;
    return result < 0 ? 0 : result;
}
```

devient deux méthodes, chacune sous le seuil :

```csharp
// complexity: 3
public decimal CalculateEffectivePrice(decimal basePrice, ProductDiscount? discount, DateTime now)
{
    if (!IsDiscountActive(discount, now)) return basePrice;
    return ApplyDiscount(basePrice, discount!);
}

// complexity: 3
private static bool IsDiscountActive(ProductDiscount? discount, DateTime now) =>
    discount is not null &&
    (!discount.ExpiresAt.HasValue || discount.ExpiresAt.Value >= now);

// complexity: 3
private static decimal ApplyDiscount(decimal basePrice, ProductDiscount discount)
{
    var amount = discount.Type == DiscountType.Percentage
        ? basePrice * discount.Value / 100
        : discount.Value;
    return Math.Max(0, basePrice - amount);
}
```

**Tâche 2 : supprimer la duplication.**

Le Refactorer identifie et élimine la duplication structurelle — pas seulement le copier-coller, mais des patterns répétés à travers la base de code qui devraient vivre en un seul endroit.

**Tâche 3 : tests par propriétés.**

Une fois le code propre, le Refactorer ajoute des tests basés sur des propriétés. Là où les tests unitaires vérifient des exemples spécifiques, les tests par propriétés vérifient des invariants sur des entrées arbitraires.

Installez **FsCheck** pour .NET :

```bash
dotnet add package FsCheck.Xunit
```

```csharp
public class ProductDiscountPropertyTests
{
    [Property]
    public bool EffectivePrice_IsNeverNegative(decimal basePrice, decimal discountAmount)
    {
        if (basePrice < 0 || discountAmount <= 0) return true; // precondition

        var discount = ProductDiscount.FixedAmount(discountAmount);
        var product = Product.Create("Test", Math.Abs(basePrice));
        product.ApplyDiscount(discount);

        return product.EffectivePrice(DateTime.UtcNow) >= 0;
    }

    [Property]
    public bool PercentageDiscount_NeverExceedsBasePrice(PositiveDecimal basePrice)
    {
        var discount = ProductDiscount.Percentage(Arb.Generate<decimal>()
            .Where(v => v > 0 && v <= 100).Sample(0, 1).Head);
        var product = Product.Create("Test", basePrice.Get);
        product.ApplyDiscount(discount);

        return product.EffectivePrice(DateTime.UtcNow) <= basePrice.Get;
    }
}
```

Les tests par propriétés passent quand tous les tests d'acceptation passent toujours au-dessus d'eux.

## Étape 6 : agent Architect — mutation testing

C'est l'étape qu'on ne peut pas précipiter. L'Architect exécute du mutation testing — il introduit délibérément de petites erreurs dans le code de production et vérifie que la suite de tests attrape chacune d'elles. Cette passe est intensive en CPU. Elle tourne sans surveillance.

Il y a deux passes de mutation.

### Mutation du langage

**Stryker.NET** mute le code source C# : transforme `>` en `>=`, change `+` en `-`, inverse les conditions booléennes, supprime des appels de méthode. Pour chaque mutant, il exécute la suite de tests complète. Un mutant qui survit — qui passe les tests malgré le défaut introduit — indique un trou dans la couverture.

```bash
dotnet tool install -g dotnet-stryker
dotnet stryker --project Domain/Domain.csproj --mutation-level Complete
```

L'Architect couvre toute ligne non couverte et tue tous les mutants survivants. Quand un mutant survit, l'Architect écrit le test qui le tue — pas arbitrairement, mais en comprenant ce que la mutation survivante implique sur le comportement manquant.

Un survivant comme `return result < 0 ? 0 : result` → `return result` signifie qu'aucun test n'a vérifié que les prix sont plafonnés à zéro. L'Architect écrit exactement ce test.

### Mutation du Gherkin

Une fois la mutation de code propre, l'Architect mute les scénarios Gherkin eux-mêmes. Il modifie des valeurs dans les étapes `Given` et `Then`, supprime des scénarios, inverse des conditions. Pour chaque mutation, il relance la suite de tests d'acceptation.

Une mutation Gherkin qui survit signifie qu'il existe un scénario qu'aucun test n'exerce réellement — soit les bindings d'étapes sont erronés, soit le scénario n'a jamais été câblé à l'implémentation.

```bash
# Mutation Gherkin via un plugin Stryker personnalisé ou un outillage dédié
dotnet stryker --gherkin-mutation --feature-files tests/Features/**/*.feature
```

### Suite complète

Quand les deux passes de mutation sont propres, l'Architect exécute la suite de tests complète — tests unitaires, tests d'acceptation, tests par propriétés — une dernière fois. Quand elle passe, le résultat est renvoyé au Specifier, au Coder et au Refactorer pour la tâche suivante.

```bash
dotnet test --logger "trx;LogFileName=results.trx" /p:CollectCoverage=true
```

## L'interaction humaine à travers le pipeline

C'est le principe de conception qui distingue ce système du codage assisté par agents classique.

| Étape | Vous faites |
|-------|-------------|
| Spécifications informelles | Vous les écrivez |
| Spécifications formelles + tâches | Vous relisez et corrigez |
| Gherkin | Spot-checking |
| Résultat du Coder | Rien — il tourne jusqu'à la fin |
| Résultat du Refactorer | Rien — il tourne jusqu'à la fin |
| Résultat de l'Architect | Spot-checking du code final |

Vous êtes le plus présent au début, là où le jugement compte le plus : décider ce que le système devrait faire et si la spécification le capture correctement. Vous êtes absent à la fin, là où la vérification mécanique prend le relais.

La conséquence, c'est que votre temps s'échelonne indépendamment de la base de code. Les passes de mutation, intensives en CPU, tournent sans vous. Vous relisez le Gherkin pendant cinq minutes et revenez quand l'Architect a terminé.

## La forme du problème

Le pipeline est un moteur de formalisation. Le langage informel est ambigu par nature — les mots ont plusieurs sens, le contexte est implicite, les edge cases sont invisibles. Chaque étape de transformation retire une couche d'ambiguïté :

- **Informel → spécifications formelles :** retire le flou
- **Spécifications formelles → Gherkin :** retire le contexte implicite
- **Gherkin → tests d'acceptation :** retire les hypothèses d'implémentation
- **Tests d'acceptation → tests unitaires :** retire l'interne non testé
- **Tests de mutation :** retire la fausse confiance

Le temps que l'Architect renvoie le résultat, le code a été vérifié à chaque couche. Les tests ne sont pas là parce qu'un agent les a générés. Ils sont là parce que le pipeline ne pouvait structurellement pas avancer sans eux.

La puissance de calcul brute est le prix de cette garantie. Une suite de mutation sur un domaine non trivial peut prendre des minutes sur une seule machine. C'est un compromis acceptable pour du code auquel vous pouvez faire confiance sans devoir relire chaque ligne vous-même.

---

*Basé sur une description de Robert C. Martin ([@unclebobmartin](https://x.com/unclebobmartin))*

*Code source complet — le domaine de remises construit exactement comme le pipeline le produirait, avec tests d'acceptation, tests unitaires, tests par propriétés et une configuration de mutation Stryker : [github.com/AdrianBailador/agent-pipeline-dotnet](https://github.com/AdrianBailador/agent-pipeline-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/agent-pipeline-dotnet/issues).*
