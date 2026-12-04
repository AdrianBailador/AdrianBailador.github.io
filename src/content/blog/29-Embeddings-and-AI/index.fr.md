---
title: "Recherche Sémantique avec .NET Core et l'IA : Construisez votre API Intelligente de Zéro"
summary: "Apprenez à construire une API intelligente avec .NET Core, SQLite et OpenAI pour réaliser une recherche sémantique grâce aux embeddings. Un guide pratique pour celles et ceux qui débutent dans l'intégration de l'IA dans des applications réelles."
date: "2025-08-04"
tags: [".NET", ".NET Core", "Semantic Search", "ai", "openai", "Embeddings", "SQLite", "C#", "Beginner"]
---

![Implémenter la Recherche Sémantique en .NET Core avec Embeddings et IA – par Adrián Bailador Panero](Embedding.png)

Dans ce tutoriel, vous allez apprendre à créer une API avec **.NET Core** qui comprend le sens du texte — pas seulement les mots-clés — grâce à la puissance des **embeddings d'OpenAI**. Vous allez intégrer **recherche sémantique**, **SQLite**, **Dapper** et **.NET** dans un projet propre et accessible.

> 💡 Vous voulez que votre moteur de recherche renvoie des résultats *pertinents* même s'ils ne contiennent pas exactement les mêmes mots ? Vous êtes au bon endroit.

---

## Qu'est-ce que la Recherche Sémantique ?

La recherche traditionnelle cherche des correspondances littérales de mots-clés. La **recherche sémantique**, elle, comprend l'intention derrière la requête.

Cela s'obtient grâce aux **embeddings** — des représentations numériques sous forme de vecteurs qui capturent le sens du texte. Une fois les textes convertis en vecteurs, on peut les comparer par similarité (et non par mots-clés) pour trouver la correspondance la plus proche.

---

## Que Construisons-Nous ?

Une API REST minimaliste avec deux endpoints :

| Méthode | Route         | Rôle                                                            |
|---------|---------------|-------------------------------------------------------------------|
| POST    | `/documents`  | Enregistre un document et génère automatiquement son embedding    |
| GET     | `/search?q=`  | Recherche les documents similaires à la requête grâce à l'IA      |

Technologies utilisées :
- ✅ .NET Core Minimal APIs
- ✅ SQLite (avec Dapper)
- ✅ Embeddings OpenAI (via HTTP)
- ✅ Aucun frontend — uniquement de la logique backend


---

## Gestion de la Clé API

Ne codez jamais votre clé OpenAI en dur. Configurez-la de manière sécurisée en tant que variable d'environnement :

```bash
export OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
````

Accédez-y dans votre code :

```csharp
var apiKey = Environment.GetEnvironmentVariable("OPENAI_API_KEY");
```

---

## ▶️ Lancer l'API

Pour démarrer votre API, exécutez :

```bash
dotnet run
```

---

## 🧪 Tester l'API

### 1. Ajouter des Documents (`POST /documents`)

Avec `curl` :

```bash
curl -X POST http://localhost:5000/documents \
  -H "Content-Type: application/json" \
  -d '{"title": .NET Guide", "content": ".NET Core is a powerful web framework..."}'
```

Ou avec **Postman** :

* Méthode : `POST`
* URL : `http://localhost:5000/documents`
* Body → Raw → JSON :

```json
{
  "title": ".NET Guide",
  "content": ".NET Core is a powerful web framework..."
}
```

### 2. Recherche (`GET /search?q=`)

```bash
curl "http://localhost:5000/search?q=microsoft web framework"
```

Exemple de réponse :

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

## 🧠 Comment Ça Fonctionne

### Étape 1 : Générer l'Embedding du Texte

Le `EmbeddingService` envoie votre contenu à l'API d'OpenAI :

```json
POST https://api.openai.com/v1/embeddings
{
  "model": "text-embedding-ada-002",
  "input": ".NET Core is a powerful framework..."
}
```

L'API renvoie un vecteur de 1536 dimensions représentant le **sens** du texte d'entrée.

---

### Étape 2 : Stockage dans SQLite

L'embedding est sérialisé en JSON et enregistré dans SQLite via **Dapper**. Chaque document possède :

* Un ID
* Un titre
* Un contenu
* Un vecteur d'embedding

---

### Étape 3 : Recherche Sémantique

Lorsqu'un utilisateur effectue une recherche, la requête est transformée en embedding de la même façon, puis comparée à tous les embeddings stockés grâce à la **similarité cosinus** — une mesure mathématique de la ressemblance entre deux vecteurs.

> 🎯 La similarité cosinus mesure à quel point deux vecteurs pointent dans la même direction, indépendamment de leur magnitude.

---

## Gestion des Erreurs

Une gestion d'erreurs robuste est incluse pour couvrir :

* Clé API invalide ou absente → Renvoie 401 avec le message d'erreur d'OpenAI
* Erreurs de l'API OpenAI → Journalisées et renvoyées sous forme d'erreurs 500
* Échecs de désérialisation JSON → Gérés proprement avec des réponses adaptées

Vous pouvez enrichir cela avec :

* Du logging (par exemple vers un fichier ou Application Insights)
* Des politiques de retry (par exemple avec Polly)
* De la validation des entrées

---

## ⚙️ Considérations de Performance

| Point                      | Recommandation                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Taille de l'embedding        | `text-embedding-ada-002` produit 1536 floats. Gardez un stockage optimisé.                                                                                                     |
| Insertions par lots          | Générez et insérez les embeddings de plusieurs documents par lots pour de meilleures performances.                                                                            |
| Échelle de recherche          | La similarité en mémoire actuelle convient pour peu de données. Pour de grands volumes, utilisez [FAISS](https://github.com/facebookresearch/faiss) ou [pgvector](https://github.com/pgvector/pgvector). |
| Base de données vectorielle | Envisagez **PostgreSQL + pgvector** pour une recherche évolutive en production.                                                                                                |

---

## Code Source

Vous trouverez le code complet ici :

👉 [https://github.com/AdrianBailador/SemanticSearchApp](https://github.com/AdrianBailador/SemanticSearchApp)

```bash
git clone https://github.com/AdrianBailador/SemanticSearchApp.git
cd SemanticSearchApp
dotnet run
```

---

## Pour Aller Plus Loin

* [OpenAI Embeddings Guide](https://platform.openai.com/docs/guides/embeddings)
* [Minimal APIs in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis)
* [Dapper GitHub Repository](https://github.com/DapperLib/Dapper)

---

## Conclusion

Avec seulement quelques composants et moins de 200 lignes de code, vous avez construit une API intelligente capable de **comprendre le langage**. C'est un excellent point de départ pour construire des applications plus intelligentes — des moteurs de recherche aux systèmes de recommandation.

✨ Envie d'aller plus loin ? Ajoutez des catégories, des pondérations, du filtrage, ou passez à un store vectoriel de niveau production comme **pgvector** ou **Pinecone**.

> Commencez simple. Montez en puissance intelligemment. Pensez sémantique.

---
