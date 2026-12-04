---
title: "Rest API in C#"
summary: "In C# gibt es zwei Hauptoptionen zum Erstellen von APIs: SOAP (Simple Object Access Protocol) und REST (Representational State Transfer)."
date: "May 03 2024"
draft: false
tags:
- C#
- .NET
- Rest Api
- SOAP
---

### 1. **Was ist eine API?**

Eine API, kurz für Application Programming Interface, dient als Einstiegspunkt in ein Projekt von außen. Egal, ob du APIs entwickelst oder konsumierst, sie fungieren als Verbindungsstück zwischen verschiedenen Softwarekomponenten. In einer Microservices-Architektur spielen APIs eine zentrale Rolle, da sie die Kommunikation zwischen den verschiedenen Modulen oder Projekten ermöglichen.

### 2. **Arten von APIs in C#**

In C# gibt es zwei Hauptoptionen zum Erstellen von APIs: SOAP (Simple Object Access Protocol) und REST (Representational State Transfer).

#### 2.1 **Unterschiede zwischen SOAP und REST**

- **Protokoll:** SOAP ist ein Protokoll, während REST ein Architekturstil ist, der auf dem HTTP-Protokoll aufbaut.

- **Entwicklung:** SOAP-Services erfordern in der Regel mehr Entwicklungszeit, sowohl auf Client- als auch auf Serverseite. REST hingegen arbeitet über das HTTP-Protokoll, was die API-Entwicklung beschleunigt.

- **Zustandsverwaltung:** SOAP kann den Zustand zwischen Anfragen beibehalten, während REST jede Anfrage unabhängig behandelt. SOAP-Services gelten aufgrund der XML-basierten (.wsdl) Kommunikation als sicherer.

### 3. **Eine API in C# erstellen**

Beim Erstellen von APIs ist es entscheidend, die Endpunkte mit Blick auf CRUD-Operationen zu entwerfen.

#### 3.1 **Was ist CRUD?**
CRUD steht für Create (POST), Read (GET), Update (PUT) und Delete (DELETE). Diese HTTP-Methoden decken den Großteil der Aktionen bei API-Interaktionen ab.

In C# wird der Einstiegspunkt in den Controllern definiert. Stelle sicher, dass die Klasse `Startup.cs` den Dienst enthält, der die Controller hinzufügt:

```csharp
public void ConfigureServices(IServiceCollection services) 
{ 
    services.AddControllers(); 
}
```

Und in der `Configure`-Methode gibst du an, dass nach diesen Endpunkten in den Controllern gesucht werden soll:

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

#### 3.2 **Endpunkte erstellen**

In C# werden Endpunkte in den Controllern erstellt. Betrachten wir zum Beispiel einen `ExampleController`:

```csharp
[ApiController] 
public class ExampleController : Controller 
{ 
    // Methods  
}
```

- **Einen GET-Endpunkt in C# erstellen**

Ein GET-Endpunkt wird zum Lesen verwendet. Definiere eine Methode mit dem Attribut `[HttpGet]`:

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

- **Einen POST-Endpunkt in C# erstellen**

Ein POST-Endpunkt zum Aktualisieren von Daten. Definiere die Route mit `[HttpPost]`:

```csharp
[HttpPost("insertemployee")] 
public int InsertEmployee(Employee employee) 
{ 
    // Code to insert employee into the database 
    return 1; 
}
```

Konfiguriere Postman so, dass es Anfragen mit der passenden HTTP-Methode, URL, den Headern und dem JSON-Body sendet.

### Weitere Punkte

Es ist üblich, den Namen des Controllers als Teil der URL anzugeben. Verwende dafür den Decorator `[Route("[Controller]")]` in der Controller-Klasse:

```csharp
[ApiController] 
[Route("[Controller]")] 
public class ExampleController : Controller 
{ 
    // Methods  
}
```

### Fazit

Im heutigen Arbeitsumfeld ist das Verständnis von APIs entscheidend, egal ob man mit Microservices arbeitet oder API-Dienste konsumiert bzw. bereitstellt. Die Unterschiede zwischen SOAP und REST zu kennen, ist für ein gutes Design unerlässlich. APIs erleichtern die Entwicklung, indem sie die Codekomplexität reduzieren, das Testen unterstützen und die Fehlerbehebung beschleunigen.
