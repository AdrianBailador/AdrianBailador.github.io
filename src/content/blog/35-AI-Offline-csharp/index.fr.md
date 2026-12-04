---
title: "Créez votre IA Locale avec C# et .NET "
summary: "Apprenez à exécuter des modèles d'intelligence artificielle entièrement hors ligne avec C# et .NET grâce à llama.cpp et LLamaSharp. Gardez le contrôle de vos données, évitez les coûts d'API et construisez votre propre assistant local étape par étape."
date: "2025-10-18"
tags: ["C#", ".NET", "ai", "Offline", "llama.cpp", "LLamaSharp", "Mistral", "Llama 3", "AI Models", "ASP.NET Core", "Privacy", "Self-Hosted AI", "Open Source"]
---

![Créez votre IA Locale avec C# et .NET  – par Adrián Bailador Panero](AI.png)

## Introduction

Dans un monde où la **confidentialité des données** et le **contrôle de l'infrastructure technologique** sont de plus en plus importants, exécuter des modèles d'intelligence artificielle **entièrement hors ligne** n'est plus une simple curiosité technique : c'est une nécessité.

Dans ce guide, vous apprendrez à construire votre **propre IA locale en C# et .NET**, en utilisant [llama.cpp](https://github.com/ggerganov/llama.cpp) et son wrapper natif [LLamaSharp](https://github.com/SciSharp/LLamaSharp).

Vous pourrez générer du texte, répondre à des questions ou créer votre propre chatbot **sans connexion internet**, **sans dépendre d'OpenAI ou d'autres API**, et **avec un contrôle total sur vos données**.

> ⚠️ **Prérequis minimaux** : 8 Go de RAM, CPU moderne (4+ cœurs), 10 Go d'espace disque

---

## Ce Que Nous Allons Voir

**0/** Installer et configurer llama-cli  
**1/** Télécharger et utiliser des modèles GGUF  
**2/** Exécuter la génération de texte localement, sans connexion internet  
**3/** Construire une intégration C# simple pour envoyer des prompts et recevoir les réponses de l'IA  
**4/** Pourquoi apprendre à exécuter l'IA hors ligne est essentiel — pour la confidentialité, la maîtrise des coûts, la performance et la pérennité de vos projets  
**5/** Bonnes pratiques pour utiliser l'IA hors ligne dans vos propres applications

Que vous construisiez des applications sécurisées, travailliez avec des données sensibles, ou souhaitiez simplement garder un contrôle total sur vos modèles d'IA, ce guide vous aidera à démarrer !

---

## 0️⃣ Installer et Configurer llama-cli

### Qu'est-ce que llama.cpp ?

**llama.cpp** est une implémentation C/C++ optimisée pour le CPU qui vous permet d'exécuter des modèles de langage (LLM) localement, sans GPU coûteux ni connexion internet. C'est le socle de nombreux outils d'IA hors ligne actuels.

### Installation sur Windows

```bash
# Téléchargez les binaires précompilés depuis :
# https://github.com/ggerganov/llama.cpp/releases

# Ou compilez depuis les sources :
git clone https://github.com/ggerganov/llama.cpp
cd llama.cpp
mkdir build && cd build
cmake .. && cmake --build . --config Release
```

### Installation sur Linux/macOS

```bash
git clone https://github.com/ggerganov/llama.cpp
cd llama.cpp
make
```

Une fois terminé, vous disposerez de l'exécutable `llama-cli`.

---

## 1️⃣ Télécharger et Utiliser des Modèles GGUF

### Que sont les modèles GGUF ?

**GGUF** (GPT-Generated Unified Format) est le format standard pour exécuter des modèles de langage quantifiés, optimisé pour le CPU. Grâce à la quantification, les modèles sont plus légers et plus rapides, avec une perte de qualité minimale.

### Où télécharger des modèles

- [Hugging Face](https://huggingface.co/models?library=gguf)
- [TheBloke](https://huggingface.co/TheBloke) — conversions GGUF de haute qualité

### Modèles recommandés

| Modèle | Taille | RAM nécessaire | Idéal pour |
|-------|------|------------|-----------|
| Llama-3.2-3B | ~2 GB | 4 GB | Tâches basiques |
| Mistral-7B | ~4 GB | 8 GB | Usage général |
| Llama-3.1-8B | ~5 GB | 10 GB | Haute qualité |

### Exemple de téléchargement

```bash
mkdir models && cd models
wget https://huggingface.co/TheBloke/Mistral-7B-Instruct-v0.2-GGUF/resolve/main/mistral-7b-instruct-v0.2.Q4_K_M.gguf
```

💡 **Astuce** : utilisez la version **Q4_K_M** pour le meilleur équilibre entre performance et qualité.

---

## 2️⃣ Exécution Locale Sans Connexion

### Commande de base

```bash
./llama-cli -m ./models/mistral-7b-instruct-v0.2.Q4_K_M.gguf \
  -p "Explain what artificial intelligence is in simple terms" \
  -n 256 -c 2048
```

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.AspNetCore": "Warning"
    }
  },
  "AllowedHosts": "*",
  "AI": {
    "ModelPath": "C:\\Users\\Adri\\AI\\models\\mistral-7b-instruct-v0.2.Q4_K_M.gguf"
  }
}
```

| Paramètre | Description |
|-----------|-------------|
| `-m` | Chemin vers le modèle GGUF |
| `-p` | Prompt ou saisie utilisateur |
| `-n` | Nombre maximal de tokens en sortie |
| `-c` | Taille du contexte |
| `--temp` | Température (0.1–1.0) |

### Mode interactif

```bash
./llama-cli -m ./models/mistral-7b-instruct-v0.2.Q4_K_M.gguf \
  --interactive \
  --reverse-prompt "User:" \
  -c 4096
```

---

## 3️⃣ Intégration C# Simple

### Option A : Exécuter llama-cli depuis C#

```csharp
using System.Diagnostics;

public class LocalAI
{
    private readonly string _modelPath;
    private readonly string _llamaPath;

    public LocalAI(string modelPath, string llamaPath)
    {
        _modelPath = modelPath;
        _llamaPath = llamaPath;
    }

    public async Task<string> GenerateAsync(string prompt)
    {
        var args = $"-m \"{_modelPath}\" -p \"{prompt}\" -n 256 -c 2048 --log-disable";
        
        var psi = new ProcessStartInfo
        {
            FileName = _llamaPath,
            Arguments = args,
            RedirectStandardOutput = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };

        using var process = Process.Start(psi)!;
        var output = await process.StandardOutput.ReadToEndAsync();
        await process.WaitForExitAsync();

        return CleanOutput(output);
    }

    private string CleanOutput(string text)
    {
        var lines = text.Split('\n')
            .Where(l => !l.Contains("llama_") && !l.Contains("main:"));
        return string.Join('\n', lines).Trim();
    }
}
```

**Utilisation :**

```csharp
var ai = new LocalAI(
    modelPath: @"C:\Users\Adri\AI\models\mistral-7b.gguf",
    llamaPath: @"C:\Users\Adri\llama.cpp\llama-cli.exe"
);

var response = await ai.GenerateAsync("What is .NET?");
Console.WriteLine(response);
```

### Option B : Utiliser LLamaSharp

```bash
dotnet add package LLamaSharp
dotnet add package LLamaSharp.Backend.Cpu
```

```csharp
using LLama;
using LLama.Common;

public class LLamaService
{
    private readonly LLamaContext _context;

    public LLamaService(string modelPath)
    {
        var parameters = new ModelParams(modelPath)
        {
            ContextSize = 2048,
            GpuLayerCount = 0
        };

        var weights = LLamaWeights.LoadFromFile(parameters);
        _context = weights.CreateContext(parameters);
    }

    public async Task<string> GenerateAsync(string prompt)
    {
        var executor = new InteractiveExecutor(_context);
        var config = new InferenceParams { MaxTokens = 256 };

        var result = new StringBuilder();
        await foreach (var token in executor.InferAsync(prompt, config))
            result.Append(token);

        return result.ToString();
    }
}
```

### API REST Minimale

```csharp
// Program.cs
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton(_ => 
    new LLamaService(@"C:\Users\Adri\AI\models\mistral-7b.gguf"));

var app = builder.Build();

app.MapPost("/generate", async (PromptRequest req, LLamaService ai) =>
{
    var response = await ai.GenerateAsync(req.Prompt);
    return Results.Ok(new { response });
});

app.Run();

record PromptRequest(string Prompt);
```

---

## 4️⃣ Pourquoi Exécuter l'IA Hors Ligne Est Essentiel

### 🔒 Confidentialité et Sécurité

✅ **Contrôle total des données** — Rien ne quitte votre infrastructure  
✅ **Conformité réglementaire** — Compatible RGPD, HIPAA  
✅ **Aucun risque de fuite** — Vos prompts ne transitent jamais par le cloud  
✅ **Propriété intellectuelle protégée** — Votre code reste privé


### ⚡ Performance et Disponibilité

- **Latence ultra-faible** : 10-50 ms contre 500-2000 ms avec les API cloud
- **Toujours disponible** : aucune dépendance à internet
- **Aucune limite de requêtes** : traitez autant de requêtes que votre matériel le permet
- **Scalabilité maîtrisée** : ajustez les ressources selon vos besoins

### Pérennité

- Les modèles s'améliorent constamment et deviennent plus efficaces
- Les réglementations sur la confidentialité se durcissent
- La capacité à exécuter l'IA localement sera un avantage concurrentiel
- Indépendance technologique et absence de vendor lock-in

---

## 5️⃣ Bonnes Pratiques

### Optimisation

- Utilisez des modèles quantifiés Q4_K_M pour le meilleur équilibre
- Ajustez `--threads` au nombre de cœurs de votre CPU
- Envisagez le GPU si vous avez une carte NVIDIA (avec `GpuLayerCount > 0`)
- Mettez en place un cache pour les prompts fréquents

### Sécurité

- Validez et assainissez toutes les entrées utilisateur
- Mettez en place un rate limiting sur les API publiques
- Surveillez l'utilisation des ressources (CPU, RAM)
- Journalisez les métriques pour détecter les anomalies

### Supervision

```csharp
public async Task<(string Response, TimeSpan Duration)> GenerateWithMetricsAsync(string prompt)
{
    var sw = Stopwatch.StartNew();
    var response = await _ai.GenerateAsync(prompt);
    sw.Stop();
    
    _logger.LogInformation("Generated {Tokens} tokens in {Ms}ms", 
        response.Split(' ').Length, sw.ElapsedMilliseconds);
    
    return (response, sw.Elapsed);
}
```

### Persistance

```csharp
// Cache simple avec IMemoryCache
public async Task<string> GetOrGenerateAsync(string prompt)
{
    var key = $"ai:{prompt.GetHashCode()}";
    
    if (_cache.TryGetValue(key, out string? cached))
        return cached!;
    
    var result = await _ai.GenerateAsync(prompt);
    _cache.Set(key, result, TimeSpan.FromHours(1));
    
    return result;
}
```

---

## Cas d'Usage

**Chatbot de support interne** — Sans exposer les données à des tiers  
**Assistant de code** — Génère des tests, documente des fonctions  
**Traitement de données sensibles** — Analyse d'informations confidentielles  
**Réponse automatique aux tickets** — Système d'assistance automatisé  
**Génération de documentation** — Explique du code legacy

---

## Prochaines Étapes

1. **Téléchargez un modèle GGUF** et testez llama-cli
2. **Intégrez avec C#** en utilisant l'une des méthodes présentées
3. **Mesurez la performance** sur votre matériel
4. **Mettez en place un cache** pour améliorer la vitesse
5. **Explorez le fine-tuning** avec vos propres données

---

## Conclusion

Exécuter l'IA hors ligne avec C# et .NET est **accessible, puissant et nécessaire**.

Avec llama.cpp et LLamaSharp, vous pouvez :

✅ Protéger la confidentialité de vos utilisateurs  
✅ Réduire drastiquement les coûts opérationnels  
✅ Gagner en indépendance technologique  
✅ Construire des applications plus rapides et plus fiables

**L'IA hors ligne n'est pas l'avenir — c'est déjà le présent.**  
**Et avec .NET, vous pouvez la maîtriser dès aujourd'hui.**

---

## Ressources

- [Documentation LLamaSharp](https://github.com/SciSharp/LLamaSharp)
- [llama.cpp sur GitHub](https://github.com/ggerganov/llama.cpp)
- [Modèles GGUF](https://huggingface.co/models?library=gguf)
