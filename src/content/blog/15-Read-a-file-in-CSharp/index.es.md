---
title: "Cómo leer un archivo en C#: métodos rápidos y eficientes"
summary: "Leer archivos es una habilidad fundamental en C#, y conocer el método adecuado puede mejorar tanto el rendimiento como la legibilidad. Este artículo explora las distintas formas de leer archivos de texto, desde las más simples hasta las más eficientes, con ejemplos de código prácticos y recomendaciones."
date: "2025-05-11"
tags: ["ASP.NET Core", ".NET", "C#"]
---
![Read](read.png)

---

## Tabla de contenidos

1. [ReadAllText – La forma más rápida](#1-readalltext--la-forma-más-rápida)
2. [ReadAllLines – Línea a línea de forma sencilla](#2-readalllines--línea-a-línea-de-forma-sencilla)
3. [ReadLines – Lo mejor para archivos grandes](#3-readlines--lo-mejor-para-archivos-grandes)
4. [StreamReader – Control total](#4-streamreader--control-total)
5. [Lectura asíncrona](#5-lectura-asíncrona)
6. [Ejemplo de benchmark](#6-ejemplo-de-benchmark)
7. [Consideraciones sobre la codificación](#7-consideraciones-sobre-la-codificación)
8. [Comprobación de existencia del archivo](#8-comprobación-de-existencia-del-archivo)
9. [Resumen comparativo](#9-resumen-comparativo)
10. [Ejemplo en GitHub](#10-ejemplo-en-github)
11. [Preguntas frecuentes (FAQ)](#11-preguntas-frecuentes-faq)

---

## 1. ReadAllText – La forma más rápida

```csharp
string content = File.ReadAllText("example.txt");
Console.WriteLine(content);
```

Ideal para archivos pequeños cuando necesitas todo el contenido de una vez.

---

## 2. ReadAllLines – Línea a línea de forma sencilla

```csharp
string[] lines = File.ReadAllLines("example.txt");
foreach (var line in lines)
{
    Console.WriteLine(line);
}
```

Ideal cuando procesas líneas individuales pero el tamaño del archivo es moderado.

---

## 3. ReadLines – Lo mejor para archivos grandes

```csharp
foreach (var line in File.ReadLines("example.txt"))
{
    Console.WriteLine(line);
}
```

Este método usa evaluación perezosa, lo que lo hace eficiente en memoria para archivos grandes.

---

## 4. StreamReader – Control total

```csharp
using (var reader = new StreamReader("example.txt", Encoding.UTF8))
{
    string? line;
    while ((line = reader.ReadLine()) != null)
    {
        Console.WriteLine(line);
    }
}
```

Úsalo cuando necesites especificar la codificación o implementar lógica personalizada para cada línea.

---

## 5. Lectura asíncrona

Leer un archivo completo de forma asíncrona:

```csharp
string content = await File.ReadAllTextAsync("example.txt");
Console.WriteLine(content);
```

Para lectura asíncrona línea a línea:

```csharp
await foreach (var line in ReadLinesAsync("example.txt"))
{
    Console.WriteLine(line);
}

async IAsyncEnumerable<string> ReadLinesAsync(string path)
{
    using var reader = new StreamReader(path);
    while (await reader.ReadLineAsync() is { } line)
    {
        yield return line;
    }
}
```

Recomendado para aplicaciones GUI o servidores web donde bloquear no es deseable.

---

## 6. Ejemplo de benchmark

```csharp
var sw = Stopwatch.StartNew();
string content = File.ReadAllText("example.txt");
sw.Stop();
Console.WriteLine($"Elapsed time: {sw.ElapsedMilliseconds} ms");
```

Usa un código similar para comparar distintos métodos de lectura en tu entorno.

---

## 7. Consideraciones sobre la codificación

Para especificar una codificación concreta:

```csharp
string content = File.ReadAllText("example.txt", Encoding.GetEncoding("Windows-1252"));
```

Codificaciones útiles incluyen:

* `Encoding.UTF8` (por defecto)
* `Encoding.Unicode` (UTF-16)
* `Encoding.ASCII`
* `Encoding.GetEncoding("ISO-8859-1")`

---

## 8. Comprobación de existencia del archivo

Comprueba siempre si el archivo existe para evitar excepciones:

```csharp
if (!File.Exists("example.txt"))
{
    Console.WriteLine("File not found.");
    return;
}
```

---

## 9. Resumen comparativo

| Método               | Mejor para            | Uso de memoria | Async | Perezoso |
| -------------------- | ------------------- | ---------- | ----- | ---- |
| ReadAllText          | Archivos pequeños         | Alto       | Sí   | No   |
| ReadAllLines         | Archivos pequeños/medianos  | Alto       | Sí   | No   |
| ReadLines            | Archivos grandes         | Bajo        | No    | Sí  |
| StreamReader         | Control total        | Medio     | Sí   | Sí  |
| ReadAllTextAsync     | Async + archivos pequeños | Alto       | Sí   | No   |
| StreamReader + async | Async + archivos grandes | Bajo        | Sí   | Sí  |

---

## 10. Ejemplo en GitHub

El proyecto de ejemplo completo estará disponible en:

[https://github.com/AdrianBailador/FileReadingDemo](https://github.com/AdrianBailador/FileReadingDemo)

---

## 11. Preguntas frecuentes (FAQ)

### ¿Qué se considera un archivo grande para leer en memoria?

Como regla general:

* Menos de 10 MB: seguro para una lectura completa
* 10–100 MB: usar con precaución
* Más de 100 MB: usar streaming (`ReadLines` o `StreamReader`)

### ¿Cómo leer un archivo CSV en C#?

Para un parsing de CSV sencillo:

```csharp
foreach (var line in File.ReadLines("data.csv"))
{
    var fields = line.Split(',');
    Console.WriteLine($"Name: {fields[0]}, Age: {fields[1]}");
}
```

Para archivos CSV complejos, usa una librería como [CsvHelper](https://joshclose.github.io/CsvHelper/).

### ¿Cómo comprobar si un archivo existe antes de leerlo en C#?

Usa `File.Exists`:

```csharp
if (!File.Exists("example.txt"))
{
    Console.WriteLine("The file does not exist.");
    return;
}
```

---
