---
title: "Búsqueda Semántica con .NET Core e IA: Construye tu API Inteligente desde Cero"
summary: "Aprende a construir una API inteligente con .NET Core, SQLite y OpenAI para realizar búsqueda semántica mediante embeddings. Una guía práctica para quienes se inician en la integración de IA en aplicaciones reales."
date: "2025-08-04"
tags: [".NET", ".NET Core", "Semantic Search", "ai", "openai", "Embeddings", "SQLite", "C#", "Beginner"]
---

![Implementando Búsqueda Semántica en .NET Core con Embeddings e IA – por Adrián Bailador Panero](Embedding.png)

En este tutorial aprenderás a crear una API con **.NET Core** que entiende el significado del texto — no solo las palabras clave — gracias al poder de los **embeddings de OpenAI**. Vas a integrar **búsqueda semántica**, **SQLite**, **Dapper** y **.NET** en un proyecto limpio y fácil de seguir.

> 💡 ¿Quieres que tu motor de búsqueda devuelva resultados *relevantes* aunque no contengan exactamente las mismas palabras? Estás en el sitio correcto.

---

## ¿Qué es la Búsqueda Semántica?

La búsqueda tradicional busca coincidencias literales de palabras clave. La **búsqueda semántica**, en cambio, entiende la intención detrás de la consulta.

Esto se consigue mediante **embeddings** — representaciones numéricas en forma de vector que capturan el significado del texto. Una vez que los textos se convierten en vectores, pueden compararse por similitud (no por palabras clave) para encontrar la coincidencia más cercana.

---

## ¿Qué Vamos a Construir?

Una API REST mínima con dos endpoints:

| Método | Ruta          | Propósito                                                         |
|--------|---------------|--------------------------------------------------------------------|
| POST   | `/documents`  | Guarda un documento y genera su embedding automáticamente          |
| GET    | `/search?q=`  | Busca documentos similares a la consulta usando IA                 |

Tecnologías utilizadas:
- ✅ .NET Core Minimal APIs
- ✅ SQLite (con Dapper)
- ✅ Embeddings de OpenAI (vía HTTP)
- ✅ Sin frontend — pura lógica de backend


---

## Gestión de la API Key

Nunca escribas tu clave de OpenAI directamente en el código. Configúrala de forma segura como variable de entorno:

```bash
export OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
````

Accede a ella en tu código:

```csharp
var apiKey = Environment.GetEnvironmentVariable("OPENAI_API_KEY");
```

---

## ▶️ Ejecutando la API

Para arrancar tu API, ejecuta:

```bash
dotnet run
```

---

## 🧪 Probando la API

### 1. Añadir Documentos (`POST /documents`)

Con `curl`:

```bash
curl -X POST http://localhost:5000/documents \
  -H "Content-Type: application/json" \
  -d '{"title": .NET Guide", "content": ".NET Core is a powerful web framework..."}'
```

O con **Postman**:

* Método: `POST`
* URL: `http://localhost:5000/documents`
* Body → Raw → JSON:

```json
{
  "title": ".NET Guide",
  "content": ".NET Core is a powerful web framework..."
}
```

### 2. Búsqueda (`GET /search?q=`)

```bash
curl "http://localhost:5000/search?q=microsoft web framework"
```

Respuesta de ejemplo:

```json
[
  {
    "title": ".NET Guide",
    "content": ".NET Core is a powerful web framework...",
    "score": 0.91
  }
]
```

---

## 🧠 Cómo Funciona

### Paso 1: Generar el Embedding del Texto

El `EmbeddingService` envía tu contenido a la API de OpenAI:

```json
POST https://api.openai.com/v1/embeddings
{
  "model": "text-embedding-ada-002",
  "input": ".NET Core is a powerful framework..."
}
```

La API devuelve un vector de 1536 dimensiones que representa el **significado** del texto de entrada.

---

### Paso 2: Almacenarlo en SQLite

El embedding se serializa como JSON y se guarda en SQLite usando **Dapper**. Cada documento tiene:

* ID
* Título
* Contenido
* Vector de embedding

---

### Paso 3: Búsqueda Semántica

Cuando un usuario realiza una búsqueda, la consulta se convierte en embedding de la misma forma y se compara con todos los embeddings almacenados mediante **similitud de coseno** — una medida matemática de cuán parecidos son dos vectores.

> 🎯 La similitud de coseno mide cuán "cerca" apuntan dos vectores en la misma dirección, independientemente de su magnitud.

---

## Gestión de Errores

Se incluye un manejo robusto de errores para cubrir:

* API key inválida o ausente → Devuelve 401 con el mensaje de error de OpenAI
* Errores de la API de OpenAI → Se registran y se devuelven como errores 500
* Fallos de deserialización JSON → Gestionados correctamente con las respuestas adecuadas

Puedes ampliar esto con:

* Logging (por ejemplo, a fichero o Application Insights)
* Políticas de reintento (por ejemplo, con Polly)
* Validación de entrada

---

## ⚙️ Consideraciones de Rendimiento

| Aspecto               | Recomendación                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tamaño del embedding    | `text-embedding-ada-002` produce 1536 floats. Mantén el almacenamiento optimizado.                                                                                            |
| Inserciones por lotes   | Genera e inserta embeddings de varios documentos en lotes para mejorar el rendimiento.                                                                                         |
| Escala de búsqueda      | La similitud en memoria actual funciona bien con pocos datos. Para conjuntos grandes, usa [FAISS](https://github.com/facebookresearch/faiss) o [pgvector](https://github.com/pgvector/pgvector). |
| Base de datos vectorial | Considera usar **PostgreSQL + pgvector** para búsqueda escalable en producción.                                                                                                |

---

## Código Fuente

Puedes encontrar el código completo aquí:

👉 [https://github.com/AdrianBailador/SemanticSearchApp](https://github.com/AdrianBailador/SemanticSearchApp)

```bash
git clone https://github.com/AdrianBailador/SemanticSearchApp.git
cd SemanticSearchApp
dotnet run
```

---

## Para Saber Más

* [OpenAI Embeddings Guide](https://platform.openai.com/docs/guides/embeddings)
* [Minimal APIs in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis)
* [Dapper GitHub Repository](https://github.com/DapperLib/Dapper)

---

## Conclusión

Con solo unos pocos componentes y menos de 200 líneas de código, has construido una API inteligente capaz de **entender el lenguaje**. Este es un excelente punto de partida para construir aplicaciones más inteligentes — desde motores de búsqueda hasta sistemas de recomendación.

✨ ¿Quieres ir más allá? Añade categorías, pesos, filtrado, o pasa a un almacén vectorial de nivel producción como **pgvector** o **Pinecone**.

> Empieza simple. Escala con inteligencia. Piensa en términos semánticos.

---
