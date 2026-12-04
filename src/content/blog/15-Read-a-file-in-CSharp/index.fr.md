---
title: "Comment lire un fichier en C# : méthodes rapides et efficaces"
summary: "Lire des fichiers est une compétence fondamentale en C#, et connaître la bonne méthode peut améliorer à la fois la performance et la lisibilité. Cet article explore différentes façons de lire des fichiers texte, des plus simples aux plus efficaces, avec des exemples de code pratiques et des conseils."
date: "2025-05-11"
tags: ["ASP.NET Core", ".NET", "C#"]
---
![Read](read.png)

---

## Table des matières

1. [ReadAllText – La méthode la plus rapide](#1-readalltext--la-méthode-la-plus-rapide)
2. [ReadAllLines – Ligne par ligne, simplement](#2-readalllines--ligne-par-ligne-simplement)
3. [ReadLines – Idéal pour les gros fichiers](#3-readlines--idéal-pour-les-gros-fichiers)
4. [StreamReader – Contrôle total](#4-streamreader--contrôle-total)
5. [Lecture asynchrone](#5-lecture-asynchrone)
6. [Exemple de benchmark](#6-exemple-de-benchmark)
7. [Considérations d'encodage](#7-considérations-dencodage)
8. [Vérification de l'existence du fichier](#8-vérification-de-lexistence-du-fichier)
9. [Résumé comparatif](#9-résumé-comparatif)
10. [Exemple GitHub](#10-exemple-github)
11. [Questions fréquentes (FAQ)](#11-questions-fréquentes-faq)

---

## 1. ReadAllText – La méthode la plus rapide

```csharp
string content = File.ReadAllText("example.txt");
Console.WriteLine(content);
```

Idéal pour les petits fichiers quand vous avez besoin de tout le contenu d'un coup.

---

## 2. ReadAllLines – Ligne par ligne, simplement

```csharp
string[] lines = File.ReadAllLines("example.txt");
foreach (var line in lines)
{
    Console.WriteLine(line);
}
```

Idéal quand vous traitez des lignes individuelles mais que la taille du fichier reste modérée.

---

## 3. ReadLines – Idéal pour les gros fichiers

```csharp
foreach (var line in File.ReadLines("example.txt"))
{
    Console.WriteLine(line);
}
```

Cette méthode utilise une évaluation paresseuse, ce qui la rend économe en mémoire pour les gros fichiers.

---

## 4. StreamReader – Contrôle total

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

À utiliser quand vous devez spécifier un encodage ou implémenter une logique personnalisée pour chaque ligne.

---

## 5. Lecture asynchrone

Lire un fichier entier de façon asynchrone :

```csharp
string content = await File.ReadAllTextAsync("example.txt");
Console.WriteLine(content);
```

Pour une lecture asynchrone ligne par ligne :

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

Recommandé pour les applications GUI ou les serveurs web où le blocage n'est pas souhaitable.

---

## 6. Exemple de benchmark

```csharp
var sw = Stopwatch.StartNew();
string content = File.ReadAllText("example.txt");
sw.Stop();
Console.WriteLine($"Elapsed time: {sw.ElapsedMilliseconds} ms");
```

Utilisez un code similaire pour comparer différentes méthodes de lecture dans votre environnement.

---

## 7. Considérations d'encodage

Pour spécifier un encodage particulier :

```csharp
string content = File.ReadAllText("example.txt", Encoding.GetEncoding("Windows-1252"));
```

Encodages utiles :

* `Encoding.UTF8` (par défaut)
* `Encoding.Unicode` (UTF-16)
* `Encoding.ASCII`
* `Encoding.GetEncoding("ISO-8859-1")`

---

## 8. Vérification de l'existence du fichier

Vérifiez toujours que le fichier existe pour éviter les exceptions :

```csharp
if (!File.Exists("example.txt"))
{
    Console.WriteLine("File not found.");
    return;
}
```

---

## 9. Résumé comparatif

| Méthode               | Idéal pour            | Usage mémoire | Async | Paresseux |
| -------------------- | ------------------- | ---------- | ----- | ---- |
| ReadAllText          | Petits fichiers         | Élevé       | Oui   | Non   |
| ReadAllLines         | Fichiers petits/moyens  | Élevé       | Oui   | Non   |
| ReadLines            | Gros fichiers         | Faible        | Non    | Oui  |
| StreamReader         | Contrôle total        | Moyen     | Oui   | Oui  |
| ReadAllTextAsync     | Async + petits fichiers | Élevé       | Oui   | Non   |
| StreamReader + async | Async + gros fichiers | Faible        | Oui   | Oui  |

---

## 10. Exemple GitHub

Le projet d'exemple complet sera disponible à :

[https://github.com/AdrianBailador/FileReadingDemo](https://github.com/AdrianBailador/FileReadingDemo)

---

## 11. Questions fréquentes (FAQ)

### Qu'est-ce qu'on considère comme un gros fichier à charger en mémoire ?

Règle générale :

* Moins de 10 Mo : lecture complète sans risque
* 10–100 Mo : à utiliser avec précaution
* Plus de 100 Mo : utiliser le streaming (`ReadLines` ou `StreamReader`)

### Comment lire un fichier CSV en C# ?

Pour un parsing CSV simple :

```csharp
foreach (var line in File.ReadLines("data.csv"))
{
    var fields = line.Split(',');
    Console.WriteLine($"Name: {fields[0]}, Age: {fields[1]}");
}
```

Pour des fichiers CSV complexes, utilisez une bibliothèque comme [CsvHelper](https://joshclose.github.io/CsvHelper/).

### Comment vérifier qu'un fichier existe avant de le lire en C# ?

Utilisez `File.Exists` :

```csharp
if (!File.Exists("example.txt"))
{
    Console.WriteLine("The file does not exist.");
    return;
}
```

---
