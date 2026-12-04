---
title: "AutoMapper: Komplexe Mappings in C# meistern"
summary: "Vollständiger Leitfaden zu AutoMapper in C#. Lerne fortgeschrittene Mapping-Techniken: verschachtelte Mappings, benutzerdefinierte Resolver, Value Converters, Projection mit Entity Framework, Teststrategien, Performance-Optimierung und häufige Fehler. Mit praktischen Beispielen und Best Practices."
date: "2025-09-29"
tags: ["C#", ".NET", "AutoMapper", "Object Mapping", "Entity Framework", "performance", "testing", "Best Practices", "Design Patterns", "Clean Code"]
---

![AutoMapper: Komplexe Mappings in C# meistern – von Adrián Bailador Panero](automapper.png)

## Einführung in fortgeschrittenes Mapping mit AutoMapper

Wenn du schon eine Weile mit .NET arbeitest, bist du wahrscheinlich immer wieder auf dasselbe Problem gestoßen: Eigenschaften von einer Klasse in ein DTO zu kopieren. Am Anfang wirkt das trivial, aber sobald dein Modell wächst und du Dutzende von Eigenschaften (oder schlimmer, verschachtelte) mappen musst, wird dieser Code schnell repetitiv und fehleranfällig.

Genau hier kommt AutoMapper ins Spiel. Du konfigurierst, wie die Konvertierungen ablaufen sollen, und es übernimmt den mühsamen Teil. Die Grundlagen sind schnell erlernt, aber der eigentliche Mehrwert zeigt sich in komplexeren Szenarien: Collections, Berechnungen, Projections mit Entity Framework, Testing und Performance.

In diesem Artikel zeige ich dir, wie du über einfache Beispiele hinausgehst und AutoMapper auf fortgeschrittenere Weise einsetzt – mit praktischen Beispielen und Best Practices, die du direkt in deinen Projekten anwenden kannst.

---

## Grundkonfiguration

Bevor wir zu den komplexen Szenarien kommen, starten wir mit der einfachsten Konfiguration:

```csharp
var config = new MapperConfiguration(cfg => {
    cfg.CreateMap<Source, Destination>();
});

IMapper mapper = config.CreateMapper();
````

---

## Komplexe Mappings: Fortgeschrittene Techniken

### 1. Mapping verschachtelter Eigenschaften (Flattening)

AutoMapper kann verschachtelte Objekte automatisch über Namenskonventionen „flatten“ (abflachen):

```csharp
public class Order
{
    public Customer Customer { get; set; }
}

public class Customer
{
    public string Name { get; set; }
    public Address Address { get; set; }
}

public class Address
{
    public string City { get; set; }
}

public class OrderDto
{
    public string CustomerName { get; set; }
    public string CustomerAddressCity { get; set; }
}

// Konfiguration
cfg.CreateMap<Order, OrderDto>();
```

---

### 2. Benutzerdefiniertes Mapping mit ForMember

Für spezifischere Mapping-Logik:

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.FullName, 
               opt => opt.MapFrom(src => $"{src.FirstName} {src.LastName}"))
    .ForMember(dest => dest.Age, 
               opt => opt.MapFrom(src => DateTime.Now.Year - src.BirthYear));
```

---

### 3. Bedingtes Mapping

Eigenschaften nur unter bestimmten Bedingungen mappen:

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.Status, opt => {
        opt.PreCondition(src => src.IsActive);
        opt.MapFrom(src => "Active");
    })
    .ForMember(dest => dest.Premium, 
               opt => opt.Condition(src => src.AccountBalance > 1000));
```

---

### 4. Benutzerdefinierte Resolver

Für komplexe Berechnungen oder Transformationen verwendest du Resolver:

```csharp
public class FullNameResolver : IValueResolver<Person, PersonDto, string>
{
    public string Resolve(Person source, PersonDto destination, 
                         string destMember, ResolutionContext context)
    {
        return $"{source.Title} {source.FirstName} {source.LastName}";
    }
}

cfg.CreateMap<Person, PersonDto>()
    .ForMember(dest => dest.FullName, 
               opt => opt.MapFrom<FullNameResolver>());
```

---

### 5. Collection-Mapping mit Projection

Collections automatisch transformieren:

```csharp
cfg.CreateMap<Order, OrderDto>()
    .ForMember(dest => dest.ProductNames, 
               opt => opt.MapFrom(src => src.OrderItems
                   .Select(item => item.Product.Name)
                   .ToList()));
```

So vermeidest du manuelle Schleifen in Services oder Controllern und hältst die Transformationslogik an einer zentralen Stelle.

---

### 6. Reverse Mapping (ReverseMap)

Bidirektionale Mappings erstellen:

```csharp
cfg.CreateMap<Employee, EmployeeDto>()
    .ForMember(dest => dest.DepartmentName, 
               opt => opt.MapFrom(src => src.Department.Name))
    .ReverseMap()
    .ForPath(src => src.Department.Name, 
             opt => opt.MapFrom(dest => dest.DepartmentName));
```

---

### 7. Value Converters

Bestimmte Datentypen konvertieren:

```csharp
public class DateTimeToStringConverter : IValueConverter<DateTime, string>
{
    public string Convert(DateTime source, ResolutionContext context)
    {
        return source.ToString("yyyy-MM-dd");
    }
}

