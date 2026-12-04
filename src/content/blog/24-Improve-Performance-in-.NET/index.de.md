---
title: "Performance in .NET messen und verbessern"
summary: "Ein praktischer Leitfaden zur Diagnose und Optimierung von .NET-Anwendungen in realen Umgebungen. Erfahre, was du messen solltest, welche Tools sich eignen, und welche Best Practices .NET-Anwendungen schneller, vorhersagbarer und widerstandsfähiger machen."
date: "2025-06-21"
tags: [".NET", "performance", "optimization", "Diagnostics", "C#"]
---



![How to Measure and Improve Performance in .NET – by Adrián Bailador Panero](Improve.png)


---

# Performance in .NET messen und verbessern

Ein praktischer Leitfaden zur Diagnose und Optimierung von .NET-Anwendungen in realen Umgebungen.

---

## Einleitung

Performance ist kein nachträglicher Gedanke – sie ist eine Notwendigkeit. Mit zunehmender Weiterentwicklung und wachsendem Funktionsumfang von .NET-Anwendungen sinkt die Effizienz häufig, was sich auf die User Experience und die Betriebskosten auswirkt.

Dieser Artikel behandelt:

* Was man in .NET messen sollte und warum
* Werkzeuge zur Diagnose von Engpässen
* Patterns und Best Practices zur Leistungssteigerung
* Häufige Anti-Patterns, die man vermeiden sollte

---

## Der Diagnose-Workflow

Bevor du Änderungen vornimmst, folge einem strukturierten Vorgehen:

![The Diagnosis Workflow](Diagnosis.png)


---

## Was man in .NET messen sollte

Konzentriere dich auf die Metriken, die wirklich zählen:

1. **Antwortzeit** zentraler Operationen (API-Endpunkte, kritische Commands)
2. **Speicherverbrauch und GC** (insbesondere bei langlaufenden Services)
3. **CPU-Auslastung** (ausgelastete Threads, übermäßige Parallelität)
4. **Latenz von Datenbanken und externen Services**
5. **Durchsatz** (Requests pro Sekunde)

---

## Werkzeuge zur Messung

* **dotnet-counters**:
  `dotnet-counters monitor -p <PID>`

* **dotnet-trace**:
  `dotnet-trace collect -p <PID> --providers Microsoft-DotNETCore-SampleProfiler`

* **BenchmarkDotNet** (zur Messung kritischer Methoden):

  ```csharp
  [MemoryDiagnoser]
  public class MyBenchmark
  {
      [Benchmark]
      public void DoWork() => /* logic */;
  }
  ```

* **Application Insights / OpenTelemetry**: liefert durchgängige Sichtbarkeit in Produktionsumgebungen.

* **PerfView**: fortgeschrittenes Tool zur Diagnose von CPU-Hotspots und GC-Druck.

---

## Was man in .NET verbessern kann

### 1. Unnötige Allokationen vermeiden

Ersetze `List<T>` durch `Span<T>` bei der Verarbeitung intensiver Sequenzen.
Verwende `StringBuilder` für Konkatenationen in kritischen Schleifen.

**Vorher:**

```csharp
string result = "";  
foreach (var item in items) result += item.ToString();
```

**Nachher:**

```csharp
var sb = new StringBuilder();
foreach (var item in items) sb.Append(item);
string result = sb.ToString();
```

---

### 2. Die richtigen Datenstrukturen wählen

Verwende `Dictionary` für häufige Lookups und `ArrayPool<T>` für temporäre Buffer.

---

### 3. Blockierende I/O-Operationen reduzieren

Ersetze blockierende Aufrufe durch asynchrone Varianten und cache häufig verwendete Daten, um externe Anfragen zu reduzieren.

---

### 4. Hotspots durch Profiling aufdecken

Nutze Profiling-Tools, um Folgendes zu erkennen:

* Methoden mit langen Ausführungszeiten
* Nicht indizierte Datenbankabfragen
* Teure Serialisierung und Deserialisierung

---

### 5. Externe Abhängigkeiten bewerten

Überprüfe REST-Aufrufe und externe Anfragen. Lässt sich etwas durch Caching oder In-Memory-Speicherung ersetzen? Lässt sich die Häufigkeit reduzieren?

---

## Häufige Anti-Patterns

* Vorzeitige Optimierung – erst messen, dann optimieren.
* Übermäßiges Caching – kann Inkonsistenzen verursachen und Speicher verschwenden.
* Profiling in Produktionsumgebungen – kann die Performance beeinträchtigen, wenn es unvorsichtig durchgeführt wird.

---

## Fallstudie

Eine E-Commerce-Anwendung litt unter steigenden Antwortzeiten, als die Last von 100 auf 1.000 Requests pro Sekunde anstieg. Die Diagnose ergab:

* Teure JSON-Serialisierung
* Nicht indizierte Datenbankabfragen

Nach Anwendung von:

* Serialisierungsverbesserungen mit `System.Text.Json`
* Hinzufügen von Datenbankindizes

Ergebnisse:

* Die durchschnittliche Antwortzeit sank von 450 ms auf 130 ms (71 %)
* Geringerer GC-Druck

---

## Allgemeine Best Practices

* Immer zuerst messen – nicht raten.
* Jeweils nur eine Variable ändern, um ihre Auswirkung zu messen.
* Performance-Testabdeckung pflegen, um Regressionen zu erkennen.

---

## Weiterführende Referenzen

* [.NET Profiling Tools (Microsoft)](https://learn.microsoft.com/dotnet/core/diagnostics/)
* [BenchmarkDotNet Documentation](https://benchmarkdotnet.org/)
* [System.Text.Json Best Practices](https://learn.microsoft.com/dotnet/standard/serialization/system-text-json-overview)

---

## Fazit

Performance in .NET zu messen und zu verbessern bedeutet, eine Methode anzuwenden, die richtigen Werkzeuge zu nutzen und Best Practices zu befolgen. Wenn du dich auf konkrete Verbesserungen konzentrierst und deren Ergebnisse überprüfst, kannst du .NET-Anwendungen bauen, die schneller, vorhersagbarer und widerstandsfähiger sind.

---
