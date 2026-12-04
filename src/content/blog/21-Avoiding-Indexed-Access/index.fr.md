---
title: "Éviter l'accès indexé en .NET : des alternatives plus sûres et plus rapides pour le code de production"
summary: "Accéder aux éléments par index est rapide mais risqué dans du code de production en .NET. Découvrez des alternatives plus sûres et plus expressives pour éviter les exceptions à l'exécution, la logique fragile et les intentions peu claires. Inclut des benchmarks, des exemples concrets et un diagramme."
date: "2025-06-04"
tags: [".NET", "performance", "Best Practices", "Code Quality", "C#", "BenchmarkDotNet"]
---



![Éviter l'accès indexé en .NET – par Adrián Bailador Panero](avoid.png)

---



Accéder aux éléments par index est un schéma courant en .NET, en particulier lorsqu'on travaille avec des tableaux ou des listes. Cependant, utilisé sans précaution dans du code de production, cela peut entraîner des exceptions à l'exécution, une logique fragile et une mauvaise lisibilité. Cet article explique pourquoi éviter l'accès direct par index permet d'obtenir des applications .NET plus sûres et plus faciles à maintenir, et quelles alternatives utiliser à la place.

---

## Un scénario réel

« Notre liste déroulante s'est cassée en production. Les clients ne pouvaient plus sélectionner l'option par défaut, et les tickets de support se sont multipliés. La raison ? Un développeur accédait à `options[2]`, en supposant que le troisième élément était toujours celui par défaut. Ce n'était plus le cas. »

L'accès par index semble simple... jusqu'à ce que des données réelles ou des changements d'interface en révèlent la fragilité.

---

## Pourquoi l'accès par index peut être dangereux

### 1. Risque d'exceptions à l'exécution

Accéder à des éléments sans valider l'index peut provoquer une `IndexOutOfRangeException` ou une `ArgumentOutOfRangeException`.

```csharp
var items = new List<string>();
var first = items[0]; // Lève une exception si la liste est vide
```

### 2. Logique fragile fondée sur des suppositions implicites

En utilisant un index, vous supposez un ordre fixe ou un nombre garanti d'éléments, ce qui peut facilement évoluer avec le temps.

### 3. Lisibilité et intention insuffisantes

Un accès comme `orders[3]` ne traduit pas l'intention de cet élément. Qu'y a-t-il à l'index 3 ? Pourquoi 3 ?

---

## Des alternatives plus sûres et plus expressives

### Utiliser les méthodes LINQ

```csharp
var customer = customers.FirstOrDefault(c => c.Id == targetId);
```

C'est plus sûr et plus expressif que d'utiliser un index lorsque la position n'est pas garantie.

### Utiliser `ElementAtOrDefault`

```csharp
var item = items.ElementAtOrDefault(2);
```

Cela évite les exceptions et retourne `default(T)` si l'index est hors limites.

### Valider l'index si c'est absolument nécessaire

```csharp
if (items.Count > 2)
{
    var safeItem = items[2];
}
```

Toujours fragile, mais plus sûr qu'un accès à l'aveugle.

### Préférer `foreach` à un `for` indexé

```csharp
foreach (var item in items)
{
    Process(item);
}
```

Cela évite les problèmes de bornes incorrectes et améliore la lisibilité.

### Encapsuler la logique d'indexation

```csharp
public Customer GetPreferredCustomer() => customers.FirstOrDefault(c => c.IsPreferred);
```

L'encapsulation rend votre code plus expressif et moins sujet aux erreurs.

---

## Quand l'accès par index est justifié

Il existe des cas légitimes où l'accès par index est efficace et approprié :

* Code critique en termes de performance (p. ex. algorithmes numériques, traitement de grands volumes de données)
* Accès à des tableaux ou des spans dans des boucles serrées
* Lorsque la plage a déjà été validée
* Utilisation de `Span<T>` ou `Memory<T>`, où les limites sont contrôlées

Exemple :

```csharp
Span<byte> buffer = stackalloc byte[1024];
for (int i = 0; i < buffer.Length; i++)
{
    buffer[i] = 0xFF;
}
```

---

## Benchmarks : index contre alternatives plus sûres

À l'aide de [BenchmarkDotNet](https://benchmarkdotnet.org/), nous avons comparé l'accès par index et les méthodes LINQ. Les benchmarks ont été exécutés avec .NET 8 en mode Release, sur un environnement Windows x64.

```csharp
[Benchmark]
public string Indexed() => items[3];

[Benchmark]
public string ElementAt() => items.ElementAt(3);

[Benchmark]
public string FirstOrDefault() => items.FirstOrDefault(x => x == "target");
```

### Résultats (exemple simplifié)

* `items[3]`: **0.5 ns**
* `ElementAt(3)`: **5.1 ns**
* `FirstOrDefault`: **15.3 ns**

**Conclusion :** l'accès direct est plus rapide, mais dans la plupart des applications métier, la sécurité et la clarté pèsent plus lourd que quelques nanosecondes gagnées.

---

## Exemple réel : logique d'interface fragile

```csharp
// Mauvais : suppose un ordre fixe dans une liste déroulante
var selected = options[2];

// Mieux :
var selected = options.FirstOrDefault(o => o.IsDefault);
```

Utiliser un index suppose que `options` ne changera jamais d'ordre — un pari risqué en production.

---

## Résumé visuel

![Diagramme](diagram.png)


---

## Conclusion

Éviter l'accès direct par index en .NET améliore la sécurité, la lisibilité et la maintenabilité de votre code. Même s'il a sa place dans du code critique en performance ou fortement algorithmique, la plupart des applications métier tirent davantage profit d'alternatives expressives et validées.


