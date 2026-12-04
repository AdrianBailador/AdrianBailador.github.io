---
title: "Rest API en C#"
summary: "En C#, il existe deux options principales pour créer des API : SOAP (Simple Object Access Protocol) et REST (Representational State Transfer)."
date: "May 03 2024"
draft: false
tags:
- C#
- .NET
- Rest Api
- SOAP
---

### 1. **Qu'est-ce qu'une API ?**

Une API, ou Application Programming Interface, constitue le point d'entrée d'un projet depuis des sources externes. Que vous développiez ou que vous consommiez des API, elles jouent le rôle de connecteurs entre différents composants logiciels. Dans une architecture de microservices, les API jouent un rôle central en permettant la communication entre les différents modules ou projets.

### 2. **Types d'API en C#**

En C#, il existe deux options principales pour créer des API : SOAP (Simple Object Access Protocol) et REST (Representational State Transfer).

#### 2.1 **Différences entre SOAP et REST**

- **Protocole :** SOAP est un protocole, alors que REST est un style architectural fonctionnant sur le protocole HTTP.

- **Développement :** Les services SOAP nécessitent généralement plus de temps de développement, à la fois côté client et côté serveur. REST, en revanche, fonctionne sur le protocole HTTP, ce qui rend le développement d'API plus rapide.

- **Gestion de l'état :** SOAP peut conserver un état entre les requêtes, tandis que REST traite chaque requête de manière indépendante. Les services SOAP sont considérés comme plus sécurisés en raison de la communication basée sur XML (.wsdl).

### 3. **Créer une API en C#**

Lors de la création d'API, il est essentiel de concevoir les endpoints en pensant aux opérations CRUD.

#### 3.1 **Qu'est-ce que CRUD ?**
CRUD signifie Create (POST), Read (GET), Update (PUT) et Delete (DELETE). Ces méthodes HTTP couvrent la majorité des actions dans les interactions avec une API.

En C#, le point d'entrée est défini dans les contrôleurs. Assurez-vous que la classe `Startup.cs` inclut bien le service qui ajoute les contrôleurs :

```csharp
public void ConfigureServices(IServiceCollection services) 
{ 
    services.AddControllers(); 
}
```

Et dans la méthode `Configure`, précisez qu'il faut rechercher ces endpoints dans les contrôleurs :

```csharp
app.UseEndpoints(endpoints => 
{ 
    endpoints.MapGet("/", async context => 
    { 
        await context.Response.WriteAsync("Hello World!"); 
    }); 
    endpoints.MapControllers(); 
});
```

#### 3.2 **Créer des endpoints**

En C#, les endpoints sont créés dans les contrôleurs. Prenons par exemple un `ExampleController` :

```csharp
[ApiController] 
public class ExampleController : Controller 
{ 
    // Methods  
}
```

- **Créer un endpoint GET en C#**

Un endpoint GET est utilisé pour la lecture. Définissez une méthode avec l'attribut `[HttpGet]` :

```csharp
[HttpGet("name/{id}")] 
public string ReadName(int id) 
{ 
    return id switch 
    { 
        1 => "Adri", 
        2 => "Codú", 
        _ => throw new System.NotImplementedException() 
    }; 
}
```

- **Créer un endpoint POST en C#**

Un endpoint POST pour la mise à jour des données. Définissez la route avec `[HttpPost]` :

```csharp
[HttpPost("insertemployee")] 
public int InsertEmployee(Employee employee) 
{ 
    // Code to insert employee into the database 
    return 1; 
}
```

Configurez Postman pour envoyer les requêtes avec la méthode HTTP, l'URL, les en-têtes et le corps JSON appropriés.

### Autres points

Il est courant d'inclure le nom du contrôleur dans l'URL. Utilisez le décorateur `[Route("[Controller]")]` dans la classe du contrôleur :

```csharp
[ApiController] 
[Route("[Controller]")] 
public class ExampleController : Controller 
{ 
    // Methods  
}
```

### Conclusion

Dans l'environnement de travail actuel, comprendre les API est essentiel, que l'on travaille avec des microservices ou que l'on consomme ou fournisse des services d'API. Reconnaître les différences entre SOAP et REST est indispensable pour une conception efficace. Les API facilitent le développement en réduisant la complexité du code, en facilitant les tests et en accélérant la résolution des bugs.
