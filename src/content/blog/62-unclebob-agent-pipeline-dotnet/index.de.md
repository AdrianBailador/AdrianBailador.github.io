---
title: "Uncle Bobs Agenten-Pipeline: Von informellen Specs zu mutationsgetestetem .NET-Code"
summary: "Uncle Bob beschrieb eine Multi-Agenten-Pipeline, in der die menschliche Interaktion mit jeder Stufe abnimmt — Specifier, Coder, Refactorer, Architect — und informelle Anforderungen in mutations- und property-verifizierten Code verwandelt. Hier ist, was jede Stufe tut und wie man sie in .NET umsetzt."
date: "2026-06-07"
tags: ["ai", "dotnet", "csharp", "testing", "agents", "architecture", "tdd", "mutation-testing"]
---

![Uncle Bobs Agenten-Pipeline: Von informellen Specs zu mutationsgetestetem .NET-Code – von Adrian Bailador Panero](agent-pipeline.png)

Robert C. Martin hat vor kurzem auf X eine Agenten-Pipeline beschrieben, die gegen den Strich geht, wie die meisten Entwickler KI heute einsetzen. Statt eines einzigen allwissenden Agenten, der eine vage Anfrage entgegennimmt und Code produziert, ist sein System eine Abfolge disziplinierter Transformationen — jede Stufe formaler als die vorherige, jede mit weniger menschlicher Aufsicht als die davor.

Das Ziel ist eine Codebasis, in der die Spezifikationen präzise sind, die Tests aussagekräftig sind, die Komplexität kontrolliert ist, und jede Zeile Produktionscode durch Mutation verifiziert ist. Nicht weil ein Agent versprochen hat, dass sie korrekt ist, sondern weil das System strukturell nichts anderes produzieren kann.

Rohe Rechenleistung ist der Flaschenhals, nicht Intelligenz. Die Mutationsdurchläufe sind bewusst CPU-intensiv.

## Die Pipeline auf einen Blick

![Die Pipeline auf einen Blick – von Adrian Bailador Panero](diagram.png)

Es ist eine Transformationspipeline vom Informellen zum Formalen. Die menschliche Interaktion ist am Anfang am dichtesten — du prüfst die harten Specs und machst Spot-Checks beim Gherkin. Wenn der Architect die Mutationstests ausführt, läuft das System unbeaufsichtigt. Deine Aufgabe ist es, das Ergebnis am Ende zu prüfen, nicht jeden Schritt zu überwachen.

## Stufe 1: Du schreibst informelle Specs

Das ist die einzige Stufe, die dich braucht. Du schreibst Anforderungen so, wie du tatsächlich denkst — unvollständig, umgangssprachlich, an manchen Stellen mehrdeutig. Ein Absatz. Eine Liste mit Stichpunkten. Ein paar handschriftliche Notizen.

```
We need a discount system for the product catalogue.
Products can have one active discount at a time.
Discounts can be percentage-based or fixed amount.
They expire after a configurable number of days.
No discount can reduce a price below zero.
```

Die Qualität von allem, was danach kommt, hängt von der Qualität dieser Eingabe ab — aber du musst sie nicht selbst formalisieren. Das ist die Aufgabe des Specifiers.

## Stufe 2: Specifier-Agent — von informell zu harten Specs

Der Specifier wandelt deinen Freitext in strukturierte, eindeutige Spezifikationen um und zerlegt sie in einzelne Aufgaben. Du prüfst dieses Ergebnis.

**Eingabe:** deine informellen Notizen
**Ausgabe:** eine nummerierte Aufgabenliste mit präzisen Abnahmekriterien
**Du:** prüfst und korrigierst, bevor irgendetwas weitergeht

Für das Rabatt-Beispiel könnte der Specifier Folgendes erzeugen:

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

Hier investierst du die meiste Aufmerksamkeit. Eine falsche Aufgabe pflanzt sich hier durch jede nachfolgende Stufe fort. Der Specifier erspart dir die Formalisierungsarbeit; du bringst das Urteilsvermögen ein, das die Maschine nicht liefern kann.

## Stufe 3: Specifier-Agent — von Aufgaben zu Gherkin

Der Specifier nimmt jede genehmigte Aufgabe und erzeugt Gherkin-Feature-Dateien: `Given / When / Then`-Szenarien in einfacher Sprache, eine Datei pro Aufgabe. Er bereinigt das Gherkin auch — entfernt redundante, sich überlappende oder unmögliche Szenarien. Du machst Spot-Checks.

**Eingabe:** genehmigte Aufgabenliste
**Ausgabe:** `.feature`-Dateien, eine pro Aufgabe
**Du:** Spot-Checks auf fehlende Szenarien, falsche Edge Cases

