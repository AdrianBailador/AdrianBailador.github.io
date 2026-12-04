---
title: "C# 15 Preview: Union Types und geschlossene Hierarchien, endlich"
summary: "C# bekommt endlich Union Types. Nach einem Jahrzehnt voller Sealed-Class-Workarounds und OneOf-Paketen liefert C# 15 in der .NET-11-Preview echte Unions und geschlossene Hierarchien. Hier siehst du, wie sie aussehen, wann du zu welcher greifst, und die Fallstricke, von denen dir die Ankündigungsposts nichts erzählen."
date: "2026-07-08"
tags: ["csharp", "dotnet", "csharp-15", "dotnet-11", "language-features", "pattern-matching", "preview"]
heroImage: "Union.png"
---

![C# 15 Preview: Union Types und geschlossene Hierarchien, endlich – von Adrian Bailador Panero](Union.png)

Letztes Jahr habe ich eine Payment-Gateway-Integration gebaut, die einen Ergebnistyp mit drei Formen brauchte: `Approved(string TransactionId)`, `Declined(string Reason)` und `RequiresReview(string CaseId)`. Keine teilt Felder mit den anderen. Keine gehört in eine Vererbungshierarchie — eine abgelehnte Zahlung ist keine Art von genehmigter Zahlung, wie sehr man das Klassendiagramm auch verbiegt. Was ich eigentlich wollte, war einfach zu formulieren und unmöglich auszudrücken: *genau eine dieser drei, und der Compiler schreit mich an, wenn ich vergesse, einen Fall zu behandeln.*

C# hatte das nicht. Also haben wir gemacht, was jedes .NET-Team macht. Wir haben zwanzig Minuten diskutiert und uns dann zwischen den zwei üblichen Workarounds entschieden: ein Basis-Record `PaymentResult` mit drei Unterklassen und einem `default`-Zweig in jedem Switch "nur für den Fall", oder eine Abhängigkeit vom Community-Paket `OneOf`. Wir haben uns für das Basis-Record entschieden. Der `default`-Zweig warf eine `UnreachableException`, die natürlich acht Monate später erreicht wurde, als jemand einen vierten Fall hinzufügte.

[C# 15](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-15), das in den .NET-11-Previews erscheint, schließt diese Lücke endlich. Echte Union Types. Dazu geschlossene Hierarchien, die ein eng verwandtes, aber anderes Problem lösen, und der erste Schritt eines Mehrversionen-Umdenkens darüber, was `unsafe` eigentlich bedeutet. Nichts davon ist final — .NET 11 geht im November 2026 in die GA, und das Design wird noch öffentlich auf GitHub diskutiert — aber die Form, die du heute lernst, kommt dem, was tatsächlich ausgeliefert wird, sehr nahe, und es lohnt sich, sie jetzt zu lernen.

## Zehn Jahre des Bittens

Discriminated Unions gehören seit Beginn der öffentlichen C#-Sprachdesign-Diskussionen zu den am meisten angefragten Features. F# hat sie seit seiner ersten Version. Rust und TypeScript behandeln sie als Selbstverständlichkeit. C# hat ein Jahrzehnt damit verbracht, sie mit Sealed-Class-Hierarchien und Pattern Matching anzunähern, was funktioniert — bis zu dem Punkt, an dem du zwei Typen kombinieren musst, die nichts miteinander zu tun haben.

```csharp
// Der alte Workaround: nicht verwandte Formen in eine Hierarchie zwingen
public abstract record PaymentResult;
public sealed record Approved(string TransactionId) : PaymentResult;
public sealed record Declined(string Reason) : PaymentResult;
public sealed record RequiresReview(string CaseId) : PaymentResult;
```

Das ist in Ordnung. Wirklich — ich habe das viele Male in Produktion gebracht, und es wird auch nach dem Erscheinen von C# 15 weiterhin in Ordnung sein. Aber es hat zwei Fehlermodi, die sich erst später zeigen.

Der erste ist der, der mein Team gebissen hat: Jemand fügt eine vierte Unterklasse hinzu, womöglich in einem anderen Assembly, und jeder "erschöpfende" Switch im Code hört still und leise auf, erschöpfend zu sein. Keine Warnung. Der Compiler hat keine Möglichkeit zu wissen, dass die Hierarchie vollständig sein sollte, weil C# nie eine Möglichkeit hatte, das zu sagen.

Der zweite ist subtiler: Der Workaround funktioniert nur, wenn die Fälle plausibel *eine* Familie bilden. Sobald du einen Wert willst, der entweder ein `string` oder eine `Exception` ist, oder ein `int` oder ein `IEnumerable<T>`, hat Vererbung nichts zu bieten. Du landest bei `object` und Typprüfungen zur Laufzeit, und das Typsystem winkt zum Abschied.

## Union Types: die eigentliche Syntax

Eine Union deklariert eine feste, geschlossene Menge von Fall-Typen mit dem Schlüsselwort `union`. Die Fall-Typen müssen in keiner Weise miteinander verwandt sein:

```csharp
public record class Cat(string Name);
public record class Dog(string Name);
public record class Bird(string Name);

public union Pet(Cat, Dog, Bird);
```

Diese letzte Zeile ist das ganze Feature. `Pet` ist keine Basisklasse, und `Cat` weiß nicht einmal, dass `Pet` existiert. Die Union setzt bestehende Typen zu einer geschlossenen Menge von Alternativen zusammen, und der Compiler stellt implizite Konversionen von jedem Fall-Typ bereit, sodass sich Zuweisungen so lesen, wie man es erwarten würde:

```csharp
Pet pet = new Dog("Rex");
```

Der eigentliche Gewinn zeigt sich im `switch`. Ausdrücke über eine Union werden über alle Fall-Typen hinweg auf Vollständigkeit geprüft — kein `_`-Discard, kein `default`-Zweig, keine stille Lücke:

```csharp
string name = pet switch
{
    Dog d => d.Name,
    Cat c => c.Name,
    Bird b => b.Name,
    // Entfernst du irgendeinen Zweig, markiert der Compiler den Switch als nicht erschöpfend.
};
```

Das ist der Verhaltensunterschied, der zählt. Beim Hierarchie-Workaround war Vollständigkeit eine Konvention, die man manuell aufrechterhielt und hoffte, dass niemand sie bricht. Bei einer Union ist sie strukturell — die Menge der Fälle ist Teil des Typs, und der Compiler setzt sie in jedem Switch, in jeder Datei, für immer durch.

## Das Payment-Ergebnis, richtig gemacht

Zurück zu meinem Gateway. Mit Union Types wird das Ergebnis mit drei Formen zu:

```csharp
public record class Approved(string TransactionId);
public record class Declined(string Reason);
public record class RequiresReview(string CaseId);

public union PaymentResult(Approved, Declined, RequiresReview);
```

Du kannst Hilfsmember direkt im Union-Body anhängen — nützlich für Logik, die zum Typ gehört, statt an jeder Aufrufstelle kopiert zu werden:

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

Und der Konsum sieht genau aus wie das Pattern Matching, das du bereits schreibst, nur ohne den Zweig, dem du nie so richtig getraut hast:

```csharp
PaymentResult result = ProcessPayment(order);

string message = result switch
{
    Approved a => $"Payment {a.TransactionId} confirmed.",
    Declined d => $"Payment declined: {d.Reason}",
    RequiresReview r => $"Case {r.CaseId} flagged for manual review.",
};
```

Keine Basisklasse. Keine gemeinsamen Member, die Typen aufgezwungen werden, die sie nicht brauchen. Kein `default`-Zweig, der still den Fall verschluckt, für den niemand einen Handler geschrieben hat. Wenn der unvermeidliche vierte Fall kommt — `Refunded`, es ist immer `Refunded` — kompiliert jeder Switch im Code nicht mehr, bis ihn jemand behandelt. Das ist kein Ärgernis. Das ist das Feature.

## Der Haken: wie Unions tatsächlich Daten speichern

Hier kommt der Teil, den die Ankündigungsposts gerne unter den Tisch fallen lassen. In der aktuellen Preview speichert eine Union-Instanz ihren Inhalt intern als eine einzige `object?`-Referenz, und Werttypen werden geboxt, um hineinzupassen. Der [eigene Deep-Dive-Artikel des .NET-Blogs](https://devblogs.microsoft.com/dotnet/csharp-15-union-types/) legt das offen dar. `Pet` von oben kostet dich nichts extra, weil `Cat`, `Dog` und `Bird` bereits Referenztypen sind — aber eine Union über `int` und `bool` boxt beide, bei jeder Zuweisung.

Das macht Unions zu einer schlechten Wahl für die Hot Paths, bei denen du gezielt zu einem `struct` greifen würdest, um Allokationen zu vermeiden — etwa eine enge Schleife, die Millionen numerischer Ergebnisse klassifiziert. Bei anfrage-gebundenen Typen wie `PaymentResult` ist eine Allokation pro Zahlung Rauschen, und darüber solltest du dir kein zweites Mal Gedanken machen. Wisse, in welcher der beiden Situationen du dich befindest, bevor du eine Union als Ersatz für einen `readonly struct` wählst, denn das ist sie nicht.

Es gibt auch eine null-förmige Lücke, die du kennen solltest: Der Standardwert einer Union hat einen `Value` von `null`, der auf keinen deiner Fall-Typ-Zweige passt. Wenn eine Union uninitialisiert in einem Feld oder Array stehen kann, füge einen expliziten `null`-Zweig hinzu oder sichere dich dagegen ab — die Vollständigkeitsprüfung kann einen Zustand nicht abdecken, der keiner der deklarierten Fälle ist.

## Geschlossene Hierarchien: die andere Hälfte der Antwort

Unions dienen dazu, nicht verwandte Typen zu kombinieren. Geschlossene Hierarchien lösen den gegenteiligen Fall: Typen, die tatsächlich eine echte Vererbungsbeziehung teilen, bei denen das fehlende Stück war, dem Compiler zu sagen, dass die Familie vollständig ist.

```csharp
public closed record class GateState;
public record class Closed : GateState;
public record class Open(float Percent) : GateState;
```

Der Modifizierer `closed` bedeutet, dass die Klasse nur innerhalb ihres deklarierenden Assemblys abgeleitet werden kann — die Menge der direkten Nachkommen steht zur Kompilierzeit fest. Und sobald der Compiler jede Unterklasse kennt, kann er für Hierarchien das tun, was er für Unions tut:

```csharp
string Describe(GateState state) => state switch
{
    Closed => "closed",
    Open(var percent) => $"{percent}% open",
    // Keine Warnung: jeder direkte Nachkomme von 'GateState' wird behandelt.
};
```

Das ist die Lösung für genau den Bug, der mein Payment-Gateway gebissen hat. Wäre `PaymentResult` ein `closed`-Record gewesen, hätte die vierte Unterklasse den Build gebrochen, statt in Produktion die "unreachable"-Exception zu erreichen.

Zwei Details, die du kennen solltest, bevor du es einsetzt. Erstens: `closed` ist implizit `abstract` und kann nicht mit `sealed`, `static` oder einem expliziten `abstract`-Modifizierer kombiniert werden — du erklärst die *Hierarchie* für geschlossen, nicht den Basistyp für instanziierbar. Zweitens: Die Geschlossenheit ist nicht transitiv — eine nicht geschlossene Unterklasse einer geschlossenen Klasse kann weiterhin von überall abgeleitet werden. Willst du, dass Vollständigkeit über zwei Ebenen hinweg gilt, markiere auch die Zwischenklassen als `closed`.

Eine Preview-Unebenheit: Mit Stand Preview 5 liefert die Runtime das `ClosedAttribute` noch nicht mit, sodass jedes Projekt, das den Modifizierer nutzt, das Attribut selbst deklarieren muss:

```csharp
namespace System.Runtime.CompilerServices;

[AttributeUsage(AttributeTargets.Class, AllowMultiple = false, Inherited = false)]
public sealed class ClosedAttribute : Attribute { }
```

Das ist kein Bug, den du umgehst — das ist eine Sprach-Preview, die ihrer eigenen Runtime-Unterstützung leicht vorauseilt. Erwarte, dass dieser Workaround in einer späteren Preview verschwindet.

## Wozu greifst du?

Die Unterscheidung dreht sich um Beziehung, nicht um Vorliebe:

- **Greife zu einer Union**, wenn die Fall-Typen nicht verwandt sind oder du nicht alle kontrollierst — `string | Exception`, oder drei DTOs, die bereits aus anderen Gründen existieren und nicht in eine gemeinsame Basisklasse gezwängt werden sollten.
- **Greife zu einer geschlossenen Hierarchie**, wenn die Fälle wirklich eine Familie mit gemeinsamem Verhalten bilden und du ohnehin eine Basisklasse geschrieben hättest — `GateState`, eine AST-Knoten-Hierarchie, eine Domain-Zustandsmaschine.

Mein `PaymentResult` funktioniert als beides, was sich als nützlicher Test erweist: Wenn deine angedachten Union-Fälle ständig gemeinsame Member ansammeln, modellierst du eigentlich eine geschlossene Hierarchie und solltest umschwenken. Wenn die Basisklasse deiner geschlossenen Hierarchie für immer leer bleibt, wollte sie eine Union sein.

## Das stille dritte Feature: `unsafe` wird neu definiert

Abseits des Pattern-Matching-Rampenlichts beginnt C# 15 auch ein Mehrversionen-Projekt, um zu ändern, was `unsafe` eigentlich absichert. Heute erfordert das bloße Deklarieren eines Zeiger-*Typs* einen unsafe-Kontext, selbst wenn du ihn nie dereferenzierst. Das neue Modell knüpft die Anforderung an die Operationen, die tatsächlich unmanaged Memory berühren — denn dort stecken die Schwachstellen, und das ist es, was ein Security-Reviewer finden muss.

Bei Kompilierung mit `<LangVersion>preview</LangVersion>` erfordern diese kein `unsafe` mehr:

- Einen Zeigertyp deklarieren und mit `&` eine Adresse nehmen
- Die `fixed`-Anweisung, die eine Variable pinnt
- Eine `stackalloc`-Expression in einen Zeiger konvertieren
- `sizeof` auf jedem unmanaged Typ

```csharp
int number = 42;
int* pointer = &number;

int[] numbers = [10, 20, 30];
fixed (int* first = numbers)
{
    // Das Dereferenzieren des Zeigers erfordert weiterhin einen unsafe-Kontext.
}
```

Dereferenzierung (`*p`), Memberzugriff über einen Zeiger (`p->member`), Indizierung (`p[i]`) und der Aufruf von Funktionszeigern bleiben allesamt abgesichert — der Sinn des Redesigns ist genau, dass diese hervorstechen, während die harmlosen Deklarationen es nicht tun. Das vollständige Modell geht weiter: `unsafe` an einem Member wird irgendwann *requires-unsafe* bedeuten und die Prüfpflicht auf die Aufrufer verschieben, mit einem neuen `safe`-Schlüsselwort für `extern`-Member und Felder mit explizitem Layout, die nachweislich unbedenklich sind. Beides kommt in einer späteren Preview.

Wenn du eine Bibliothek mit Low-Level-Buffer-Code pflegst, verfolge das schon vor der finalen Version. Es ändert, wo deine `unsafe`-Blöcke in Code beginnen und enden, der sie aktuell nur überdimensioniert, um eine Zeigervariable zu deklarieren.

## Solltest du heute irgendetwas davon anfassen?

In Produktion? Nein. Dafür brauchst du das .NET-11-Preview-SDK oder Visual Studio 2026 Insiders, `<LangVersion>preview</LangVersion>` in der `.csproj`, und Toleranz für eine Syntax, die sich vor der GA noch ändern kann. Die Runtime-Typen `UnionAttribute` und `IUnion` kamen erst in Preview 5, der `ClosedAttribute`-Workaround ist per Definition eine Übergangslösung, und Microsofts eigene Doku merkt an, dass Teile des [Union-Vorschlags](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/union) noch nicht implementiert sind.

Aber wenn du gerade *jetzt* einen Ergebnistyp, eine Event-Payload oder eine Zustandshierarchie entwirfst und kurz davor bist, ein `OneOf<A, B, C>` oder noch einen Sealed-Class-plus-default-Zweig-Workaround zu schreiben — ändert das die Rechnung. Halte den Workaround dünn. Isoliere ihn hinter einem Typ, den du austauschen kannst. Die native Antwort ist Monate entfernt, nicht Jahre.

## Der vierte Fall

Dieses Payment-Gateway läuft immer noch in Produktion, läuft immer noch mit der Sealed-Record-Hierarchie, trägt immer noch den `default`-Zweig, der an dem Tag die "unreachable"-Exception warf, an dem `Refunded` hinzukam. Es bekam einen ordentlichen Handler und ein Post-Mortem, und der Zweig wurde wieder unerreichbar — glauben wir.

Wenn .NET 11 im November in die GA geht, ist eine der ersten Pull Requests, die ich öffnen will, diejenige, die diese Hierarchie in eine Union verwandelt und diesen Zweig löscht. Nicht weil der Code heute kaputt ist, sondern weil ich lieber vom Compiler über den fünften Fall erfahre als über ein weiteres Post-Mortem.

Zehn Jahre des Bittens. Es war das Warten wert.
