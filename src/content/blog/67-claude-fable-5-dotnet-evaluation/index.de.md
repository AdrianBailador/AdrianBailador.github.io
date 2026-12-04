---
title: "Claude Fable 5 für .NET: Was sich in der API wirklich ändert, und was es kostet"
summary: "Fable 5 ist Anthropics leistungsfähigstes Modell, preislich über Opus 5 angesiedelt, mit Thinking, das sich nicht abschalten lässt, und 30 Tagen Datenaufbewahrung als harter Pflichtanforderung. Bevor man entscheidet, ob es in einen .NET-Stack passt, hier genau das, was sich an der Request-Form ändert — verifiziert gegen Anthropics aktuelle Doku und den Quellcode des C#-SDK selbst — und wie man es verdrahtet, sowohl mit dem rohen SDK als auch über Microsoft.Extensions.AI."
date: "2026-08-12"
tags: ["dotnet", "csharp", "ai", "anthropic", "claude", "llm", "microsoft-extensions-ai"]
draft: true
---

Ein paar Wochen nachdem ich über [Microsoft.Extensions.AI und `IChatClient`](/blog/microsoft-extensions-ai-ichatclient) geschrieben habe, hat Anthropic Claude Fable 5 veröffentlicht — ihr leistungsfähigstes breit verfügbares Modell, sowohl preislich als auch bei der API-Oberfläche über Opus 5 angesiedelt. Es ist keine Opus-Revision, die man mit einem simplen String-Tausch einsetzt: Drei seiner Regeln zur Request-Form sind harte Zwänge, keine Tuning-Knöpfe, und sie falsch zu treffen ergibt einen 400, keine Warnung.

Bevor ich irgendetwas in ein .NET-Projekt verdrahtet habe, wollte ich den tatsächlichen Vertrag, nicht den Ankündigungs-Blogpost. Alles Folgende ist gegen Anthropics aktuelle Modell-Dokumentation geprüft und — für die C#-Spezifika — gegen den Quellcode von `anthropic-sdk-csharp` selbst, nicht nur dessen README. Ich habe noch keinen direkten Kosten-/Qualitätsvergleich gegen Opus 5 oder Sonnet 5 gefahren; das ist ein Follow-up, sobald ich eine Workload habe, die eine ordentliche Zeitmessung wert ist. Dieser Beitrag ist der API-Vertrag und der .NET-Integrationsweg — was gerade tatsächlich zutrifft, kein Urteil darüber, ob es den Preis für eure Workload wert ist.

## Was an Fable 5 tatsächlich anders ist

**Thinking ist immer aktiv, und man kann es nicht abschalten.** Jedes andere aktuelle Claude-Modell erlaubt, Thinking zu deaktivieren oder adaptiv laufen zu lassen. Fable 5 hat diesen Schalter nicht — lässt man den `thinking`-Parameter weg, denkt es trotzdem; schickt man `{"type": "disabled"}`, lehnt die API das mit einem 400 ab, auf jedem Effort-Level. Man steuert die *Tiefe*, nicht das *Ob*, über `output_config.effort` (`low` bis `max`).

**Man sieht nie das rohe Reasoning.** Fable 5 liefert `thinking`-Blöcke wie jedes andere aktuelle Modell, aber die Gedankenkette selbst wird nie offengelegt — `display: "summarized"` gibt eine Paraphrase, und der Standard (`"omitted"`) streamt einen `thinking`-Block mit leerem Text. Wenn euer Produkt Reasoning gegenüber Nutzern für Vertrauen oder Debugging offenlegt, ist das eine Verhaltenslücke, um die man herum designen muss, kein Konfigurations-Schalter.

**30 Tage Datenaufbewahrung sind Pflicht.** Fable 5 ist nicht unter Zero Data Retention verfügbar. Ist eure Organisation auf ZDR konfiguriert, liefert jeder Request `400 invalid_request_error` — eine Meldung, die wie ein Payload-Problem klingt, tatsächlich aber eine Einstellung auf Account-Ebene ist, die es sich zu prüfen lohnt, bevor man Zeit mit dem Debuggen seines JSON verschwendet.

Das Kontextfenster beträgt 1M Tokens — das Maximum *ist* der Standard, kein Beta-Header nötig. Die maximale Ausgabe liegt bei 128K, genau wie bei Opus 5.

### Preise, geprüft gegen die Live-Preisseite

| | Sonnet 5 | Opus 5 | Fable 5 |
|---|---|---|---|
| Eingabe pro MTok | $2 | $5 | $10 |
| Ausgabe pro MTok | $10 | $25 | $50 |
| Kontextfenster | 1M | 1M (Standard & Max) | 1M (Standard & Max) |
| Max. Ausgabe | 128K | 128K | 128K |
| Thinking | Adaptiv, standardmäßig an | Standardmäßig an; abschaltbar bei Effort ≤ `high` | Immer an, nicht abschaltbar |
| Datenaufbewahrung | Standard-Orgkonfiguration | Standard-Orgkonfiguration | Minimum 30 Tage erforderlich |

Eine Korrektur gegenüber dem, was ich ursprünglich angenommen hatte: Sonnet 5s Preis von $2/$10 wurde intern als Einführungstarif markiert, der am 2026-08-31 auslaufen sollte. Anthropics aktuelle Preisseite sagt ausdrücklich, dass die geplante Erhöhung auf $3/$15 **nicht stattfinden wird** — $2/$10 ist der dauerhafte Tarif. Gut zu wissen, bevor man sein Budget um eine Preiserhöhung plant, die gar nicht kommt.

