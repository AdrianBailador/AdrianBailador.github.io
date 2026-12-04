---
title: "Das ist neu in C# 14: Mehr Power, weniger Code"
summary: "Das .NET-Ökosystem entwickelt sich stetig weiter, und mit der Veröffentlichung von C# 14 zusammen mit .NET 10 steht Entwicklern nun ein neues Set an Funktionen zur Verfügung, das die Sprache noch ausdrucksstärker, prägnanter und leistungsfähiger macht. In diesem Beitrag gehe ich die wichtigsten Verbesserungen dieser neuen Version durch, mit klaren und praxisnahen Beispielen."
date: "2025-04-25"
tags: [".NET", "C#"]
---

![CSharp 14](CSharp14.png)

---

## 1. Extension Members: mehr als Erweiterungsmethoden

C# 14 hebt Erweiterungsmethoden auf die nächste Stufe. Du kannst jetzt Properties, Indexer und mehr innerhalb von `extension`-Blöcken definieren, was dir mehr Möglichkeiten gibt, bestehende Typen zu erweitern:

```csharp
public static class EnumerableExtensions
{
    extension<T>(IEnumerable<T> source)
    {
        public bool IsEmpty => !source.Any();
        public T this[int index] => source.Skip(index).First();
    }
}
```

Das ist hervorragend geeignet, um wiederverwendbare Logik zu kapseln, ohne den ursprünglichen Typ anzufassen.

---

## 2. Verbesserte Null-konditionale Zuweisung

Der Operator `??=` erhält ein Upgrade – er funktioniert nun auch mit komplexeren null-konditionalen Ausdrücken:

```csharp
myObject?.Property ??= defaultValue;
```

Eine saubere und elegante Möglichkeit, Werte nur dann zuzuweisen, wenn etwas null ist, ohne if-Anweisungen zu benötigen.

---

## 3. `nameof` unterstützt offene generische Typen

Du kannst jetzt mit `nameof` den Namen eines offenen generischen Typs abrufen:

```csharp
nameof(List<>); // Gibt "List" zurück
```

Sehr praktisch für Logging, Codegenerierung oder Validierungsszenarien.

---

## 4. Bessere Unterstützung für `Span<T>` und `ReadOnlySpan<T>`

C# 14 erweitert die impliziten Konvertierungen zwischen `Span<T>`, `ReadOnlySpan<T>` und Arrays (`T[]`), was performancekritische Speicheroperationen sicherer und einfacher in der Handhabung macht.

---

## 5. Lambdas mit Modifikatoren

Lambdas können jetzt Modifikatoren wie `ref`, `out`, `in` oder `scoped` verwenden, ohne dass explizite Parametertypen notwendig sind:

```csharp
TryParse<int> parse = (text, out result) => int.TryParse(text, out result);
```

Das ist besonders nützlich bei APIs, die mit Referenzen oder Ausgabeparametern arbeiten.

---

## 6. Zugriff auf das Backing-Field von Auto-Properties mit `field`

Eine unauffällige, aber nützliche Funktion: Du kannst jetzt direkt auf das Backing-Field einer automatisch implementierten Property zugreifen:

```csharp
public string Message
{
    get;
    set => field = value ?? throw new ArgumentNullException(nameof(value));
}
```

So kannst du Validierung hinzufügen, ohne manuell ein privates Feld deklarieren zu müssen.

---

## 7. Partielle Konstruktoren und Events

Das Konzept der partiellen Member wird erweitert – du kannst jetzt **partielle Konstruktoren** und **partielle Events** deklarieren. Das ist besonders nützlich bei Codegenerierungsszenarien oder bei der Arbeit mit teilweise generierten Klassen.

---
