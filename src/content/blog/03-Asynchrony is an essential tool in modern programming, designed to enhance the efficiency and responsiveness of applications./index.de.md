---
title: "Asynchronität in der Programmierung mit Async/Await"
summary: "Asynchronität ist ein essenzielles Werkzeug der modernen Programmierung, das die Effizienz und Reaktionsfähigkeit von Anwendungen verbessert."
date: "JAN 24 2024"
draft: false
tags:
- C#
- .NET
---


Asynchronität ist ein essenzielles Werkzeug der modernen Programmierung, das die Effizienz und Reaktionsfähigkeit von Anwendungen verbessert. Mit den Schlüsselwörtern async und await in C# können wir asynchrone Aufgaben klarer und effizienter verwalten. Hier sind einige zentrale Punkte:

## Bedeutung der Asynchronität:
* **Effizienz bei externen Ressourcen:** Asynchronität ist entscheidend, wenn es um zeitaufwändige Operationen geht, etwa den Zugriff auf Datenbanken, Aufrufe von Webdiensten oder das Lesen/Schreiben von Dateien. Sie ermöglicht es der Anwendung, ihre Ausführung fortzusetzen, während sie auf die Ergebnisse dieser Operationen wartet.

* **Verbesserte Reaktionsfähigkeit:** Blockaden in der Benutzeroberfläche zu vermeiden, ist entscheidend für ein flüssiges Nutzererlebnis. Asynchronität ermöglicht die Ausführung von Hintergrundaufgaben, ohne die Reaktionsfähigkeit der Hauptoberfläche zu beeinträchtigen.

## Beispiele für Async/Await in typischen Szenarien:

**1. Konsolenanwendung mit mehreren asynchronen Aufgaben:**

* Das Beispiel der Konsolenanwendung zeigt, wie man mehrere asynchrone Aufgaben startet und auf sie wartet – entscheidend für parallele Prozesse, ohne die Ausführung zu blockieren.


```csharp
using System;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        Console.WriteLine("Start of the application.");

        Task task1 = ProcessAsync("Task 1");
        Task task2 = ProcessAsync("Task 2");

        await Task.WhenAll(task1, task2);

        Console.WriteLine("End of the application.");
    }

    static async Task ProcessAsync(string taskName)
    {
        Console.WriteLine($"Starting {taskName}");
        await Task.Delay(2000); // Simuliert eine asynchrone Operation
        Console.WriteLine($"Finishing {taskName}");
    }
}

```


**2. ASP.NET Core-Anwendung mit asynchronen Controllern:**

* Im Web-Kontext ermöglicht die Verwendung asynchroner Methoden in Controllern eine effizientere Verarbeitung von Anfragen und Antworten, besonders beim Zugriff auf externe Ressourcen.


```csharp
using Microsoft.AspNetCore.Mvc;
using System.Threading.Tasks;

[ApiController]
[Route("[controller]")]
public class ExampleController : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetDataAsync()
    {
        // Simuliert eine asynchrone Operation, etwa einen Datenbankzugriff
        await Task.Delay(1000);

        var result = new { message = "Data obtained successfully" };
        return Ok(result);
    }
}

```


**3. Verwendung von Async/Await bei E/A-Operationen in WinForms:**

* In GUI-Anwendungen ist Asynchronität entscheidend, um Abstürze bei Ein-/Ausgabe-Operationen zu vermeiden. Das Beispiel der Dateisuche zeigt, wie man die Oberfläche flüssig hält, während Hintergrundaufgaben ausgeführt werden.


```csharp
using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

public partial class MainForm : Form
{
    public MainForm()
    {
        InitializeComponent();
    }

    private async void btnSearch_Click(object sender, EventArgs e)
    {
        string search = txtSearch.Text;
        string path = "C://TestFolder";

        var filesWithContent = await FileSearcher.SearchInFilesAsync(path, search);

        // Aktualisiert die Oberfläche mit den Ergebnissen
        lstResults.Items.Clear();
        foreach (var file in filesWithContent)
        {
            lstResults.Items.Add(file);
        }
    }
}

```


```csharp
public static class FileSearcher
{
    public static async Task<List<string>> SearchInFilesAsync(string path, string search)
    {
        var result = new List<string>();
        foreach (var file in Directory.GetFiles(path))
        {
            if (await ExistsContentInFileAsync(file, search))
            {
                result.Add(file);
            }
        }
        return result;
    }

    private static async Task<bool> ExistsContentInFileAsync(string filePath, string search)
    {
        var content = await ReadFileAsync(filePath);
        return content.Contains(search);
    }

    private static async Task<string> ReadFileAsync(string filePath)
    {
        return await File.ReadAllTextAsync(filePath);
    }
}

```


**4. Anwendung mit Microservices:**
* Microservices sind ein architektonischer und organisatorischer Ansatz für die Softwareentwicklung, bei dem die Anwendung aus kleinen, unabhängigen Diensten besteht, die über klar definierte APIs kommunizieren. Hier ist ein Beispiel dafür, wie eine Anwendung mithilfe von Microservices strukturiert werden kann.


```csharp
// User Service
public class UserService
{
    public async Task<User> GetUserAsync(int userId)
    {
        // Logik zum Abrufen eines Benutzers
    }
}

// Order Service
public class OrderService
{
    public async Task<Order> GetOrderAsync(int orderId)
    {
        // Logik zum Abrufen einer Bestellung
    }
}

// Billing Service
public class BillingService
{
    public async Task<Invoice> GetInvoiceAsync(int invoiceId)
    {
        // Logik zum Abrufen einer Rechnung
    }
}

```


In diesem Beispiel übernimmt jeder Dienst eine bestimmte Funktionalität der Anwendung und kann unabhängig entwickelt, bereitgestellt und skaliert werden. Das ermöglicht es Entwicklungsteams, schneller und unabhängiger zu arbeiten, wodurch sich die Time-to-Market für neue Funktionen verkürzt.

**Denke daran, dass der Einsatz von Asynchronität entscheidend ist, um Blockaden der Benutzeroberfläche zu vermeiden und die Reaktionsfähigkeit deiner Anwendungen zu verbessern – besonders in Situationen, in denen auf externe Ressourcen zugegriffen wird oder zeitaufwändige Operationen durchgeführt werden.**
