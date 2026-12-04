---
title: "CancellationToken en .NET: ¿qué son y por qué deberías usarlos?"
summary: "Si trabajas con .NET y tareas asíncronas, seguro que te has encontrado con la necesidad de cancelar una operación en curso. Aquí es donde entran en juego los Cancellation Tokens (CancellationToken), una herramienta clave para mejorar el rendimiento y la capacidad de respuesta de tus aplicaciones. Cuando trabajas con tareas de larga duración como consultas a bases de datos, peticiones HTTP o procesos intensivos en CPU, es importante poder detenerlas si ya no son necesarias. Esto evita desperdiciar recursos y hace que tu aplicación sea más eficiente."
date: "March 22 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
---



### 🛑 **CancellationToken en .NET: ¿qué son y por qué deberías usarlos?**  

Si trabajas con .NET y tareas asíncronas, seguro que te has encontrado con la necesidad de cancelar una operación en curso. Aquí es donde entran en juego los **Cancellation Tokens** (`CancellationToken`), una herramienta clave para mejorar el rendimiento y la capacidad de respuesta de tus aplicaciones.  

Cuando trabajas con tareas de larga duración como consultas a bases de datos, peticiones HTTP o procesos intensivos en CPU, es importante poder **detenerlas si ya no son necesarias**. Esto evita desperdiciar recursos y hace que tu aplicación sea más eficiente.  



## 🚀 **¿Por qué son importantes los Cancellation Tokens?**  

🔹 **Evita trabajo innecesario** → Si una tarea ya no se necesita, puedes cancelarla y liberar recursos.  
🔹 **Mejora la experiencia de usuario** → Las aplicaciones responden más rápido a los cambios, como cuando un usuario cierra una pestaña mientras algo está cargando.  
🔹 **Optimiza el rendimiento** → Ahorran memoria y CPU al evitar la ejecución innecesaria de código.  
🔹 **Integración nativa con .NET** → Funcionan a la perfección con `async/await` y están presentes en muchas APIs de .NET.  

---

## 🛠 **¿Cómo funciona un `CancellationToken`?**  

El `CancellationToken` se genera a partir de un `CancellationTokenSource`, que es el encargado de indicar: **"¡Detente! No es necesario seguir ejecutando esta tarea."**  

Aquí tienes un ejemplo práctico:  

```csharp
using System;
using System.Threading;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        using CancellationTokenSource cts = new(); // Crear el token source
        CancellationToken token = cts.Token; // Obtener el token

        Task task = DoWorkAsync(token);

        // Simular la cancelación tras 2 segundos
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
            token.ThrowIfCancellationRequested(); // Lanza una excepción si el token ha sido cancelado
            Console.WriteLine($"Executing {i + 1}/10...");
            await Task.Delay(1000, token); // Pasa el token para permitir la cancelación
        }
    }
}
```

🔹 En este código, iniciamos una tarea y la cancelamos tras **2 segundos**.  
🔹 Si la tarea todavía estaba en ejecución, se detendrá de inmediato y capturaremos la excepción.  



## 🔑 **Métodos clave que deberías conocer**  

🔹 **`cts.Cancel()`** → Marca el token como cancelado.  
🔹 **`token.ThrowIfCancellationRequested()`** → Lanza una excepción si el token ha sido cancelado, deteniendo la ejecución.  
🔹 **`Task.Delay(ms, token)`** → Si el token se cancela antes de que termine el `Delay`, la espera se interrumpe.  

---

## 🌍 **Uso en ASP.NET Core**  

En aplicaciones web, `CancellationToken` resulta especialmente útil para cancelar peticiones HTTP cuando el cliente **cierra la página o cancela la petición**.  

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
        return StatusCode(499, "Client cancelled the request"); // Código 499: petición cancelada
    }
}
```

💡 Si el usuario cierra la pestaña antes de **5 segundos**, la tarea se detendrá de inmediato y no se consumirán más recursos.  



## ✅ **Conclusión: usa `CancellationToken` para que tu código sea más eficiente**  

`CancellationToken` no es solo otra herramienta más de .NET, es una forma inteligente de **ahorrar recursos, mejorar la experiencia de usuario y hacer tu código más profesional**.  

✔ **Evita tareas innecesarias** que consumen memoria y CPU.  
✔ **Responde más rápido** a eventos como la cancelación de peticiones.  
✔ **Es fácil de usar** y se integra a la perfección con `async/await`.  



## 📝 **Buenas prácticas al usar `CancellationToken`**  

1. **Comprueba siempre `token.IsCancellationRequested` antes de realizar operaciones costosas**: así evitas ejecutar código innecesario si la tarea ya ha sido cancelada.  
2. **Evita capturar `OperationCanceledException` a menos que sea necesario**: se recomienda capturar esta excepción solo si tienes un motivo específico para hacerlo, ya que gestionarla puede resultar costoso.  
3. **Usa `linkedTokenSource` cuando necesites combinar varios cancellation tokens**: si trabajas con múltiples fuentes de cancelación (por ejemplo, varias tareas que pueden cancelarse por motivos distintos), `CancellationTokenSource.CreateLinkedTokenSource` es una gran opción.  
