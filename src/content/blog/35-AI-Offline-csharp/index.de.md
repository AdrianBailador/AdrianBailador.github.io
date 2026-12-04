---
title: "Baue deine lokale KI mit C# und .NET "
summary: "Lerne, wie du Modelle der künstlichen Intelligenz vollständig offline mit C# und .NET ausführst – mit llama.cpp und LLamaSharp. Behalte die Kontrolle über deine Daten, vermeide API-Kosten und baue Schritt für Schritt deinen eigenen lokalen Assistenten."
date: "2025-10-18"
tags: ["C#", ".NET", "ai", "Offline", "llama.cpp", "LLamaSharp", "Mistral", "Llama 3", "AI Models", "ASP.NET Core", "Privacy", "Self-Hosted AI", "Open Source"]
---

![Baue deine lokale KI mit C# und .NET  – von Adrián Bailador Panero](AI.png)

## Einleitung

In einer Welt, in der **Datenschutz** und die **Kontrolle über die technologische Infrastruktur** immer wichtiger werden, ist das **vollständig offline** Ausführen von KI-Modellen keine technische Spielerei mehr, sondern eine Notwendigkeit.

In diesem Leitfaden lernst du, wie du deine **eigene lokale KI in C# und .NET** baust – mit [llama.cpp](https://github.com/ggerganov/llama.cpp) und seinem nativen Wrapper [LLamaSharp](https://github.com/SciSharp/LLamaSharp).

Du kannst Text generieren, Fragen beantworten oder deinen eigenen Chatbot bauen – **ohne Internetverbindung**, **ohne Abhängigkeit von OpenAI oder anderen APIs** und **mit vollständiger Kontrolle über deine Daten**.

> ⚠️ **Mindestanforderungen**: 8 GB RAM, moderne CPU (4+ Kerne), 10 GB Festplattenspeicher

---

## Was Wir Behandeln Werden

**0/** llama-cli installieren und einrichten  
**1/** GGUF-Modelle herunterladen und verwenden  
**2/** Textgenerierung lokal ausführen, ohne Internetverbindung  
**3/** Eine einfache C#-Integration bauen, um Prompts zu senden und KI-Antworten zu erhalten  
**4/** Warum das Ausführen von KI offline entscheidend ist — für Datenschutz, Kostenkontrolle, Performance und die Zukunftssicherheit deiner Projekte  
**5/** Best Practices für den Einsatz von Offline-KI in deinen eigenen Apps

Egal ob du sichere Anwendungen baust, mit sensiblen Daten arbeitest oder einfach die volle Kontrolle über deine KI-Modelle haben willst – dieser Leitfaden hilft dir beim Einstieg!

---

## 0️⃣ llama-cli Installieren und Einrichten

### Was ist llama.cpp?

**llama.cpp** ist eine CPU-optimierte C/C++-Implementierung, mit der du Sprachmodelle (LLMs) lokal ausführen kannst – ohne teure GPUs oder Internetverbindung. Es ist die Grundlage vieler aktueller Offline-KI-Tools.

### Installation unter Windows

```bash
# Lade vorkompilierte Binärdateien herunter von:
# https://github.com/ggerganov/llama.cpp/releases

# Oder compiliere aus dem Quellcode:
git clone https://github.com/ggerganov/llama.cpp
cd llama.cpp
mkdir build && cd build
cmake .. && cmake --build . --config Release
```

### Installation unter Linux/macOS

```bash
git clone https://github.com/ggerganov/llama.cpp
cd llama.cpp
make
```

Nach Abschluss steht dir die ausführbare Datei `llama-cli` zur Verfügung.

---

## 1️⃣ GGUF-Modelle Herunterladen und Verwenden

### Was sind GGUF-Modelle?

**GGUF** (GPT-Generated Unified Format) ist das Standardformat zum Ausführen quantisierter Sprachmodelle, optimiert für die CPU. Durch die Quantisierung werden Modelle leichter und schneller, bei minimalem Qualitätsverlust.

### Wo man Modelle herunterladen kann

- [Hugging Face](https://huggingface.co/models?library=gguf)
- [TheBloke](https://huggingface.co/TheBloke) — hochwertige GGUF-Konvertierungen

### Empfohlene Modelle

| Modell | Größe | Benötigter RAM | Ideal für |
|-------|------|------------|-----------|
| Llama-3.2-3B | ~2 GB | 4 GB | Grundlegende Aufgaben |
| Mistral-7B | ~4 GB | 8 GB | Allgemeine Nutzung |
| Llama-3.1-8B | ~5 GB | 10 GB | Hohe Qualität |

### Download-Beispiel

```bash
mkdir models && cd models
wget https://huggingface.co/TheBloke/Mistral-7B-Instruct-v0.2-GGUF/resolve/main/mistral-7b-instruct-v0.2.Q4_K_M.gguf
```

💡 **Tipp**: Nutze die **Q4_K_M**-Version für die beste Balance zwischen Performance und Qualität.

---

## 2️⃣ Lokale Ausführung Ohne Verbindung

### Grundbefehl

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

| Parameter | Beschreibung |
|-----------|-------------|
| `-m` | Pfad zum GGUF-Modell |
| `-p` | Prompt bzw. Benutzereingabe |
| `-n` | Maximale Anzahl Ausgabe-Tokens |
| `-c` | Kontextgröße |
| `--temp` | Temperatur (0.1–1.0) |

### Interaktiver Modus

```bash
./llama-cli -m ./models/mistral-7b-instruct-v0.2.Q4_K_M.gguf \
  --interactive \
  --reverse-prompt "User:" \
  -c 4096
```

---

## 3️⃣ Einfache C#-Integration

### Option A: llama-cli aus C# Heraus Ausführen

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

**Verwendung:**

```csharp
var ai = new LocalAI(
    modelPath: @"C:\Users\Adri\AI\models\mistral-7b.gguf",
    llamaPath: @"C:\Users\Adri\llama.cpp\llama-cli.exe"
);

var response = await ai.GenerateAsync("What is .NET?");
Console.WriteLine(response);
```

### Option B: LLamaSharp Verwenden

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

### Minimale REST-API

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

## 4️⃣ Warum Offline-KI Entscheidend Ist

### 🔒 Datenschutz und Sicherheit

✅ **Vollständige Datenkontrolle** — Nichts verlässt deine Infrastruktur  
✅ **Regulatorische Konformität** — GDPR-, HIPAA-kompatibel  
✅ **Kein Leck-Risiko** — Deine Prompts gelangen nie in die Cloud  
✅ **Geschütztes geistiges Eigentum** — Dein Code bleibt privat


### ⚡ Performance und Verfügbarkeit

- **Ultraniedrige Latenz**: 10-50 ms gegenüber 500-2000 ms bei Cloud-APIs
- **Immer verfügbar**: keine Internetabhängigkeit
- **Keine Rate-Limits**: verarbeite so viele Anfragen, wie deine Hardware verträgt
- **Kontrollierte Skalierbarkeit**: passe die Ressourcen nach Bedarf an

### Zukunftssicherheit

- Modelle verbessern sich ständig und werden effizienter
- Datenschutzvorschriften werden strenger
- Die Fähigkeit, KI lokal auszuführen, wird ein Wettbewerbsvorteil sein
- Technologische Unabhängigkeit und kein Vendor-Lock-in

---

## 5️⃣ Best Practices

### Optimierung

- Nutze quantisierte Q4_K_M-Modelle für die beste Balance
- Passe `--threads` an die Kernanzahl deiner CPU an
- Ziehe eine GPU in Betracht, falls du NVIDIA hast (mit `GpuLayerCount > 0`)
- Implementiere Caching für häufige Prompts

### Sicherheit

- Validiere und bereinige alle Benutzereingaben
- Implementiere Rate Limiting für öffentliche APIs
- Überwache die Ressourcennutzung (CPU, RAM)
- Protokolliere Metriken, um Anomalien zu erkennen

### Monitoring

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

### Persistenz

```csharp
// Einfacher Cache mit IMemoryCache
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

## Anwendungsfälle

**Interner Support-Chatbot** — Ohne Daten an Dritte weiterzugeben  
**Code-Assistent** — Generiert Tests, dokumentiert Funktionen  
**Verarbeitung sensibler Daten** — Analysiert vertrauliche Informationen  
**Automatische Ticket-Antworten** — Automatisiertes Hilfesystem  
**Dokumentationsgenerierung** — Erklärt Legacy-Code

---

## Nächste Schritte

1. **Lade ein GGUF-Modell herunter** und probiere llama-cli aus
2. **Integriere mit C#** mit einer der gezeigten Methoden
3. **Miss die Performance** auf deiner Hardware
4. **Implementiere Caching**, um die Geschwindigkeit zu verbessern
5. **Erkunde Fine-Tuning** mit deinen eigenen Daten

---

## Fazit

KI offline mit C# und .NET auszuführen ist **zugänglich, leistungsstark und notwendig**.

Mit llama.cpp und LLamaSharp kannst du:

✅ Die Privatsphäre deiner Nutzer schützen  
✅ Die Betriebskosten drastisch senken  
✅ Technologische Unabhängigkeit gewinnen  
✅ Schnellere und zuverlässigere Anwendungen bauen

**Offline-KI ist nicht die Zukunft — sie ist bereits die Gegenwart.**  
**Und mit .NET kannst du sie schon heute meistern.**

---

## Ressourcen

- [LLamaSharp-Dokumentation](https://github.com/SciSharp/LLamaSharp)
- [llama.cpp auf GitHub](https://github.com/ggerganov/llama.cpp)
- [GGUF-Modelle](https://huggingface.co/models?library=gguf)
