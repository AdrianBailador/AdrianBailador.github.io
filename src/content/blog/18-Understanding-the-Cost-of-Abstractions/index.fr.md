---
title: "Comprendre le coût des abstractions en .NET"
summary: "Les abstractions rendent notre code élégant et modulaire, mais elles ne sont pas gratuites. Dans cet article, nous explorons comment certaines abstractions courantes en .NET peuvent nuire aux performances si elles sont utilisées sans précaution, et comment éviter leurs coûts cachés."
date: "2025-05-22"
tags: [".NET", "performance", "Abstractions", "Optimisation"]
---

![Abstractions](Abstraction.png)

---

Un code propre n'est pas toujours un code rapide. Si des abstractions comme **LINQ**, les **interfaces** ou l'**injection de dépendances** rendent notre code plus propre et plus facile à maintenir, elles peuvent introduire une surcharge à l'exécution. Et sur les chemins critiques en performance, ces coûts s'accumulent rapidement.

Dans cet article, nous allons voir **comment les abstractions courantes de .NET peuvent dégrader les performances**, explorer quand les utiliser avec précaution, et partager des techniques pour éviter une surcharge inutile.

---

## 🧱 1. LINQ et l'exécution différée

LINQ est incroyablement expressif, mais ce n'est pas toujours le plus efficace, en particulier dans les boucles serrées ou les « hot paths ».

#### ❌ Problème courant : matérialisation et allocations inutiles

```csharp
var filtered = data.Where(x => x.IsActive).ToList();
````

Bien que flexible, le modèle d'exécution différée de LINQ peut entraîner des coûts cachés. L'appel à `.ToList()` ici force une **matérialisation immédiate**, introduisant de nouvelles allocations pour la liste et potentiellement des itérateurs temporaires. Si cette opération est répétée fréquemment sur de grands volumes de données, la surcharge peut devenir significative.

#### ✅ À privilégier : des boucles explicites pour le code critique en performance

```csharp
var filtered = new List<MyItem>();
foreach (var item in data)
{
    if (item.IsActive)
        filtered.Add(item);
}
```

Pour de grands volumes de données ou du code critique en performance, éviter LINQ peut réduire directement les **allocations** et l'**utilisation du CPU**. LINQ est fantastique pour la lisibilité et la composabilité, mais gardez à l'esprit sa surcharge lorsque chaque milliseconde compte.


---

## 👻 2. Interfaces et dispatch virtuel

Les interfaces sont essentielles à une bonne architecture, favorisant le faible couplage et la testabilité. Cependant, elles introduisent un **dispatch virtuel**, qui peut affecter subtilement les performances :

* Cela peut **entraver l'inlining** effectué par le compilateur JIT.
* Cela peut **augmenter les erreurs de prédiction de branchement** du CPU.
* Cela peut **complexifier le profiling et le débogage**.

#### ❌ Abstraction sur le hot path :

```csharp
public interface IProcessor { void Process(); }

public class MyProcessor : IProcessor { /* ... */ }

IProcessor processor = new MyProcessor();
processor.Process(); // Appel virtuel
```

#### ✅ Alternative : utiliser des types concrets ou un `readonly struct`

```csharp
public readonly struct FastProcessor
{
    public void Process() { /* logique rapide */ }
}

