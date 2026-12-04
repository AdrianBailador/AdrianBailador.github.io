---
title: "Grundlagen der Softwarearchitektur: Patterns, Stile und Praktiken"
summary: "Ein kostenloser, meinungsstarker Durchgang durch die Architekturstile, Patterns und Praktiken, die in produktivem .NET-Code tatsächlich vorkommen — vom Monolithen bis zum ereignisgesteuerten System."
date: "2026-11-23"
tags: ["architecture", "clean-architecture", "ddd", "software-design"]
heroImage: "hero.png"
lessons:
  - title: "Clean Architecture: erklärt und auf den Prüfstand gestellt"
    repoUrl: "https://github.com/AdrianBailador/clean-architecture-dotnet10"
  - title: "Hexagonale Architektur: das Wesentliche"
    repoUrl: "https://github.com/AdrianBailador/hexagonal-architecture-dotnet10"
  - title: "Domänenzentrierte Architektur (Onion)"
  - title: "MVC: was es ist und wie es funktioniert"
  - title: "Das MVVM-Pattern in 10 Minuten"
  - title: "Vertical Slice Architecture: ein ehrlicher Blick"
  - title: "CQRS: Lesen und Schreiben trennen"
  - title: "Ereignisgesteuerte Architektur erklärt"
  - title: "Domain-Driven Design ohne den Fachjargon"
  - title: "Test-Driven Development, ehrlich angewendet"
---

Architektur ist der Rahmen, der jede andere Design-Entscheidung in einem System prägt. Darunter gibt es mehrere eigenständige Ebenen, über die oft so geredet wird, als wären sie austauschbar — sind sie aber nicht:

- **Architekturen und Architekturstile** — Monolith, Microservices, Hexagonal, Clean, Onion, ereignisgesteuert und so weiter. Sie beschreiben, wie ein System aufgeteilt ist und wo seine Grenzen liegen.
- **Patterns** — CQRS, Event Sourcing, MVVM. Sie beschreiben eine konkrete, wiederkehrende Form, die man innerhalb oder über diese Grenzen hinweg anwendet.
- **Praktiken** — Domain-Driven Design, Test-Driven Development. Das sind gar keine Architekturen, aber sie verändern, wie eine Architektur tatsächlich gebaut wird und über die Zeit ehrlich bleibt.

Diese Kategorien sind keine feststehende Taxonomie — es ist völlig legitim, uneinig darüber zu sein, wo Onion aufhört und Clean anfängt, oder ob ereignisgesteuert als Architektur oder als Stil zählt. Betrachtet die obige Einteilung als die Art, wie dieser Kurs den Stoff organisiert, nicht als endgültige Klassifikation.

Dieser Kurs geht alle drei Ebenen durch, eine Lektion nach der anderen. Das Ziel ist nicht, eine "beste" Architektur zu küren — sondern dass ihr auf ein reales Projekt schauen und wissen könnt, welche davon wirklich passt, welche nur nachgeahmt werden, und wie man sie kombiniert, ohne eine Indirektionsfabrik zu bauen, die sechs Monate später niemand mehr durchschaut.

Jede Lektion ist kurz, meinungsstark, und mit einem begleitenden Repository versehen, das ihr klonen und ausführen könnt — Code, nicht nur Diagramme. Die Repositories werden Lektion für Lektion veröffentlicht; eine Lektion, die noch keins hat, ist unten entsprechend markiert.

## 01. Clean Architecture: erklärt und auf den Prüfstand gestellt

Der eigentliche Beitrag von Clean Architecture ist nicht das Diagramm mit den konzentrischen Kreisen — es ist die Dependency Rule: Abhängigkeiten im Quellcode zeigen nur nach innen, zur Domäne hin, nie nach außen, zu Frameworks oder Infrastruktur. Alles andere, die konkreten Namen der Schichten, ob man es "Application" oder "UseCases" nennt, ist Namensgebung, keine Substanz.

Sie rechtfertigt ihre Komplexität in Systemen mit echter Domänenlogik, die es wert ist, vor Framework-Wechseln geschützt zu werden: langlebige Codebasen, Teams, die groß genug sind, dass "wo gehört dieser Code hin" eine Antwort braucht, auf die sich alle einigen können. Für CRUD-artige Services ohne nennenswerte Geschäftsregeln ist sie übertrieben — da steckt man mehr Zeit ins Mappen zwischen Schichten, als dieses Mapping je einspart.