`discount-value-object.feature`:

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

`apply-discount.feature`:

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

In .NET führst du Gherkin über **Reqnroll** aus (den Open-Source-Nachfolger von SpecFlow). Füge das Paket zu deinem Testprojekt hinzu:

```bash
dotnet add package Reqnroll.xUnit
dotnet add package Reqnroll
```

## Stufe 4: Coder-Agent — Abnahmetests, Unit-Tests, Code

Der Coder sieht deine informellen Notizen nie. Er sieht nur das Gherkin. Das ist die Einschränkung, die die Pipeline vertrauenswürdig macht: Der Coder kann keine Lücken aus einem Kontext füllen, den er nie erhalten hat. Ist das Gherkin mehrdeutig, fragt der Coder nach einer Klärung, statt zu raten.

Die Abfolge innerhalb dieser Stufe ist fest:

**1 — Abnahmetests aus dem Gherkin**

Der Coder schreibt Reqnroll-Step-Definitions, die sich an jedes Szenario binden. Zu diesem Zeitpunkt sind das leere Methodenkörper — die Bindings existieren, aber die Assertions stehen noch aus.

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

**2 — Unit-Tests**

Mit definierten Abnahmegrenzen schreibt der Coder Unit-Tests, die interne Logik abdecken, die das Gherkin nicht erreicht: private Berechnungen, Grenzbedingungen, interne Zustandsübergänge.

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

**3 — Implementierung**

Erst jetzt schreibt der Coder Produktionscode. Die Abnahmetests und Unit-Tests sind bereits definiert — sie schlagen alle fehl. Der Coder schreibt den minimalen Code, damit sie bestehen.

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

Der Coder übergibt erst, wenn `dotnet test` grün durchläuft — jeder Abnahmetest, jeder Unit-Test.

## Stufe 5: Refactorer-Agent — Komplexität, Duplikation, Property-Tests

Der Refactorer hat keine Kenntnis der ursprünglichen Anforderungen. Er arbeitet nur mit dem Code und den Tests. Sein Mandat ist strukturelle Qualität, nicht Korrektheit.

**Aufgabe 1: zyklomatische Komplexität auf 6 oder weniger reduzieren.**

Uncle Bob verwendet den Begriff "crap" (Change Risk Anti-Patterns) — eine Metrik, die Komplexität mit Testabdeckung kombiniert. Der Refactorer identifiziert Methoden, bei denen die Komplexität über dem Schwellenwert liegt, und refaktorisiert, bis jede Methode sauber ist.

In .NET kannst du das mit Roslyn-Analyzern oder einem dedizierten Tool erzwingen:

```bash
dotnet tool install -g dotnet-crap
dotnet crap --threshold 6
```

Eine Methode wie diese:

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

wird zu zwei Methoden, jede unter dem Schwellenwert:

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

**Aufgabe 2: Duplikation entfernen.**

Der Refactorer identifiziert und eliminiert strukturelle Duplikation — nicht nur Copy-Paste, sondern Muster, die sich über die Codebasis wiederholen und an einem einzigen Ort leben sollten.

**Aufgabe 3: Property-Tests.**

Nachdem der Code sauber ist, fügt der Refactorer property-basierte Tests hinzu. Wo Unit-Tests konkrete Beispiele verifizieren, verifizieren Property-Tests Invarianten über beliebige Eingaben.

Installiere **FsCheck** für .NET:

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

Property-Tests bestehen, wenn alle Abnahmetests weiterhin darüber hinweg bestehen.

## Stufe 6: Architect-Agent — Mutation Testing

Das ist die Stufe, die man nicht überstürzen kann. Der Architect führt Mutation Testing durch — er fügt absichtlich kleine Fehler in den Produktionscode ein und prüft, ob die Testsuite jeden einzelnen davon abfängt. Dieser Durchlauf ist CPU-intensiv. Er läuft unbeaufsichtigt.

Es gibt zwei Mutationsdurchläufe.

### Sprachmutation

**Stryker.NET** mutiert den C#-Quellcode: dreht `>` zu `>=`, ändert `+` zu `-`, invertiert boolesche Bedingungen, entfernt Methodenaufrufe. Für jeden Mutanten führt es die vollständige Testsuite aus. Ein überlebender Mutant — einer, der die Tests trotz des eingeführten Defekts besteht — zeigt eine Lücke in der Abdeckung an.

```bash
dotnet tool install -g dotnet-stryker
dotnet stryker --project Domain/Domain.csproj --mutation-level Complete
```

