---
title: "Les nouveautés de C# 14 : plus de puissance, moins de code"
summary: "L'écosystème .NET continue d'évoluer, et avec la sortie de C# 14 aux côtés de .NET 10, les développeurs disposent désormais d'un nouvel ensemble de fonctionnalités qui rendent le langage encore plus expressif, concis et puissant. Dans cet article, je passe en revue les améliorations clés de cette nouvelle version, avec des exemples clairs et pratiques."
date: "2025-04-25"
tags: [".NET", "C#"]
---

![CSharp 14](CSharp14.png)

---

## 1. Extension Members : au-delà des méthodes d'extension

C# 14 fait passer les méthodes d'extension à un niveau supérieur. Vous pouvez désormais définir des propriétés, des indexeurs et plus encore au sein de blocs `extension`, ce qui vous donne davantage de pouvoir pour enrichir des types existants :

```csharp
public static class EnumerableExtensions
{
    extension<T>(IEnumerable<T> source)
    {
        public bool IsEmpty => !source.Any();
        public T this[int index] => source.Skip(index).First();
    }
}
```

C'est idéal pour encapsuler une logique réutilisable sans toucher au type d'origine.

---

## 2. Affectation conditionnelle nulle améliorée

L'opérateur `??=` bénéficie d'une amélioration : il fonctionne désormais avec des expressions conditionnelles nulles plus complexes :

```csharp
myObject?.Property ??= defaultValue;
```

Une façon propre et élégante d'affecter des valeurs uniquement lorsqu'un élément est nul, sans avoir besoin d'instructions if.

---

## 3. `nameof` prend en charge les types génériques ouverts

Vous pouvez désormais obtenir le nom d'un type générique ouvert à l'aide de `nameof` :

```csharp
nameof(List<>); // Renvoie "List"
```

Très pratique pour le logging, la génération de code ou les scénarios de validation.

---

## 4. Meilleure prise en charge de `Span<T>` et `ReadOnlySpan<T>`

C# 14 étend les conversions implicites entre `Span<T>`, `ReadOnlySpan<T>` et les tableaux (`T[]`), rendant les opérations mémoire à haute performance plus sûres et plus simples à manipuler.

---

## 5. Lambdas avec modificateurs

Les lambdas peuvent désormais utiliser des modificateurs comme `ref`, `out`, `in` ou `scoped` sans avoir besoin de types de paramètres explicites :

```csharp
TryParse<int> parse = (text, out result) => int.TryParse(text, out result);
```

C'est particulièrement utile avec les API qui impliquent des références ou des paramètres de sortie.

---

## 6. Accéder au champ de support des propriétés auto-implémentées avec `field`

Une fonctionnalité subtile mais utile : vous pouvez désormais accéder directement au champ de support (backing field) d'une propriété auto-implémentée :

```csharp
public string Message
{
    get;
    set => field = value ?? throw new ArgumentNullException(nameof(value));
}
```

Cela vous permet d'ajouter une validation sans avoir à déclarer manuellement un champ privé.

---

## 7. Constructeurs et événements partiels

Le concept de membres partiels s'étend : vous pouvez désormais déclarer des **constructeurs partiels** et des **événements partiels**. C'est particulièrement utile dans les scénarios de génération de code ou lorsqu'on travaille avec des classes partiellement générées.

---
