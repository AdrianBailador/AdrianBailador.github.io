---
title: "GC-Druck in .NET reduzieren: praktische Patterns und Tools"
summary: "Lerne, wie du den Druck auf den Garbage Collector (GC) in deinen .NET-Anwendungen mit Structs, ArrayPool<T> und cleveren Speicher-Patterns reduzierst."
date: "2025-05-14"
tags: [".NET", "performance", "GC", "Memory", "Arraypool"]

---

![GC](GC-presure.png)

---

In .NET-Anwendungen mit hohen Performance-Anforderungen ist Speicherallokation ein zweischneidiges Schwert. Der Garbage Collector (GC) erleichtert zwar die Speicherverwaltung, aber nachlässige oder übermäßige Allokationen können zu schwerwiegenden Performance-Problemen führen.

Dieser Leitfaden zeigt, wie du den GC-Druck durch effiziente Speicher-Patterns reduzierst — darunter der Einsatz von `ArrayPool<T>`, `structs` und bewährte Design-Praktiken. Du lernst außerdem, wie man die Auswirkungen des GC misst und häufige Fehler vermeidet.

---

## 🔍 Was ist GC-Druck?

GC-Druck bezeichnet die Last, die durch Speicherallokationen auf den .NET Garbage Collector wirkt — insbesondere durch kurzlebige oder große Objekte. Werden zu viele Objekte schnell erstellt und wieder verworfen, oder treten häufig große Allokationen auf, muss der GC öfter und länger laufen.

Das kann zu Folgendem führen:

- Hoher CPU-Auslastung.
- Anwendungspausen ("Stop-the-World"-Ereignisse).
- Latenzspitzen in APIs und Services.
- Erhöhtem Speicherverbrauch durch Heap-Fragmentierung.

---

## 🧪 Praxisbeispiel (fiktiv)

Ein Fintech-Unternehmen baute eine durchsatzstarke .NET-8-API, die tausende Echtzeit-Marktdatenereignisse pro Sekunde verarbeitete. Trotz schneller Endpunkte traten unter Last Latenzspitzen auf.

Die Untersuchung zeigte einen übermäßigen Einsatz von `new byte[1024]`-Buffern bei jedem Request. Diese temporären Allokationen wurden schnell wieder verworfen, füllten aber den Gen-0-Heap rasant und lösten so häufige GC-Zyklen aus.

Durch den Wechsel zu `ArrayPool<byte>.Shared` reduzierte das Team die GC-Collections um über 60 %, glättete die Latenz und senkte die CPU-Auslastung um fast 20 %.

---

## 📊 GC-freundlicher Code: vorher vs. nachher

| ❌ Ineffizientes Pattern                  | ✅ Verbesserte Alternative                          |
|----------------------------------------|--------------------------------------------------|
| `new byte[1024]` bei jedem Request      | `ArrayPool<byte>.Shared.Rent(1024)`              |
| Häufige kurzlebige Objekte           | Object Pooling oder Wiederverwendung                          |
| Klassen für kleine, unveränderliche Daten      | `readonly struct` verwenden                            |
| LINQ-intensive Verarbeitung mit `ToList()`  | `foreach` mit Lazy-Enumeration verwenden                |
| Variablen in Lambdas erfassen         | Closures in performancekritischen Pfaden vermeiden     |

---

## 🧠 GC-Druck und Speicherverwaltung

Visualisierung des Unterschieds zwischen direkten Allokationen und gepooltem Speicher:

![GC Pressure Diagram](GC.png)

---

## 🧱 Structs (Werttypen) verwenden, wenn angemessen

Werttypen in C# (`structs`) werden auf dem Stack gespeichert oder in andere Objekte inline eingebettet, wodurch Heap-Allokation und GC-Tracking entfallen — **solange sie klein und unveränderlich sind**.

### ✅ Wann Structs verwenden

