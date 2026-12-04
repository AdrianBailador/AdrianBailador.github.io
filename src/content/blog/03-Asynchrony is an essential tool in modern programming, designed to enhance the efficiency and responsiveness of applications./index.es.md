---
title: "Asincronía en programación con Async/Await"
summary: "La asincronía es una herramienta esencial en la programación moderna, diseñada para mejorar la eficiencia y la capacidad de respuesta de las aplicaciones."
date: "JAN 24 2024"
draft: false
tags:
- C#
- .NET
---


La asincronía es una herramienta esencial en la programación moderna, diseñada para mejorar la eficiencia y la capacidad de respuesta de las aplicaciones. Utilizando las palabras clave async y await en C#, podemos gestionar las tareas asíncronas de forma más clara y eficiente. Aquí tienes algunos puntos clave:

## Importancia de la asincronía:
* **Eficiencia con recursos externos:** La asincronía es fundamental cuando se trabaja con operaciones que consumen tiempo, como el acceso a bases de datos, las llamadas a servicios web o la lectura/escritura de archivos. Permite que la aplicación continúe su ejecución mientras espera los resultados de dichas operaciones.

* **Mejor capacidad de respuesta:** Evitar bloqueos en la interfaz de usuario es esencial para ofrecer una experiencia fluida. La asincronía permite ejecutar tareas en segundo plano sin afectar a la capacidad de respuesta de la interfaz principal.

## Ejemplos de Async/Await en escenarios habituales:

**1. Aplicación de consola con múltiples tareas asíncronas:**

* El ejemplo de la aplicación de consola muestra cómo iniciar y esperar varias tareas asíncronas, algo clave para procesos en paralelo sin bloquear la ejecución.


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
        await Task.Delay(2000); // Simulando una operación asíncrona
        Console.WriteLine($"Finishing {taskName}");
    }
}

```


**2. Aplicación ASP.NET Core con controladores asíncronos:**

* En el contexto web, el uso de métodos asíncronos en los controladores permite gestionar peticiones y respuestas de forma más eficiente, especialmente al acceder a recursos externos.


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
        // Simulando una operación asíncrona, como acceder a una base de datos
        await Task.Delay(1000);

        var result = new { message = "Data obtained successfully" };
        return Ok(result);
    }
}

```


**3. Uso de Async/Await con operaciones de E/S en WinForms:**

* En aplicaciones con interfaz gráfica, el asincronismo es esencial para evitar bloqueos al realizar operaciones de entrada/salida. El ejemplo de búsqueda de archivos muestra cómo mantener la fluidez de la interfaz mientras se ejecutan tareas en segundo plano.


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

        // Actualiza la interfaz con los resultados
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


**4. Aplicación con microservicios:**
* Los microservicios son un enfoque arquitectónico y organizativo para el desarrollo de software, en el que la aplicación está compuesta por pequeños servicios independientes que se comunican a través de APIs bien definidas. Aquí tienes un ejemplo de cómo se puede estructurar una aplicación usando microservicios.


```csharp
// User Service
public class UserService
{
    public async Task<User> GetUserAsync(int userId)
    {
        // Lógica para obtener un usuario
    }
}

// Order Service
public class OrderService
{
    public async Task<Order> GetOrderAsync(int orderId)
    {
        // Lógica para obtener un pedido
    }
}

// Billing Service
public class BillingService
{
    public async Task<Invoice> GetInvoiceAsync(int invoiceId)
    {
        // Lógica para obtener una factura
    }
}

```


En este ejemplo, cada servicio gestiona una funcionalidad específica de la aplicación y puede desarrollarse, desplegarse y escalarse de forma independiente. Esto permite que los equipos de desarrollo trabajen con mayor rapidez e independencia, acelerando el time to market de las nuevas funcionalidades.

**Recuerda que usar la asincronía es fundamental para evitar bloqueos en la interfaz de usuario y mejorar la capacidad de respuesta de tus aplicaciones, especialmente en situaciones en las que se accede a recursos externos o se realizan operaciones que consumen mucho tiempo.**
