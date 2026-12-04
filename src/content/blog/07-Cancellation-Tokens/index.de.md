---
title: "CancellationToken in .NET: Was sie sind und warum du sie nutzen solltest"
summary: "Wenn du mit .NET und asynchronen Tasks arbeitest, bist du sicher schon einmal auf die Notwendigkeit gestoßen, eine laufende Operation abzubrechen. Genau hier kommen Cancellation Tokens (CancellationToken) ins Spiel, ein entscheidendes Werkzeug, um Performance und Reaktionsfähigkeit deiner Anwendungen zu verbessern. Bei lang laufenden Aufgaben wie Datenbankabfragen, HTTP-Requests oder CPU-intensiven Prozessen ist es wichtig, sie stoppen zu können, wenn sie nicht mehr gebraucht werden. Das verhindert Ressourcenverschwendung und macht deine Anwendung effizienter."
date: "March 22 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
---



### 🛑 **CancellationToken in .NET: Was sie sind und warum du sie nutzen solltest**  

Wenn du mit .NET und asynchronen Tasks arbeitest, bist du sicher schon einmal auf die Notwendigkeit gestoßen, eine laufende Operation abzubrechen. Genau hier kommen **Cancellation Tokens** (`CancellationToken`) ins Spiel, ein entscheidendes Werkzeug, um Performance und Reaktionsfähigkeit deiner Anwendungen zu verbessern.  

Bei lang laufenden Aufgaben wie Datenbankabfragen, HTTP-Requests oder CPU-intensiven Prozessen ist es wichtig, sie **stoppen zu können, wenn sie nicht mehr gebraucht werden**. Das verhindert Ressourcenverschwendung und macht deine Anwendung effizienter.  



## 🚀 **Warum sind Cancellation Tokens wichtig?**  

🔹 **Unnötige Arbeit vermeiden** → Wenn ein Task nicht mehr benötigt wird, kannst du ihn abbrechen und Ressourcen freigeben.  
🔹 **Bessere Nutzererfahrung** → Anwendungen reagieren schneller auf Änderungen, etwa wenn ein Nutzer einen Tab schließt, während etwas lädt.  
🔹 **Performance optimieren** → Sie sparen Speicher und CPU, indem sie unnötige Codeausführung verhindern.  
🔹 **Native Integration mit .NET** → Sie funktionieren nahtlos mit `async/await` und sind in vielen .NET-APIs vorhanden.  

---

## 🛠 **Wie funktioniert ein `CancellationToken`?**  

Der `CancellationToken` wird aus einer `CancellationTokenSource` erzeugt, die dafür verantwortlich ist zu signalisieren: **„Stopp! Es ist nicht mehr nötig, diesen Task weiter auszuführen.“**  

Hier ein praktisches Beispiel:  

```csharp
using System;
using System.Threading;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        using CancellationTokenSource cts = new(); // Token source erstellen
        CancellationToken token = cts.Token; // Token abrufen

        Task task = DoWorkAsync(token);

        // Abbruch nach 2 Sekunden simulieren
        await Task.Delay(2000);
        cts.Cancel();

        try
        {
            await task;
        }
        catch (OperationCanceledException)
        {
            Console.WriteLine("The operation was cancelled.");
        }
    }

    static async Task DoWorkAsync(CancellationToken token)
    {
        for (int i = 0; i < 10; i++)
        {
            token.ThrowIfCancellationRequested(); // Löst eine Exception aus, wenn der Token abgebrochen wurde
            Console.WriteLine($"Executing {i + 1}/10...");
            await Task.Delay(1000, token); // Token übergeben, um den Abbruch zu ermöglichen
        }
    }
}
```

🔹 In diesem Code starten wir einen Task und brechen ihn nach **2 Sekunden** ab.  
🔹 Falls der Task noch lief, stoppt er sofort, und wir fangen die Exception ab.  



## 🔑 **Wichtige Methoden, die du kennen solltest**  

🔹 **`cts.Cancel()`** → Markiert den Token als abgebrochen.  
🔹 **`token.ThrowIfCancellationRequested()`** → Löst eine Exception aus, wenn der Token abgebrochen wurde, und beendet die Ausführung.  
🔹 **`Task.Delay(ms, token)`** → Wird der Token abgebrochen, bevor das `Delay` beendet ist, wird die Wartezeit unterbrochen.  

---

## 🌍 **Einsatz in ASP.NET Core**  

In Webanwendungen ist `CancellationToken` besonders nützlich, um HTTP-Requests abzubrechen, wenn der Client **die Seite schließt oder die Anfrage abbricht**.  

```csharp
[HttpGet("long-operation")]
public async Task<IActionResult> LongOperation(CancellationToken cancellationToken)
{
    try
    {
        await Task.Delay(5000, cancellationToken);
        return Ok("Operation completed");
    }
    catch (OperationCanceledException)
    {
        return StatusCode(499, "Client cancelled the request"); // Code 499: Anfrage abgebrochen
    }
}
```

💡 Wenn der Nutzer den Tab vor Ablauf von **5 Sekunden** schließt, stoppt der Task sofort, und es werden keine weiteren Ressourcen verbraucht.  



## ✅ **Fazit: Nutze `CancellationToken`, um deinen Code effizienter zu machen**  

`CancellationToken` ist nicht nur ein weiteres Werkzeug in .NET, sondern eine intelligente Möglichkeit, **Ressourcen zu sparen, die Nutzererfahrung zu verbessern und deinen Code professioneller zu machen**.  

✔ **Vermeide unnötige Tasks**, die Speicher und CPU verbrauchen.  
✔ **Reagiere schneller** auf Ereignisse wie abgebrochene Anfragen.  
✔ **Einfach zu nutzen** und nahtlos integriert mit `async/await`.  



## 📝 **Best Practices beim Einsatz von `CancellationToken`**  

1. **Prüfe immer `token.IsCancellationRequested`, bevor du teure Operationen ausführst**: So vermeidest du unnötige Codeausführung, wenn der Task bereits abgebrochen wurde.  
2. **Fange `OperationCanceledException` nur ab, wenn es wirklich nötig ist**: Es empfiehlt sich, diese Exception nur abzufangen, wenn du einen konkreten Grund dafür hast, da die Behandlung aufwendig sein kann.  
3. **Nutze `linkedTokenSource`, wenn du mehrere Cancellation Tokens kombinieren musst**: Wenn du mit mehreren Abbruchquellen arbeitest (zum Beispiel mehrere Tasks, die aus unterschiedlichen Gründen abgebrochen werden können), ist `CancellationTokenSource.CreateLinkedTokenSource` eine gute Option.  
