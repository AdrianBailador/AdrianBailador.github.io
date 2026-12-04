---
title: "El pipeline de agentes de Uncle Bob: de especificaciones informales a código .NET verificado por mutación"
summary: "Uncle Bob describió un pipeline multiagente en el que la interacción humana disminuye en cada etapa — Specifier, Coder, Refactorer, Architect — transformando requisitos informales en código verificado por mutación y por propiedades. Esto es lo que hace cada etapa y cómo implementarlo en .NET."
date: "2026-06-07"
tags: ["ai", "dotnet", "csharp", "testing", "agents", "architecture", "tdd", "mutation-testing"]
---

![El pipeline de agentes de Uncle Bob: de especificaciones informales a código .NET verificado por mutación – por Adrian Bailador Panero](agent-pipeline.png)

Robert C. Martin describió recientemente en X un pipeline de agentes que va a contracorriente de cómo la mayoría de desarrolladores usan la IA hoy en día. En lugar de un único agente omnisciente que recibe una petición vaga y produce código, su sistema es una secuencia de transformaciones disciplinadas — cada etapa más formal que la anterior, cada una requiriendo menos supervisión humana que la precedente.

El objetivo es una base de código donde las especificaciones son precisas, los tests son significativos, la complejidad está controlada, y cada línea de código de producción está verificada por mutación. No porque un agente prometiera que era correcto, sino porque el sistema estructuralmente no puede producir nada más.

La potencia de cómputo bruta es el cuello de botella, no la inteligencia. Los passes de mutación son intensivos en CPU por diseño.

## El pipeline, de un vistazo

![El pipeline, de un vistazo – por Adrian Bailador Panero](diagram.png)

Es un pipeline de transformación de lo informal a lo formal. La interacción humana es más intensa al principio — revisas las especificaciones duras y haces spot-checking del Gherkin. Para cuando el Architect ejecuta los tests de mutación, el sistema corre desatendido. Tu trabajo es revisar el resultado al final, no supervisar cada paso.

## Etapa 1: tú escribes especificaciones informales

Esta es la única etapa que te requiere a ti. Escribes requisitos de la forma en que realmente piensas — incompletos, conversacionales, ambiguos en algunos puntos. Un párrafo. Una lista de puntos. Unas pocas notas escritas a mano.

```
We need a discount system for the product catalogue.
Products can have one active discount at a time.
Discounts can be percentage-based or fixed amount.
They expire after a configurable number of days.
No discount can reduce a price below zero.
```

La calidad de todo lo que viene después depende de la calidad de esta entrada — pero no necesitas formalizarla tú mismo. Ese es el trabajo del Specifier.

## Etapa 2: agente Specifier — de informal a especificaciones duras

El Specifier convierte tu texto libre en especificaciones estructuradas e inequívocas y las descompone en tareas discretas. Tú revisas este resultado.

**Entrada:** tus notas informales
**Salida:** una lista numerada de tareas con criterios de aceptación precisos
**Tú:** revisas y corriges antes de que nada avance

Para el ejemplo del descuento, el Specifier podría producir:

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

Aquí es donde inviertes más atención. Una tarea equivocada aquí se propaga por cada etapa posterior. El Specifier te ahorra el trabajo de formalización; tú aportas el juicio que la máquina no puede dar.

## Etapa 3: agente Specifier — de tareas a Gherkin

El Specifier toma cada tarea aprobada y produce archivos de feature Gherkin: escenarios `Given / When / Then` en lenguaje llano, un archivo por tarea. También poda el Gherkin — elimina escenarios redundantes, superpuestos, o imposibles. Tú haces spot-checking.

**Entrada:** lista de tareas aprobada
**Salida:** archivos `.feature`, uno por tarea
**Tú:** spot-checking de escenarios faltantes, edge cases incorrectos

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

En .NET ejecutas Gherkin a través de **Reqnroll** (el sucesor open-source de SpecFlow). Añade el paquete a tu proyecto de tests:

```bash
dotnet add package Reqnroll.xUnit
dotnet add package Reqnroll
```

## Etapa 4: agente Coder — tests de aceptación, tests unitarios, código

El Coder nunca ve tus notas informales. Solo ve el Gherkin. Esta es la restricción que hace confiable al pipeline: el Coder no puede rellenar huecos desde un contexto que nunca se le dio. Si el Gherkin es ambiguo, el Coder pide aclaración en lugar de adivinar.

La secuencia dentro de esta etapa es fija:

**1 — Tests de aceptación a partir del Gherkin**

El Coder escribe step definitions de Reqnroll que se enlazan a cada escenario. En este punto son cuerpos de método vacíos — los bindings existen pero las aserciones están pendientes.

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

**2 — Tests unitarios**

Con los límites de aceptación definidos, el Coder escribe tests unitarios que cubren lógica interna que el Gherkin no alcanza: cálculos privados, condiciones de frontera, transiciones de estado internas.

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

**3 — Implementación**

Solo ahora el Coder escribe código de producción. Los tests de aceptación y los tests unitarios ya están definidos — todos fallan. El Coder escribe el código mínimo para que pasen.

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

El Coder entrega solo cuando `dotnet test` corre en verde — cada test de aceptación, cada test unitario.

## Etapa 5: agente Refactorer — complejidad, duplicación, tests de propiedades

El Refactorer no tiene conocimiento de los requisitos originales. Trabaja solo con el código y los tests. Su mandato es la calidad estructural, no la corrección.

**Tarea 1: reducir la complejidad ciclomática a 6 o menos.**

Uncle Bob usa el término "crap" (Change Risk Anti-Patterns) — una métrica que combina complejidad con cobertura de tests. El Refactorer identifica métodos donde la complejidad está por encima del umbral y refactoriza hasta que cada método está limpio.