Fable 5 ist schlicht das Doppelte von Opus 5, sowohl bei Eingabe als auch bei Ausgabe. Das ist die Zahl, die man gegen das abwägen muss, was das immer aktive Thinking und die längeren Turns bei einer gegebenen Aufgabe tatsächlich bringen — exakt der Vergleich, für den ich echte Zahlen will, bevor ich die "lohnt es sich"-Hälfte dieses Beitrags schreibe.

## Aufruf aus C#

### Rohes SDK

Das offizielle `Anthropic`-NuGet-Paket behandelt Fable 5 wie jedes andere Modell auf dem Beta-Messages-Pfad — die Unterschiede liegen in dem, was man *nicht* setzt. `thinking` ganz weglassen (es läuft standardmäßig adaptiv), `effort` für die Tiefensteuerung setzen, und immer `StopReason` prüfen, bevor man `response.Content` berührt, weil Fable 5s Sicherheitsklassifikatoren eine Anfrage glatt ablehnen können.

Die Fallback-Form unten ist direkt aus dem eigenen `examples/FallbacksExample/Program.cs` des SDK kopiert — einschließlich des `Messages::`-Alias, der existiert, weil `Model` in `Anthropic.Models.Messages` liegt, während der Beta-Call `Anthropic.Models.Beta.Messages` im Scope braucht, und die beiden kollidieren:

```csharp
using Anthropic;
using Anthropic.Models.Beta;
using Anthropic.Models.Beta.Messages;
using Messages = Anthropic.Models.Messages;

AnthropicClient client = new();

BetaMessage response = await client.Beta.Messages.Create(new()
{
    Model = Messages::Model.ClaudeFable5,
    MaxTokens = 16000,
    OutputConfig = new BetaOutputConfig { Effort = Effort.High },
    Betas = [AnthropicBeta.ServerSideFallback2026_07_01],
    Fallbacks = new([new(Messages::Model.ClaudeOpus4_8)]),
    Messages =
    [
        new() { Role = Role.User, Content = "Refactor the DbContext lifetime across every endpoint in this project." }
    ],
});

if (response.StopReason == "refusal" && response.StopDetails is { } details)
{
    Console.WriteLine($"Declined — category: {details.Category}");
}
else
{
    foreach (var text in response.Content.Select(b => b.Value).OfType<BetaTextBlock>())
        Console.WriteLine(text.Text);
}
```

Die `Fallbacks`-Zeile zählt mehr, als sie aussieht. Fable 5s Klassifikatoren zielen gezielt auf Inhalte zu Forschungsbiologie und Cybersicherheit, aber benachbarte legitime Arbeit — Security-Tooling, Life-Sciences-Code — kann einen False Positive auslösen. Ohne konfigurierten Fallback ist das ein toter Request; mit einem wird ein abgelehnter Call innerhalb desselben Roundtrips still von Opus 4.8 neu bedient, und `response.Model` sagt einem, wer tatsächlich geantwortet hat.

### Über Microsoft.Extensions.AI

Wenn ihr bereits auf der `IChatClient`-Abstraktion aus meinem letzten Beitrag seid, liefert das SDK die Brücke direkt mit — kein separates Paket über `Microsoft.Extensions.AI` (das konkrete, nicht `.Abstractions`) neben dem Basispaket `Anthropic` hinaus nötig. Dieser Ausschnitt ist das eigene `examples/ChatClientExample/Program.cs` des SDK, angepasst auf Fable 5:

```csharp
using Anthropic;
using Microsoft.Extensions.AI;

IChatClient chatClient = new AnthropicClient()
    .AsIChatClient("claude-fable-5")
    .AsBuilder()
    .UseFunctionInvocation()
    .Build();

var response = await chatClient.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.");

Console.WriteLine(response);
```

Zwei Dinge sind wissenswert, bevor man das im Produktionscode einsetzt. Erstens: `AsIChatClient` ist absichtlich *innerhalb* des Namespace `Microsoft.Extensions.AI` deklariert — als Extension-Methode auf `IAnthropicClient` — sodass sie in dem Moment aktiv wird, in dem dieses `using` im Scope ist, mit derselben DI-Registrierung und Middleware-Pipeline wie jeder andere Provider. Zweitens: Im SDK-Quellcode steckt sie aktuell hinter `#pragma warning disable MEAI001` — dem Diagnostic, mit dem Microsoft die experimentelle Oberfläche von `Microsoft.Extensions.AI` markiert. Es funktioniert, und es ist die Form, zu der ich greifen würde, um Call-Sites über Sonnet, Opus und Fable hinweg identisch zu halten — aber behandelt es als noch nicht stabile API: Rechnet damit, dass sie sich ändert, bevor sie eine `1.0`-Garantie wird, und pinnt die SDK-Version, wenn ihr darauf angewiesen seid.

## Was noch offen ist

Die Preis- und API-Vertragsfakten oben sind geprüft, nicht angenommen. Was in diesem Beitrag noch nicht steckt, ist ein echter Kosten-/Qualitätsvergleich — wie viel Fable 5s immer aktives Thinking und die längeren Turns bei einer echten .NET-Aufgabe gegenüber Opus 5 bei `xhigh`-Effort oder Sonnet 5 tatsächlich bringen, beim gleichen Prompt, mit echten Zahlen. Das ist das Stück, das es wert ist, ordentlich durchzuführen statt zu raten, und das kommt als Nächstes.
