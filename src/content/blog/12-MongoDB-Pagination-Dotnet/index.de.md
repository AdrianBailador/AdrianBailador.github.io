---
title: "Eine API in .NET mit MongoDB und Paginierung erstellen"
summary: "Lerne, wie du mit .NET und MongoDB eine RESTful-API aufbaust, mit Fokus auf der Implementierung von Paginierung, um große Datenmengen effizient zu verwalten."
date: "2025-04-27"
tags: [".NET", "MongoDB", "Pagination"]
---

![MongoDB and .NET](mongo.png)

---

## Einführung

In diesem Artikel gehen wir den Prozess durch, eine **RESTful-API** mit **.NET** und **MongoDB** zu erstellen, mit Fokus auf der Implementierung von **Paginierung**. Paginierung ist essenziell bei der Arbeit mit großen Datenmengen, da sie hilft, die Daten in kleinere, besser handhabbare Blöcke aufzuteilen, was sowohl die Performance als auch die Nutzererfahrung verbessert.

Falls dir einige dieser Konzepte noch neu sind, keine Sorge – wir erklären alles Schritt für Schritt.

---

## Warum Paginierung verwenden?

Paginierung ist eine Technik, um große Datenmengen in Seiten aufzuteilen, sodass nicht alle Daten auf einmal geladen werden. Das ist entscheidend bei der Arbeit mit großen Datenmengen, da es die Performance verbessert und die Ladezeit für den Nutzer reduziert.

In **MongoDB** setzen wir Paginierung mit den Methoden `.Skip()` und `.Limit()` um. Die Methode `.Skip()` überspringt Datensätze aus vorherigen Seiten, während `.Limit()` die Anzahl der zurückgegebenen Datensätze begrenzt. Durch die Kombination dieser beiden Methoden können wir pro Anfrage nur einen Teil der Daten anzeigen.

---

## Voraussetzungen

Bevor wir beginnen, stelle sicher, dass du Folgendes hast:

- **.NET SDK** (falls nicht vorhanden, [hier herunterladen](https://dotnet.microsoft.com/download/dotnet)).
- **MongoDB** installiert oder Zugang zu **MongoDB Atlas** (dem Cloud-Dienst).
- Einen Code-Editor wie **Visual Studio Code**.

---

## Schritt 1: Das Projekt erstellen

Beginnen wir mit der Erstellung des **.NET**-Projekts. Öffne dein Terminal und führe aus:

```bash
dotnet new webapi -n MongoPaginationApi
cd MongoPaginationApi
```

Dadurch wird ein neues Web-API-Projekt im Ordner **MongoPaginationApi** erstellt.

---

## Schritt 2: MongoDB-Treiber installieren

Als Nächstes müssen wir den MongoDB-Treiber installieren, um eine Verbindung zur MongoDB-Datenbank herstellen zu können. Führe den folgenden Befehl aus:

```bash
dotnet add package MongoDB.Driver
```

---

## Schritt 3: MongoDB konfigurieren

Jetzt richten wir die Verbindung zu MongoDB ein. Öffne **appsettings.json** und füge deinen MongoDB-Connection-String hinzu:

```json
{
  "MongoDB": {
    "ConnectionString": "mongodb://localhost:27017",
    "DatabaseName": "ProductDb",
    "CollectionName": "Products"
  }
}
```

Ersetze `"localhost:27017"` durch deinen Connection-String, falls du MongoDB Atlas oder einen anderen Host verwendest.

---

## Schritt 4: Das Product-Modell erstellen

Als Nächstes müssen wir das **Product**-Modell erstellen, das die Struktur der Daten definiert, mit denen wir arbeiten werden. Erstelle eine Datei namens **Product.cs** im Ordner **Models**:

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

## Schritt 5: Den Product-Service erstellen

Nun erstellen wir den Service, der die MongoDB-Interaktionen übernimmt und die Paginierungslogik implementiert. Erstelle eine Datei namens **ProductService.cs** im Ordner **Services**:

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
            .Find(product => true)  // Hier kann ein Filter hinzugefügt werden
            .Skip((page - 1) * pageSize)  // Überspringt Produkte aus vorherigen Seiten
            .Limit(pageSize)  // Begrenzt die Ergebnisse auf die Seitengröße
            .ToList();
    }

    public void Create(Product product)
    {
        _products.InsertOne(product);
    }
}
```

---

## Schritt 6: Den Products-Controller erstellen

Jetzt erstellen wir einen Controller, der die API-Anfragen verarbeitet. Erstelle eine Datei namens **ProductsController.cs** im Ordner **Controllers**:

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

Dieser Controller stellt einen `GET`-Endpunkt bereit, der die Parameter `page` und `pageSize` akzeptiert und die paginierten Produkte zurückgibt.

---

## Schritt 7: Den Seeder erstellen

Um die API zu testen, erstellen wir einen **Seeder**, der 100 Beispielprodukte in die Datenbank einfügt. Erstelle eine Datei namens **Seeder.cs** im Ordner **Services**:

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

Stelle sicher, dass der **Seeder** beim Start der App ausgeführt wird. Öffne **Program.cs** und füge diesen Code hinzu, damit der Seeder automatisch läuft:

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

## Schritt 8: Die Ergebnisse überprüfen

Es gibt zwei Möglichkeiten zu prüfen, ob die 100 Produkte erfolgreich eingefügt wurden:

1. **Swagger**: Öffne **http://localhost:5000/swagger**, um auf Swagger zuzugreifen – ein Tool, mit dem du mit deiner API interagieren kannst. Du kannst die Paginierung testen, indem du die Parameter `page` und `pageSize` in der Anfrage setzt.

2. **MongoDB Compass**: Nutze **MongoDB Compass**, um die Daten in deiner Datenbank visuell zu überprüfen.

---

## Fazit

Wir haben erfolgreich eine RESTful-API in **.NET** erstellt, die sich mit **MongoDB** verbindet und **Paginierung** nutzt, um große Datenmengen zu verwalten. Mit dieser Grundlage kannst du die API weiter ausbauen, etwa um Filterung, Suche oder Authentifizierung.

Schau dir gerne den vollständigen Quellcode in meinem [GitHub-Repository](https://github.com/AdrianBailador/MongoPaginationApi) an.

---
