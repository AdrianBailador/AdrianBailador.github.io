---
title: "Semantische Suche mit .NET Core und KI: Bauen Sie Ihre Smarte API von Grund auf"
summary: "Lernen Sie, wie Sie mit .NET Core, SQLite und OpenAI eine smarte API bauen, die semantische Suche über Embeddings ermöglicht. Eine praxisnahe Anleitung für alle, die KI erstmals in reale Anwendungen integrieren wollen."
date: "2025-08-04"
tags: [".NET", ".NET Core", "Semantic Search", "ai", "openai", "Embeddings", "SQLite", "C#", "Beginner"]
---

![Semantische Suche in .NET Core mit Embeddings und KI umsetzen – von Adrián Bailador Panero](Embedding.png)

In diesem Tutorial lernen Sie, wie Sie mit **.NET Core** eine API erstellen, die die Bedeutung von Text versteht — nicht nur einzelne Schlüsselwörter — dank der Leistungsfähigkeit von **OpenAI-Embeddings**. Sie integrieren **semantische Suche**, **SQLite**, **Dapper** und **.NET** in einem übersichtlichen, leicht verständlichen Projekt.

> 💡 Soll Ihre Suchmaschine *relevante* Ergebnisse liefern, auch wenn diese nicht exakt dieselben Wörter enthalten? Dann sind Sie hier genau richtig.

---

## Was ist Semantische Suche?

Die klassische Suche sucht nach wörtlichen Übereinstimmungen von Schlüsselwörtern. **Semantische Suche** hingegen versteht die Absicht hinter der Anfrage.

Erreicht wird das mit **Embeddings** — numerischen Vektordarstellungen von Text, die dessen Bedeutung erfassen. Sobald Texte in Vektoren umgewandelt sind, lassen sie sich anhand ihrer Ähnlichkeit (nicht anhand von Schlüsselwörtern) vergleichen, um die beste Übereinstimmung zu finden.

---

## Was Bauen Wir?

Eine minimale REST-API mit zwei Endpunkten:

| Methode | Route         | Zweck                                                              |
|---------|---------------|----------------------------------------------------------------------|
| POST    | `/documents`  | Speichert ein Dokument und erzeugt automatisch dessen Embedding      |
| GET     | `/search?q=`  | Sucht per KI nach Dokumenten, die der Eingabe ähnlich sind           |

Verwendete Technologien:
- ✅ .NET Core Minimal APIs
- ✅ SQLite (mit Dapper)
- ✅ OpenAI-Embeddings (über HTTP)
- ✅ Kein Frontend — reine Backend-Logik


---

## Verwaltung des API-Keys

Schreiben Sie Ihren OpenAI-Key niemals fest in den Code. Setzen Sie ihn sicher als Umgebungsvariable:

```bash
export OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
````

Zugriff darauf im Code:

```csharp
var apiKey = Environment.GetEnvironmentVariable("OPENAI_API_KEY");
```

---

## ▶️ Die API Ausführen

Starten Sie Ihre API mit:

```bash
dotnet run
```

---

## 🧪 Die API Testen

### 1. Dokumente Hinzufügen (`POST /documents`)

Mit `curl`:

```bash
curl -X POST http://localhost:5000/documents \
  -H "Content-Type: application/json" \
  -d '{"title": .NET Guide", "content": ".NET Core is a powerful web framework..."}'
```

Oder mit **Postman**:

* Methode: `POST`
* URL: `http://localhost:5000/documents`
* Body → Raw → JSON:

```json
{
  "title": ".NET Guide",
  "content": ".NET Core is a powerful web framework..."
}
```

### 2. Suche (`GET /search?q=`)

```bash
curl "http://localhost:5000/search?q=microsoft web framework"
```

Beispielantwort:

```json
[
  {
    "title": ".NET Guide",
    "content": ".NET Core is a powerful web framework...",
    "score": 0.91
  }
]
```

---

