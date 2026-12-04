---
title: "Die Kosten von Abstraktionen in .NET verstehen"
summary: "Abstraktionen machen unseren Code elegant und modular – aber sie sind nicht umsonst. In diesem Artikel untersuchen wir, wie einige gängige Abstraktionen in .NET die Performance beeinträchtigen können, wenn sie unbedacht eingesetzt werden, und wie sich diese versteckten Kosten vermeiden lassen."
date: "2025-05-22"
tags: [".NET", "performance", "Abstractions", "Optimisation"]
---

![Abstraktionen](Abstraction.png)

---

Sauberer Code ist nicht immer schneller Code. Abstraktionen wie **LINQ**, **Interfaces** oder **Dependency Injection** machen unseren Code zwar sauberer und wartbarer, können aber Laufzeit-Overhead verursachen. Und auf performancekritischen Pfaden summieren sich diese Kosten schnell.

In diesem Artikel gehen wir durch, **wie gängige .NET-Abstraktionen die Performance verschlechtern können**, zeigen, wann man sie mit Vorsicht einsetzen sollte, und teilen Techniken, um unnötigen Overhead zu vermeiden.

---

## 🧱 1. LINQ und verzögerte Ausführung (Deferred Execution)

LINQ ist unglaublich ausdrucksstark, aber nicht immer am effizientesten – besonders in engen Schleifen oder „Hot Paths“.

#### ❌ Häufiges Problem: unnötige Materialisierung und Allokationen

```csharp
var filtered = data.Where(x => x.IsActive).ToList();
````

Trotz seiner Flexibilität kann das Modell der verzögerten Ausführung von LINQ versteckte Kosten verursachen. Der Aufruf von `.ToList()` erzwingt hier eine **sofortige Materialisierung** und führt zu neuen Allokationen für die Liste sowie möglicherweise temporären Iteratoren. Wird diese Operation häufig auf großen Datenmengen wiederholt, kann der Overhead erheblich sein.

#### ✅ Besser: explizite Schleifen für performancekritischen Code

```csharp
var filtered = new List<MyItem>();
foreach (var item in data)
{
    if (item.IsActive)
        filtered.Add(item);
}
```

Bei großen Datenmengen oder performancekritischem Code kann der Verzicht auf LINQ **Allokationen** und **CPU-Auslastung** direkt reduzieren. LINQ ist fantastisch für Lesbarkeit und Komponierbarkeit, aber behalte seinen Overhead im Blick, wenn jede Millisekunde zählt.


---

## 👻 2. Interfaces und virtueller Dispatch

Interfaces sind ein zentraler Bestandteil guter Architektur, da sie losen Kopplung und Testbarkeit fördern. Sie führen jedoch **virtuellen Dispatch** ein, der die Performance subtil beeinträchtigen kann:

* Es kann das **Inlining** durch den JIT-Compiler **erschweren**.
* Es kann **CPU-Branch-Fehlvorhersagen erhöhen**.
* Es kann **Profiling und Debugging erschweren**.

#### ❌ Abstraktion im Hot Path:

```csharp
public interface IProcessor { void Process(); }

public class MyProcessor : IProcessor { /* ... */ }

IProcessor processor = new MyProcessor();
processor.Process(); // Virtueller Aufruf
```

#### ✅ Alternative: konkrete Typen oder `readonly struct` verwenden

```csharp
public readonly struct FastProcessor
{
    public void Process() { /* schnelle Logik */ }
}

