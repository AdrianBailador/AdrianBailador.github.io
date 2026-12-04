---
title: "Multithreading in C#"
summary: "Multithreading in C# mag auf den ersten Blick einschüchternd wirken, aber sobald man den Dreh raus hat, wird es zu einer Superkraft für responsive, effiziente und moderne Anwendungen. Egal ob du eine UI baust, die niemals einfrieren darf, oder aufwendige Hintergrundarbeit in einem Backend-Dienst erledigst: Multithreading kann dir helfen."
date: "April 15 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
- Multithreading

---
![Multithreading in C#](multi.png)


Schauen wir uns an, was es ist, wie es funktioniert und wie du es einsetzen kannst, ohne dich im Fachjargon zu verlieren.

---

## Was ist Multitasking?

Stell dir Multitasking als die Art vor, wie dein Computer mehrere Dinge gleichzeitig erledigt: Musik abspielen, eine Datei herunterladen und dich gleichzeitig im Web surfen lassen. Heutzutage ziemlich normal, oder?

Im Hintergrund wechselt das Betriebssystem blitzschnell zwischen verschiedenen Aufgaben, mithilfe von Techniken wie **Time-Slicing** und **Context Switching**, sodass es sich anfühlt, als würde alles parallel laufen.

---

## Was sind Processes und Threads?

Bevor wir in den Code einsteigen, lohnt es sich zu verstehen, was dahinter wirklich passiert:

- Ein **process** ist im Grunde eine Instanz einer laufenden Anwendung. Er besitzt seinen eigenen Speicher und eigene Ressourcen.
- Ein **thread** ist eine kleinere Arbeitseinheit *innerhalb* eines process. Threads können Code unabhängig voneinander ausführen, teilen sich aber denselben Speicher.

Dieser gemeinsam genutzte Speicher zwischen Threads macht sie so mächtig, und genau das macht die Sache knifflig, wenn man nicht vorsichtig ist.


---

## Warum Multithreading?

Wenn deine Anwendung immer nur eine Sache zur gleichen Zeit erledigt, wirst du auf Probleme stoßen. Stell dir eine UI vor, die jedes Mal einfriert, wenn sie Daten lädt oder eine Berechnung durchführt. Das will niemand.

### Probleme von Single-Threaded-Anwendungen
- Die UI reagiert nicht mehr
- Du nutzt Multi-Core-CPUs nicht optimal aus
- Nutzer werden frustriert und wandern ab

### Was Multithreading löst
- Du kannst deine UI flüssig halten, während im Hintergrund gearbeitet wird
- Du kannst mehrere Operationen parallel ausführen
- Du kannst Aufgaben auf moderner Hardware besser skalieren

---

## Ein einfaches Beispiel mit `Thread`

Hier ein klassisches Beispiel, das zeigt, wie Threads in C# funktionieren:

```csharp
using System;
using System.Threading;

class Program
{
    static void PrintNumbers()
    {
        for (int i = 1; i <= 5; i++)
        {
            Console.WriteLine($"Worker Thread: {i}");
            Thread.Sleep(500);
        }
    }

    static void Main()
    {
        Thread t = new Thread(PrintNumbers);
        t.Start();

        for (int i = 1; i <= 5; i++)
        {
            Console.WriteLine($"Main Thread: {i}");
            Thread.Sleep(500);
        }
    }
}
```

Du wirst sehen, dass beide Threads gleichzeitig ausgeben, willkommen in der Parallelität!

---

## Die `Thread`-Klasse: Kontrolle auf niedriger Ebene

Die `Thread`-Klasse gibt dir rohe Kontrolle. Sie gehört zu `System.Threading` und ist zwar mächtig, wirkt heute aber etwas altbacken.

Du kannst:
- Threads manuell mit `Start()` starten
- Sie mit `Sleep()` pausieren
- Mit `Join()` auf ihr Ende warten
- Mit `IsAlive` prüfen, ob sie noch laufen

**Aber**: manuell verwaltete Threads können schnell unübersichtlich werden. Du musst Fehler, Zustand und Aufräumarbeiten selbst in den Griff bekommen, in den meisten Fällen nicht ideal.

---

## Der moderne Weg: `Task` und `async/await`

Heutzutage verwendet man meist `Task` zusammen mit `async/await`. Das ist sauberer, sicherer und passt zur Art, wie wir heute Code schreiben.

So sieht das aus:

```csharp
using System;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        Task task1 = Task.Run(() =>
        {
            for (int i = 1; i <= 5; i++)
            {
                Console.WriteLine($"Task: {i}");
                Task.Delay(500).Wait();
            }
        });

        for (int i = 1; i <= 5; i++)
        {
            Console.WriteLine($"Main Thread: {i}");
            await Task.Delay(500);
        }

        await task1;
    }
}
```

Es sieht fast wie synchroner Code aus, läuft aber tatsächlich parallel.

---

## Also… `Thread` oder `Task`?

Hier ein schneller Vergleich, der dir bei der Entscheidung hilft:

| Merkmal                | `Thread`                      | `Task`                            |
|-------------------------|-------------------------------|------------------------------------|
| Ebene                   | Niedrig                       | Hoch                                |
| Benutzerfreundlichkeit  | Manuell                       | Einfacher (mit async/await)         |
| Exception-Handling      | Du übernimmst es               | Wird von der Runtime übernommen     |
| Performance             | Weniger effizient              | Nutzt intern den Thread-Pool        |
| Am besten für           | Feine Kontrolle, Legacy-Code   | Alles andere                        |

---

## Was ist mit gemeinsam genutzten Daten?

Eines der größten Risiken beim Multithreading entsteht, wenn mehrere Threads auf dieselben Daten zugreifen. Genau dort treten Bugs wie **race conditions** und **deadlocks** auf.

Mit `lock`, `Mutex` und `SemaphoreSlim` lassen sich solche Probleme vermeiden.

```csharp
private static object _lock = new object();

lock (_lock)
{
    // Sicherer Zugriff auf die gemeinsam genutzte Ressource
}
```


---

## Bonus: `Parallel.For` und PLINQ

Wenn du viele ähnliche Aufgaben ausführen musst, zum Beispiel ein großes Array verarbeiten, ist `Parallel.For` eine gute Option:

```csharp
using System;
using System.Threading.Tasks;

class Program
{
    static void Main()
    {
        Parallel.For(0, 10, i =>
        {
            Console.WriteLine($"Running task {i}");
        });
    }
}
```

Für Datenabfragen erlaubt dir PLINQ, LINQ mit automatischer paralleler Ausführung zu nutzen.

---

## Willst du tiefer einsteigen?

Hier ein paar vertrauenswürdige Ressourcen, die diese Themen weiter vertiefen:

- [.NET Official Docs - Threading](https://learn.microsoft.com/en-us/dotnet/standard/threading/)
- [.NET Docs - Task Parallel Library](https://learn.microsoft.com/en-us/dotnet/standard/parallel-programming/)
- [Stephen Cleary’s Blog (deep dive into async/await)](https://blog.stephencleary.com/)

---

## Fazit

Multithreading kann am Anfang überwältigend wirken, aber es lohnt sich auf jeden Fall, es zu lernen. Du musst kein Concurrency-Experte sein, um davon zu profitieren: Fang einfach mit `Task` an, nutze `async/await` und bau von dort aus weiter.

---

