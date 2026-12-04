---
title: "Réduire la pression sur le Garbage Collector (GC) en .NET : patterns et outils pratiques"
summary: "Apprenez à réduire la pression sur le GC dans vos applications .NET grâce aux structs, à ArrayPool<T> et à des patterns mémoire intelligents."
date: "2025-05-14"
tags: [".NET", "performance", "GC", "Memory", "Arraypool"]

---

![GC](GC-presure.png)

---

Dans les applications .NET à haute performance, l'allocation mémoire est une arme à double tranchant. Si le Garbage Collector (GC) facilite la gestion de la mémoire, des allocations négligentes ou excessives peuvent entraîner de sérieux problèmes de performance.

Ce guide explore comment réduire la pression sur le GC en utilisant des patterns mémoire efficaces, notamment `ArrayPool<T>`, les `structs`, et de bonnes pratiques de conception. Vous apprendrez aussi à mesurer l'impact du GC et à éviter les pièges les plus courants.

---

## 🔍 Qu'est-ce que la pression sur le GC ?

La pression sur le GC désigne la charge imposée au Garbage Collector de .NET par les allocations mémoire, en particulier celles d'objets éphémères ou volumineux. Si trop d'objets sont créés puis rapidement abandonnés, ou si de grosses allocations surviennent fréquemment, le GC est contraint de s'exécuter plus souvent et plus longtemps.

Cela peut entraîner :

- Une forte utilisation du CPU.
- Des pauses applicatives (événements « stop-the-world »).
- Des pics de latence dans les API et services.
- Une consommation mémoire accrue due à la fragmentation du tas.

---

## 🧪 Exemple concret (fictif)

Une fintech a construit une API .NET 8 à haut débit traitant des milliers d'événements de données de marché en temps réel par seconde. Malgré des endpoints rapides, des pics de latence ont commencé à apparaître sous charge.

L'investigation a révélé un usage excessif de buffers `new byte[1024]` à chaque requête. Ces allocations temporaires étaient rapidement abandonnées, mais remplissaient rapidement le tas Gen 0, déclenchant des cycles de GC fréquents.

En passant à `ArrayPool<byte>.Shared`, l'équipe a réduit les collectes du GC de plus de 60 %, lissé la latence et réduit l'usage CPU de près de 20 %.

---

## 📊 Code GC-friendly : avant vs après

| ❌ Pattern inefficace                  | ✅ Alternative améliorée                          |
|----------------------------------------|--------------------------------------------------|
| `new byte[1024]` à chaque requête      | `ArrayPool<byte>.Shared.Rent(1024)`              |
| Objets éphémères fréquents           | Pooling ou réutilisation d'objets                          |
| Classes pour des données petites et immuables      | Utiliser `readonly struct`                            |
| Traitement LINQ intensif avec `ToList()`  | Utiliser `foreach` avec énumération paresseuse                |
| Capture de variables dans des lambdas         | Éviter les closures dans les chemins critiques pour la performance     |

---

## 🧠 Pression du GC et gestion de la mémoire

Visualisation de la différence entre allocations directes et mémoire poolée :

![GC Pressure Diagram](GC.png)

---

## 🧱 Utilisez les Structs (types valeur) quand c'est pertinent

Les types valeur en C# (`structs`) sont stockés sur la pile ou inlinés dans d'autres objets, évitant l'allocation sur le tas et le suivi par le GC — **à condition qu'ils soient petits et immuables**.

### ✅ Quand utiliser des structs

- Vous avez besoin d'objets petits et fréquemment utilisés.
- Vous voulez éviter le boxing/unboxing.
- La performance du cache CPU vous importe.

### ⚠️ Quand ne pas les utiliser

- Le struct est volumineux (par ex. >16 octets).
- Il est muté souvent (l'immutabilité est plus sûre).
- Il est utilisé de façon polymorphe (les structs ne peuvent pas hériter).

```csharp
public readonly struct Coordinates
{
    public int X { get; }
    public int Y { get; }

    public Coordinates(int x, int y) => (X, Y) = (x, y);
}
```

---

## ♻️ Utilisez `ArrayPool<T>` pour la réutilisation de buffers

Évitez d'allouer un nouveau tableau à chaque fois. À la place :

```csharp
var pool = ArrayPool<byte>.Shared;
var buffer = pool.Rent(1024);

try
{
    // Utiliser le buffer
}
finally
{
    pool.Return(buffer);
}
```

Cela réduit drastiquement la pression sur le GC dans les opérations gourmandes en buffers (API web, sérialisation, etc.).

---

## 🔥 Évitez les allocations dans les hot paths

Allouer de la mémoire dans des boucles critiques ou des chemins de code sensibles nuit à la performance.

**À éviter** :

* LINQ + `ToList()` dans du code temps réel
* `string.Concat` dans des boucles
* Closures/lambdas capturant des variables locales

**À préférer** :

* `foreach`
* `Span<T>` quand c'est possible
* Pooling explicite

```csharp
foreach (var item in collection)
{
    Process(item);
}
```

---

## 🧩 Design patterns qui réduisent les allocations

* **Object Pooling** : pour les objets coûteux (parsers, buffers).
* **Flyweight** : partager des objets immuables plutôt que de les dupliquer.
* **Factories** : une création centralisée permet la réutilisation ou le pooling.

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

## 📏 Mesurer la pression sur le GC

Utilisez [BenchmarkDotNet](https://benchmarkdotnet.org/) ou `dotnet-counters` pour mesurer l'usage mémoire et les statistiques du GC :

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

Autres outils :

* `dotnet-counters monitor -p <PID>`
* `dotnet-trace`
* `PerfView`

---

## ✅ Conclusion

Réduire la pression sur le GC ne se limite pas à des micro-optimisations — il s'agit d'**écrire un logiciel efficace et stable**. Avec des changements petits et délibérés (structs, pooling, réutilisation basée sur des patterns), vous pouvez prévenir de nombreux problèmes de performance cachés.

Maîtriser le comportement de la mémoire en .NET vous aidera à construire des systèmes qui montent en charge, répondent plus vite et coûtent moins cher à exploiter en production.

---

## 🔗 Ressources

* [ArrayPool<T> Documentation](https://learn.microsoft.com/en-us/dotnet/api/system.buffers.arraypool-1)
* [BenchmarkDotNet](https://benchmarkdotnet.org/)
* [Understanding .NET GC](https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/)
* [Performance Best Practices in .NET](https://learn.microsoft.com/en-us/dotnet/core/performance/)
* [GitHub Code Examples](https://github.com/AdrianBailador/GCPressureDemo/tree/main)

---