var processor = new FastProcessor(); // Type valeur, sans dispatch virtuel
processor.Process();
```

Utiliser un `readonly struct` pour des types petits et fréquemment utilisés permet au JIT d'appliquer des optimisations plus agressives.


---

## ⏳ 3. La surcharge d'Async/Await

`async`/`await` simplifie la programmation asynchrone, mais introduit des **machines à états**, des **allocations sur le tas (heap)** et la **capture du contexte de synchronisation**.

#### ❌ Surcharge dans du code fréquemment appelé :

```csharp
public async Task<int> GetDataAsync()
{
    await Task.Delay(100);
    return 42;
}
```

#### ✅ Utiliser `ValueTask<T>` pour le sync-over-async :

```csharp
public ValueTask<int> GetDataAsync()
{
    return new ValueTask<int>(42);
}
```


---

## 💉 4. L'abus de l'injection de dépendances

La DI est puissante, mais peut introduire une **surcharge de résolution**, un **démarrage lent** et une **instanciation inutile de services**.

#### ❌ Enregistrement de service coûteux :

```csharp
services.AddScoped<IMyService, HeavyService>();
```

#### ✅ Optimiser avec `Lazy<T>` ou l'injection par factory :

```csharp
services.AddSingleton<Lazy<IHeavyService>>(provider =>
{
    return new Lazy<IHeavyService>(() =>
        new HeavyService(provider.GetRequiredService<ILogger>()));
});
```


---

## 🔍 5. Benchmarker et profiler — ne devinez pas

La règle la plus importante en optimisation des performances : **mesurez avant d'optimiser**.

#### 🛠️ Outils recommandés

* [BenchmarkDotNet](https://github.com/dotnet/BenchmarkDotNet)
* [dotnet-trace](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace)
* [PerfView](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/administration/monitor-use-perfview-collect-event-trace-data)
* [Visual Studio Profiler](https://learn.microsoft.com/en-us/visualstudio/profiling/?view=vs-2022)

#### 📊 Exemple de benchmark :

```csharp
[MemoryDiagnoser]
public class LinqVsLoopBenchmarks
{
    private List<MyItem> _data;

    [GlobalSetup]
    public void Setup()
    {
        _data = Enumerable.Range(0, 1000)
                          .Select(i => new MyItem { Id = i, Flag = i % 2 == 0 })
                          .ToList();
    }

    [Benchmark]
    public List<MyItem> WithLINQ() =>
        _data.Where(x => x.Flag).ToList();

    [Benchmark]
    public List<MyItem> WithLoop()
    {
        var result = new List<MyItem>();
        foreach (var item in _data)
        {
            if (item.Flag)
                result.Add(item);
        }
        return result;
    }
}

public class MyItem { public int Id { get; set; } public bool Flag { get; set; } }
```

---

## 📋 Tableau récapitulatif

| Abstraction                     | Risque courant                                    | Optimisation recommandée                                                             |
| ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| **LINQ**                          | Allocations, exécution différée                        | Utilisez des boucles explicites dans les hot paths.                                       |
| **Interfaces**                    | Surcharge du dispatch virtuel                           | Préférez des types concrets ou un `readonly struct` quand c'est possible.                 |
| **Async/Await**                   | Pression sur le GC, allocation de machine à états       | Utilisez `ValueTask<T>` si les résultats sont souvent disponibles de façon synchrone.     |
| **Injection de dépendances**      | Surcharge de résolution                                 | Utilisez `Lazy<T>`, des méthodes factory, et les bons lifetimes (Scoped/Singleton).        |

---

## ✅ Liste de contrôle des performances

* Utilisez-vous **LINQ dans des hot paths** où la performance est critique ?
* Les **appels virtuels/d'interface** affectent-ils l'inlining dans des boucles serrées ?
* Pourriez-vous utiliser **`ValueTask<T>`** pour réduire la surcharge d'`async` ?
* Vos **services DI ont-ils le bon lifetime** et ne sont-ils pas surutilisés ?
* Avez-vous **benchmarké et profilé** avec des charges de travail réelles ?

---

## 🔚 Conclusion

Les abstractions rendent le code gérable — mais elles ne sont pas gratuites. Dans des scénarios sensibles à la performance, les coûts cachés d'une conception élégante peuvent être significatifs.

L'optimisation ne consiste pas à éviter les abstractions, mais à **comprendre leurs compromis (trade-offs)** et à les utiliser **de manière intentionnelle**. Écrivez du code propre, mesurez son impact, et optimisez seulement ce qui compte vraiment.



---


