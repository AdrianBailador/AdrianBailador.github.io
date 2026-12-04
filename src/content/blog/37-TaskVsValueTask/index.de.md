---
title: "Task vs ValueTask in C#"
summary: "Eine klare und praxisnahe Anleitung zum Verständnis von Task im Vergleich zu ValueTask in .NET, mit Benchmarks, Beispielen, Faustregeln und Empfehlungen für den produktiven Einsatz."
date: "2025-11-15"
tags: ["dotnet", "csharp", "async", "performance", "valuetask"]
---

![Task vs ValueTask in C# – von Adrian Bailador Panero](TaskValueTask.png)

Asynchrone Programmierung ist ein zentraler Bestandteil moderner .NET-Anwendungen. Doch sobald es um performancekritischen Code geht, stehen Entwickler oft vor einer schwierigen Frage:

**Sollte ich `Task` oder `ValueTask` zurückgeben?**

Auf den ersten Blick wirkt der Unterschied trivial. In der Praxis kann die falsche Entscheidung zu unnötigen Allokationen, geringerem Durchsatz und subtilen Fehlern führen. Dieser Artikel liefert eine praxisnahe, realistische Erklärung mit klaren Regeln für den Einsatz in euren eigenen Anwendungen.

---

## 1. Welches Problem löst `ValueTask`?

Jedes Mal, wenn eine Methode einen `Task` zurückgibt, allokiert .NET ein Objekt auf dem Heap.
Für die meisten Anwendungen ist dieser Aufwand vernachlässigbar.

Aber in performancekritischen Szenarien – in denen dieselbe asynchrone Methode millionenfach aufgerufen werden kann – summieren sich diese Allokationen und werden teuer.

`ValueTask<T>` löst dieses Problem, indem es ein **Werttyp (`struct`)** ist, wodurch .NET die Allokation eines Heap-Objekts vermeiden kann, wenn das Ergebnis bereits synchron verfügbar ist.

---

## 2. Die wichtigsten Unterschiede zwischen Task und ValueTask

| Merkmal | Task | ValueTask |
|--------|------|-----------|
| Typ | Referenztyp | Werttyp |
| Heap-Allokation | Immer | Vermieden, wenn synchron abgeschlossen |
| Mehrfach awaitbar | Ja | Nein |
| Sicher zu speichern und wiederzuverwenden | Ja | Nein |
| Unterstützt Pooling | Ja | Nein (kann aber gepoolte Tasks umschließen) |
| Ideale Szenarien | Allgemeiner asynchroner Code, I/O-Operationen | Hot Paths, synchrone Fast-Paths |
| Komplexität | Niedrig | Höher |

---

## 3. Beispiel: Ein guter Anwendungsfall für `ValueTask`

Hier das klassische Beispiel einer Methode, die häufig synchron aus einem Cache zurückkehrt:

```csharp
public ValueTask<string> GetItemAsync(string key)
{
    if (_cache.TryGetValue(key, out var value))
    {
        return new ValueTask<string>(value); // Keine Allokation
    }

    return new ValueTask<string>(LoadFromDatabaseAsync(key));
}
```

Wenn `LoadFromDatabaseAsync` nur selten aufgerufen wird, reduziert `ValueTask` die Anzahl der Heap-Allokationen drastisch.

---

## 4. Ein schlechter Anwendungsfall für ValueTask

Setzt man `ValueTask` falsch ein, können subtile (und teure) Fehler entstehen:

```csharp
ValueTask<int> result = GetCachedValueAsync();

var a = await result;
var b = await result; // Nicht erlaubt — ein ValueTask darf nur einmal awaited werden
```

Mit `Task` ist das völlig unbedenklich.

---

## 5. Performance-Überlegungen

### Wann ValueTask Zeit spart

`ValueTask` zahlt sich aus, wenn:
- eure Methode mindestens 80–90 % der Zeit synchron zurückkehrt
- die Methode sehr häufig aufgerufen wird (mehrere hunderttausend Aufrufe oder mehr)
- ihr euch in einem Hot Path befindet, etwa Parsern, Protokoll-Decodern, Low-Level-Bibliotheken oder Hochdurchsatz-APIs

Das Entfernen von Millionen Allokationen pro Sekunde kann messbare Verbesserungen bringen.

### Wann ValueTask die Dinge verschlechtert

Ein falscher Einsatz von `ValueTask` kann Folgendes verursachen:
- zusätzliches Kopieren (da es sich um einen struct handelt)
- mehr IL-Instruktionen
- zusätzliche Komplexität für Konsumenten
- das Risiko von Double-Await-Bugs
- unnötiges Boxing in generischen Szenarien

Für die meisten Anwendungen überwiegen diese Kosten jeden Nutzen.

---

## 6. Praxisnahe Richtlinien

### Verwendet standardmäßig Task

Es ist einfacher, sicherer und für die überwiegende Mehrheit der .NET-Anwendungen völlig ausreichend.

### Verwendet ValueTask nur, wenn:
- ihr gemessen habt, dass die Task-Allokation ein Flaschenhals ist
- eure Methode häufig synchron abschließt
- euer Code Teil eines Hochleistungs-Subsystems ist

### Vermeidet ValueTask
- in öffentlichen APIs (außer ihr braucht es wirklich)
- wenn eure Methode selten synchron awaited wird
- wenn Konsumenten das Ergebnis speichern oder erneut awaiten
- wenn Einfachheit wichtiger ist als Mikro-Optimierung

---

## 7. Ein praktisches Beispiel mit beiden Ansätzen

### Mit Task (für die meisten Szenarien empfohlen)

```csharp
public Task<User> GetUserAsync(Guid id)
{
    return _database.LoadUserAsync(id);
}
```

Klar, sicher, konventionell.

### Mit ValueTask (wenn Daten häufig im Cache liegen)

```csharp
public ValueTask<User> GetUserAsync(Guid id)
{
    if (_cache.TryGetValue(id, out var user))
    {
        return new ValueTask<User>(user);
    }

    return new ValueTask<User>(_database.LoadUserAsync(id));
}
```

Vermeidet die Allokation im synchronen Pfad.

---

## 8. Die 90-%-Regel

Eine unter .NET-Performance-Ingenieuren verbreitete Regel:

**Verwendet ValueTask nur, wenn eure Methode mindestens 90 % der Zeit synchron zurückkehrt und Benchmarks belegen, dass die Allokation ein Flaschenhals ist.**

Allein diese Regel verhindert die meisten fehlerhaften Einsätze von `ValueTask`.

---

## 9. Fazit

`ValueTask` ist ein mächtiges Werkzeug für performancekritische .NET-Anwendungen, wird aber oft missverstanden und falsch eingesetzt. Für die meisten Entwickler und die meisten APIs bleibt `Task` die beste Wahl:
- einfacher
- sicherer
- leichter nachvollziehbar
- geeignet für fast jede Workload

Verwendet `ValueTask` nur, wenn Performance-Messungen es rechtfertigen und ihr seine Grenzen versteht.

Ihr habt jetzt einen klaren, verlässlichen Rahmen, um in euren eigenen Anwendungen zwischen `Task` und `ValueTask` zu entscheiden.

---
