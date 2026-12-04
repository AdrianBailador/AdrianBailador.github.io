---
title: "Task vs ValueTask en C#"
summary: "Un guide clair et pratique pour comprendre Task face à ValueTask en .NET, avec des benchmarks, des exemples, des règles pratiques et des recommandations concrètes."
date: "2025-11-15"
tags: ["dotnet", "csharp", "async", "performance", "valuetask"]
---

![Task vs ValueTask in C# – par Adrian Bailador Panero](TaskValueTask.png)

La programmation asynchrone est un élément central des applications .NET modernes. Mais lorsqu'il s'agit de code sensible aux performances, les développeurs sont souvent confrontés à une question difficile :

**Faut-il retourner `Task` ou `ValueTask` ?**

À première vue, la différence semble triviale. En réalité, un mauvais choix peut entraîner des allocations inutiles, une baisse du débit et des bugs subtils. Cet article propose une explication pratique et concrète, avec des règles claires à appliquer dans vos propres applications.

---

## 1. Quel problème résout `ValueTask` ?

Chaque fois qu'une méthode retourne un `Task`, .NET alloue un objet sur le tas (heap).
Pour la plupart des applications, ce coût est négligeable.

Mais dans les scénarios à haute performance — où la même méthode asynchrone peut être invoquée des millions de fois — ces allocations s'accumulent et deviennent coûteuses.

`ValueTask<T>` résout ce problème en étant un **type valeur (`struct`)**, ce qui permet à .NET d'éviter d'allouer un objet sur le tas lorsque le résultat est déjà disponible de manière synchrone.

---

## 2. Différences clés entre Task et ValueTask

| Caractéristique | Task | ValueTask |
|--------|------|-----------|
| Type | Type référence | Type valeur |
| Allocation sur le tas | Toujours | Évitée si complété de manière synchrone |
| Peut être attendu (await) plusieurs fois | Oui | Non |
| Sûr à stocker et réutiliser | Oui | Non |
| Prend en charge le pooling | Oui | Non (mais peut encapsuler des Tasks poolés) |
| Scénarios idéaux | Code asynchrone général, opérations d'E/S | Hot paths, chemins rapides synchrones |
| Complexité | Faible | Plus élevée |

---

## 3. Exemple : un bon cas d'usage pour `ValueTask`

Voici l'exemple classique d'une méthode qui retourne fréquemment un résultat de manière synchrone depuis un cache :

```csharp
public ValueTask<string> GetItemAsync(string key)
{
    if (_cache.TryGetValue(key, out var value))
    {
        return new ValueTask<string>(value); // Aucune allocation
    }

    return new ValueTask<string>(LoadFromDatabaseAsync(key));
}
```

Si `LoadFromDatabaseAsync` n'est appelée que rarement, `ValueTask` réduit considérablement le nombre d'allocations sur le tas.

---

## 4. Un mauvais cas d'usage pour ValueTask

Utilisez `ValueTask` de manière incorrecte, et vous risquez d'introduire des bugs subtils (et coûteux) :

```csharp
ValueTask<int> result = GetCachedValueAsync();

var a = await result;
var b = await result; // Non autorisé — un ValueTask ne peut être attendu (await) qu'une seule fois
```

Avec `Task`, c'est parfaitement sûr.

---

## 5. Considérations de performance

### Quand ValueTask fait gagner du temps

`ValueTask` est pertinent quand :
- votre méthode retourne un résultat de manière synchrone au moins 80 à 90 % du temps
- la méthode est appelée très fréquemment (plusieurs centaines de milliers d'appels ou plus)
- vous êtes dans un hot path tel que des parsers, des décodeurs de protocole, des bibliothèques de bas niveau ou des API à haut débit

Supprimer des millions d'allocations par seconde peut produire des gains mesurables.

### Quand ValueTask aggrave les choses

Utiliser `ValueTask` de manière incorrecte peut introduire :
- des copies supplémentaires (car c'est un struct)
- davantage d'instructions IL
- une complexité accrue pour les consommateurs
- le risque de bugs liés au double await
- du boxing inutile dans les scénarios génériques

Pour la plupart des applications, ces coûts l'emportent sur tout bénéfice.

---

## 6. Recommandations concrètes

### Utilisez Task par défaut

C'est plus simple, plus sûr, et parfaitement adapté à la grande majorité des applications .NET.

### N'utilisez ValueTask que lorsque :
- vous avez mesuré que l'allocation de Task constitue un goulot d'étranglement
- votre méthode se termine souvent de manière synchrone
- votre code fait partie d'un sous-système à haute performance

### Évitez ValueTask
- dans les API publiques (sauf nécessité réelle)
- lorsque votre méthode est rarement attendue de manière synchrone
- lorsque les consommateurs vont stocker ou réattendre le résultat
- lorsque la simplicité prime sur la micro-optimisation

---

## 7. Un exemple pratique avec les deux approches

### Avec Task (recommandé dans la plupart des scénarios)

```csharp
public Task<User> GetUserAsync(Guid id)
{
    return _database.LoadUserAsync(id);
}
```

Clair, sûr, conventionnel.

### Avec ValueTask (quand les données sont souvent en cache)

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

Évite l'allocation sur le chemin synchrone.

---

## 8. La règle des 90 %

Une règle répandue parmi les ingénieurs performance .NET :

**N'utilisez ValueTask que si votre méthode retourne un résultat de manière synchrone au moins 90 % du temps et que vous disposez de benchmarks prouvant que l'allocation est un goulot d'étranglement.**

Cette seule règle évite la plupart des usages incorrects de `ValueTask`.

---

## 9. Conclusion

`ValueTask` est un outil puissant pour les applications .NET à haute performance, mais il est souvent mal compris et mal utilisé. Pour la plupart des développeurs et la plupart des API, `Task` reste le meilleur choix :
- plus simple
- plus sûr
- plus facile à raisonner
- adapté à presque toutes les charges de travail

N'utilisez `ValueTask` que lorsque les mesures de performance le justifient, et lorsque vous en comprenez les limites.

Vous disposez désormais d'un cadre clair et fiable pour choisir entre `Task` et `ValueTask` dans vos propres applications.

---