var processor = new FastProcessor(); // Werttyp, kein virtueller Dispatch
processor.Process();
```

Die Verwendung eines `readonly struct` für kleine, häufig genutzte Typen ermöglicht dem JIT aggressivere Optimierungen.


---

## ⏳ 3. Async/Await-Overhead

`async`/`await` vereinfacht die asynchrone Programmierung, führt jedoch **Zustandsautomaten (State Machines)**, **Heap-Allokationen** und das **Erfassen des Synchronisationskontexts** ein.

#### ❌ Overhead in häufig aufgerufenem Code:

```csharp
public async Task<int> GetDataAsync()
{
    await Task.Delay(100);
    return 42;
}
```

#### ✅ `ValueTask<T>` für Sync-over-Async verwenden:

```csharp
public ValueTask<int> GetDataAsync()
{
    return new ValueTask<int>(42);
}
```


---

## 💉 4. Übermäßige Nutzung von Dependency Injection

DI ist leistungsstark, kann aber **Resolution-Overhead**, **langsamen Start** und **unnötige Service-Instanziierung** verursachen.

#### ❌ Teure Service-Registrierung:

```csharp
services.AddScoped<IMyService, HeavyService>();
```

#### ✅ Optimierung mit `Lazy<T>` oder Factory-Injection:

```csharp
services.AddSingleton<Lazy<IHeavyService>>(provider =>
{
    return new Lazy<IHeavyService>(() =>
        new HeavyService(provider.GetRequiredService<ILogger>()));
});
```


---

## 🔍 5. Benchmarken und Profilen — nicht raten

Die wichtigste Regel bei der Performance-Optimierung: **erst messen, dann optimieren**.

#### 🛠️ Empfohlene Tools

* [BenchmarkDotNet](https://github.com/dotnet/BenchmarkDotNet)
* [dotnet-trace](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace)
* [PerfView](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/administration/monitor-use-perfview-collect-event-trace-data)
* [Visual Studio Profiler](https://learn.microsoft.com/en-us/visualstudio/profiling/?view=vs-2022)

#### 📊 Beispiel-Benchmark:

```csharp
[MemoryDiagnoser]
public class LinqVsLoopBenchmarks
{
    private List<MyItem> _data;

    [GlobalSetup]
    public void Setup()
    {
        _data = Enumerable.Range(0, 1000)
                          .Select(i => new MyItem { Id = i, Flag = i % 2 == 0 })
                          .ToList();
    }

    [Benchmark]
    public List<MyItem> WithLINQ() =>
        _data.Where(x => x.Flag).ToList();

    [Benchmark]
    public List<MyItem> WithLoop()
    {
        var result = new List<MyItem>();
        foreach (var item in _data)
        {
            if (item.Flag)
                result.Add(item);
        }
        return result;
    }
}

public class MyItem { public int Id { get; set; } public bool Flag { get; set; } }
```

---

## 📋 Zusammenfassende Tabelle

| Abstraktion                 | Häufiges Risiko                                   | Empfohlene Optimierung                                                              |
| ------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| **LINQ**                      | Allokationen, verzögerte Ausführung                    | Verwende explizite Schleifen in Hot Paths.                                              |
| **Interfaces**                 | Overhead durch virtuellen Dispatch                     | Bevorzuge konkrete Typen oder `readonly struct`, wo möglich.                            |
| **Async/Await**                | GC-Druck, Allokation von Zustandsautomaten             | Verwende `ValueTask<T>`, wenn Ergebnisse oft synchron verfügbar sind.                    |
| **Dependency Injection**       | Resolution-Overhead                                    | Verwende `Lazy<T>`, Factory-Methoden und die richtigen Lifetimes (Scoped/Singleton).     |

---

## ✅ Performance-Checkliste

* Verwendest du **LINQ in Hot Paths**, in denen Performance kritisch ist?
* Beeinflussen **virtuelle/Interface-Aufrufe** das Inlining in engen Schleifen?
* Könntest du **`ValueTask<T>`** verwenden, um den `async`-Overhead zu reduzieren?
* Haben deine **DI-Services den richtigen Lifetime** und werden nicht übermäßig genutzt?
* Hast du mit echten Workloads **Benchmarks und Profiling durchgeführt**?

---

## 🔚 Fazit

Abstraktionen machen Code handhabbar – aber sie sind nicht kostenlos. In performancesensiblen Szenarien können die versteckten Kosten eines eleganten Designs erheblich sein.

Bei der Optimierung geht es nicht darum, Abstraktionen zu vermeiden – sondern darum, ihre **Trade-offs zu verstehen** und sie **bewusst** einzusetzen. Schreibe sauberen Code, miss seine Auswirkung und optimiere nur das, was wirklich zählt.



---


