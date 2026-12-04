---
title: "Multithreading en C#"
summary: "El Multithreading en C# puede sonar intimidante al principio, pero en cuanto le coges el truco se convierte en una superpotencia para escribir aplicaciones responsivas, eficientes y modernas. Tanto si estás construyendo una UI que no debe bloquearse como si gestionas trabajo pesado en segundo plano en un servicio backend, el multithreading puede ayudarte."
date: "April 15 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
- Multithreading

---
![Multithreading en C#](multi.png)


Vamos a repasar qué es, cómo funciona y cómo puedes usarlo, sin perdernos en la jerga.

---

## ¿Qué es el Multitasking?

Piensa en el multitasking como la forma en que tu ordenador hace varias cosas a la vez: reproducir música, descargar un archivo y dejarte navegar por la web, todo al mismo tiempo. Bastante normal hoy en día, ¿verdad?

Detrás de escena, el sistema operativo cambia rápidamente entre distintas tareas usando técnicas como el **time-slicing** y el **context switching**, de modo que da la sensación de que todo se ejecuta en paralelo.

---

## ¿Qué son los Processes y los Threads?

Antes de meternos con el código, conviene entender qué está pasando realmente por debajo:

- Un **process** es básicamente una instancia de una aplicación en ejecución. Tiene su propia memoria y recursos.
- Un **thread** es una unidad de trabajo más pequeña *dentro* de un process. Los threads pueden ejecutar código de forma independiente, pero comparten la misma memoria.

Esta memoria compartida entre threads es lo que los hace potentes, y también lo que complica las cosas si no tienes cuidado.


---

## ¿Por qué Multithreading?

Si tu aplicación solo hace una cosa a la vez, vas a tener problemas. Imagina una UI que se congela cada vez que carga datos o realiza un cálculo. Nadie quiere eso.

### Problemas de las aplicaciones de un solo hilo
- La UI deja de responder
- No aprovechas al máximo las CPUs multinúcleo
- Los usuarios se frustran, y se van

### Qué resuelve el Multithreading
- Puedes mantener tu UI fluida mientras haces trabajo en segundo plano
- Puedes ejecutar varias operaciones en paralelo
- Puedes escalar mejor las tareas en el hardware moderno

---

## Un ejemplo sencillo con `Thread`

Aquí tienes un ejemplo clásico para ilustrar cómo funcionan los threads en C#:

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

Verás que ambos threads imprimen al mismo tiempo: bienvenido al paralelismo.

---

## La clase `Thread`: control de bajo nivel

La clase `Thread` te da control directo. Forma parte de `System.Threading` y, aunque es potente, hoy en día resulta un poco old-school.

Puedes:
- Arrancar threads manualmente con `Start()`
- Pausarlos con `Sleep()`
- Esperar a que terminen con `Join()`
- Comprobar si siguen en ejecución con `IsAlive`

**Pero**: gestionar threads manualmente puede volverse un lío. Tienes que ocuparte tú mismo de errores, estado y limpieza, algo que no es ideal en la mayoría de los casos.

---

## La forma moderna: `Task` y `async/await`

Hoy en día, lo habitual es usar `Task` junto con `async/await`. Es más limpio, más seguro y está pensado para la forma en que escribimos código actualmente.

Así es como se ve:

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

Parece casi código síncrono, pero en realidad está haciendo cosas en paralelo.

---

## Entonces… ¿Thread o Task?

Aquí tienes una comparación rápida para ayudarte a decidir:

| Característica         | `Thread`                      | `Task`                            |
|-------------------------|-------------------------------|------------------------------------|
| Nivel                   | Bajo nivel                    | Alto nivel                         |
| Facilidad de uso        | Manual                        | Más sencilla (con async/await)     |
| Gestión de excepciones  | La gestionas tú                | La gestiona el runtime             |
| Rendimiento             | Menos eficiente               | Usa el thread pool por debajo      |
| Ideal para              | Control fino, código legacy    | Todo lo demás                      |

---

## ¿Y los datos compartidos?

Uno de los mayores riesgos del multithreading es cuando varios threads acceden a los mismos datos. Ahí es donde aparecen bugs como las **race conditions** y los **deadlocks**.

Puedes usar herramientas como `lock`, `Mutex` y `SemaphoreSlim` para evitar estos problemas.

```csharp
private static object _lock = new object();

lock (_lock)
{
    // Acceso seguro al recurso compartido
}
```


---

## Extra: `Parallel.For` y PLINQ

Si necesitas ejecutar un montón de tareas similares, como procesar un array grande, `Parallel.For` es una gran opción:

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

Para consultas sobre datos, PLINQ te permite usar LINQ pero con ejecución paralela automática.

---

## ¿Quieres profundizar más?

Aquí tienes algunos recursos fiables que profundizan en estos temas:

- [.NET Official Docs - Threading](https://learn.microsoft.com/en-us/dotnet/standard/threading/)
- [.NET Docs - Task Parallel Library](https://learn.microsoft.com/en-us/dotnet/standard/parallel-programming/)
- [Stephen Cleary’s Blog (deep dive into async/await)](https://blog.stephencleary.com/)

---

## Conclusión

El Multithreading puede parecer abrumador al principio, pero merece totalmente la pena aprenderlo. No necesitas ser un experto en concurrencia para sacarle partido: simplemente empieza con `Task`, usa `async/await` y ve construyendo a partir de ahí.

---

