---
title: "GPT-6 Astra für .NET: Was sich in der API ändert, und wo das SDK noch nicht nachgezogen hat"
summary: "OpenAI hat GPT-6 Astra am 3. September 2026 veröffentlicht. Bevor man es in ein .NET-Projekt einbindet, hier der tatsächliche API-Vertrag — Kontextfenster, Preise, Reasoning Effort — gegen die Live-Doku geprüft, plus das, was ich bei der Installation des echten OpenAI-NuGet-Pakets gefunden habe: Der stabile Client kann Astras Tool Calling überhaupt nicht, der Client, der es kann, ist noch experimentell, und die benannten Reasoning-Stufen des SDK bleiben hinter dem zurück, was das Modell dokumentiert."
date: "2026-09-06"
tags: ["dotnet", "csharp", "ai", "openai", "chatgpt", "llm", "microsoft-extensions-ai"]
heroImage: "Astra.png"
draft: false
---

![GPT-6 Astra für .NET: Was sich in der API ändert, und wo das SDK noch nicht nachgezogen hat – von Adrian Bailador Panero](Astra.png)

OpenAI hat GPT-6 Astra am 3. September 2026 veröffentlicht — beschrieben als ein "neues Fähigkeitsniveau" für Computer-Nutzung, Browsing, Coding und langlaufende agentische Arbeit. Der Rollout erfolgt phasenweise: zunächst an eine begrenzte Gruppe von Unternehmen im Daybreak-Cybersicherheitsprogramm von OpenAI, dann an ChatGPT Plus/Pro/Business/Enterprise, die OpenAI-API, Microsoft Foundry (Azure) und AWS Bedrock.

Ankündigungsbeiträge sagen einem nie, was tatsächlich kaputtgeht, wenn man den eigenen .NET-Code auf eine neue Modell-ID zeigt. Also habe ich das gemacht, was ich schon bei [Claude Fable 5](/blog/67-claude-fable-5-dotnet-evaluation) ein paar Wochen zuvor gemacht habe: den tatsächlichen API-Vertrag des Modells gegen OpenAIs Live-Doku geprüft, dann das echte `OpenAI`-NuGet-Paket installiert (Version 2.13.0, was auch immer `dotnet add package OpenAI` heute liefert) und untersucht, was es wirklich offenlegt, statt dem Codebeispiel eines Blogposts zu vertrauen. Die Lücke zwischen beidem erwies sich als der nützlichste Teil dieses Beitrags.

## Code

