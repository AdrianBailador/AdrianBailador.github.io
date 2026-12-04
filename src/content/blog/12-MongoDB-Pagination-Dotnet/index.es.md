---
title: "Crear una API en .NET con MongoDB y paginación"
summary: "Aprende a construir una API RESTful usando .NET y MongoDB, centrándonos en implementar paginación para gestionar grandes volúmenes de datos de forma eficiente."
date: "2025-04-27"
tags: [".NET", "MongoDB", "Pagination"]
---

![MongoDB and .NET](mongo.png)

---

## Introducción

En este artículo recorreremos el proceso de crear una **API RESTful** usando **.NET** y **MongoDB**, centrándonos en implementar **paginación**. La paginación es esencial cuando se trabaja con grandes volúmenes de datos, ya que ayuda a dividirlos en bloques más pequeños y manejables, mejorando tanto el rendimiento como la experiencia de usuario.

Si no estás familiarizado con alguno de estos conceptos, no te preocupes: lo explicaremos todo paso a paso.

---

## ¿Por qué usar paginación?

La paginación es una técnica que se usa para dividir grandes volúmenes de datos en páginas, evitando cargar todos los datos de golpe. Esto es crucial cuando se trabaja con grandes cantidades de información, ya que mejora el rendimiento y reduce el tiempo de carga para el usuario.

En **MongoDB**, implementamos la paginación con los métodos `.Skip()` y `.Limit()`. El método `.Skip()` omite los registros de páginas anteriores, mientras que `.Limit()` limita el número de registros devueltos. Combinando ambos métodos, podemos mostrar solo una porción de los datos por petición.

---

## Requisitos previos

Antes de empezar, asegúrate de tener lo siguiente:

- **.NET SDK** (si no lo tienes, [descárgalo aquí](https://dotnet.microsoft.com/download/dotnet)).
- **MongoDB** instalado o acceso a **MongoDB Atlas** (el servicio en la nube).
- Un editor de código como **Visual Studio Code**.

---

## Paso 1: Crear el proyecto

Empecemos creando el proyecto **.NET**. Abre tu terminal y ejecuta:

```bash
dotnet new webapi -n MongoPaginationApi
cd MongoPaginationApi
```

Esto creará un nuevo proyecto de API web en la carpeta **MongoPaginationApi**.

---

## Paso 2: Instalar el driver de MongoDB

A continuación, necesitamos instalar el driver de MongoDB para poder conectarnos a la base de datos. Ejecuta el siguiente comando:

```bash
dotnet add package MongoDB.Driver
```

---

## Paso 3: Configurar MongoDB

Ahora configuremos la conexión a MongoDB. Abre **appsettings.json** y añade tu cadena de conexión de MongoDB:

```json
{
  "MongoDB": {
    "ConnectionString": "mongodb://localhost:27017",
    "DatabaseName": "ProductDb",
    "CollectionName": "Products"
  }
}
```

Sustituye `"localhost:27017"` por tu cadena de conexión si estás usando MongoDB Atlas u otro host.

---

## Paso 4: Crear el modelo Product

A continuación, necesitamos crear el modelo **Product**, que definirá la estructura de los datos con los que trabajaremos. Crea un archivo llamado **Product.cs** en la carpeta **Models**:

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

## Paso 5: Crear el servicio Product

Ahora crearemos el servicio que gestionará las interacciones con MongoDB e implementará la lógica de paginación. Crea un archivo llamado **ProductService.cs** en la carpeta **Services**:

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
            .Find(product => true)  // Aquí se puede añadir un filtro
            .Skip((page - 1) * pageSize)  // Omite los productos de páginas anteriores
            .Limit(pageSize)  // Limita los resultados al tamaño de página
            .ToList();
    }

    public void Create(Product product)
    {
        _products.InsertOne(product);
    }
}
```

---

## Paso 6: Crear el controlador Products

Ahora crearemos un controlador para gestionar las peticiones a la API. Crea un archivo llamado **ProductsController.cs** en la carpeta **Controllers**:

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

Este controlador expone un endpoint `GET` que acepta los parámetros `page` y `pageSize` y devuelve los productos paginados.

---

## Paso 7: Crear el Seeder

Para probar la API, vamos a crear un **Seeder** que insertará 100 productos de ejemplo en la base de datos. Crea un archivo llamado **Seeder.cs** en la carpeta **Services**:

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

Asegúrate de ejecutar el **Seeder** al iniciar la aplicación. Abre **Program.cs** y añade este código para que el Seeder se ejecute automáticamente:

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

## Paso 8: Verificar los resultados

Hay dos formas de comprobar que los 100 productos se insertaron correctamente:

1. **Swagger**: abre **http://localhost:5000/swagger** para acceder a Swagger, una herramienta que te permite interactuar con tu API. Puedes probar la paginación configurando los parámetros `page` y `pageSize` en la petición.

2. **MongoDB Compass**: usa **MongoDB Compass** para inspeccionar visualmente los datos de tu base de datos.

---

## Conclusión

Hemos creado con éxito una API RESTful en **.NET** que se conecta a **MongoDB** y usa **paginación** para gestionar grandes volúmenes de datos. Con esta base, puedes seguir ampliando la API añadiendo más funcionalidades como filtrado, búsqueda o autenticación.

No dudes en revisar el código fuente completo en mi [repositorio de GitHub](https://github.com/AdrianBailador/MongoPaginationApi).

---
