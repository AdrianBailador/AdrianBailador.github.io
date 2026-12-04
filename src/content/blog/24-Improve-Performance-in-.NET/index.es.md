---
title: "Cómo medir y mejorar el rendimiento en .NET"
summary: "Una guía práctica para diagnosticar y optimizar aplicaciones .NET en entornos reales. Aprende qué medir, qué herramientas usar y las mejores prácticas para que tus aplicaciones .NET sean más rápidas, predecibles y resilientes."
date: "2025-06-21"
tags: [".NET", "performance", "optimization", "Diagnostics", "C#"]
---



![How to Measure and Improve Performance in .NET – by Adrián Bailador Panero](Improve.png)


---

# Cómo medir y mejorar el rendimiento en .NET

Una guía práctica para diagnosticar y optimizar aplicaciones .NET en entornos reales.

---

## Introducción

El rendimiento no es un añadido de última hora: es una necesidad. A medida que las aplicaciones .NET evolucionan e incorporan nuevas funcionalidades, la eficiencia tiende a degradarse, afectando a la experiencia de usuario y a los costes operativos.

Este artículo cubre:

* Qué medir en .NET y por qué
* Herramientas para diagnosticar cuellos de botella
* Patrones y buenas prácticas para mejorar el rendimiento
* Anti-patrones habituales que evitar

---

## El flujo de diagnóstico

Antes de hacer cambios, sigue un enfoque estructurado:

![The Diagnosis Workflow](Diagnosis.png)


---

## Qué medir en .NET

Céntrate en las métricas que realmente importan:

1. **Tiempo de respuesta** de las operaciones clave (endpoints de la API, comandos críticos)
2. **Uso de memoria y GC** (especialmente en servicios de larga duración)
3. **Uso de CPU** (hilos saturados, paralelismo excesivo)
4. **Latencia de base de datos y servicios externos**
5. **Throughput** (peticiones por segundo)

---

## Herramientas de medición

* **dotnet-counters**:
  `dotnet-counters monitor -p <PID>`

* **dotnet-trace**:
  `dotnet-trace collect -p <PID> --providers Microsoft-DotNETCore-SampleProfiler`

* **BenchmarkDotNet** (para medir métodos críticos):

  ```csharp
  [MemoryDiagnoser]
  public class MyBenchmark
  {
      [Benchmark]
      public void DoWork() => /* logic */;
  }
  ```

* **Application Insights / OpenTelemetry**: aporta visibilidad de extremo a extremo en entornos de producción.

* **PerfView**: herramienta avanzada para diagnosticar hotspots de CPU y presión del GC.

---

## Qué mejorar en .NET

### 1. Evita asignaciones innecesarias

Sustituye `List<T>` por `Span<T>` al procesar secuencias intensivas.
Usa `StringBuilder` para concatenar en bucles críticos.

**Antes:**

```csharp
string result = "";  
foreach (var item in items) result += item.ToString();
```

**Después:**

```csharp
var sb = new StringBuilder();
foreach (var item in items) sb.Append(item);
string result = sb.ToString();
```

---

### 2. Elige las estructuras de datos adecuadas

Usa `Dictionary` para búsquedas frecuentes y `ArrayPool<T>` para buffers temporales.

---

### 3. Reduce las operaciones de I/O bloqueantes

Sustituye las llamadas bloqueantes por sus versiones asíncronas y cachea los datos usados con frecuencia para reducir peticiones externas.

---

### 4. Perfila para eliminar hotspots

Usa herramientas de profiling para detectar:

* Métodos con tiempos de ejecución elevados
* Consultas a base de datos sin índices
* Serialización y deserialización costosas

---

### 5. Evalúa las dependencias externas

Revisa las llamadas REST y las peticiones externas. ¿Alguna puede sustituirse por caché o almacenamiento en memoria? ¿Puede reducirse su frecuencia?

---

## Anti-patrones habituales

* Optimización prematura: mide primero, optimiza después.
* Caché excesiva: puede provocar inconsistencias y desperdiciar memoria.
* Profiling en entornos de producción: puede degradar el rendimiento si se hace sin cuidado.

---

## Caso de estudio

Una aplicación de e-commerce sufrió tiempos de respuesta crecientes al pasar de 100 a 1.000 peticiones por segundo. El diagnóstico reveló:

* Serialización JSON costosa
* Consultas a base de datos sin índices

Tras aplicar:

* Mejoras de serialización usando `System.Text.Json`
* Adición de índices en la base de datos

Resultados:

* Los tiempos de respuesta medios bajaron de 450 ms a 130 ms (71%)
* Menor presión sobre el GC

---

## Buenas prácticas generales

* Mide siempre primero: no adivines.
* Cambia una sola variable a la vez para medir su impacto.
* Mantén cobertura de tests de rendimiento para detectar regresiones.

---

## Referencias para seguir leyendo

* [.NET Profiling Tools (Microsoft)](https://learn.microsoft.com/dotnet/core/diagnostics/)
* [BenchmarkDotNet Documentation](https://benchmarkdotnet.org/)
* [System.Text.Json Best Practices](https://learn.microsoft.com/dotnet/standard/serialization/system-text-json-overview)

---

## Conclusión

Medir y mejorar el rendimiento en .NET consiste en aplicar un método, usar las herramientas adecuadas y seguir buenas prácticas. Centrándote en mejoras concretas y verificando sus resultados, puedes construir aplicaciones .NET más rápidas, predecibles y resilientes.

---
