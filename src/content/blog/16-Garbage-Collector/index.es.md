---
title: "Reduciendo la presión sobre el Garbage Collector (GC) en .NET: patrones y herramientas prácticas"
summary: "Aprende a reducir la presión sobre el GC en tus aplicaciones .NET usando structs, ArrayPool<T> y patrones de memoria inteligentes."
date: "2025-05-14"
tags: [".NET", "performance", "GC", "Memory", "Arraypool"]

---

![GC](GC-presure.png)

---

En aplicaciones .NET de alto rendimiento, la asignación de memoria es un arma de doble filo. Aunque el Garbage Collector (GC) facilita la gestión de memoria, las asignaciones descuidadas o excesivas pueden provocar problemas serios de rendimiento.

Esta guía explora cómo reducir la presión sobre el GC usando patrones de memoria eficientes, incluyendo el uso de `ArrayPool<T>`, `structs` y buenas prácticas de diseño. También aprenderás a medir el impacto del GC y a evitar los errores más comunes.

---

## 🔍 ¿Qué es la presión sobre el GC?

La presión sobre el GC se refiere a la carga que soporta el Garbage Collector de .NET debido a las asignaciones de memoria, especialmente de objetos de vida corta o de gran tamaño. Si se crean y descartan demasiados objetos rápidamente, o si ocurren asignaciones grandes con frecuencia, el GC se ve forzado a ejecutarse más a menudo y durante más tiempo.

Esto puede provocar:

- Un uso elevado de CPU.
- Pausas en la aplicación (eventos "stop-the-world").
- Picos de latencia en APIs y servicios.
- Mayor uso de memoria debido a la fragmentación del heap.

---

## 🧪 Ejemplo del mundo real (ficticio)

Una fintech construyó una API .NET 8 de alto rendimiento que manejaba miles de eventos de datos de mercado en tiempo real por segundo. A pesar de tener endpoints rápidos, empezaron a aparecer picos de latencia bajo carga.

La investigación reveló un uso excesivo de buffers `new byte[1024]` en cada request. Estas asignaciones temporales se descartaban rápidamente, pero llenaban el heap de Gen 0 a toda velocidad, disparando ciclos de GC frecuentes.

Al cambiar a `ArrayPool<byte>.Shared`, el equipo redujo las recolecciones de GC en más de un 60%, suavizó la latencia y redujo el uso de CPU casi un 20%.

---

## 📊 Código amigable con el GC: antes y después

| ❌ Patrón ineficiente                  | ✅ Alternativa mejorada                          |
|----------------------------------------|--------------------------------------------------|
| `new byte[1024]` en cada request      | `ArrayPool<byte>.Shared.Rent(1024)`              |
| Objetos de vida corta frecuentes           | Pooling o reutilización de objetos                          |
| Clases para datos pequeños e inmutables      | Usar `readonly struct`                            |
| Procesamiento intensivo con LINQ y `ToList()`  | Usar `foreach` con enumeración perezosa                |
| Capturar variables en lambdas         | Evitar closures en rutas críticas de rendimiento     |

---

## 🧠 Presión del GC y gestión de memoria

Visualizando la diferencia entre asignaciones directas y memoria pooled:

![GC Pressure Diagram](GC.png)

---

## 🧱 Usa Structs (tipos por valor) cuando sea apropiado

Los tipos por valor en C# (`structs`) se almacenan en el stack o se inlinean dentro de otros objetos, evitando la asignación en el heap y el seguimiento del GC — **siempre que sean pequeños e inmutables**.

### ✅ Cuándo usar structs

- Necesitas objetos pequeños y de uso frecuente.
- Quieres evitar el boxing/unboxing.
- Te importa el rendimiento de la caché de CPU.

### ⚠️ Cuándo no usarlos

- El struct es grande (p. ej. >16 bytes).
- Se muta con frecuencia (la inmutabilidad es más segura).
- Se usa de forma polimórfica (los structs no pueden heredar).

```csharp
public readonly struct Coordinates
{
    public int X { get; }
    public int Y { get; }

    public Coordinates(int x, int y) => (X, Y) = (x, y);
}
```

---

## ♻️ Usa `ArrayPool<T>` para reutilizar buffers

Evita asignar un nuevo array cada vez. En su lugar:

```csharp
var pool = ArrayPool<byte>.Shared;
var buffer = pool.Rent(1024);

try
{
    // Usar el buffer
}
finally
{
    pool.Return(buffer);
}
```

Esto reduce drásticamente la presión sobre el GC en operaciones intensivas en buffers (APIs web, serialización, etc.).

---

## 🔥 Evita asignaciones en hot paths

Asignar memoria dentro de bucles críticos o rutas de código sensibles perjudica el rendimiento.

**Evita**:

* LINQ + `ToList()` en código en tiempo real
* `string.Concat` en bucles
* Closures/lambdas que capturan variables locales

**Prefiere**:

* `foreach`
* `Span<T>` cuando sea posible
* Pooling explícito

```csharp
foreach (var item in collection)
{
    Process(item);
}
```

---

## 🧩 Patrones de diseño que reducen las asignaciones

* **Object Pooling**: para objetos costosos (parsers, buffers).
* **Flyweight**: comparte objetos inmutables en lugar de duplicarlos.
* **Factories**: la creación centralizada permite reutilización o pooling.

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

## 📏 Midiendo la presión sobre el GC

Usa [BenchmarkDotNet](https://benchmarkdotnet.org/) o `dotnet-counters` para medir el uso de memoria y las estadísticas del GC:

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

Otras herramientas:

* `dotnet-counters monitor -p <PID>`
* `dotnet-trace`
* `PerfView`

---

## ✅ Conclusión

Reducir la presión sobre el GC no se trata solo de microoptimizaciones — se trata de **escribir software eficiente y estable**. Con cambios pequeños y deliberados (structs, pooling, reutilización basada en patrones), puedes prevenir muchos problemas de rendimiento ocultos.

Dominar el comportamiento de la memoria en .NET te ayudará a construir sistemas que escalan, responden más rápido y cuestan menos en producción.

---

## 🔗 Recursos

* [ArrayPool<T> Documentation](https://learn.microsoft.com/en-us/dotnet/api/system.buffers.arraypool-1)
* [BenchmarkDotNet](https://benchmarkdotnet.org/)
* [Understanding .NET GC](https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/)
* [Performance Best Practices in .NET](https://learn.microsoft.com/en-us/dotnet/core/performance/)
* [GitHub Code Examples](https://github.com/AdrianBailador/GCPressureDemo/tree/main)

---