Der Architect deckt alle unabgedeckten Zeilen ab und tötet alle überlebenden Mutanten. Wenn ein Mutant überlebt, schreibt der Architect den Test, der ihn tötet — nicht willkürlich, sondern durch Verständnis dessen, was die überlebende Mutation über das fehlende Verhalten aussagt.

Ein Überlebender wie `return result < 0 ? 0 : result` → `return result` bedeutet, dass kein Test verifiziert hat, dass Preise bei null nach unten begrenzt werden. Der Architect schreibt genau diesen Test.

### Gherkin-Mutation

Nachdem die Code-Mutation sauber ist, mutiert der Architect die Gherkin-Szenarien selbst. Er ändert Werte in `Given`- und `Then`-Schritten, entfernt Szenarien, invertiert Bedingungen. Für jede Mutation führt er die Abnahmetestsuite erneut aus.

Eine überlebende Gherkin-Mutation bedeutet, dass ein Szenario existiert, das kein Test tatsächlich ausübt — entweder sind die Step-Bindings falsch, oder das Szenario wurde nie an die Implementierung angebunden.

```bash
# Gherkin-Mutation über ein eigenes Stryker-Plugin oder zweckgebautes Tooling
dotnet stryker --gherkin-mutation --feature-files tests/Features/**/*.feature
```

### Vollständige Suite

Wenn beide Mutationsdurchläufe saubere Ergebnisse zeigen, führt der Architect die komplette Testsuite aus — Unit-Tests, Abnahmetests, Property-Tests — ein letztes Mal. Besteht sie, geht das Ergebnis zurück an Specifier, Coder und Refactorer für die nächste Aufgabe.

```bash
dotnet test --logger "trx;LogFileName=results.trx" /p:CollectCoverage=true
```

## Menschliche Interaktion über die Pipeline hinweg

Das ist das Designprinzip, das dieses System von gewöhnlichem agentengestütztem Coden unterscheidet.

| Stufe | Du tust |
|-------|---------|
| Informelle Specs | Du schreibst sie |
| Harte Specs + Aufgaben | Prüfen und korrigieren |
| Gherkin | Spot-Checking |
| Coder-Ergebnis | Nichts — läuft bis zum Abschluss |
| Refactorer-Ergebnis | Nichts — läuft bis zum Abschluss |
| Architect-Ergebnis | Spot-Checking des finalen Codes |

Du bist am Anfang am intensivsten gefordert, wo Urteilsvermögen am meisten zählt: zu entscheiden, was das System tun sollte und ob die Spezifikation das korrekt erfasst. Am Ende bist du abwesend, wo die mechanische Verifikation übernimmt.

Die Konsequenz ist, dass deine Zeit unabhängig von der Codebasis skaliert. Die CPU-intensiven Mutationsdurchläufe laufen ohne dich. Du prüfst das Gherkin fünf Minuten lang und kehrst zurück, wenn der Architect fertig ist.

## Die Form des Problems

Die Pipeline ist eine Formalisierungsmaschine. Informelle Sprache ist von Natur aus mehrdeutig — Wörter haben mehrere Bedeutungen, Kontext ist implizit, Edge Cases sind unsichtbar. Jede Transformationsstufe entfernt eine Schicht Mehrdeutigkeit:

- **Informell → harte Specs:** entfernt Unschärfe
- **Harte Specs → Gherkin:** entfernt impliziten Kontext
- **Gherkin → Abnahmetests:** entfernt Implementierungsannahmen
- **Abnahmetests → Unit-Tests:** entfernt ungetestetes Internes
- **Mutationstests:** entfernt falsches Vertrauen

Wenn der Architect das Ergebnis zurückgibt, wurde der Code auf jeder Schicht verifiziert. Die Tests sind nicht da, weil ein Agent sie generiert hat. Sie sind da, weil die Pipeline strukturell nicht ohne sie vorankommen konnte.

Rohe Rechenleistung ist der Preis dieser Garantie. Eine Mutationssuite für eine nicht triviale Domäne kann auf einer einzelnen Maschine Minuten dauern. Das ist ein akzeptabler Tausch für Code, dem du vertrauen kannst, ohne jede Zeile selbst noch einmal lesen zu müssen.

---

*Basierend auf einer Beschreibung von Robert C. Martin ([@unclebobmartin](https://x.com/unclebobmartin))*

*Vollständiger Quellcode — die Rabatt-Domäne gebaut genau so, wie die Pipeline sie produzieren würde, mit Abnahmetests, Unit-Tests, Property-Tests und einer Stryker-Mutationskonfiguration: [github.com/AdrianBailador/agent-pipeline-dotnet](https://github.com/AdrianBailador/agent-pipeline-dotnet)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/agent-pipeline-dotnet/issues).*
