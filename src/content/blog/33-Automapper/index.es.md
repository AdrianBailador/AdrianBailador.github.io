---
title: "AutoMapper: Dominando Mappings Complejos en C#"
summary: "Guía completa de AutoMapper en C#. Aprende técnicas avanzadas de mapping: mappings anidados, resolvers personalizados, value converters, projection con Entity Framework, estrategias de testing, optimización de rendimiento y errores habituales. Incluye ejemplos prácticos y buenas prácticas."
date: "2025-09-29"
tags: ["C#", ".NET", "AutoMapper", "Object Mapping", "Entity Framework", "performance", "testing", "Best Practices", "Design Patterns", "Clean Code"]
---

![AutoMapper: Dominando Mappings Complejos en C# – por Adrián Bailador Panero](automapper.png)

## Introducción al Mapping Avanzado con AutoMapper

Si llevas un tiempo trabajando con .NET, es muy probable que te hayas enfrentado una y otra vez al mismo problema: copiar propiedades de una clase a un DTO. Al principio parece trivial, pero en cuanto el modelo crece y tienes que mapear decenas de propiedades (o peor, propiedades anidadas), mantener ese código se vuelve rápidamente repetitivo y propenso a errores.

Ahí es donde entra AutoMapper. Configuras cómo quieres que ocurran las conversiones y él se encarga de la parte tediosa. Lo básico se aprende rápido, pero el verdadero valor aparece en los escenarios más complejos: colecciones, cálculos, projections con Entity Framework, testing y performance.

En este artículo te muestro cómo ir más allá de los ejemplos sencillos y usar AutoMapper de formas más avanzadas, con ejemplos prácticos y buenas prácticas que puedes aplicar directamente en tus proyectos.

---

## Configuración Básica

Antes de meternos en escenarios complejos, empecemos con la configuración más sencilla:

```csharp
var config = new MapperConfiguration(cfg => {
    cfg.CreateMap<Source, Destination>();
});

IMapper mapper = config.CreateMapper();
````

---

## Mappings Complejos: Técnicas Avanzadas

### 1. Mapping de Propiedades Anidadas (Flattening)

AutoMapper puede "aplanar" objetos anidados automáticamente usando convenciones de nombrado:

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

// Configuración
cfg.CreateMap<Order, OrderDto>();
```

---

### 2. Mapping Personalizado con ForMember

Para lógica de mapping más específica:

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.FullName, 
               opt => opt.MapFrom(src => $"{src.FirstName} {src.LastName}"))
    .ForMember(dest => dest.Age, 
               opt => opt.MapFrom(src => DateTime.Now.Year - src.BirthYear));
```

---

### 3. Mapping Condicional

Mapea propiedades solo cuando se cumplen ciertas condiciones:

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

### 4. Resolvers Personalizados

Para cálculos o transformaciones complejas, usa resolvers:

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

### 5. Mapping de Colecciones con Projection

Transforma colecciones automáticamente:

```csharp
cfg.CreateMap<Order, OrderDto>()
    .ForMember(dest => dest.ProductNames, 
               opt => opt.MapFrom(src => src.OrderItems
                   .Select(item => item.Product.Name)
                   .ToList()));
```

Esto evita bucles manuales en servicios o controladores y mantiene la lógica de transformación centralizada en un único lugar.

---

### 6. Mapping Inverso (ReverseMap)

Crea mappings bidireccionales:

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

Convierte tipos de datos específicos:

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

### 8. Mapping con Dependency Injection

Usa servicios externos dentro de los mappings:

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

### 9. Sustitución de Nulos

Define valores por defecto para propiedades nulas:

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.Description, 
               opt => opt.NullSubstitute("No description available"));
```

---

### 10. Before y After Map

Ejecuta lógica antes o después del mapping:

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

## Consideraciones de Rendimiento

### El Coste de la Reflection

AutoMapper se apoya en reflection y compilación de expressions, lo que introduce overhead. Para mappings muy simples dentro de bucles de alto rendimiento, el mapping manual puede ser más rápido:

```csharp
// Mapping manual – más rápido para casos simples
var dto = new PersonDto 
{
    Id = person.Id,
    Name = person.Name
};

// vs AutoMapper – overhead innecesario aquí
var dto = mapper.Map<PersonDto>(person);
```

---

### ProjectTo: Optimización Crítica con Entity Framework

Traer entidades completas y mapear en memoria es ineficiente. `ProjectTo()` genera una consulta SQL optimizada:

```csharp
var dtos = await context.Orders
    .ProjectTo<OrderDto>(mapper.ConfigurationProvider)
    .ToListAsync();
```

Esto selecciona solo las columnas necesarias, reduciendo el uso de memoria y el tiempo de ejecución. Con miles de registros, la diferencia es significativa.

---

## Testing de Mappings

Una práctica clave con AutoMapper es validar tu configuración para detectar problemas pronto:

```csharp
var config = new MapperConfiguration(cfg => {
    cfg.CreateMap<User, UserDto>();
});

config.AssertConfigurationIsValid(); // Lanza una excepción si los mappings no son válidos
```

También puedes escribir unit tests para asegurarte de que los mappings siguen siendo válidos a medida que evolucionan tus modelos:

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

## Errores Habituales y Cómo Evitarlos

* **Propiedades sin mapear:** AutoMapper ignora las propiedades no mapeadas por defecto, lo que puede ocultar errores. Usa `AssertConfigurationIsValid()` para detectarlos.
* **Mapping después de materializar:** No traigas entidades completas a memoria antes de mapear. Usa `ProjectTo()` con queries de EF.
* **Abusar de AutoMapper:** Para mappings triviales en hot paths, el mapping manual puede seguir siendo más rápido.
* **Configuración dispersa:** Mantén los mappings organizados en Profiles para evitar duplicación y mejorar la mantenibilidad.

---

## Buenas Prácticas

* Organiza los mappings en **Profiles**.
* Valida la configuración con `AssertConfigurationIsValid()`.
* Usa `ProjectTo()` en lugar de `Map()` con EF.
* Documenta los mappings complejos para tu equipo.

---

## Conclusión

AutoMapper es mucho más que una herramienta para evitar boilerplate repetitivo: bien configurado, mejora tanto la claridad como el rendimiento de tus aplicaciones.

Úsalo con criterio. Para mappings simples y críticos en rendimiento, el mapping manual puede seguir siendo la mejor opción. Para colecciones, propiedades anidadas o projections con EF, AutoMapper ofrece una solución limpia y mantenible.

Dos prácticas marcan la mayor diferencia: validar la configuración en tests y aprovechar `ProjectTo()` para evitar overhead innecesario en la base de datos. Con esto en marcha, se evitan la mayoría de los errores habituales.

---