- Du brauchst kleine, häufig genutzte Objekte.
- Du willst Boxing/Unboxing vermeiden.
- Dir liegt die CPU-Cache-Performance am Herzen.

### ⚠️ Wann nicht

- Der Struct ist groß (z. B. >16 Bytes).
- Er wird häufig mutiert (Unveränderlichkeit ist sicherer).
- Er wird polymorph verwendet (Structs können nicht erben).

```csharp
public readonly struct Coordinates
{
    public int X { get; }
    public int Y { get; }

    public Coordinates(int x, int y) => (X, Y) = (x, y);
}
```

---

## ♻️ `ArrayPool<T>` für die Wiederverwendung von Buffern nutzen

Vermeide es, jedes Mal ein neues Array zu allozieren. Stattdessen:

```csharp
var pool = ArrayPool<byte>.Shared;
var buffer = pool.Rent(1024);

try
{
    // Buffer verwenden
}
finally
{
    pool.Return(buffer);
}
```

Das reduziert den GC-Druck bei bufferintensiven Operationen (Web-APIs, Serialisierung usw.) drastisch.

---

## 🔥 Allokationen in Hot Paths vermeiden

Speicherallokationen in engen Schleifen oder kritischen Codepfaden schaden der Performance.

**Vermeiden**:

* LINQ + `ToList()` in Echtzeitcode
* `string.Concat` in Schleifen
* Closures/Lambdas, die lokale Variablen erfassen

**Bevorzugen**:

* `foreach`
* `Span<T>`, wo möglich
* Explizites Pooling

```csharp
foreach (var item in collection)
{
    Process(item);
}
```

---

## 🧩 Design-Patterns, die Allokationen reduzieren

* **Object Pooling**: für teure Objekte (Parser, Buffer).
* **Flyweight**: unveränderliche Objekte teilen, statt sie zu duplizieren.
* **Factories**: zentralisierte Erstellung ermöglicht Wiederverwendung oder Pooling.

```csharp
ObjectPool<MyParser> pool = new DefaultObjectPool<MyParser>(new MyParserPolicy());

var parser = pool.Get();
try
{
    parser.Parse(data);
}
finally
{
    pool.Return(parser);
}
```

---

## 📏 GC-Druck messen

Verwende [BenchmarkDotNet](https://benchmarkdotnet.org/) oder `dotnet-counters`, um Speicherverbrauch und GC-Statistiken zu messen:

```csharp
[MemoryDiagnoser]
public class GCPressureTests
{
    [Benchmark]
    public void WithArrayAllocation()
    {
        var buffer = new byte[1024];
    }

    [Benchmark]
    public void WithArrayPool()
    {
        var pool = ArrayPool<byte>.Shared;
        var buffer = pool.Rent(1024);
        pool.Return(buffer);
    }
}
```

Weitere Tools:

* `dotnet-counters monitor -p <PID>`
* `dotnet-trace`
* `PerfView`

---

## ✅ Fazit

Die Reduzierung des GC-Drucks ist nicht nur Mikro-Optimierung — es geht darum, **effiziente, stabile Software zu schreiben**. Mit kleinen, gezielten Änderungen (Structs, Pooling, musterbasierte Wiederverwendung) lassen sich viele verdeckte Performance-Probleme verhindern.

Wer das Speicherverhalten in .NET versteht, baut Systeme, die besser skalieren, schneller reagieren und im Betrieb weniger kosten.

---

## 🔗 Ressourcen

* [ArrayPool<T> Documentation](https://learn.microsoft.com/en-us/dotnet/api/system.buffers.arraypool-1)
* [BenchmarkDotNet](https://benchmarkdotnet.org/)
* [Understanding .NET GC](https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/)
* [Performance Best Practices in .NET](https://learn.microsoft.com/en-us/dotnet/core/performance/)
* [GitHub Code Examples](https://github.com/AdrianBailador/GCPressureDemo/tree/main)

---
