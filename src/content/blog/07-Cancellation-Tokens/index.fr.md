---
title: "CancellationToken en .NET : que sont-ils et pourquoi les utiliser ?"
summary: "Si vous travaillez avec .NET et des tâches asynchrones, vous avez probablement déjà eu besoin d'annuler une opération en cours. C'est là qu'interviennent les Cancellation Tokens (CancellationToken), un outil essentiel pour améliorer les performances et la réactivité de vos applications. Lorsque vous gérez des tâches longues comme des requêtes à une base de données, des appels HTTP ou des traitements gourmands en CPU, il est important de pouvoir les arrêter si elles ne sont plus nécessaires. Cela évite de gaspiller des ressources et rend votre application plus efficace."
date: "March 22 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
---



### 🛑 **CancellationToken en .NET : que sont-ils et pourquoi les utiliser ?**  

Si vous travaillez avec .NET et des tâches asynchrones, vous avez probablement déjà eu besoin d'annuler une opération en cours. C'est là qu'interviennent les **Cancellation Tokens** (`CancellationToken`), un outil essentiel pour améliorer les performances et la réactivité de vos applications.  

Lorsque vous gérez des tâches longues comme des requêtes à une base de données, des appels HTTP ou des traitements gourmands en CPU, il est important de pouvoir **les arrêter si elles ne sont plus nécessaires**. Cela évite de gaspiller des ressources et rend votre application plus efficace.  



## 🚀 **Pourquoi les Cancellation Tokens sont-ils importants ?**  

🔹 **Évitez le travail inutile** → Si une tâche n'est plus nécessaire, vous pouvez l'annuler et libérer des ressources.  
🔹 **Améliorez l'expérience utilisateur** → Les applications réagissent plus vite aux changements, par exemple quand un utilisateur ferme un onglet pendant un chargement.  
🔹 **Optimisez les performances** → Ils économisent mémoire et CPU en évitant l'exécution inutile de code.  
🔹 **Intégration native avec .NET** → Ils fonctionnent parfaitement avec `async/await` et sont présents dans de nombreuses API .NET.  

---

## 🛠 **Comment fonctionne un `CancellationToken` ?**  

Le `CancellationToken` est généré à partir d'un `CancellationTokenSource`, qui est chargé de signaler : **« Stop ! Il n'est plus nécessaire de continuer à exécuter cette tâche. »**  

Voici un exemple concret :  

```csharp
using System;
using System.Threading;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        using CancellationTokenSource cts = new(); // Créer le token source
        CancellationToken token = cts.Token; // Récupérer le token

        Task task = DoWorkAsync(token);

        // Simuler l'annulation après 2 secondes
        await Task.Delay(2000);
        cts.Cancel();

        try
        {
            await task;
        }
        catch (OperationCanceledException)
        {
            Console.WriteLine("The operation was cancelled.");
        }
    }

    static async Task DoWorkAsync(CancellationToken token)
    {
        for (int i = 0; i < 10; i++)
        {
            token.ThrowIfCancellationRequested(); // Lève une exception si le token a été annulé
            Console.WriteLine($"Executing {i + 1}/10...");
            await Task.Delay(1000, token); // Transmet le token pour permettre l'annulation
        }
    }
}
```

🔹 Dans ce code, nous démarrons une tâche et l'annulons après **2 secondes**.  
🔹 Si la tâche était encore en cours, elle s'arrêtera immédiatement et nous intercepterons l'exception.  



## 🔑 **Méthodes clés à connaître**  

🔹 **`cts.Cancel()`** → Marque le token comme annulé.  
🔹 **`token.ThrowIfCancellationRequested()`** → Lève une exception si le token a été annulé, interrompant l'exécution.  
🔹 **`Task.Delay(ms, token)`** → Si le token est annulé avant la fin du `Delay`, l'attente est interrompue.  

---

## 🌍 **Utilisation dans ASP.NET Core**  

Dans les applications web, `CancellationToken` est particulièrement utile pour annuler des requêtes HTTP lorsque le client **ferme la page ou annule la requête**.  

```csharp
[HttpGet("long-operation")]
public async Task<IActionResult> LongOperation(CancellationToken cancellationToken)
{
    try
    {
        await Task.Delay(5000, cancellationToken);
        return Ok("Operation completed");
    }
    catch (OperationCanceledException)
    {
        return StatusCode(499, "Client cancelled the request"); // Code 499 : requête annulée
    }
}
```

💡 Si l'utilisateur ferme l'onglet avant **5 secondes**, la tâche s'arrêtera immédiatement et aucune ressource supplémentaire ne sera consommée.  



## ✅ **Conclusion : utilisez `CancellationToken` pour rendre votre code plus efficace**  

`CancellationToken` n'est pas juste un outil parmi d'autres dans .NET, c'est une manière intelligente d'**économiser des ressources, d'améliorer l'expérience utilisateur et de rendre votre code plus professionnel**.  

✔ **Évitez les tâches inutiles** qui consomment mémoire et CPU.  
✔ **Réagissez plus vite** aux événements comme l'annulation de requêtes.  
✔ **C'est simple à utiliser** et s'intègre parfaitement avec `async/await`.  



## 📝 **Bonnes pratiques avec `CancellationToken`**  

1. **Vérifiez toujours `token.IsCancellationRequested` avant d'effectuer des opérations coûteuses** : vous évitez ainsi d'exécuter du code inutile si la tâche a déjà été annulée.  
2. **Évitez de capturer `OperationCanceledException` sauf si nécessaire** : il est recommandé de ne capturer cette exception que si vous avez une raison précise de le faire, car sa gestion peut s'avérer coûteuse.  
3. **Utilisez `linkedTokenSource` lorsque vous devez combiner plusieurs cancellation tokens** : si vous travaillez avec plusieurs sources d'annulation (par exemple, plusieurs tâches annulables pour des raisons différentes), `CancellationTokenSource.CreateLinkedTokenSource` est une excellente option.  
