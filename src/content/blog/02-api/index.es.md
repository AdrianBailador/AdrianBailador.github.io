---
title: "Rest API en C#"
summary: "En C# existen dos opciones principales para crear APIs: SOAP (Simple Object Access Protocol) y REST (Representational State Transfer)."
date: "May 03 2024"
draft: false
tags:
- C#
- .NET
- Rest Api
- SOAP
---

### 1. **¿Qué es una API?**

Una API, o Application Programming Interface, actúa como punto de entrada a un proyecto desde fuentes externas. Tanto si desarrollas como si consumes APIs, estas funcionan como conectores entre distintos componentes de software. En una arquitectura de microservicios, las APIs desempeñan un papel fundamental al permitir la comunicación entre los distintos módulos o proyectos.

### 2. **Tipos de API en C#**

En C# existen dos opciones principales para crear APIs: SOAP (Simple Object Access Protocol) y REST (Representational State Transfer).

#### 2.1 **Diferencias entre SOAP y REST**

- **Protocolo:** SOAP es un protocolo, mientras que REST es un estilo arquitectónico que opera sobre el protocolo HTTP.

- **Desarrollo:** Los servicios SOAP suelen requerir más tiempo de desarrollo tanto en el cliente como en el servidor. REST, en cambio, opera sobre el protocolo HTTP, lo que agiliza el desarrollo de la API.

- **Gestión del estado:** SOAP puede mantener estado entre peticiones, mientras que REST trata cada petición de forma independiente. Los servicios SOAP se consideran más seguros debido a la comunicación basada en XML (.wsdl).

### 3. **Creación de una API en C#**

Al crear APIs, es fundamental diseñar los endpoints teniendo en cuenta las operaciones CRUD.

#### 3.1 **¿Qué es CRUD?**
CRUD significa Create (POST), Read (GET), Update (PUT) y Delete (DELETE). Estos métodos HTTP cubren la mayoría de las acciones en las interacciones con una API.

En C#, el punto de entrada se define en los controladores. Asegúrate de que la clase `Startup.cs` incluya el servicio que añade los controladores:

```csharp
public void ConfigureServices(IServiceCollection services) 
{ 
    services.AddControllers(); 
}
```

Y en el método `Configure`, especifica que se busquen estos endpoints en los controladores:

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

#### 3.2 **Creación de endpoints**

En C#, los endpoints se crean en los controladores. Por ejemplo, consideremos un `ExampleController`:

```csharp
[ApiController] 
public class ExampleController : Controller 
{ 
    // Methods  
}
```

- **Crear un endpoint GET en C#**

Un endpoint GET se usa para la lectura. Define un método con el atributo `[HttpGet]`:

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

- **Crear un endpoint POST en C#**

Un endpoint POST para actualizar datos. Define la ruta con `[HttpPost]`:

```csharp
[HttpPost("insertemployee")] 
public int InsertEmployee(Employee employee) 
{ 
    // Code to insert employee into the database 
    return 1; 
}
```

Configura Postman para enviar las peticiones con el método HTTP, la URL, las cabeceras y el cuerpo JSON adecuados.

### Otros aspectos

Es habitual incluir el nombre del controlador como parte de la URL. Usa el decorador `[Route("[Controller]")]` en la clase del controlador:

```csharp
[ApiController] 
[Route("[Controller]")] 
public class ExampleController : Controller 
{ 
    // Methods  
}
```

### Conclusión

En el entorno de trabajo actual, entender las APIs es fundamental, tanto si trabajas con microservicios como si consumes o proporcionas servicios de API. Reconocer las diferencias entre SOAP y REST es esencial para un buen diseño. Las APIs facilitan el desarrollo al reducir la complejidad del código, ayudar en las pruebas y agilizar la resolución de errores.