En .NET puedes forzar esto con analizadores Roslyn o con una herramienta dedicada:

```bash
dotnet tool install -g dotnet-crap
dotnet crap --threshold 6
```

Un método como este:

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

se convierte en dos métodos, cada uno por debajo del umbral:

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

**Tarea 2: eliminar duplicación.**

El Refactorer identifica y elimina duplicación estructural — no solo copiar-pegar, sino patrones repetidos a lo largo de la base de código que deberían vivir en un único lugar.

**Tarea 3: tests de propiedades.**

Una vez el código está limpio, el Refactorer añade tests basados en propiedades. Donde los tests unitarios verifican ejemplos concretos, los tests de propiedades verifican invariantes a través de entradas arbitrarias.

Instala **FsCheck** para .NET:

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

Los tests de propiedades pasan cuando todos los tests de aceptación todavía pasan por encima de ellos.

## Etapa 6: agente Architect — mutation testing

Esta es la etapa que no se puede apresurar. El Architect ejecuta mutation testing — introduce deliberadamente pequeños errores en el código de producción y verifica que la suite de tests atrape cada uno de ellos. Este pass es intensivo en CPU. Corre desatendido.

Hay dos passes de mutación.

### Mutación de lenguaje

**Stryker.NET** muta el código fuente de C#: cambia `>` por `>=`, cambia `+` por `-`, invierte condiciones booleanas, elimina llamadas a métodos. Para cada mutante ejecuta la suite de tests completa. Un mutante que sobrevive — que pasa los tests a pesar del defecto introducido — indica una brecha en la cobertura.

```bash
dotnet tool install -g dotnet-stryker
dotnet stryker --project Domain/Domain.csproj --mutation-level Complete
```

El Architect cubre cualquier línea sin cubrir y mata a todos los mutantes supervivientes. Cuando un mutante sobrevive, el Architect escribe el test que lo mata — no de forma arbitraria, sino entendiendo qué implica la mutación superviviente sobre el comportamiento faltante.

Un superviviente como `return result < 0 ? 0 : result` → `return result` significa que ningún test verificó que los precios se limitan a cero por abajo. El Architect escribe exactamente ese test.

### Mutación de Gherkin

Con la mutación de código limpia, el Architect muta los propios escenarios Gherkin. Modifica valores en los pasos `Given` y `Then`, elimina escenarios, invierte condiciones. Para cada mutación vuelve a ejecutar la suite de tests de aceptación.

Una mutación de Gherkin que sobrevive significa que existe un escenario que ningún test realmente ejercita — o los bindings de los pasos están mal, o el escenario nunca se conectó a la implementación.

```bash
# Mutación de Gherkin vía un plugin de Stryker personalizado o tooling hecho a propósito
dotnet stryker --gherkin-mutation --feature-files tests/Features/**/*.feature
```

### Suite completa

Cuando ambos passes de mutación están limpios, el Architect ejecuta la suite de tests completa — tests unitarios, tests de aceptación, tests de propiedades — una última vez. Cuando pasa, el resultado se devuelve al Specifier, al Coder, y al Refactorer para la siguiente tarea.

```bash
dotnet test --logger "trx;LogFileName=results.trx" /p:CollectCoverage=true
```

## La interacción humana a lo largo del pipeline

Este es el principio de diseño que separa este sistema de la codificación asistida por agentes ordinaria.

| Etapa | Tú haces |
|-------|----------|
| Especificaciones informales | Las escribes |
| Especificaciones duras + tareas | Revisas y corriges |
| Gherkin | Spot-checking |
| Resultado del Coder | Nada — corre hasta completarse |
| Resultado del Refactorer | Nada — corre hasta completarse |
| Resultado del Architect | Spot-checking del código final |

Eres más intenso al principio, donde el juicio importa más: decidir qué debería hacer el sistema y si la especificación lo captura correctamente. Estás ausente al final, donde la verificación mecánica toma el control.

La consecuencia es que tu tiempo escala independientemente de la base de código. Los passes de mutación, intensivos en CPU, corren sin ti. Revisas el Gherkin durante cinco minutos y vuelves cuando el Architect ha terminado.

## La forma del problema

El pipeline es un motor de formalización. El lenguaje informal es ambiguo por naturaleza — las palabras tienen múltiples significados, el contexto es implícito, los edge cases son invisibles. Cada etapa de transformación elimina una capa de ambigüedad:

- **Informal → especificaciones duras:** elimina la vaguedad
- **Especificaciones duras → Gherkin:** elimina el contexto implícito
- **Gherkin → tests de aceptación:** elimina las suposiciones de implementación
- **Tests de aceptación → tests unitarios:** elimina lo interno sin testear
- **Tests de mutación:** elimina la confianza falsa

Para cuando el Architect devuelve el resultado, el código ha sido verificado en cada capa. Los tests no están ahí porque un agente los generó. Están ahí porque el pipeline estructuralmente no podía avanzar sin ellos.

La potencia de cómputo bruta es el precio de esa garantía. Una suite de mutación sobre un dominio no trivial puede tardar minutos en una sola máquina. Es un intercambio aceptable por código en el que puedes confiar sin tener que volver a leer cada línea tú mismo.

---

*Basado en una descripción de Robert C. Martin ([@unclebobmartin](https://x.com/unclebobmartin))*

*Código fuente completo — el dominio de descuentos construido exactamente como lo produciría el pipeline, con tests de aceptación, tests unitarios, tests de propiedades y una configuración de mutación de Stryker: [github.com/AdrianBailador/agent-pipeline-dotnet](https://github.com/AdrianBailador/agent-pipeline-dotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/agent-pipeline-dotnet/issues).*