## 🧠 So Funktioniert Es

### Schritt 1: Text in ein Embedding Umwandeln

Der `EmbeddingService` sendet Ihren Inhalt an die API von OpenAI:

```json
POST https://api.openai.com/v1/embeddings
{
  "model": "text-embedding-ada-002",
  "input": ".NET Core is a powerful framework..."
}
```

Die API liefert einen 1536-dimensionalen Vektor zurück, der die **Bedeutung** des eingegebenen Textes repräsentiert.

---

### Schritt 2: Speichern in SQLite

Das Embedding wird als JSON serialisiert und mit **Dapper** in SQLite gespeichert. Jedes Dokument besitzt:

* ID
* Titel
* Inhalt
* Embedding-Vektor

---

### Schritt 3: Semantische Suche

Sucht ein Nutzer, wird die Eingabe auf dieselbe Weise in ein Embedding umgewandelt und anschließend mit allen gespeicherten Embeddings über die **Kosinus-Ähnlichkeit** verglichen — ein mathematisches Maß dafür, wie ähnlich sich zwei Vektoren sind.

> 🎯 Die Kosinus-Ähnlichkeit misst, wie "nah" zwei Vektoren in dieselbe Richtung zeigen, unabhängig von ihrer Länge.

---

## Fehlerbehandlung

Eine robuste Fehlerbehandlung deckt folgende Fälle ab:

* Ungültiger oder fehlender API-Key → Liefert 401 mit der Fehlermeldung von OpenAI
* Fehler der OpenAI-API → Werden protokolliert und als 500-Fehler zurückgegeben
* Fehlgeschlagene JSON-Deserialisierung → Wird saubergeregelt mit passenden Antworten behandelt

Sie können dies erweitern um:

* Logging (z. B. in eine Datei oder Application Insights)
* Retry-Policies (z. B. mit Polly)
* Eingabevalidierung

---

## ⚙️ Überlegungen zur Performance

| Aspekt                 | Empfehlung                                                                                                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Embedding-Größe          | `text-embedding-ada-002` erzeugt 1536 Floats. Halten Sie den Speicherbedarf optimiert.                                                                                        |
| Batch-Inserts            | Embedden und fügen Sie mehrere Dokumente in Batches ein, um die Performance zu verbessern.                                                                                     |
| Such-Skalierung          | Der aktuelle In-Memory-Vergleich funktioniert gut für kleine Datenmengen. Für große Datensätze nutzen Sie [FAISS](https://github.com/facebookresearch/faiss) oder [pgvector](https://github.com/pgvector/pgvector). |
| Vektor-Datenbank         | Ziehen Sie **PostgreSQL + pgvector** für skalierbare Suche in Produktion in Betracht.                                                                                          |

---

## Quellcode

Den vollständigen Code finden Sie hier:

👉 [https://github.com/AdrianBailador/SemanticSearchApp](https://github.com/AdrianBailador/SemanticSearchApp)

```bash
git clone https://github.com/AdrianBailador/SemanticSearchApp.git
cd SemanticSearchApp
dotnet run
```

---

## Weiterführende Links

* [OpenAI Embeddings Guide](https://platform.openai.com/docs/guides/embeddings)
* [Minimal APIs in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis)
* [Dapper GitHub Repository](https://github.com/DapperLib/Dapper)

---

## Fazit

Mit nur wenigen Komponenten und unter 200 Zeilen Code haben Sie eine intelligente API gebaut, die **Sprache versteht**. Das ist ein starker Ausgangspunkt für intelligentere Anwendungen — von Suchmaschinen bis hin zu Empfehlungssystemen.

✨ Wollen Sie weitergehen? Fügen Sie Kategorien, Gewichtungen oder Filterung hinzu, oder wechseln Sie zu einem produktionsreifen Vector Store wie **pgvector** oder **Pinecone**.

> Fangen Sie einfach an. Skalieren Sie intelligent. Denken Sie semantisch.

---
