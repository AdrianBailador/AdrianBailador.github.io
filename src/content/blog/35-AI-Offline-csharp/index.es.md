---
title: "Construye tu IA Local con C# y .NET "
summary: "Aprende a ejecutar modelos de inteligencia artificial completamente offline con C# y .NET usando llama.cpp y LLamaSharp. Controla tus datos, evita los costes de API y construye tu propio asistente local paso a paso."
date: "2025-10-18"
tags: ["C#", ".NET", "ai", "Offline", "llama.cpp", "LLamaSharp", "Mistral", "Llama 3", "AI Models", "ASP.NET Core", "Privacy", "Self-Hosted AI", "Open Source"]
---

![Construye tu IA Local con C# y .NET  – por Adrián Bailador Panero](AI.png)

## Introducción

En un mundo donde la **privacidad de los datos** y el **control sobre la infraestructura tecnológica** son cada vez más importantes, ejecutar modelos de inteligencia artificial **completamente offline** ya no es solo una curiosidad técnica: es una necesidad.

En esta guía aprenderás a construir tu **propia IA local en C# y .NET**, usando [llama.cpp](https://github.com/ggerganov/llama.cpp) y su wrapper nativo [LLamaSharp](https://github.com/SciSharp/LLamaSharp).

Podrás generar texto, responder preguntas o construir tu propio chatbot **sin conexión a internet**, **sin depender de OpenAI u otras APIs**, y **con control total sobre tus datos**.

> ⚠️ **Requisitos mínimos**: 8 GB de RAM, CPU moderna (4+ núcleos), 10 GB de espacio en disco

---

## Qué Vamos a Ver

**0/** Instalar y configurar llama-cli  
**1/** Descargar y usar modelos GGUF  
**2/** Ejecutar generación de texto localmente sin conexión a internet  
**3/** Construir una integración sencilla en C# para enviar prompts y recibir respuestas de la IA  
**4/** Por qué aprender a ejecutar IA offline es fundamental — para la privacidad, el control de costes, el rendimiento y la preparación de tus proyectos para el futuro  
**5/** Buenas prácticas para usar IA offline en tus propias aplicaciones

Tanto si estás construyendo aplicaciones seguras, trabajando con datos sensibles, o simplemente quieres tener control total sobre tus modelos de IA, ¡esta guía te ayudará a empezar!

---

## 0️⃣ Instalar y Configurar llama-cli

### ¿Qué es llama.cpp?

**llama.cpp** es una implementación en C/C++ optimizada para CPU que te permite ejecutar modelos de lenguaje (LLMs) localmente, sin GPUs caras ni conexión a internet. Es la base de muchas herramientas de IA offline actuales.

### Instalación en Windows

```bash
# Descarga binarios precompilados desde:
# https://github.com/ggerganov/llama.cpp/releases

# O compílalo desde el código fuente:
git clone https://github.com/ggerganov/llama.cpp
cd llama.cpp
mkdir build && cd build
cmake .. && cmake --build . --config Release
```

### Instalación en Linux/macOS

```bash
git clone https://github.com/ggerganov/llama.cpp
cd llama.cpp
make
```

Una vez terminado, tendrás disponible el ejecutable `llama-cli`.

---

## 1️⃣ Descargar y Usar Modelos GGUF

### ¿Qué son los modelos GGUF?

**GGUF** (GPT-Generated Unified Format) es el formato estándar para ejecutar modelos de lenguaje cuantizados, optimizado para CPU. Gracias a la cuantización, los modelos son más ligeros y rápidos, con una pérdida de calidad mínima.

### Dónde descargar modelos

- [Hugging Face](https://huggingface.co/models?library=gguf)
- [TheBloke](https://huggingface.co/TheBloke) — conversiones GGUF de alta calidad

### Modelos recomendados

| Modelo | Tamaño | RAM necesaria | Ideal para |
|-------|------|------------|-----------|
| Llama-3.2-3B | ~2 GB | 4 GB | Tareas básicas |
| Mistral-7B | ~4 GB | 8 GB | Uso general |
| Llama-3.1-8B | ~5 GB | 10 GB | Alta calidad |

### Ejemplo de descarga

```bash
mkdir models && cd models
wget https://huggingface.co/TheBloke/Mistral-7B-Instruct-v0.2-GGUF/resolve/main/mistral-7b-instruct-v0.2.Q4_K_M.gguf
```

💡 **Consejo**: usa la versión **Q4_K_M** para el mejor equilibrio entre rendimiento y calidad.

---

## 2️⃣ Ejecutar Localmente Sin Conexión

### Comando básico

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

| Parámetro | Descripción |
|-----------|-------------|
| `-m` | Ruta al modelo GGUF |
| `-p` | Prompt o entrada del usuario |
| `-n` | Máximo de tokens de salida |
| `-c` | Tamaño del contexto |
| `--temp` | Temperatura (0.1–1.0) |

### Modo interactivo

```bash
./llama-cli -m ./models/mistral-7b-instruct-v0.2.Q4_K_M.gguf \
  --interactive \
  --reverse-prompt "User:" \
  -c 4096
```

---

## 3️⃣ Integración Sencilla en C#

### Opción A: Ejecutar llama-cli desde C#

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

**Uso:**

```csharp
var ai = new LocalAI(
    modelPath: @"C:\Users\Adri\AI\models\mistral-7b.gguf",
    llamaPath: @"C:\Users\Adri\llama.cpp\llama-cli.exe"
);

var response = await ai.GenerateAsync("What is .NET?");
Console.WriteLine(response);
```

### Opción B: Usar LLamaSharp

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

### API REST Mínima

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

## 4️⃣ Por Qué Ejecutar IA Offline Es Fundamental

### 🔒 Privacidad y Seguridad

✅ **Control total de los datos** — Nada sale de tu infraestructura  
✅ **Cumplimiento normativo** — Compatible con GDPR, HIPAA  
✅ **Sin riesgo de filtraciones** — Tus prompts nunca viajan a la nube  
✅ **Propiedad intelectual protegida** — Tu código permanece privado


### ⚡ Rendimiento y Disponibilidad

- **Latencia ultra baja**: 10-50ms frente a 500-2000ms con APIs en la nube
- **Siempre disponible**: sin dependencia de internet
- **Sin límites de peticiones**: procesa tantas solicitudes como tu hardware soporte
- **Escalabilidad controlada**: ajusta los recursos según necesites

### Preparación para el Futuro

- Los modelos mejoran constantemente y se vuelven más eficientes
- Las normativas de privacidad son cada vez más estrictas
- La capacidad de ejecutar IA localmente será una ventaja competitiva
- Independencia tecnológica y sin vendor lock-in

---

## 5️⃣ Buenas Prácticas

### Optimización

- Usa modelos cuantizados Q4_K_M para el mejor equilibrio
- Ajusta `--threads` al número de núcleos de tu CPU
- Considera usar GPU si tienes NVIDIA (con `GpuLayerCount > 0`)
- Implementa caché para prompts frecuentes

### Seguridad

- Valida y sanitiza todas las entradas de usuario
- Implementa rate limiting en las APIs públicas
- Monitoriza el uso de recursos (CPU, RAM)
- Registra métricas para detectar anomalías

### Monitorización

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

### Persistencia

```csharp
// Caché simple con IMemoryCache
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

## Casos de Uso

**Chatbot de soporte interno** — Sin exponer datos a terceros  
**Asistente de código** — Genera tests, documenta funciones  
**Procesamiento de datos sensibles** — Analiza información confidencial  
**Auto-respuesta de tickets** — Sistema de ayuda automatizado  
**Generación de documentación** — Explica código legacy

---

## Próximos Pasos

1. **Descarga un modelo GGUF** y prueba llama-cli
2. **Integra con C#** usando uno de los métodos mostrados
3. **Mide el rendimiento** en tu hardware
4. **Implementa caché** para mejorar la velocidad
5. **Explora el fine-tuning** con tus propios datos

---

## Conclusión

Ejecutar IA offline con C# y .NET es **accesible, potente y necesario**.

Con llama.cpp y LLamaSharp puedes:

✅ Proteger la privacidad de tus usuarios  
✅ Reducir drásticamente los costes operativos  
✅ Ganar independencia tecnológica  
✅ Construir aplicaciones más rápidas y fiables

**La IA offline no es el futuro — ya es el presente.**  
**Y con .NET, puedes dominarla hoy.**

---

## Recursos

- [Documentación de LLamaSharp](https://github.com/SciSharp/LLamaSharp)
- [llama.cpp en GitHub](https://github.com/ggerganov/llama.cpp)
- [Modelos GGUF](https://huggingface.co/models?library=gguf)
