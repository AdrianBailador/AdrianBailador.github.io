---
title: "Task vs ValueTask en C#"
summary: "Una guía clara y práctica para entender Task frente a ValueTask en .NET, con benchmarks, ejemplos, reglas prácticas y recomendaciones para entornos reales."
date: "2025-11-15"
tags: ["dotnet", "csharp", "async", "performance", "valuetask"]
---

![Task vs ValueTask en C# – por Adrian Bailador Panero](TaskValueTask.png)

La programación asíncrona es una parte fundamental de las aplicaciones modernas en .NET. Pero cuando se trata de código sensible al rendimiento, los desarrolladores se enfrentan a menudo a una pregunta difícil:

**¿Debería devolver `Task` o `ValueTask`?**

A primera vista, la diferencia parece trivial. En la práctica, elegir mal puede provocar asignaciones de memoria innecesarias, menor throughput y errores sutiles. Este artículo ofrece una explicación práctica y realista, con reglas claras para aplicar en tus propias aplicaciones.

---

## 1. ¿Qué problema resuelve `ValueTask`?

Cada vez que un método devuelve un `Task`, .NET reserva un objeto en el heap.
Para la mayoría de aplicaciones, este coste es insignificante.

Pero en escenarios de alto rendimiento —donde el mismo método asíncrono puede invocarse millones de veces— estas asignaciones se acumulan y se vuelven costosas.

`ValueTask<T>` resuelve esto siendo un **tipo valor (`struct`)**, lo que permite a .NET evitar la asignación de un objeto en el heap cuando el resultado ya está disponible de forma síncrona.

---

## 2. Diferencias clave entre Task y ValueTask

| Característica | Task | ValueTask |
|--------|------|-----------|
| Tipo | Tipo referencia | Tipo valor |
| Asignación en heap | Siempre | Se evita si se completa de forma síncrona |
| Se puede esperar (await) varias veces | Sí | No |
| Seguro de almacenar y reutilizar | Sí | No |
| Soporta pooling | Sí | No (pero puede envolver Tasks del pool) |
| Escenarios ideales | Código asíncrono general, operaciones de E/S | Hot paths, rutas síncronas rápidas |
| Complejidad | Baja | Mayor |

---

## 3. Ejemplo: un buen caso de uso para `ValueTask`

A continuación, el ejemplo clásico de un método que con frecuencia devuelve el resultado de forma síncrona desde una caché:

```csharp
public ValueTask<string> GetItemAsync(string key)
{
    if (_cache.TryGetValue(key, out var value))
    {
        return new ValueTask<string>(value); // Sin asignación
    }

    return new ValueTask<string>(LoadFromDatabaseAsync(key));
}
```

Si `LoadFromDatabaseAsync` se invoca raramente, `ValueTask` reduce drásticamente el número de asignaciones en el heap.

---

## 4. Un mal caso de uso para ValueTask

Usa `ValueTask` de forma incorrecta y podrás introducir errores sutiles (y costosos):

```csharp
ValueTask<int> result = GetCachedValueAsync();

var a = await result;
var b = await result; // No permitido — un ValueTask solo puede esperarse (await) una vez
```

Con `Task`, esto es perfectamente seguro.

---

## 5. Consideraciones de rendimiento

### Cuándo ValueTask ahorra tiempo

`ValueTask` brilla cuando:
- tu método devuelve el resultado de forma síncrona al menos el 80–90% de las veces
- el método se llama con mucha frecuencia (cientos de miles de llamadas o más)
- estás dentro de un hot path como parsers, decodificadores de protocolo, librerías de bajo nivel o APIs de alto throughput

Eliminar millones de asignaciones por segundo puede producir mejoras medibles.

### Cuándo ValueTask empeora las cosas

Usar `ValueTask` de forma incorrecta puede introducir:
- copias adicionales (porque es un struct)
- más instrucciones IL
- complejidad añadida para quienes lo consumen
- el riesgo de errores por doble await
- boxing innecesario en escenarios genéricos

Para la mayoría de aplicaciones, estos costes superan cualquier beneficio.

---

## 6. Recomendaciones para entornos reales

### Usa Task por defecto

Es más simple, más seguro y perfectamente adecuado para la gran mayoría de aplicaciones .NET.

### Usa ValueTask solo cuando:
- has medido que la asignación de Task es un cuello de botella
- tu método completa a menudo de forma síncrona
- tu código forma parte de un subsistema de alto rendimiento

### Evita ValueTask
- en APIs públicas (a menos que realmente lo necesites)
- cuando tu método rara vez se espera de forma síncrona
- cuando quienes lo consumen van a almacenar o volver a esperar el resultado
- cuando la simplicidad vale más que la micro-optimización

---

## 7. Un ejemplo práctico con ambos enfoques

### Usando Task (recomendado para la mayoría de escenarios)

```csharp
public Task<User> GetUserAsync(Guid id)
{
    return _database.LoadUserAsync(id);
}
```

Claro, seguro, convencional.

### Usando ValueTask (cuando los datos suelen estar en caché)

```csharp
public ValueTask<User> GetUserAsync(Guid id)
{
    if (_cache.TryGetValue(id, out var user))
    {
        return new ValueTask<User>(user);
    }

    return new ValueTask<User>(_database.LoadUserAsync(id));
}
```

Evita la asignación en la ruta síncrona.

---

## 8. La regla del 90%

Una regla popular entre los ingenieros de rendimiento de .NET:

**Usa ValueTask solo si tu método devuelve el resultado de forma síncrona al menos el 90% de las veces y tienes benchmarks que demuestran que la asignación es un cuello de botella.**

Esta sola regla evita la mayoría de los usos incorrectos de `ValueTask`.

---

## 9. Conclusión

`ValueTask` es una herramienta potente para aplicaciones .NET de alto rendimiento, pero a menudo se malinterpreta y se usa mal. Para la mayoría de desarrolladores y la mayoría de APIs, `Task` sigue siendo la mejor opción:
- más simple
- más segura
- más fácil de razonar
- adecuada para casi cualquier carga de trabajo

Usa `ValueTask` solo cuando las mediciones de rendimiento lo justifiquen, y cuando entiendas sus limitaciones.

Ahora tienes un marco claro y fiable para decidir entre `Task` y `ValueTask` en tus propias aplicaciones.

---
