---
title: "Entendiendo el coste de las abstracciones en .NET"
summary: "Las abstracciones hacen que nuestro código sea elegante y modular, pero no son gratis. En este artículo exploramos cómo algunas abstracciones comunes en .NET pueden perjudicar el rendimiento si se usan sin cuidado, y cómo evitar sus costes ocultos."
date: "2025-05-22"
tags: [".NET", "performance", "Abstractions", "Optimisation"]
---

![Abstracciones](Abstraction.png)

---

El código limpio no siempre es código rápido. Aunque abstracciones como **LINQ**, las **interfaces** o la **inyección de dependencias** hacen que nuestro código sea más limpio y mantenible, pueden introducir una sobrecarga en tiempo de ejecución. Y en rutas críticas de rendimiento, esos costes se acumulan rápidamente.

En este artículo recorreremos **cómo las abstracciones comunes de .NET pueden degradar el rendimiento**, veremos cuándo usarlas con precaución y compartiremos técnicas para evitar una sobrecarga innecesaria.

---

## 🧱 1. LINQ y la ejecución diferida

LINQ es increíblemente expresivo, pero no siempre es lo más eficiente, especialmente en bucles ajustados o «hot paths».

#### ❌ Problema común: materialización y asignaciones innecesarias

```csharp
var filtered = data.Where(x => x.IsActive).ToList();
````

Aunque es flexible, el modelo de ejecución diferida de LINQ puede acarrear costes ocultos. La llamada a `.ToList()` aquí fuerza una **materialización inmediata**, introduciendo nuevas asignaciones para la lista y, potencialmente, iteradores temporales. Si esta operación se repite con frecuencia sobre grandes volúmenes de datos, la sobrecarga puede ser considerable.

#### ✅ Preferible: bucles explícitos para código crítico en rendimiento

```csharp
var filtered = new List<MyItem>();
foreach (var item in data)
{
    if (item.IsActive)
        filtered.Add(item);
}
```

Para grandes volúmenes de datos o código crítico en rendimiento, evitar LINQ puede reducir directamente las **asignaciones** y el **uso de CPU**. LINQ es fantástico para la legibilidad y la composición, pero ten en cuenta su sobrecarga cuando cada milisegundo cuenta.


---

## 👻 2. Interfaces y despacho virtual

Las interfaces son fundamentales para una buena arquitectura, ya que favorecen el bajo acoplamiento y la testabilidad. Sin embargo, introducen un **despacho virtual**, que puede afectar al rendimiento de forma sutil:

* Puede **dificultar el inlining** por parte del compilador JIT.
* Puede **aumentar las predicciones erróneas de bifurcación** de la CPU.
* Puede hacer que el **profiling y la depuración sean más complicados**.

#### ❌ Abstracción en el hot path:

```csharp
public interface IProcessor { void Process(); }

public class MyProcessor : IProcessor { /* ... */ }

IProcessor processor = new MyProcessor();
processor.Process(); // Llamada virtual
```

#### ✅ Alternativa: usa tipos concretos o `readonly struct`

```csharp
public readonly struct FastProcessor
{
    public void Process() { /* lógica rápida */ }
}

var processor = new FastProcessor(); // Tipo por valor, sin despacho virtual
processor.Process();
```

Usar un `readonly struct` para tipos pequeños y de uso frecuente permite que el JIT realice optimizaciones más agresivas.


---

## ⏳ 3. La sobrecarga de Async/Await

`async`/`await` simplifica la programación asíncrona, pero introduce **máquinas de estados**, **asignaciones en el heap** y la **captura del contexto de sincronización**.

#### ❌ Sobrecarga en código llamado con frecuencia:

```csharp
public async Task<int> GetDataAsync()
{
    await Task.Delay(100);
    return 42;
}
```

#### ✅ Usa `ValueTask<T>` para sync-over-async:

```csharp
public ValueTask<int> GetDataAsync()
{
    return new ValueTask<int>(42);
}
```


---

## 💉 4. El abuso de la inyección de dependencias

La DI es poderosa, pero puede introducir **sobrecarga de resolución**, **arranque lento** e **instanciación innecesaria de servicios**.

#### ❌ Registro de servicios costoso:

```csharp
services.AddScoped<IMyService, HeavyService>();
```

#### ✅ Optimiza con `Lazy<T>` o inyección mediante factory:

```csharp
services.AddSingleton<Lazy<IHeavyService>>(provider =>
{
    return new Lazy<IHeavyService>(() =>
        new HeavyService(provider.GetRequiredService<ILogger>()));
});
```


---

## 🔍 5. Haz benchmarking y profiling, no adivines

La regla más importante en la optimización del rendimiento: **mide antes de optimizar**.

#### 🛠️ Herramientas recomendadas

* [BenchmarkDotNet](https://github.com/dotnet/BenchmarkDotNet)
* [dotnet-trace](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace)
* [PerfView](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/administration/monitor-use-perfview-collect-event-trace-data)
* [Visual Studio Profiler](https://learn.microsoft.com/en-us/visualstudio/profiling/?view=vs-2022)

#### 📊 Ejemplo de benchmark:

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

## 📋 Tabla resumen

| Abstracción                     | Riesgo habitual                                       | Optimización recomendada                                                           |
| ---------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **LINQ**                          | Asignaciones, ejecución diferida                          | Usa bucles explícitos en los hot paths.                                                |
| **Interfaces**                    | Sobrecarga de despacho virtual                            | Prefiere tipos concretos o `readonly struct` cuando sea posible.                       |
| **Async/Await**                   | Presión sobre el GC, asignación de máquinas de estado     | Usa `ValueTask<T>` si los resultados suelen estar disponibles de forma síncrona.       |
| **Inyección de dependencias**     | Sobrecarga de resolución                                  | Usa `Lazy<T>`, métodos factory y los lifetimes correctos (Scoped/Singleton).           |

---

## ✅ Checklist de rendimiento

* ¿Estás usando **LINQ en hot paths** donde el rendimiento es crítico?
* ¿Las **llamadas virtuales/a interfaces** están afectando al inlining en bucles ajustados?
* ¿Podrías usar **`ValueTask<T>`** para reducir la sobrecarga de `async`?
* ¿Tus **servicios de DI tienen el lifetime correcto** y no se usan en exceso?
* ¿Has hecho **benchmarking y profiling** con cargas de trabajo reales?

---

## 🔚 Conclusión

Las abstracciones hacen que el código sea manejable, pero no son gratis. En escenarios sensibles al rendimiento, los costes ocultos de un diseño elegante pueden ser considerables.

La optimización no consiste en evitar las abstracciones, sino en **entender sus compromisos (trade-offs)** y usarlas de forma **intencionada**. Escribe código limpio, mide su impacto y optimiza solo lo que realmente importa.



---