**Repository:** [clean-architecture-dotnet10](https://github.com/AdrianBailador/clean-architecture-dotnet10) — eine Bestellungs-API in .NET 10: `Domain` → `Application` → `Infrastructure` (EF Core) → `Api` (minimal APIs), 26 Tests, CI bei jedem Push.

### Die Regel, durchgesetzt von einem Test, nicht von einem Diagramm

Die meisten "Clean Architecture"-Repos setzen die Dependency Rule nur per Konvention durch und hoffen, dass sie niemand in einem hastigen PR bricht. Dieses hier setzt sie mit einem Reflection-Test durch, der den Build in dem Moment scheitern lässt, in dem die Regel verletzt wird:

```csharp
[Fact]
public void Domain_does_not_reference_any_Entity_Framework_package()
{
    Assert.DoesNotContain(
        ReferencedAssemblyNames(DomainAssembly),
        name => name.StartsWith("Microsoft.EntityFrameworkCore"));
}
```

Wenn in sechs Monaten jemand `using Microsoft.EntityFrameworkCore;` zu einer Klasse in `CleanArchitecture.Domain` hinzufügt, weil es der Weg des geringsten Widerstands war, schlägt dieser Test in der CI fehl — nicht in einem Code-Review, für das niemand richtig Zeit hatte.

### Wo die eine Geschäftsregel lebt

Dieses Beispiel dreht sich um eine Sache: einen 10%-Treuerabatt auf Bestellungen ab 100 $, und darum, wo er lebt — an genau einer Stelle.

```csharp
public Money Total()
{
    var subtotal = Subtotal();
    return subtotal.Amount >= LoyaltyDiscountThreshold
        ? subtotal.ApplyDiscount(LoyaltyDiscountPercentage)
        : subtotal;
}
```

`PlaceOrderInteractor` in der Application-Schicht ruft `order.Total()` auf. Er hat keine Ahnung, dass es einen Rabatt gibt. Das EF-Core-Repository auch nicht, der Minimal-API-Endpunkt auch nicht. Das ist die Dependency Rule, die sich auf eine Art auszahlt, die kein Diagramm zeigt: Für genau diese Regel muss nur eine einzige Datei geändert werden, `Order.cs` — nicht jede zukünftige Geschäftsregel bleibt so eingegrenzt, aber die, die wirklich zur Domäne gehören, tun das meistens.

### Was das Repo nicht verschweigt: der EF-Core-Stolperstein

Ein früher Entwurf dieses Beispiels warf beim ersten echten Ausführen — nicht beim Kompilieren — `No suitable constructor was found for the type 'OrderLine'`. `OrderLine` hat nur einen öffentlichen Konstruktor, der einen `Money`-Parameter annimmt, und `Money` ist als owned Reference gemappt, nicht als skalare Spalte — EF Core kann es also nicht über einen Konstruktor binden, wie es das bei einem `string` oder `int` tut. Die Lösung ist ein privater, parameterloser Konstruktor nur für EF, damit EF stattdessen auf das Setzen der Properties über ihre Backing Fields zurückfällt:

```csharp
private OrderLine()
{
    ProductName = string.Empty;
    UnitPrice = Money.Zero;
}
```

Genau diese Art von Reibung soll Clean Architecture auf eine einzige Schicht begrenzen, und hier gelingt das auch: Die Lösung lebt komplett in `OrderLine.cs` innerhalb von `CleanArchitecture.Domain` und in der Mapping-Konfiguration von `CleanArchitecture.Infrastructure`. `PlaceOrderInteractor`, die Tests, die ihn prüfen, und der API-Endpunkt mussten nie angefasst werden.

## 02. Hexagonale Architektur: das Wesentliche

Hexagonale Architektur (Ports and Adapters) und Clean Architecture überschneiden sich stark — beide setzen dieselbe nach innen gerichtete Dependency Rule durch — aber sie sind keine austauschbaren Namen für dieselbe Sache; jede hat ihr eigenes Vokabular und ihre eigenen Schwerpunkte. Das eigene Vokabular, das Hexagonal mitbringt, ist für sich genommen nützlich: **Ports** sind Schnittstellen, die ausdrücken, was der Anwendungskern braucht (ein Repository, eine Uhr, ein Zahlungsgateway) — ob man sie in der Domäne oder in einer Anwendungs-/Use-Case-Schicht platziert, ist eine Design-Entscheidung, keine Regel — und **Adapter** sind die konkreten Implementierungen, die von außen an diese Ports andocken.

Der praktische Nutzen zeigt sich beim Testen: Tauscht einen Datenbank-Adapter gegen einen In-Memory-Adapter hinter demselben Port aus, und eure Domänentests fassen nie Infrastruktur an. Worauf man achten muss: Ports, die Infrastruktur-Konzepte durchsickern lassen (ein `IRepository` mit `IQueryable` in der Signatur ist kein Port, das ist EF Core im Trenchcoat).

**Repository:** [hexagonal-architecture-dotnet10](https://github.com/AdrianBailador/hexagonal-architecture-dotnet10) — eine Raumbuchungs-API in .NET 10: `Core` (Domäne + Ports + Use Case) sitzt in der Mitte, mit `Adapters.Persistence` (EF Core), `Adapters.Infrastructure` (Uhr + Benachrichtigungen) und `Api` (minimal APIs), die von außen angedockt sind. 18 Tests, CI bei jedem Push.

### Ein Port mit Sicherung, nicht nur mit Namen

Die obige Zeile über EF Core im Trenchcoat ist nicht nur eine Warnung — sie ist ein Test in diesem Repo. `IBookingRepository` ist ein ausgehender Port:

```csharp
public interface IBookingRepository
{
    Task<IReadOnlyList<Booking>> GetByRoomIdAsync(Guid roomId, CancellationToken ct = default);
    Task<Booking?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task AddAsync(Booking booking, CancellationToken ct = default);
}
```

Jede Methode gibt eine konkrete Form zurück, die der Kern bereits versteht, nie einen abfragbaren Zugriff auf die Datenbank hinter dem Adapter. Ein Reflection-Test durchsucht die Methoden jedes ausgehenden Ports nach `IQueryable` in einem Parameter- oder Rückgabetyp, direkt oder verschachtelt in einem Generic, und lässt den Build in dem Moment scheitern, in dem eines auftaucht:

```csharp
[Fact]
public void Outbound_ports_do_not_expose_IQueryable()
{
    foreach (var port in OutboundPortInterfaces())
    {
        foreach (var method in port.GetMethods())
        {
            var typesInSignature = method.GetParameters()
                .Select(p => p.ParameterType)
                .Append(method.ReturnType);

            Assert.DoesNotContain(typesInSignature, LeaksIQueryable);
        }
    }
}
```

(Aus Platzgründen gekürzt — die vollständige Version in `PortLeakageTests.cs` enthält `OutboundPortInterfaces()`, das alle ausgehenden Port-Schnittstellen per Namespace findet, und `LeaksIQueryable`, das rekursiv in generische Argumente hineinschaut, damit auch ein verstecktes `Task<PagedResult<IQueryable<Booking>>>` nicht durchrutscht.)

Das ist der Unterschied zwischen einem Prinzip, das man in ein README schreibt, und einem, das man tatsächlich durchsetzt.

### Wo die Geschäftsregel lebt, und wo nicht

Die eine Regel, die dieses Beispiel schützt: Ein Raum kann nicht zwei sich überschneidende Buchungen haben, und man kann nicht in der Vergangenheit buchen. Beides lebt in `Booking.Create(...)`, in der Domäne, nicht in der API-Schicht oder im Repository:

```csharp
public static Booking Create(
    Guid roomId, TimeRange range, string bookedBy,
    DateTimeOffset now, IEnumerable<Booking> existingBookingsForRoom)
{
    if (range.Start < now)
        throw new BookingInPastException(roomId, range);

    if (existingBookingsForRoom.Any(b => b.Range.OverlapsWith(range)))
        throw new DoubleBookingException(roomId, range);

    return new Booking(Guid.NewGuid(), roomId, range, bookedBy);
}
```

Fällt auf, was *nicht* da ist: kein `IClock`. Die Domäne nimmt ein einfaches `DateTimeOffset now` als Wert entgegen — es ist der Interactor, die Schicht, die tatsächlich von Ports abhängt, der `clock.UtcNow` liest und weiterreicht. Die Domäne bleibt vollständig frei von Ports; nur der Use Case, der sie orchestriert, weiß, dass es eine Außenwelt gibt. Diese Unterscheidung geht leicht verloren, sobald eine Codebasis ein paar Dutzend Entitäten hat und jemand entscheidet, es wäre "sauberer", `IClock` einfach überall hineinzureichen.

Eine Vereinfachung, die man ehrlich benennen sollte: `existingBookingsForRoom` ist durch `GetByRoomIdAsync` bereits auf einen Raum eingegrenzt, bevor es die Domäne erreicht, nicht auf alle Buchungen im System — aber es ist immer noch die *gesamte* Liste für diesen Raum, übergeben an eine statische Factory. Das ist völlig in Ordnung, solange die Buchungsliste eines Raums klein bleibt. Ein Raum mit jahrelanger Historie würde verlangen, dass der Interactor die Abfrage zuerst nach Datumsbereich eingrenzt, oder ein dediziertes `HasConflict(range)` im Repository, statt die gesamte Sammlung nur zu materialisieren, um eine Überschneidungsschleife darüber laufen zu lassen.

### Der Grenzfall-Bug, für den die Tests da sind

Ein früher Entwurf von `TimeRange.OverlapsWith` verglich Zeitbereiche mit `<=` statt `<` und wies jede unmittelbar aufeinanderfolgende Buchung zurück: ein Meeting von 9:00 bis 10:00 und ein weiteres, das um 10:00 begann, wurden als Konflikt markiert, weil der Vergleich den gemeinsamen Zeitpunkt als Überschneidung behandelte.

```csharp
public bool OverlapsWith(TimeRange other) =>
    Start < other.End && other.Start < End;
```

Die strikte Ungleichung behebt das, aber nicht die Korrektur ist das Interessante daran — der Test ist es. `TimeRangeTests.Back_to_back_ranges_do_not_overlap` prüft genau den Fall, der kaputtgegangen war, sodass es den Build scheitern lässt, falls jemand diesen Vergleich jemals wieder zu `<=` "vereinfacht", statt dass es sich still und leise in Produktion einschleicht.

## 03. Domänenzentrierte Architektur (Onion)

Onion Architecture war eine der früheren Formulierungen von "Abhängigkeiten zeigen nach innen", einige Jahre vor Clean Architecture. Man stelle sich konzentrische Schichten vor — das Domänenmodell im Zentrum, Domänen-Services darum herum, dann Anwendungs-Services, außen Infrastruktur und UI — wobei jeder Ring nur die Ringe referenzieren darf, die er umschließt.

Was sie zur Diskussion beiträgt und beibehaltenswert ist: Das Domänenmodell sollte nicht von Infrastruktur- oder Framework-Belangen abhängen, die beeinflussen, wie es geschrieben wird. Keine `IRepository`-Schnittstelle in der Domänenschicht, die heimlich von einem bestimmten ORM geformt ist. Eine wirklich neutrale Abhängigkeit bricht die Regel nicht von allein — es geht nicht um "null NuGet-Pakete", sondern darum, dass nichts außerhalb der Domäne ihr Design diktieren darf.

Damit schließt sich das Trio: Clean, Hexagonal und Onion sind dieselbe Dependency Rule, dreimal beschrieben, jede mit eigenem Vokabular. Von hier aus geht der Kurs zu den Patterns über, die innerhalb dieser Schichten leben, beginnend mit dem, von dem alle glauben, sie kennten es bereits.

*Repository: demnächst.*

## 04. MVC: was es ist und wie es funktioniert

Model-View-Controller ist älter als fast jedes Pattern in diesem Kurs, und die meisten, die behaupten, es in einer Web-API zu verwenden, nutzen in Wirklichkeit eine Controller-Service-Repository-Aufteilung ohne echte "View" in Sicht — was völlig in Ordnung ist, aber kein MVC. Der eigentliche Anspruch des Patterns ist enger: Der Controller vermittelt die Eingabe, das Model besitzt Zustand und Verhalten, die View rendert es, und keines der drei sollte die internen Details der anderen beiden kennen.

Es bleibt die richtige Standardwahl für alles mit serverseitig gerenderten Seiten oder einer eng gekoppelten UI-Schicht. Es hört auf, die richtige Abstraktion zu sein, sobald die "Geschäftslogik" in Controller durchsickert, weil es nie eine explizite Schicht dafür gab.

*Repository: demnächst.*

## 05. Das MVVM-Pattern in 10 Minuten

Die Kernidee von Model-View-ViewModel ist, die View von der Präsentationslogik zu trennen, über ein ViewModel, das Zustand und Commands bereitstellt, an die sich die View bindet. Das Binding selbst kann je nach Plattform einseitig oder bidirektional sein — aber bidirektionales Binding war es, das MVVM in WPF und MAUI zur naheliegenden Standardwahl gemacht hat, und genau deshalb passt das Pattern schlecht zu einer zustandslosen HTTP-API, die von vornherein keine Binding-Engine zum Ausnutzen hat.

Die Falle, die man benennen sollte: ein "ViewModel", das still und leise Geschäftslogik anhäuft, weil es die einzige Klasse ist, die sich leicht mit Unit-Tests prüfen lässt. Wenn euer ViewModel HTTP-Aufrufe macht oder Geschäftsregeln anwendet, statt Zustand für die View bereitzustellen, ist es kein ViewModel mehr, sondern eine nicht deklarierte Service-Schicht geworden.

*Repository: demnächst.*

## 06. Vertical Slice Architecture: ein ehrlicher Blick

Statt eine Codebasis horizontal nach technischer Schicht zu schneiden (Controller, Services, Repositories), schneidet Vertical Slice Architecture sie nach Feature: Alles, was ein einzelner Use Case braucht — Request, Handler, Persistenz-Aufruf, Response — lebt zusammen, oft in einer einzigen Datei. Handler im MediatR-Stil sind die in .NET gängigste Art, das zu sehen.

Der ehrliche Kompromiss: geringe Kopplung zwischen Features und sehr wenig Zeremonie pro Use Case, auf Kosten von Duplikation zwischen Slices, die ähnliche Logik teilen. Diese Duplikation ist oft die richtige Entscheidung — verfrühtes Teilen zwischen Features, die auseinanderdriften werden, ist der Weg zu einer gemeinsamen Abstraktion, die niemand mehr gefahrlos ändern kann. Es ist die falsche Entscheidung, wenn die Duplikation wirklich identische Logik ist, die im Gleichschritt geändert werden muss.

*Repository: demnächst.*

## 07. CQRS: Lesen und Schreiben trennen

CQRS — Command Query Responsibility Segregation — trennt das Modell, das Schreibvorgänge behandelt (Commands, die Zustand ändern), vom Modell, das Lesevorgänge behandelt (Queries, die Daten zurückgeben), statt eine einzige Entität beide Aufgaben erledigen zu lassen. Die Idee dahinter: Ein Schreibmodell, das diesen Namen verdient, setzt Invarianten und Geschäftsregeln durch, während ein gutes Lesemodell denormalisiert und genau auf das zugeschnitten ist, was die UI braucht. Beides durch dasselbe Modell zu zwingen, ist ein Kompromiss, der keinem von beiden wirklich dient.

Die Modelle zu trennen bedeutet nicht automatisch getrennte Datenbanken — das ist eine zusätzliche Entscheidung, keine Voraussetzung von CQRS. Martin Fowlers Warnung dazu lohnt sich, im Kopf zu behalten: CQRS ist ein Pattern, zu dem man greift, wenn die zusätzliche Komplexität sich tatsächlich lohnt, kein Standard, den man aus Gewohnheit überall anwendet.

In .NET zeigt sich das als zwei Dinge unter einem Namen. **Leichtgewichtiges CQRS** — eine einzige Datenbank, getrennte Command- und Query-Handler (im MediatR-Stil) — ist eigentlich nur die Handler-pro-Use-Case-Organisation, die Vertical Slice Architecture ohnehin schon bietet, mit einem eigenen Vokabular dafür. **Vollständiges CQRS** — wirklich getrennte Lese- und Schreibspeicher, über Events synchronisiert und oft mit Event Sourcing kombiniert — ist Infrastruktur, die die meisten Business-Anwendungen nicht brauchen. Greift standardmäßig zur leichtgewichtigen Variante. Nutzt getrennte Speicher nur, wenn sich eure Lese- und Schreiblast in Skalierung oder Form so stark unterscheiden, dass eine einzige Datenbank beides nicht gut bedienen kann.

*Repository: demnächst.*

## 08. Ereignisgesteuerte Architektur erklärt

Ereignisgesteuerte Architektur kehrt den üblichen Request-Response-Fluss um: Statt dass ein Aufrufer einen Service bittet, etwas zu tun, und auf ein Ergebnis wartet, veröffentlicht ein Service eine Tatsache ("OrderPlaced"), und wer immer daran interessiert ist, reagiert darauf, asynchron, ohne dass der Publisher weiß oder sich darum kümmert, wer zuhört. Das ist es, was Services im großen Maßstab tatsächlich entkoppelt — nicht die Netzwerkgrenze, sondern die Tatsache, dass Producer und Consumer keinen Vertrag teilen, der über die Form des Events hinausgeht.

Der Teil, der den Kontakt mit der Produktion ohne bewusstes Design nicht übersteht: Eventual Consistency, Nachrichtenreihenfolge und idempotente Consumer (weil "mindestens einmal"-Zustellung die realistische Garantie ist, nicht "genau einmal"). Setzt das ein, wenn ihr unabhängige Deploybarkeit und echte Entkopplung zwischen Bounded Contexts braucht — nicht weil synchrone HTTP-Aufrufe altmodisch wirken.

*Repository: demnächst.*

## 09. Domain-Driven Design ohne den Fachjargon

Entfernt man das Vokabular (Aggregates, Bounded Contexts, Ubiquitous Language), ist DDD eine Praxis mit einer zentralen Forderung: Der Code sollte dieselben Begriffe verwenden und dieselben Regeln durchsetzen, die die tatsächlichen Fachexperten nutzen, wenn sie über das Problem sprechen. Ein `Shipment`, das von `Delivered` zurück zu `Pending` wechseln kann, ist ein DDD-Versagen, bevor es ein Bug ist — das Domänenmodell hat einen Zustandsübergang erlaubt, den die reale Welt nicht erlaubt.

Die taktischen Patterns von DDD (Aggregates als Konsistenzgrenzen, Value Objects für alles, was vollständig durch seine Attribute definiert ist, Repositories pro Aggregate-Wurzel) sind der Teil, den die meisten Teams übernehmen. Die strategische Seite — Bounded Contexts und die explizite Anerkennung, dass "Customer" für Billing etwas anderes bedeutet als für Support — ist der Teil, den die meisten Teams auslassen, und es ist meist genau die Hälfte, die das Integrations-Chaos verhindert hätte, das sie gerade debuggen.

*Repository: demnächst.*

## 10. Test-Driven Development, ehrlich angewendet

Test-Driven Development ist zuerst eine Design-Disziplin und erst danach eine Teststrategie: Schreibt einen fehlschlagenden Test für das gewünschte Verhalten, schreibt den minimalen Code, um ihn bestehen zu lassen, dann refactort — rot, grün, refactor, wiederholt in Zyklen von Minuten, nicht Stunden. Die Tests, die aus dieser Schleife entstehen, sind ein Nebeneffekt; das eigentliche Produkt ist ein Design, dem nie erlaubt wurde, von Anfang an ungetesteten Code anzuhäufen.

Wo TDD sich wirklich lohnt: Logik mit echten Verzweigungen und Grenzfällen — Domänenregeln, Berechnungen, Zustandsautomaten —, wo das Schreiben des Tests zuerst einen zwingt, das Verhalten zu benennen, bevor man es implementiert. Wo es Cargo-Cult ist: Verdrahtungscode, DTOs, alles, was ein dünner Durchreicher zu einem Framework ist, wo das Schreiben des Tests zuerst Zeremonie hinzufügt, ohne Design-Druck zu erzeugen. Die Falle, die man benennen sollte: Teams, die TDD-Erfolg an der Coverage-Prozentzahl messen statt daran, ob die Tests jemals eine Regression gefangen haben — 100 % Coverage auf trivialen Gettern beweist Disziplin, keine Sicherheit.

*Repository: demnächst.*

---

Neue Lektionen und Repositories kommen nach und nach dazu. Abonniert unten, um benachrichtigt zu werden, sobald die nächste erscheint.
