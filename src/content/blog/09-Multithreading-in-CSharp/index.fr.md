---
title: "Multithreading en C#"
summary: "Le Multithreading en C# peut sembler intimidant au premier abord, mais une fois qu'on en maîtrise les bases, il devient un super-pouvoir pour écrire des applications réactives, efficaces et modernes. Que vous construisiez une interface qui ne doit jamais se figer ou que vous gériez du travail lourd en arrière-plan dans un service backend, le multithreading peut vous aider."
date: "April 15 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
- Multithreading

---
![Multithreading en C#](multi.png)


Voyons ensemble ce que c'est, comment ça fonctionne, et comment l'utiliser, sans se perdre dans le jargon.

---

## Qu'est-ce que le Multitasking ?

Pensez au multitasking comme à la façon dont votre ordinateur fait plusieurs choses en même temps : jouer de la musique, télécharger un fichier et vous laisser naviguer sur le web, tout cela simultanément. Plutôt normal aujourd'hui, non ?

En arrière-plan, le système d'exploitation bascule rapidement entre différentes tâches grâce à des techniques comme le **time-slicing** et le **context switching**, donnant l'impression que tout s'exécute en parallèle.

---

## Que sont les Processes et les Threads ?

Avant de plonger dans le code, il est utile de comprendre ce qui se passe réellement en coulisses :

- Un **process** est essentiellement une instance d'une application en cours d'exécution. Il possède sa propre mémoire et ses propres ressources.
- Un **thread** est une unité de travail plus petite *au sein* d'un process. Les threads peuvent exécuter du code indépendamment, mais partagent la même mémoire.

Cette mémoire partagée entre threads est ce qui les rend puissants, et c'est aussi ce qui complique les choses si l'on n'est pas prudent.


---

## Pourquoi le Multithreading ?

Si votre application ne fait qu'une seule chose à la fois, vous allez rencontrer des problèmes. Imaginez une interface qui se figure chaque fois qu'elle charge des données ou effectue un calcul. Personne ne veut ça.

### Les problèmes des applications mono-thread
- L'interface ne répond plus
- Vous ne tirez pas pleinement parti des CPU multicœurs
- Les utilisateurs se frustrent, et partent

### Ce que résout le Multithreading
- Vous pouvez garder une interface fluide tout en effectuant du travail en arrière-plan
- Vous pouvez exécuter plusieurs opérations en parallèle
- Vous pouvez mieux faire évoluer les tâches sur le matériel moderne

---

## Un exemple simple avec `Thread`

Voici un exemple classique pour illustrer le fonctionnement des threads en C# :

```csharp
using System;
using System.Threading;

class Program
{
    static void PrintNumbers()
    {
        for (int i = 1; i <= 5; i++)
        {
            Console.WriteLine($"Worker Thread: {i}");
            Thread.Sleep(500);
        }
    }

    static void Main()
    {
        Thread t = new Thread(PrintNumbers);
        t.Start();

        for (int i = 1; i <= 5; i++)
        {
            Console.WriteLine($"Main Thread: {i}");
            Thread.Sleep(500);
        }
    }
}
```

Vous verrez que les deux threads affichent du texte en même temps : bienvenue dans le parallélisme !

---

## La classe `Thread` : un contrôle de bas niveau

La classe `Thread` vous donne un contrôle brut. Elle fait partie de `System.Threading` et, bien qu'elle soit puissante, elle est aujourd'hui un peu old-school.

Vous pouvez :
- Démarrer des threads manuellement avec `Start()`
- Les mettre en pause avec `Sleep()`
- Attendre leur fin avec `Join()`
- Vérifier s'ils sont toujours actifs avec `IsAlive`

**Mais** : gérer des threads manuellement peut vite devenir compliqué. Vous devez gérer vous-même les erreurs, l'état et le nettoyage, ce qui n'est pas idéal dans la plupart des cas.

---

## La méthode moderne : `Task` et `async/await`

Aujourd'hui, on utilise généralement `Task` avec `async/await`. C'est plus propre, plus sûr, et pensé pour la façon dont on écrit le code actuellement.

Voici à quoi cela ressemble :

```csharp
using System;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        Task task1 = Task.Run(() =>
        {
            for (int i = 1; i <= 5; i++)
            {
                Console.WriteLine($"Task: {i}");
                Task.Delay(500).Wait();
            }
        });

        for (int i = 1; i <= 5; i++)
        {
            Console.WriteLine($"Main Thread: {i}");
            await Task.Delay(500);
        }

        await task1;
    }
}
```

Cela ressemble presque à du code synchrone, mais en réalité tout s'exécute en parallèle.

---

## Alors… `Thread` ou `Task` ?

Voici un comparatif rapide pour vous aider à choisir :

| Caractéristique         | `Thread`                      | `Task`                            |
|--------------------------|-------------------------------|------------------------------------|
| Niveau                   | Bas niveau                    | Haut niveau                        |
| Facilité d'utilisation   | Manuelle                      | Plus simple (avec async/await)     |
| Gestion des exceptions   | Vous la gérez vous-même        | Gérée par le runtime                |
| Performance              | Moins efficace                 | Utilise le thread pool en interne   |
| Idéal pour               | Contrôle fin, code legacy       | Tout le reste                      |

---

## Et les données partagées ?

L'un des plus gros risques du multithreading survient quand plusieurs threads accèdent aux mêmes données. C'est là qu'apparaissent des bugs comme les **race conditions** et les **deadlocks**.

Vous pouvez utiliser des mécanismes comme `lock`, `Mutex` et `SemaphoreSlim` pour éviter ces problèmes.

```csharp
private static object _lock = new object();

lock (_lock)
{
    // Accès sécurisé à la ressource partagée
}
```


---

## Bonus : `Parallel.For` et PLINQ

Si vous devez exécuter un grand nombre de tâches similaires, comme traiter un grand tableau, `Parallel.For` est une excellente option :

```csharp
using System;
using System.Threading.Tasks;

class Program
{
    static void Main()
    {
        Parallel.For(0, 10, i =>
        {
            Console.WriteLine($"Running task {i}");
        });
    }
}
```

Pour les requêtes sur des données, PLINQ vous permet d'utiliser LINQ tout en bénéficiant d'une exécution parallèle automatique.

---

## Envie d'aller plus loin ?

Voici quelques ressources fiables qui approfondissent ces sujets :

- [.NET Official Docs - Threading](https://learn.microsoft.com/en-us/dotnet/standard/threading/)
- [.NET Docs - Task Parallel Library](https://learn.microsoft.com/en-us/dotnet/standard/parallel-programming/)
- [Stephen Cleary’s Blog (deep dive into async/await)](https://blog.stephencleary.com/)

---

## Conclusion

Le Multithreading peut sembler intimidant au premier abord, mais cela vaut vraiment le coup de l'apprendre. Pas besoin d'être un expert en concurrence pour en tirer parti : commencez simplement avec `Task`, utilisez `async/await`, et construisez à partir de là.

---