cfg.CreateMap<Event, EventDto>()
    .ForMember(dest => dest.EventDate, 
               opt => opt.ConvertUsing<DateTimeToStringConverter, DateTime>(
                   src => src.EventDateTime));
```

---

### 8. Mapping mit Dependency Injection

Externe Services in Mappings verwenden:

```csharp
public class PriceResolver : IValueResolver<Product, ProductDto, decimal>
{
    private readonly IPricingService _pricingService;
    
    public PriceResolver(IPricingService pricingService)
    {
        _pricingService = pricingService;
    }
    
    public decimal Resolve(Product source, ProductDto destination, 
                          decimal destMember, ResolutionContext context)
    {
        return _pricingService.CalculatePrice(source.BasePrice, source.Category);
    }
}
```

---

### 9. Null-Substitution

Standardwerte für null-Eigenschaften definieren:

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.Description, 
               opt => opt.NullSubstitute("No description available"));
```

---

### 10. Before and After Map

Logik vor oder nach dem Mapping ausführen:

```csharp
cfg.CreateMap<User, UserDto>()
    .BeforeMap((src, dest) => {
        Console.WriteLine($"Mapping user {src.Id}");
    })
    .AfterMap((src, dest) => {
        dest.MappedAt = DateTime.UtcNow;
    });
```

---

## Performance-Überlegungen

### Die Kosten der Reflection

AutoMapper basiert auf Reflection und Expression-Kompilierung, was Overhead erzeugt. Für sehr einfache Mappings in performancekritischen Schleifen kann manuelles Mapping schneller sein:

```csharp
// Manuelles Mapping – schneller für einfache Fälle
var dto = new PersonDto 
{
    Id = person.Id,
    Name = person.Name
};

// vs. AutoMapper – hier unnötiger Overhead
var dto = mapper.Map<PersonDto>(person);
```

---

### ProjectTo: Entscheidende Optimierung mit Entity Framework

Vollständige Entitäten zu laden und im Speicher zu mappen ist ineffizient. `ProjectTo()` erzeugt eine optimierte SQL-Abfrage:

```csharp
var dtos = await context.Orders
    .ProjectTo<OrderDto>(mapper.ConfigurationProvider)
    .ToListAsync();
```

So werden nur die notwendigen Spalten selektiert, was Speicherverbrauch und Ausführungszeit reduziert. Bei Tausenden von Datensätzen ist der Unterschied erheblich.

---

## Mappings testen

Eine zentrale Praxis bei AutoMapper ist es, die Konfiguration zu validieren, um Probleme frühzeitig zu erkennen:

```csharp
var config = new MapperConfiguration(cfg => {
    cfg.CreateMap<User, UserDto>();
});

config.AssertConfigurationIsValid(); // Wirft eine Exception, wenn die Mappings ungültig sind
```

Du kannst außerdem Unit-Tests schreiben, um sicherzustellen, dass die Mappings gültig bleiben, während sich deine Modelle weiterentwickeln:

```csharp
[Fact]
public void AutoMapper_Configuration_IsValid()
{
    var config = new MapperConfiguration(cfg => {
        cfg.AddProfile<MappingProfile>();
    });

    config.AssertConfigurationIsValid();
}
```

---

## Häufige Fehler und wie man sie vermeidet

* **Nicht gemappte Eigenschaften:** AutoMapper ignoriert nicht gemappte Eigenschaften standardmäßig, was Fehler verschleiern kann. Nutze `AssertConfigurationIsValid()`, um sie zu erkennen.
* **Mapping nach der Materialisierung:** Lade keine vollständigen Entitäten in den Speicher, bevor du mappst. Nutze `ProjectTo()` mit EF-Abfragen.
* **AutoMapper übermäßig einsetzen:** Bei trivialen Mappings in Hot Paths kann manuelles Mapping weiterhin schneller sein.
* **Verstreute Konfiguration:** Halte Mappings in Profiles organisiert, um Duplizierung zu vermeiden und die Wartbarkeit zu verbessern.

---

## Best Practices

* Organisiere Mappings in **Profiles**.
* Validiere die Konfiguration mit `AssertConfigurationIsValid()`.
* Nutze `ProjectTo()` statt `Map()` bei EF.
* Dokumentiere komplexe Mappings für dein Team.

---

## Fazit

AutoMapper ist mehr als nur ein Werkzeug, um repetitiven Boilerplate zu vermeiden: Richtig konfiguriert verbessert es sowohl die Klarheit als auch die Performance deiner Anwendungen.

Setze es mit Bedacht ein. Für einfache, performancekritische Mappings kann manuelles Mapping weiterhin die bessere Wahl sein. Für Collections, verschachtelte Eigenschaften oder EF-Projections bietet AutoMapper eine saubere, wartbare Lösung.

Zwei zentrale Praktiken machen den größten Unterschied: die Konfiguration in Tests validieren und `ProjectTo()` nutzen, um unnötigen Datenbank-Overhead zu vermeiden. Mit diesen beiden Maßnahmen lassen sich die meisten gängigen Fehler vermeiden.

---



