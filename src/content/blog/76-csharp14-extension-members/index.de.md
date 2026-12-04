---
title: "C# 14 Extension Members: Der Shadowing-Bug, vor dem der Compiler dich nicht warnt"
summary: "C# 14 erlaubt es Extension-Blöcken, Properties und statische Member zu deklarieren — nicht nur Methoden. Diese neue Oberfläche bringt ein altes Risiko aus einem anderen Blickwinkel mit sich: Wenn sich ein echtes Member und ein Extension Member einen Namen teilen, gewinnt das echte Member lautlos, ohne jede Compiler-Warnung. Verifiziert gegen das .NET-10-SDK, einschließlich der exakten Diagnosen (CS9296, CS9339), die eine auf Roslyn basierende Testsuite prüft."
date: "2026-11-01"
tags: ["csharp", "dotnet", "csharp-14", "language-features", "roslyn"]
heroImage: "hero.png"
---

![C# 14 Extension Members: Der Shadowing-Bug, vor dem der Compiler dich nicht warnt – von Adrian Bailador Panero](hero.png)

## Code

Jede Behauptung unten ist durch einen Test belegt — die vollständige Extension-Syntax, die zwei Compiler-Diagnosen und das stille Shadowing-Verhalten, jeweils verifiziert gegen das .NET-10-SDK statt aus der Dokumentation zitiert: [csharp14-extension-members-dotnet10](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10). 8 Tests laufen durch, und `dotnet build` produziert 0 Warnungen — was selbst Teil der Aussage ist.

## Eine Property, die aufhörte, aufgerufen zu werden, und niemand hat es gesagt

Ein Team erweitert `Order`, einen Record, den es nicht direkt anfassen will, weil er über drei Services geteilt wird, um eine berechnete Property für eine Versandaktion:

```csharp
extension(Order order)
{
    public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";
}
```

Es geht live. Es wird an einem Dutzend Call-Sites verwendet und liest sich genau wie eine echte Property, weil es syntaktisch jetzt auch eine ist. Das ist der Reiz der C#-14-Extension-Members gegenüber den alten Extension Methods mit `this`-Parameter.

Wochen später hebt ein anderer Entwickler dieselbe Regel in ein echtes Member direkt auf `Order`, in einem unabhängigen PR, der mit Versand nichts zu tun hat. Er migriert Geschäftsregeln aus einer Service-Schicht ins Domänenmodell, und `IsEligibleForFreeShipping` ist eine von Dutzenden Properties, die dabei umziehen. Die Regel selbst hat sich auch leicht geändert: Sie fordert nun mindestens zwei Line Items und schließt damit eine Lücke, durch die ein einzelner teurer Artikel kostenlosen Versand auslöste, der eigentlich nicht zustehen sollte.

Der PR wird sauber gemergt. CI ist grün. Niemand hat den ursprünglichen Extension-Block berührt, und nichts in der Build-Ausgabe erwähnt ihn. Aber jede Call-Site, die früher über die Extension lief, ruft jetzt lautlos stattdessen das echte Member auf: andere Logik, derselbe Name, null Warnungen, null Fehler. Ich habe genau dieses Szenario gegen das .NET-10-SDK reproduziert, bevor ich das hier geschrieben habe: `dotnet build` im [Begleit-Repo](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10) endet mit **0 Warning(s), 0 Error(s)**, während ein ganzes Extension Member dauerhaft unerreichbar dort liegt.

Das ist seiner Art nach nicht neu. [Die Precedence-Regel von C# für Extension Methods](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/extension-methods) hat schon immer gesagt, dass ein eigenes Member eines Typs gegen eine Extension Method mit derselben Signatur gewinnt, und Microsoft Learn bestätigt, dass die Extension-Member-Syntax von C# 14 derselben Regel folgt. Ich habe kein konkretes Projekt nachverfolgt, das auf diese Weise kaputtging, also nimm den nächsten Satz als Illustration, nicht als nachgewiesenen Fall — der nachgewiesene Fall ist der, den dieser Artikel unten reproduziert. Dass .NET 6 `MinBy`, `MaxBy` und `Chunk` zu `IEnumerable<T>` hinzufügte, ist genau die Art von Änderung, die diese Regel abdeckt: Jede vorher existierende Extension Method mit einem dieser exakten Namen und Signaturen wäre beim Upgrade lautlos ersetzt worden, ohne dass etwas in der Build-Ausgabe den Wechsel markiert hätte.

Was an C# 14 neu ist, ist die Fläche, die diese Regel jetzt abdeckt. Vorher betraf das nur Methoden — etwas, das man zumindest als Aufruf mit Klammern sah, oft mit einer eigenen Signatur zum Vergleichen. Jetzt gilt es auch für Properties und statische Member, die sich an der Call-Site jeweils exakt wie ein echtes Member lesen, ohne dass irgendetwas „hier definiert" von „aus einem Extension-Block drei Dateien weiter aufgelöst" unterscheidet.

## Wo Extension Members hinpassen

Ein `extension`-Block in C# 14 erlaubt einer `static class`, Member (Instanz- oder statische Methoden, Properties und Operatoren) für einen Receiver-Typ zu deklarieren, den sie nicht besitzt:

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

Architektonisch sitzt das genau dort, wo klassische Extension Methods immer saßen: eine Ergonomie-Schicht über Typen, die man nicht ändern kann oder sollte — BCL-Typen, sealed Typen, generierte Contracts, eine geteilte Library, die ein anderes Team besitzt. Es ist keine Schicht, keine Dependency-Grenze, und es trägt keine eigene Typidentität; `order.IsEligibleForFreeShipping` und ein echtes `Order.IsEligibleForFreeShipping` sind an jeder Call-Site ununterscheidbar — genau die Eigenschaft, die sie praktisch macht, und die Eigenschaft, die Shadowing unsichtbar macht.

Ob man den Typ besitzt, spielt eine Rolle, ist aber keine strikte Regel für sich. Extension Members sind auch auf eigenen Typen eine legitime Wahl — um präsentations- oder schichtspezifische Logik aus einem geteilten Domänenmodell herauszuhalten, oder um einen Helper hinzuzufügen, der nur in einem Projekt Sinn ergibt (eine Mapping-Extension, die in die API-Schicht gehört, nicht in die Entität). Der Trade-off ist das, worum es im Rest dieses Artikels geht: Ein echtes Instance-Member kann nicht von sich selbst geshadowed werden, erscheint in der eigenen Datei des Typs und nimmt normal an Interfaces und Vererbung teil — nichts davon tun Extension Members. Je zentraler ein Stück Logik für die eigenen Invarianten des Typs ist — die Art von Dingen, die überall gelten sollten, wo der Typ verwendet wird — desto mehr spricht dieser Trade-off für ein echtes Member statt für eine Extension, unabhängig davon, wer den Typ besitzt.

Statische Extension Members sind die schärfere Kante dieses Trade-offs. Sie werden aufgerufen, als wären sie auf dem Typ selbst deklariert:

```csharp
extension(Order)
{
    public static Order Empty(string region) => new("empty", 0m, region, 0);
}
```

```csharp
var order = Order.Empty("US");
```

`Order.Empty(...)` liest sich exakt wie eine echte statische Factory-Methode, weil nichts in der C#-Syntax einen statischen Aufruf als über eine Extension aufgelöst markiert. Wenn `Order` ein Typ aus einem NuGet-Paket ist, das du nicht kontrollierst, und eine zukünftige Version dieses Pakets ein echtes statisches Member `Empty` hinzufügt, kompiliert dein Code weiterhin. Er ruft nur lautlos deren Version auf.

## Vorher/Nachher

### Vorher ❌
```csharp
public static class OrderExtensions
{
    extension(Order order)
    {
        // Nichts hier signalisiert, dass "IsEligibleForFreeShipping" ein Name ist, den
        // Order später selbst für sich beanspruchen könnte. Kein Test fixiert, was das aktuell zurückgibt.
        public bool IsEligibleForFreeShipping => order.Total >= 50m && order.Region == "EU";
    }
}
```

### Nachher ✅
```csharp
// Wenn du Order besitzt: mach es zu einem echten Member. Es kann nicht von sich selbst
// geshadowed werden, und es ist in der eigenen Datei des Typs für jeden sichtbar, der sie liest.
public sealed record Order(string Id, decimal Total, string Region, int LineItemCount)
{
    public bool IsEligibleForFreeShipping =>
        Total >= 50m && Region == "EU" && LineItemCount >= 2;
}
```

```csharp
// Wenn du es nicht besitzt: behalte die Extension, aber fixiere ihr aktuelles Verhalten mit
// einem wertprüfenden Test — der Compiler warnt nicht vor einer stillen
// Änderung der Auflösung, also ist ein Test, der den zurückgegebenen Wert prüft,
// das zuverlässigste bewusste Signal, das verfügbar ist.
[Fact]
public void Real_member_rule_differs_from_the_stale_extension_for_single_item_orders()
{
    var order = new OrderV2("1", 75m, "EU", 1);

    Assert.False(order.IsEligibleForFreeShipping);
}
```

**Auswirkungszeile:** In der obigen Reproduktion erzeugt das Hochstufen von `IsEligibleForFreeShipping` zu einem echten Member auf `OrderV2`, während der passende Extension-Block unverändert bleibt, einen Build mit 0 Warnungen und 0 Fehlern — und jede Call-Site wechselt lautlos von der alten Zwei-Bedingungen-Regel zur neuen Drei-Bedingungen-Regel. Im Begleit-Repo konkret fängt nur `ShadowingTests` diesen Wechsel ab — ein Test, der geschrieben wurde, um den zurückgegebenen *Wert* zu prüfen, nicht nur, dass der Code kompiliert; ein allgemeines Review des Diffs, der das echte Member hinzugefügt hat, würde das auch erfassen, wenn der Reviewer wüsste, dass er nach der Namenskollision suchen muss.

## Auflösungsreihenfolge

![C# 14 extension member resolution: for order.IsEligibleForFreeShipping, the compiler first checks for a real member declared on Order — if found, it always wins silently with no warning, even if an extension member matches the same name. If not found, it looks for extension blocks declaring that name: exactly one match resolves normally, two or more matches fail to compile with CS9339. Independently of this flow, an extension property referenced inside an Expression<Func<T,...>>, such as an EF Core Where predicate, always fails to compile with CS9296.](extension-member-resolution.svg)

Die Box, die man sich genau ansehen sollte, ist `dotnet build`, nicht `dotnet restore`. Restore entscheidet nur, welche Bytes auf der Platte landen; Build ist dort, wo diese Bytes Code ausführen dürfen.

Die zwei Compile-Fehler (`CS9339`, `CS9296`) sind die sicheren Ergebnisse: laut, sofort, unmöglich auszuliefern. Der gefährliche Zweig ist der oben, der gar keinen Fehlerpfad hat: Ein auf dem Receiver-Typ gefundenes echtes Member unterbricht die Extension-Auflösung vollständig, und der Compiler hat dazu nichts zu sagen, selbst wenn ein Extension-Block exakt denselben Namen eine Datei weiter definiert.

## Was einem niemand sagt

- **Ein echtes Member gewinnt immer gegen ein Extension Member mit demselben Namen — lautlos, und dafür gibt es keine Diagnose.** Direkt beobachtet in [`ShadowingTests`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/ShadowingTests.cs): Ein Record mit einer echten Property `IsEligibleForFreeShipping` und ein Extension-Block, der denselben Namen mit absichtlich anderer Logik deklariert, kompiliert mit 0 Warnungen, und der Wert des echten Members ist das, was zurückgegeben wird. Keine Warnung, keine Info-Meldung — nichts.
- **Zwei kollidierende Extension-Blöcke mit demselben Namen sind der umgekehrte Fall: laut, nicht lautlos.** Zwei unabhängig gültige static classes, die jeweils `IsEligibleForFreeShipping` auf `Order` deklarieren, scheitern beim Kompilieren, sobald beide an einer Call-Site im Scope sind — `CS9339`, mehrdeutige Extension-Auflösung, belegt in [`Two_extension_blocks_declaring_the_same_member_name_fail_with_CS9339`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/CompilerDiagnosticsTests.cs). Der gefährliche Fall ist spezifisch *Extension vs. echtes Member*, nicht *Extension vs. Extension* — Letzteres fängt der Compiler bereits ab.
- **Extension-Properties können nicht in Expression Trees auftreten — eine Compile-Time-Einschränkung, keine EF-Core-Überraschung zur Laufzeit.** Dokumentiert in der [Referenz zu `extension`-Deklarationen](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) und reproduziert in [`Extension_property_inside_an_expression_tree_fails_with_CS9296`](https://github.com/AdrianBailador/csharp14-extension-members-dotnet10/blob/main/tests/ExtensionMembers.Tests/CompilerDiagnosticsTests.cs): `order => order.IsEligibleForFreeShipping` innerhalb eines `Expression<Func<Order, bool>>` — wozu ein EF-Core-`Where(...)`-Prädikat kompiliert — scheitert mit `CS9296`, bevor der Code überhaupt ausgeliefert wird.
- **Die Aufrufsyntax einer statischen Extension ist an der Call-Site von einem echten statischen Member nicht zu unterscheiden.** `Order.Empty(...)` liest sich identisch, egal ob `Empty` auf `Order` deklariert ist oder aus einem Extension-Block kommt. „Go to Definition" kann in den meisten aktuellen IDEs zum Extension-Block aufgelöst werden, aber das ist Tooling-Verhalten, keine Sprachgarantie — und anders als bei Extension *Methods*, die manche IDEs noch mit einem eigenen Icon markieren, flaggt an der Syntax selbst nichts einen statischen Aufruf als aus einer Extension kommend.
- **Die Platzierung generischer Typparameter ist nur eine Compile-Time-Falle, aber trotzdem eine echte.** Laut [derselben Referenz](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension#generic-extension-blocks): Ein im Receiver verwendeter Typparameter gehört auf die `extension<T>(...)`-Deklaration; einer, der nur von einem bestimmten Member verwendet wird, gehört auf dieses Member. Platziere ihn falsch, und der Fehler bezieht sich auf den Parameter, nicht darauf, zu welcher Deklaration er gehört.

## Best Practices

1. **Gewichte den Besitz des Typs als Faktor, nicht als Regel.** Bevorzuge ein echtes Member, je näher die Logik an den eigenen Invarianten eines Typs liegt; Extension-Blöcke bleiben sinnvoll für BCL-Typen, sealed Typen, geteilte Contracts und schichtspezifische Helper, auch auf Typen, die du besitzt.
2. **Kombiniere einen wertprüfenden Test mit Diff-Review, nicht eines von beiden allein.** Ein Test ist nur so gut wie der Fall, den er ausübt, und eine grüne Suite schließt einen ungedeckten Shadowing-Fall nicht aus — reviewe Diffs, die einen Member-Namen hinzufügen, den ein Extension-Block bereits beansprucht.
3. **Vermeide, ein Extension Member nach etwas zu benennen, das der Maintainer des Receivers plausibel später selbst hinzufügen könnte.** `IsValid`, `IsEmpty` und `Count` sind die Art von Namen, zu denen Framework-Autoren greifen; siehe die Precedence-Regel oben, warum das wichtig ist.
4. **Halte Extension-Properties aus `IQueryable<T>`-Prädikaten heraus.** `CS9296` erzwingt das, aber mitten im Sprint darauf zu stoßen, ist verschwendete Iteration — schreibe Query-bezogene Logik von Anfang an als echte Instance-Member oder explizite `Expression<Func<T, TResult>>`-Factories.
5. **Ein Extension-Block pro Receiver pro static class, für im Codebase geteilte Typen.** Das verringert die Chance, dass zwei Dateien oder zwei Teams unabhängig beim Merge in `CS9339` kollidieren, statt während der lokalen Entwicklung.
6. **Nutze die Migrationskompatibilität bewusst, nicht als Rewrite-Pflicht.** Klassische Extension Methods mit `this`-Parameter und `extension`-Block-Member [kompilieren zu identischem IL und sind binär- und quellkompatibel](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) — modernisiere inkrementell, wo es sich lohnt.
7. **Dokumentiere den `extension(...)`-Block selbst, nicht nur die Member darin.** [Der Compiler kopiert XML-Kommentare vom Block zu jedem generierten Member](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension), und der Block ist die einzige Stelle in der Datei, die sichtbar erklärt, dass ein Receiver überhaupt Extensions hat.

## Fazit

Extension Members sind Compiler-Zucker über statischem Dispatch, der [derselben Precedence-Regel folgt, die klassische Extension Methods immer hatten](https://learn.microsoft.com/dotnet/csharp/programming-guide/classes-and-structs/extension-methods): Ein echtes Member gewinnt, lautlos, ohne Diagnose. Was sich in C# 14 ändert, ist die Fläche, die diese Regel jetzt abdeckt — Properties und Statics, nicht nur Methoden — geschrieben in einer Syntax, die ein Leser nicht von der echten Sache unterscheiden kann.

Das ist ein Grund, bewusst zu entscheiden, wo man zu `extension` greift, kein Grund, es zu vermeiden. Bei Typen, die man nicht besitzt, oder bei Logik, die wirklich peripher zum eigenen Verhalten eines Typs ist, ist das Risiko proportional dazu, wie oft sich dieser Typ unter einem ändert — meist selten genug, um damit zu leben. Je näher ein Stück Logik an die eigenen Invarianten eines Typs rückt, desto mehr verdient sich ein echtes Member seinen Platz: Es ist exakt derselbe Code, nur dort platziert, wo er nicht von sich selbst geshadowed werden kann und wo ein Leser die Precedence-Regel nicht kennen muss, um dem zu vertrauen, was er sieht.

C# 15 fügt Extension-Indexer unter [denselben hier dokumentierten Auflösungsregeln](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/extension) hinzu. Die Fläche wächst weiter; die Regel, die zählt, ändert sich nicht.