Die drei Beispiele unten sind durchgängig in einem begleitenden Repo lauffähig: [gpt-6-astra-dotnet](https://github.com/AdrianBailador/gpt-6-astra-dotnet) — ein Modus pro Client-Form (`chat`, `meai`, `responses`), derselbe Prompt in allen drei. `meai` setzt den Reasoning Effort zusätzlich über die höherstufige Abstraktion, die später in diesem Beitrag behandelt wird, daher ist es kein strikt gleichwertiger Vergleich mit den beiden anderen; die README des Repos sagt genau, was jeder Modus ausführt.

## Was wirklich im Modell steckt

Die Modell-ID ist `gpt-6-astra`. Das Kontextfenster beträgt 1.050.000 Tokens, die maximale Ausgabe 128.000 — was etwa 922.000 für die Eingabe übrig lässt, wobei das meine eigene Subtraktion ist, keine Zahl, die OpenAI direkt nennt. Die Eingabe akzeptiert Text und Bilder; die Ausgabe ist nur Text. Der Wissensstand endet am 30. April 2026. Erreichbar ist das Modell über Chat Completions, Responses und Batch, mit Streaming, Structured Outputs, Bildeingabe und Prompt Caching überall unterstützt. Reasoning Effort nimmt fünf Werte an: `low`, `medium`, `high`, `xhigh`, `max`.

### Preise, laut der Live-Preisseite

![GPT-6 Astra API-Preise pro 1M Tokens: $10 Eingabe, $1 zwischengespeicherte Eingabe, $12,50 Cache-Writes, $50 Ausgabe](pricing.png)

Anfragen über 272K Eingabe-Tokens werden für die gesamte Anfrage mit dem doppelten Eingabe-/Cache-Satz und dem 1,5-fachen Ausgabesatz abgerechnet — nicht nur der Überschuss. Batch und Flex laufen beide zu 50% der Standardsätze. Es gibt außerdem einen Fast-Modus, der zum doppelten der jeweils geltenden Sätze berechnet wird — die Doku legt sich auf den Preis fest, nicht auf eine konkrete Geschwindigkeitssteigerung, also werde ich mir auch keine ausdenken.

## Der Aufruf aus .NET: zwei Wege, einer davon experimentell

`dotnet add package OpenAI` installiert derzeit 2.13.0. Es legt GPT-6 Astra über zwei verschiedene Clients offen, und nur einer davon ist ohne den Einstieg in eine experimentelle API verfügbar.

### Der stabile Weg: Chat Completions

`OpenAI.Chat.ChatClient` trägt kein Experimental-Attribut — er ist schon länger der Produktionsweg, und GPT-6 Astra funktioniert darüber wie jedes andere Chat-Modell:

```csharp
using OpenAI.Chat;

ChatClient client = new("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"));

ChatCompletion completion = await client.CompleteChatAsync(
    [new UserChatMessage("Refactor the DbContext lifetime across every endpoint in this project.")],
    new ChatCompletionOptions
    {
        ReasoningEffortLevel = ChatReasoningEffortLevel.High,
    });

Console.WriteLine(completion.Content[0].Text);
```

Und über `Microsoft.Extensions.AI` (ein separates Paket, `Microsoft.Extensions.AI.OpenAI`) ist die Brücke genauso unspektakulär, was genau der Punkt ist, wenn man bereits auf `IChatClient` standardisiert ist, wie in [meinem Microsoft.Extensions.AI-Beitrag](/blog/66-microsoft-extensions-ai-ichatclient) beschrieben:

```csharp
using OpenAI.Chat;
using Microsoft.Extensions.AI;

IChatClient client = new ChatClient("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"))
    .AsIChatClient();

var response = await client.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.");

Console.WriteLine(response);
```

`OpenAIClientExtensions.AsIChatClient(this ChatClient)` hat ebenfalls kein `[Experimental]`-Attribut. Das ist die Form, zu der man greift, solange Astra nur Fragen beantwortet, ohne irgendeine Tool aufzurufen.

Eine Packaging-Falle, die man kennen sollte, bevor man beide hinzufügt: `Microsoft.Extensions.AI.OpenAI` 10.9.0 deklariert eine Abhängigkeit von `OpenAI >= 2.12.0 && < 2.13.0`. `dotnet add package OpenAI` allein löst auf 2.13.0 auf, einen Patch außerhalb dieses Bereichs — fügt man beide Pakete auf die naive Art hinzu, bekommt man eine `NU1608`-Warnung über eine Version außerhalb der Abhängigkeitsbeschränkung. Es restored und baut trotzdem, aber es lohnt sich, die `OpenAI`-Version explizit zu pinnen, wenn man ein saubereres Restore-Log will.

Dieser Vorbehalt zum fehlenden Tool Calling ist kein kleiner. OpenAIs eigene Release Notes zu Astra sagen es unverblümt: Tool Calling erfordert die Responses API, und wer bereits Tools über Chat Completions gegen ein anderes Modell aufruft, findet einen eigenen Migrationsleitfaden für den Wechsel zu Responses. Speziell für Astra leben Function Calling, Web Search, File Search, Code Interpreter, Computer Use und MCP alle auf dem Client, der weiterhin hinter `OPENAI001` gesperrt ist — der stabile Client beantwortet Fragen, der experimentelle ist der Ort, an dem das agentische Verhalten tatsächlich lebt.

### Der experimentelle Weg: Responses API

`OpenAI.Responses.ResponsesClient`, die gesamte Klasse, ist mit `[Experimental("OPENAI001")]` markiert. Das ist keine vereinzelte Warnung auf einer Methode; man versuche, sie zu instanziieren, und der Compiler stoppt einen eiskalt, bis man die Diagnose unterdrückt:

```csharp
#pragma warning disable OPENAI001
using OpenAI.Responses;

ResponsesClient client = new(Environment.GetEnvironmentVariable("OPENAI_API_KEY"));

ResponseResult result = await client.CreateResponseAsync(
    "gpt-6-astra",
    "Refactor the DbContext lifetime across every endpoint in this project.",
    previousResponseId: null);

Console.WriteLine(result.GetOutputText());
```

Für alles über die bequeme Drei-String-Überladung hinaus (Tools, Reasoning-Optionen, Structured Output) baut man ein `CreateResponseOptions` (nicht `ResponseCreationOptions`, was ich aus der Prosa der Doku selbst vor der Überprüfung geraten hätte):

```csharp
ResponseResult result = await client.CreateResponseAsync(new CreateResponseOptions
{
    Model = "gpt-6-astra",
    InputItems = { ResponseItem.CreateUserMessageItem("Refactor the DbContext lifetime across every endpoint in this project.") },
    ReasoningOptions = new ResponseReasoningOptions
    {
        ReasoningEffortLevel = ResponseReasoningEffortLevel.High,
    },
});
```

Dasselbe Paket `Microsoft.Extensions.AI.OpenAI` liefert auch `AsIChatClient(this ResponsesClient, string)` — und auch dieses ist konsistent `[Experimental("OPENAI001")]`.

## Die Lücke: benannte Reasoning-Stufen enden bei `High`

Das ist der Teil, den man kennen sollte, bevor man darum herum plant. GPT-6 Astras dokumentierte `reasoning.effort`-Werte sind `low`, `medium`, `high`, `xhigh`, `max` — und, das sei gesondert erwähnt, Astra akzeptiert explizit *kein* `none`. Das ist angesichts dessen, was als Nächstes kommt, eine kleine Ironie: Beide Convenience-Enums des .NET-SDK (`ChatReasoningEffortLevel` für Chat Completions, `ResponseReasoningEffortLevel` für Responses) legen in 2.13.0 jeweils genau fünf statische Member offen: `None`, `Minimal`, `Low`, `Medium`, `High`. Der eine benannte Wert, zu dem man aus Gewohnheit am schnellsten greifen würde, ist genau der Wert, den dieses Modell ablehnen wird.

Weder `xhigh` noch `max` existieren als benanntes Member auf einem der beiden Typen — aber das heißt nicht, dass das .NET-SDK sie nicht senden kann, nur dass es ihnen noch keinen Namen gegeben hat. Beide Typen sind erweiterbare String-Wrapper statt echter C#-Enums, jeweils mit einem öffentlichen `string`-Konstruktor, und ich habe direkten Beweis dafür gefunden, dass der Wrapper genau dafür gedacht ist: `Microsoft.Extensions.AI`s eigene OpenAI-Integration macht das bereits intern. `Microsoft.Extensions.AI.Abstractions` 10.9.0 definiert `ReasoningEffort` als `None`, `Low`, `Medium`, `High`, `ExtraHigh` auf `ChatOptions.Reasoning`, und das Mapping innerhalb von `Microsoft.Extensions.AI.OpenAI` 10.9.0 sendet `ExtraHigh` als `new ChatReasoningEffortLevel("xhigh")` — ich habe bestätigt, dass der wörtliche UTF-16-String `"xhigh"` tatsächlich in der echten, in meinem begleitenden Repo gepinnten 10.9.0-DLL eingebettet ist, nicht nur in einem neueren Beispiel auf GitHubs `main`-Branch. Also funktioniert das auf der `IChatClient`-Ebene, ohne den rohen String selbst schreiben zu müssen:

```csharp
IChatClient client = new ChatClient("gpt-6-astra", Environment.GetEnvironmentVariable("OPENAI_API_KEY"))
    .AsIChatClient();

var response = await client.GetResponseAsync(
    "Refactor the DbContext lifetime across every endpoint in this project.",
    new ChatOptions { Reasoning = new ReasoningOptions { Effort = ReasoningEffort.ExtraHigh } });
```

`ReasoningEffort` endet allerdings bei `ExtraHigh` — für `max` gibt es auf Abstraktionsebene kein Äquivalent. Um diesen Wert zu erreichen, oder um `xhigh`/`max` direkt gegen die rohen SDK-Typen zu verwenden, muss man wieder selbst den String konstruieren:

```csharp
ReasoningEffortLevel = new ChatReasoningEffortLevel("max"),
```

Was ich nicht gemacht habe: das gegen einen echten, produktiven GPT-6-Astra-Endpoint abzuschießen, um zu bestätigen, dass die API `max` mit einem 200 statt einem Validierungsfehler zurückakzeptiert. Zu bestätigen, dass das SDK bereit ist, einen beliebigen String zu *senden*, und zu bestätigen, dass Astra bereit ist, ihn zu *akzeptieren*, sind zwei verschiedene Aussagen, und nur die erste ist hier überprüft. Wer das testet, bevor ich nachfasse — ich würde es wirklich gerne wissen.

## Was noch offen ist

Alles oben (die Spezifikationen des Modells, die Preiskarte, die Klassennamen, das `[Experimental]`-Attribut, der in der ausgelieferten `Microsoft.Extensions.AI.OpenAI`-DLL eingebettete `"xhigh"`-String) ist gegen die Live-Doku und die tatsächliche kompilierte Oberfläche des SDK geprüft, nicht gegen den Ankündigungsbeitrag oder den Blog-Schnipsel von jemand anderem. Was noch nicht geprüft ist: ob die API von GPT-6 Astra `max` tatsächlich mit einem 200 zurückakzeptiert, und eine echte Aufgabe, durchgeführt mit `high` gegen `xhigh` über den experimentellen Responses-Client, um zu sehen, ob der zusätzliche Aufwand die doppelten Token-Kosten bei einer echten .NET-Arbeitslast rechtfertigt — derselbe Nachtrag, den ich vom Fable-5-Beitrag noch schulde. Dieser Vergleich kommt als Nächstes, sobald GPT-6 Astra den phasenweisen Rollout verlässt und ohne Daybreak-Einladung erreichbar ist.
