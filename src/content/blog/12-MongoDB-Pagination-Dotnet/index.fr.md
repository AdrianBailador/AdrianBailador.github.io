---
title: "Créer une API en .NET avec MongoDB et la pagination"
summary: "Apprenez à construire une API RESTful avec .NET et MongoDB, en mettant l'accent sur l'implémentation de la pagination pour gérer efficacement de grands volumes de données."
date: "2025-04-27"
tags: [".NET", "MongoDB", "Pagination"]
---

![MongoDB and .NET](mongo.png)

---

## Introduction

Dans cet article, nous allons parcourir le processus de création d'une **API RESTful** avec **.NET** et **MongoDB**, en mettant l'accent sur l'implémentation de la **pagination**. La pagination est essentielle lorsqu'on travaille avec de grands volumes de données, car elle permet de les diviser en blocs plus petits et plus gérables, ce qui améliore à la fois les performances et l'expérience utilisateur.

Si vous n'êtes pas familier avec certains de ces concepts, ne vous inquiétez pas : nous expliquerons tout étape par étape.

---

## Pourquoi utiliser la pagination ?

La pagination est une technique utilisée pour diviser de grands volumes de données en pages, afin d'éviter de charger toutes les données en une seule fois. C'est crucial lorsqu'on travaille avec de grandes quantités de données, car cela améliore les performances et réduit le temps de chargement pour l'utilisateur.

Dans **MongoDB**, nous réalisons la pagination à l'aide des méthodes `.Skip()` et `.Limit()`. La méthode `.Skip()` ignore les enregistrements des pages précédentes, tandis que `.Limit()` limite le nombre d'enregistrements renvoyés. En combinant ces deux méthodes, nous pouvons afficher seulement une partie des données par requête.

---

## Prérequis

Avant de commencer, assurez-vous de disposer des éléments suivants :

- **.NET SDK** (si vous ne l'avez pas, [téléchargez-le ici](https://dotnet.microsoft.com/download/dotnet)).
- **MongoDB** installé ou un accès à **MongoDB Atlas** (le service cloud).
- Un éditeur de code comme **Visual Studio Code**.

---

## Étape 1 : Créer le projet

Commençons par créer le projet **.NET**. Ouvrez votre terminal et exécutez :

```bash
dotnet new webapi -n MongoPaginationApi
cd MongoPaginationApi
```

Cela créera un nouveau projet d'API web dans le dossier **MongoPaginationApi**.

---

## Étape 2 : Installer le driver MongoDB

Ensuite, nous devons installer le driver MongoDB afin de pouvoir nous connecter à la base de données. Exécutez la commande suivante :

```bash
dotnet add package MongoDB.Driver
```

---

## Étape 3 : Configurer MongoDB

Configurons maintenant la connexion à MongoDB. Ouvrez **appsettings.json** et ajoutez votre chaîne de connexion MongoDB :

```json
{
  "MongoDB": {
    "ConnectionString": "mongodb://localhost:27017",
    "DatabaseName": "ProductDb",
    "CollectionName": "Products"
  }
}
```

Remplacez `"localhost:27017"` par votre chaîne de connexion si vous utilisez MongoDB Atlas ou un autre hébergeur.

---

## Étape 4 : Créer le modèle Product

Ensuite, nous devons créer le modèle **Product**, qui définira la structure des données que nous allons manipuler. Créez un fichier nommé **Product.cs** dans le dossier **Models** :

```csharp
public class Product
{
    public string Id { get; set; }
    public string Name { get; set; }
    public string Category { get; set; }
    public decimal Price { get; set; }
}
```

---

## Étape 5 : Créer le service Product

Nous allons maintenant créer le service qui gérera les interactions avec MongoDB et implémentera la logique de pagination. Créez un fichier nommé **ProductService.cs** dans le dossier **Services** :

```csharp
public class ProductService
{
    private readonly IMongoCollection<Product> _products;

    public ProductService(IConfiguration config)
    {
        var client = new MongoClient(config.GetValue<string>("MongoDB:ConnectionString"));
        var database = client.GetDatabase(config.GetValue<string>("MongoDB:DatabaseName"));
        _products = database.GetCollection<Product>(config.GetValue<string>("MongoDB:CollectionName"));
    }

    public List<Product> Get(int page, int pageSize)
    {
        return _products
            .Find(product => true)  // Un filtre peut être ajouté ici
            .Skip((page - 1) * pageSize)  // Ignore les produits des pages précédentes
            .Limit(pageSize)  // Limite les résultats à la taille de la page
            .ToList();
    }

    public void Create(Product product)
    {
        _products.InsertOne(product);
    }
}
```

---

## Étape 6 : Créer le contrôleur Products

Nous allons maintenant créer un contrôleur pour gérer les requêtes de l'API. Créez un fichier nommé **ProductsController.cs** dans le dossier **Controllers** :

```csharp
[Route("api/[controller]")]
[ApiController]
public class ProductsController : ControllerBase
{
    private readonly ProductService _productService;

    public ProductsController(ProductService productService)
    {
        _productService = productService;
    }

    [HttpGet]
    public ActionResult<List<Product>> Get(int page = 1, int pageSize = 10)
    {
        var products = _productService.Get(page, pageSize);
        return Ok(products);
    }
}
```

Ce contrôleur expose un endpoint `GET` qui accepte les paramètres `page` et `pageSize` et renvoie les produits paginés.

---

## Étape 7 : Créer le Seeder

Pour tester l'API, créons un **Seeder** qui insérera 100 produits d'exemple dans la base de données. Créez un fichier nommé **Seeder.cs** dans le dossier **Services** :

```csharp
public class Seeder
{
    private readonly ProductService _productService;

    public Seeder(ProductService productService)
    {
        _productService = productService;
    }

    public void Seed()
    {
        var products = new List<Product>();
        for (int i = 1; i <= 100; i++)
        {
            products.Add(new Product { Name = $"Product {i}", Category = "Books", Price = new Random().Next(1, 100) });
        }

        foreach (var product in products)
        {
            _productService.Create(product);
        }
    }
}
```

Veillez à exécuter le **Seeder** au démarrage de l'application. Ouvrez **Program.cs** et ajoutez ce code pour que le Seeder s'exécute automatiquement :

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<ProductService>();
builder.Services.AddSingleton<Seeder>();

var app = builder.Build();
var seeder = app.Services.GetRequiredService<Seeder>();
seeder.Seed();

app.MapControllers();
app.Run();
```

---

## Étape 8 : Vérifier les résultats

Il existe deux façons de vérifier que les 100 produits ont bien été insérés :

1. **Swagger** : ouvrez **http://localhost:5000/swagger** pour accéder à Swagger, un outil qui vous permet d'interagir avec votre API. Vous pouvez tester la pagination en définissant les paramètres `page` et `pageSize` dans la requête.

2. **MongoDB Compass** : utilisez **MongoDB Compass** pour inspecter visuellement les données de votre base.

---

## Conclusion

Nous avons créé avec succès une API RESTful en **.NET** qui se connecte à **MongoDB** et utilise la **pagination** pour gérer de grands volumes de données. Avec cette base, vous pouvez continuer à étendre l'API en ajoutant d'autres fonctionnalités comme le filtrage, la recherche ou l'authentification.

N'hésitez pas à consulter le code source complet sur mon [dépôt GitHub](https://github.com/AdrianBailador/MongoPaginationApi).

---
