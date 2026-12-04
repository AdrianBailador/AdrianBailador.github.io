---
title: ".NET Conf 2026 im Rückblick: .NET 11 erreicht GA mit Runtime Async, Union Types und einem KI-first SDK"
summary: "Die .NET Conf 2026 hat .NET 11 am 10. November als Standard-Term-Support-Version veröffentlicht. Hier der Rückblick aus Architekten-Sicht: was sich seit den Previews tatsächlich geändert hat — Runtime Async verlässt die Preview, die Union Types aus C# 15 erreichen GA, und warum das Support-Ende von .NET 8/9 wichtiger ist als jedes einzelne Feature."
date: "2026-11-18"
tags: ["dotnet", "dotnet-11", "csharp-15", "netconf", "aspnet-core"]
heroImage: "hero.png"
---

![.NET Conf 2026 im Rückblick: .NET 11 erreicht GA mit Runtime Async, Union Types und einem KI-first SDK – von Adrian Bailador Panero](hero.png)

Die .NET Conf 2026 lief vom 10. bis 12. November, und die Keynote — Scott Hanselman und Damian Edwards — hat genau das gemacht, was jede .NET-Conf-Keynote macht: dreißig Minuten "das ist alles neu", verpackt in neunzig Minuten "so passen Copilot und Agenten jetzt in euren Workflow". Wer lieber eine kompakte Version statt der vollen drei Tage sehen will: [dieser 26-minütige Rückblick](https://youtu.be/QJC5CXtVIZ0) deckt .NET 11, C# 15 und das Tooling rund um Aspire ab, ohne das übliche Keynote-Füllmaterial.

Ich habe mir die Sessions angesehen, die für Produktionsarbeit wirklich zählen — nicht die demo-lastigen — und jede Aussage unten gegen [Microsofts eigene "What's new in .NET 11"-Seite](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview) und die [GA-Ankündigung](https://devblogs.microsoft.com/dotnet/?p=61205) gegengeprüft, denn die Darstellung auf einer Konferenzbühne und das, was tatsächlich ausgeliefert wurde, passen nicht immer zusammen. Das hier ist keine Feature-Liste. Es geht darum, was sich seit den Previews geändert hat, was noch halbfertig ist, und was euren Upgrade-Zeitplan wirklich beeinflussen sollte.

## Die Tatsache, die wichtiger ist als jedes Feature

.NET 8 und .NET 9 haben beide am 10. November 2026 ihr Support-Ende erreicht — am selben Tag, an dem .NET 11 erschienen ist. Wer eines der beiden in Produktion einsetzt, für den war diese Konferenz kein optionales Zuschauen, sondern eine Deadline. .NET 11 ist eine **Standard-Term-Support-Version (STS)**: zwei Jahre Support, dieselbe Servicing-Qualität wie bei einer LTS, aber mit kürzerer Laufzeit. .NET 10 bleibt die LTS-Option, wenn man drei Jahre haben und lieber eine Version überspringen möchte.

Das ist die eigentliche Entscheidung: in zwei Jahren erneut auf dem STS-Pfad aktualisieren, oder bei .NET 10 LTS bleiben und .NET 11 komplett überspringen. Alles Weitere unten hilft dabei, zu entscheiden, welche Option für euch passt.

## C# 15 ist final — und der Unterschied zwischen Preview und GA zählt

[Ich habe die Union Types und closed hierarchies von C# 15 bereits im Juli ausführlich behandelt](/blog/64-csharp-15-union-types-closed-hierarchies), als sie noch reine Preview waren und das Design live auf GitHub diskutiert wurde. Jetzt sind sie da. C# 15 ist nun die Standard-Sprachversion für jedes Projekt, das auf `net11.0` zielt, und die beiden Hauptfeatures — Union Types mit Exhaustiveness-Prüfung und closed hierarchies, beschränkt auf das deklarierende Assembly — sind genau so angekommen wie geplant, zusammen mit Argumenten in Collection Expressions, Extension-Indexern und beschrifteten `break`/`continue`.

Eine Sache hat sich zwischen Preview und GA geändert, die man leicht übersieht: **Memory Safety ist in der Preview geblieben**. Wer irgendwo liest "C# 15 bringt Memory Safety", bekommt eine Zukunftsvision verkauft, kein ausgeliefertes Feature — Microsofts eigene GA-Seite führt es nach wie vor als Preview-Arbeit. Schreibt noch keine Migrationsdokumentation, die darauf aufbaut.

Noch etwas, das Teams beachten sollten, die die Preview schon eingesetzt haben: `System.Text.Json` serialisiert jetzt C#- und F#-Unions nativ, und das Model Binding von ASP.NET Core versteht Union Types in Request-/Response-Bodys. Wer sich während der Preview-Phase einen eigenen `JsonConverter` für Union Types gebaut hat, hat jetzt toten Code — raus damit, bevor in sechs Monaten jemand einen Bug darin "fixt".

## Runtime Async ist kein Feature-Flag mehr

Das ist die Änderung, die ich an die Spitze jeder internen "sollten wir upgraden"-Notiz setzen würde — und genau die, die die Keynote untertrieben dargestellt hat.

Während der .NET-11-Previews brauchte Runtime Async — das Verschieben von Suspendierung und Fortsetzung von async aus den von Roslyn generierten State Machines direkt in die Runtime — noch `<EnablePreviewFeatures>true</EnablePreviewFeatures>`. In GA fällt diese Anforderung für alles weg, was auf `net11.0` zielt. Die BCL selbst ist mit `runtime-async=on` kompiliert. Das ist kein Opt-in mehr; es ist der Boden, auf dem euer `async`/`await`-Code standardmäßig steht.

In der Praxis heißt das:

- **Sauberere Stack Traces.** Kein `MoveNext()`-Rauschen mehr über sechs Frames einer vom Compiler generierten State Machine, wenn eine Exception durch verschachtelte `await`-Aufrufe propagiert.
- **Weniger Allocation-Overhead auf dem Hot Path.** Die Runtime-Session (Richard Lander und Andy Gocke, Tag 1) zeigte JIT-kompilierte Runtime-Async-Varianten synchroner, task-zurückgebender Methoden, übersprungene `ExecutionContext`-Erfassung, wenn kein Ambient-State vorhanden ist, und zusammengeführte Suspension Points, die die Größe des generierten Codes reduzieren.
- **Eine echte Migrationsfrage für Bibliotheken.** Wer ein NuGet-Paket mit handoptimierten `ValueTask`-basierten Async-Pfaden ausliefert, um State-Machine-Allocation zu umgehen, sollte auf .NET 11 neu benchmarken, bevor er davon ausgeht, dass sich der Aufwand noch lohnt. Ein Teil dieser Arbeit übernimmt jetzt die Runtime.

Das ist die Art von Änderung, die in einer Changelog-Zeile unspektakulär wirkt, aber einen größeren Umbruch darstellt, wie Async-Code ausgeführt wird, als alles, was C# 15 auf Sprachebene gebracht hat.

## Numerik in .NET 11: Dezimal-Floats und generische komplexe Zahlen

Die Numerik-Session von Tanner Gooding deckte drei Neuerungen ab, die man kennen sollte, auch wenn man sie dieses Quartal nicht anfasst:

```csharp
// IEEE-754-Dezimal-Gleitkommazahlen — neu in .NET 11
Decimal32 price = Decimal32.Parse("19.99");
Decimal64 total = Decimal64.Parse("1999999.995");

// Generische komplexe Zahlen — nicht mehr an double gebunden
Complex<float> signal = new(3.0f, 4.0f);
```

`Decimal32`, `Decimal64` und `Decimal128` liefern IEEE-konforme Dezimal-Gleitkommazahlen, getrennt vom bestehenden `System.Decimal` — relevant, wenn man mit Systemen (Finanzwesen, Wissenschaft) arbeitet, die IEEE-Dezimalsemantik statt .NETs Basis-10-Festkommatyp verlangen. `Complex<T>` macht Arithmetik mit komplexen Zahlen endlich generisch, statt sie fest an `double` zu binden. Keins von beidem wird die meisten Business-Teams betreffen, aber wer IEEE-Dezimalverhalten bisher mit manuellem Runden nachgebaut hat, sollte prüfen, ob das hier als Ersatz taugt.

## ASP.NET Core und Blazor: asynchrone Validierung kommt endlich

Die Web-Session von Daniel Roth lohnt sich wirklich für alle, die ASP.NET Core in Produktion betreiben:

- **Asynchrone Validierung** über `AsyncValidationAttribute`, `IAsyncValidatableObject` und `Validator.ValidateObjectAsync` — das, was sich jedes Team schon mindestens einmal selbst gebaut hat, um "existiert diese E-Mail schon?" zu prüfen, ohne einen Thread zu blockieren.
- **OpenAPI 3.2 als Standard** für generierte API-Dokumente. Wer Tooling hat, das auf das 3.0/3.1-Ausgabeformat fixiert ist, sollte das vor dem Upgrade prüfen — das ist eine Standardänderung, kein Opt-in.
- **Minimal APIs verstehen C#-Unions** direkt in Request- und Response-Bodys, was den Kreis zur oben erwähnten Union-Unterstützung in `System.Text.Json` schließt.
- **Blazor Server** bekommt persistenten Komponentenzustand sowie Pause/Resume für Circuits — relevant, wenn man mit der Reconnection-UX von Circuits bei instabilen Verbindungen kämpft.
- **Experimentelle agentische UI-Arbeit** — Unterstützung für das AG-UI-Protokoll und Blazor-AI-Komponenten als Prerelease, aufgebaut auf dem Microsoft Agent Framework. Das ist wirklich experimentell; plant keine Q1-Roadmap darauf.

EF Core 11 erschien parallel dazu, mit weniger unnötigen Joins, besserer `GroupBy`-Übersetzung nach SQL und einer experimentellen Vektorsuche für SQL Server — Letztere gezielt für Teams, die RAG-Pipelines bauen und lieber keinen separaten Vektorspeicher aufsetzen wollen.

## Der KI-Fokus war nicht nur Keynote-Füllmaterial

Jede .NET-Conf-Keynote seit 2024 hatte ihren KI-Teil, und es ist verlockend, ihn zu überspringen. Der diesjährige verdient ein paar Minuten, und zwar gerade weil sich das SDK geändert hat, nicht nur die Demos: Das SDK von .NET 11 liefert von Haus aus eine MCP-Server-Vorlage mit, und parallel dazu erschien Version 2.0 des offiziellen MCP-C#-SDKs — mit standardmäßig zustandslosem Protokoll-Handling. Zusammen mit `Microsoft.Extensions.AI` und dem Microsoft Agent Framework bündelt Microsoft hier "wie stelle ich meinen .NET-Dienst einem Agenten zur Verfügung" zu einer eigenen, fertig gescaffoldeten Antwort, statt es einem Haufen Community-Pakete zu überlassen. Wer MCP-Server gegen das 1.x-SDK gebaut hat, sollte vor dem Upgrade die Änderung zu standardmäßig zustandslos lesen — sie ändert, was man über die Lebensdauer einer Anfrage annehmen darf.

## Was die Keynote nicht vertieft hat

- **Die Randfälle von Runtime Async sind nicht umsonst.** Zusammengeführte Suspension Points und übersprungene `ExecutionContext`-Erfassung sind Performance-Gewinne genau deshalb, weil sie das Verhalten an den Rändern verändern. Wer Code hat, der sich darauf verlässt, dass Ambient-`ExecutionContext`-Zustand durch jeden `await` fließt — etwa eigenes Tracing über `AsyncLocal` — sollte das explizit testen. Die Optimierung überspringt die Erfassung nur, "wenn kein Ambient-State verwendet wird", was bedeutet: *euer* Code entscheidet, ob ihr den schnellen Pfad bekommt.
- **Die Native-AOT-CLI ändert euer Tooling-Startverhalten, nicht das eurer App.** Der neue NativeAOT-CLI-Einstiegspunkt des SDKs beschleunigt den Aufruf des `dotnet`-Befehls selbst (nützlich in CI, nützlich in `dotnet watch`-Schleifen). Er hat nichts damit zu tun, ob eure Anwendung als Native AOT veröffentlicht wird — verwechselt das nicht, wenn ihr es einem Team erklärt, das fragt "sind wir jetzt schneller?".
- **Memory Safety ist weiterhin Preview.** Oben schon gesagt, aber angesichts dessen, wie oft "C# 15 bringt Memory Safety" als pauschale Aussage kursiert, lohnt es sich, es zu wiederholen.

## Solltet ihr jetzt upgraden?

1. **Wer heute auf .NET 8 oder .NET 9 läuft:** ist seit dem 10. November bereits ohne Support. Das ist kein "sollte ich"; wechselt jetzt, im üblichen Patch-Rhythmus, zu .NET 10 (LTS) oder .NET 11 (STS).
2. **Wer auf .NET 10 ist und stabil läuft:** .NET 10 ist LTS bis 2028. Nichts in diesem Release — weder die Union Types noch Runtime Async, das die Preview verlässt — ist ein zwingender Grund, ein Jahr zu früh auf ein STS-Release zu springen. Bleibt, sofern ihr nicht gezielt etwas aus der Liste oben braucht (asynchrone Validierung, die Numerik-Typen, das MCP-SDK v2).
3. **Wer eine Bibliothek oder ein gemeinsames Paket baut:** zielt jetzt in einem Seitenzweig auf `net11.0` und benchmarkt eure async-lastigsten Pfade neu gegen Runtime Async. In diesem Release werden handgebaute Workarounds gegen State-Machine-Overhead zunehmend überflüssig, und das sollte man wissen, bevor ein Nutzer des Pakets fragt, warum der alte Workaround noch drin ist.
4. **Wer etwas mit MCP ausliefert:** lest die Änderung zu standardmäßig zustandslos im v2.0-SDK, bevor ihr das Upgrade anfasst. Das ist eine Verhaltensänderung, kein reiner Versionssprung.

Dasselbe Muster wie seit .NET 6: Die Keynote verkauft KI, die Fachsessions liefern die eigentliche Infrastruktur. Dass Runtime Async leise sein Preview-Flag verliert, ist hier die größere Geschichte, nicht irgendetwas, das live vorgeführt wurde. Trefft die Upgrade-Entscheidung anhand der Support-Tabelle oben, nicht danach, wie die Keynote es präsentiert hat.

**Quellen:** [What's new in .NET 11 (Microsoft Learn)](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview) · [.NET 11 GA-Ankündigung](https://devblogs.microsoft.com/dotnet/?p=61205) · [.NET Conf 2026 Agenda](https://dotnet.microsoft.com/en-us/conf/2026/agenda) · [NetConf 2026 in 26 Minuten (YouTube)](https://youtu.be/QJC5CXtVIZ0)
