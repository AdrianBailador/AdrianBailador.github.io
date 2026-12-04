---
title: "L'asynchronisme en programmation avec Async/Await"
summary: "L'asynchronisme est un outil essentiel de la programmation moderne, conçu pour améliorer l'efficacité et la réactivité des applications."
date: "JAN 24 2024"
draft: false
tags:
- C#
- .NET
---


L'asynchronisme est un outil essentiel de la programmation moderne, conçu pour améliorer l'efficacité et la réactivité des applications. En utilisant les mots-clés async et await en C#, nous pouvons gérer les tâches asynchrones de façon plus claire et plus efficace. Voici quelques points clés :

## Importance de l'asynchronisme :
* **Efficacité avec les ressources externes :** L'asynchronisme est essentiel lorsqu'on travaille avec des opérations qui prennent du temps, comme l'accès à des bases de données, les appels à des services web ou la lecture/écriture de fichiers. Il permet à l'application de poursuivre son exécution pendant qu'elle attend le résultat de ces opérations.

* **Meilleure réactivité :** Éviter les blocages dans l'interface utilisateur est essentiel pour offrir une expérience fluide. L'asynchronisme permet d'exécuter des tâches en arrière-plan sans affecter la réactivité de l'interface principale.

## Exemples d'Async/Await dans des scénarios courants :

**1. Application console avec plusieurs tâches asynchrones :**

* Cet exemple d'application console montre comment démarrer et attendre plusieurs tâches asynchrones, ce qui est essentiel pour des traitements en parallèle sans bloquer l'exécution.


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
        await Task.Delay(2000); // Simule une opération asynchrone
        Console.WriteLine($"Finishing {taskName}");
    }
}

```


**2. Application ASP.NET Core avec des contrôleurs asynchrones :**

* Dans un contexte web, l'utilisation de méthodes asynchrones dans les contrôleurs permet de traiter les requêtes et les réponses plus efficacement, surtout lors de l'accès à des ressources externes.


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
        // Simule une opération asynchrone, comme un accès à une base de données
        await Task.Delay(1000);

        var result = new { message = "Data obtained successfully" };
        return Ok(result);
    }
}

```


**3. Utilisation d'Async/Await avec des opérations d'E/S dans WinForms :**

* Dans les applications graphiques, l'asynchronisme est essentiel pour éviter les blocages lors des opérations d'entrée/sortie. L'exemple de recherche de fichiers illustre comment conserver une interface fluide tout en exécutant des tâches en arrière-plan.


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

        // Met à jour l'interface avec les résultats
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


**4. Application avec des microservices :**
* Les microservices sont une approche architecturale et organisationnelle du développement logiciel, où l'application est composée de petits services indépendants communiquant via des API bien définies. Voici un exemple de la façon dont une application peut être structurée à l'aide de microservices.


```csharp
// User Service
public class UserService
{
    public async Task<User> GetUserAsync(int userId)
    {
        // Logique pour récupérer un utilisateur
    }
}

// Order Service
public class OrderService
{
    public async Task<Order> GetOrderAsync(int orderId)
    {
        // Logique pour récupérer une commande
    }
}

// Billing Service
public class BillingService
{
    public async Task<Invoice> GetInvoiceAsync(int invoiceId)
    {
        // Logique pour récupérer une facture
    }
}

```


Dans cet exemple, chaque service gère une fonctionnalité spécifique de l'application et peut être développé, déployé et mis à l'échelle de manière indépendante. Cela permet aux équipes de développement de travailler plus rapidement et de façon plus autonome, accélérant ainsi la mise sur le marché de nouvelles fonctionnalités.

**N'oubliez pas que l'utilisation de l'asynchronisme est essentielle pour éviter les blocages de l'interface utilisateur et améliorer la réactivité de vos applications, en particulier lorsque vous accédez à des ressources externes ou effectuez des opérations longues.**
