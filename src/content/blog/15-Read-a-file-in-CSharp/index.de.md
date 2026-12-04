---
title: "Datei in C# lesen: schnelle und effiziente Methoden"
summary: "Dateien zu lesen ist eine grundlegende Fähigkeit in C#, und die richtige Methode zu kennen kann sowohl die Performance als auch die Lesbarkeit verbessern. Dieser Artikel untersucht verschiedene Wege, Textdateien zu lesen, von den einfachsten bis zu den effizientesten, mit praktischen Codebeispielen und Hinweisen."
date: "2025-05-11"
tags: ["ASP.NET Core", ".NET", "C#"]
---
![Read](read.png)

---

## Inhaltsverzeichnis

1. [ReadAllText – Der schnellste Weg](#1-readalltext--der-schnellste-weg)
2. [ReadAllLines – Einfach Zeile für Zeile](#2-readalllines--einfach-zeile-für-zeile)
3. [ReadLines – Am besten für große Dateien](#3-readlines--am-besten-für-große-dateien)
4. [StreamReader – Volle Kontrolle](#4-streamreader--volle-kontrolle)
5. [Asynchrones Lesen](#5-asynchrones-lesen)
6. [Benchmark-Beispiel](#6-benchmark-beispiel)
7. [Überlegungen zur Kodierung](#7-überlegungen-zur-kodierung)
8. [Prüfung, ob die Datei existiert](#8-prüfung-ob-die-datei-existiert)
9. [Vergleichsübersicht](#9-vergleichsübersicht)
10. [GitHub-Beispiel](#10-github-beispiel)
11. [Häufig gestellte Fragen (FAQ)](#11-häufig-gestellte-fragen-faq)

---

## 1. ReadAllText – Der schnellste Weg

```csharp
string content = File.ReadAllText("example.txt");
Console.WriteLine(content);
```

Am besten für kleine Dateien, wenn du den gesamten Inhalt auf einmal brauchst.

---

## 2. ReadAllLines – Einfach Zeile für Zeile

```csharp
string[] lines = File.ReadAllLines("example.txt");
foreach (var line in lines)
{
    Console.WriteLine(line);
}
```

Ideal, wenn du einzelne Zeilen verarbeitest, die Dateigröße aber moderat bleibt.

---

## 3. ReadLines – Am besten für große Dateien

```csharp
foreach (var line in File.ReadLines("example.txt"))
{
    Console.WriteLine(line);
}
```

Diese Methode nutzt Lazy Evaluation und ist dadurch speicherschonend bei großen Dateien.

---

## 4. StreamReader – Volle Kontrolle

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

Nutze diese Methode, wenn du eine Kodierung angeben oder eine individuelle Logik pro Zeile implementieren musst.

---

## 5. Asynchrones Lesen

Eine ganze Datei asynchron lesen:

```csharp
string content = await File.ReadAllTextAsync("example.txt");
Console.WriteLine(content);
```

Für asynchrones zeilenweises Lesen:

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

Empfohlen für GUI-Anwendungen oder Webserver, bei denen Blockieren unerwünscht ist.

---

## 6. Benchmark-Beispiel

```csharp
var sw = Stopwatch.StartNew();
string content = File.ReadAllText("example.txt");
sw.Stop();
Console.WriteLine($"Elapsed time: {sw.ElapsedMilliseconds} ms");
```

Verwende ähnlichen Code, um verschiedene Lesemethoden in deiner Umgebung zu vergleichen.

---

## 7. Überlegungen zur Kodierung

Um eine bestimmte Kodierung festzulegen:

```csharp
string content = File.ReadAllText("example.txt", Encoding.GetEncoding("Windows-1252"));
```

Nützliche Kodierungen:

* `Encoding.UTF8` (Standard)
* `Encoding.Unicode` (UTF-16)
* `Encoding.ASCII`
* `Encoding.GetEncoding("ISO-8859-1")`

---

## 8. Prüfung, ob die Datei existiert

Prüfe immer, ob die Datei existiert, um Exceptions zu vermeiden:

```csharp
if (!File.Exists("example.txt"))
{
    Console.WriteLine("File not found.");
    return;
}
```

---

## 9. Vergleichsübersicht

| Methode               | Am besten für            | Speicherverbrauch | Async | Lazy |
| -------------------- | ------------------- | ---------- | ----- | ---- |
| ReadAllText          | Kleine Dateien         | Hoch       | Ja   | Nein   |
| ReadAllLines         | Kleine/mittlere Dateien  | Hoch       | Ja   | Nein   |
| ReadLines            | Große Dateien         | Niedrig        | Nein    | Ja  |
| StreamReader         | Volle Kontrolle        | Mittel     | Ja   | Ja  |
| ReadAllTextAsync     | Async + kleine Dateien | Hoch       | Ja   | Nein   |
| StreamReader + async | Async + große Dateien | Niedrig        | Ja   | Ja  |

---

## 10. GitHub-Beispiel

Das vollständige Beispielprojekt ist verfügbar unter:

[https://github.com/AdrianBailador/FileReadingDemo](https://github.com/AdrianBailador/FileReadingDemo)

---

## 11. Häufig gestellte Fragen (FAQ)

### Was gilt als eine große Datei zum Einlesen in den Speicher?

Als allgemeine Regel:

* Unter 10 MB: sicher für vollständiges Lesen
* 10–100 MB: mit Vorsicht verwenden
* Über 100 MB: Streaming verwenden (`ReadLines` oder `StreamReader`)

### Wie liest man eine CSV-Datei in C#?

Für einfaches CSV-Parsing:

```csharp
foreach (var line in File.ReadLines("data.csv"))
{
    var fields = line.Split(',');
    Console.WriteLine($"Name: {fields[0]}, Age: {fields[1]}");
}
```

Für komplexe CSV-Dateien verwende eine Bibliothek wie [CsvHelper](https://joshclose.github.io/CsvHelper/).

### Wie prüft man in C#, ob eine Datei existiert, bevor man sie liest?

Verwende `File.Exists`:

```csharp
if (!File.Exists("example.txt"))
{
    Console.WriteLine("The file does not exist.");
    return;
}
```

---
