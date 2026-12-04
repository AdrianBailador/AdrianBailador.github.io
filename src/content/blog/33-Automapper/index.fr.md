---
title: "AutoMapper : Maîtriser les Mappings Complexes en C#"
summary: "Guide complet d'AutoMapper en C#. Techniques avancées de mapping : mappings imbriqués, resolvers personnalisés, value converters, projection avec Entity Framework, stratégies de testing, optimisation des performances et pièges courants. Avec exemples pratiques et bonnes pratiques."
date: "2025-09-29"
tags: ["C#", ".NET", "AutoMapper", "Object Mapping", "Entity Framework", "performance", "testing", "Best Practices", "Design Patterns", "Clean Code"]
---

![AutoMapper : Maîtriser les Mappings Complexes en C# – par Adrián Bailador Panero](automapper.png)

## Introduction au Mapping Avancé avec AutoMapper

Si vous travaillez avec .NET depuis un moment, il y a fort à parier que vous avez déjà rencontré le même problème : copier des propriétés d'une classe vers un DTO. Au début, ça semble trivial, mais dès que votre modèle grossit et qu'il faut mapper des dizaines de propriétés (ou pire, des propriétés imbriquées), maintenir ce code devient vite répétitif et source d'erreurs.

C'est là qu'AutoMapper entre en jeu. Vous configurez comment les conversions doivent se faire, et il s'occupe de la partie fastidieuse. Les bases s'apprennent vite, mais la vraie valeur apparaît dans les scénarios plus complexes : collections, calculs, projections avec Entity Framework, testing et performance.

Dans cet article, je vous montre comment aller au-delà des exemples simples et utiliser AutoMapper de façon plus avancée, avec des exemples pratiques et des bonnes pratiques directement applicables à vos projets.

---

## Configuration de Base

Avant d'aborder les scénarios complexes, commençons par la configuration la plus simple :

```csharp
var config = new MapperConfiguration(cfg => {
    cfg.CreateMap<Source, Destination>();
});

IMapper mapper = config.CreateMapper();
````

---

## Mappings Complexes : Techniques Avancées

### 1. Mapping de Propriétés Imbriquées (Flattening)

AutoMapper peut automatiquement « aplatir » des objets imbriqués grâce à des conventions de nommage :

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

// Configuration
cfg.CreateMap<Order, OrderDto>();
```

---

### 2. Mapping Personnalisé avec ForMember

Pour une logique de mapping plus spécifique :

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.FullName, 
               opt => opt.MapFrom(src => $"{src.FirstName} {src.LastName}"))
    .ForMember(dest => dest.Age, 
               opt => opt.MapFrom(src => DateTime.Now.Year - src.BirthYear));
```

---

### 3. Mapping Conditionnel

Mappez des propriétés uniquement lorsque certaines conditions sont remplies :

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

### 4. Resolvers Personnalisés

Pour des calculs ou transformations complexes, utilisez des resolvers :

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

### 5. Mapping de Collections avec Projection

Transformez des collections automatiquement :

```csharp
cfg.CreateMap<Order, OrderDto>()
    .ForMember(dest => dest.ProductNames, 
               opt => opt.MapFrom(src => src.OrderItems
                   .Select(item => item.Product.Name)
                   .ToList()));
```

Cela évite les boucles manuelles dans les services ou les contrôleurs et centralise la logique de transformation en un seul endroit.

---

### 6. Mapping Inverse (ReverseMap)

Créez des mappings bidirectionnels :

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

Convertissez des types de données spécifiques :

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

### 8. Mapping avec Dependency Injection

Utilisez des services externes au sein des mappings :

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

### 9. Substitution de Valeurs Nulles

Définissez des valeurs par défaut pour les propriétés nulles :

```csharp
cfg.CreateMap<Source, Destination>()
    .ForMember(dest => dest.Description, 
               opt => opt.NullSubstitute("No description available"));
```

---

### 10. Before et After Map

Exécutez de la logique avant ou après le mapping :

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

## Considérations de Performance

### Le Coût de la Reflection

AutoMapper repose sur la reflection et la compilation d'expressions, ce qui introduit un overhead. Pour des mappings très simples dans des boucles à forte performance, le mapping manuel peut être plus rapide :

```csharp
// Mapping manuel – plus rapide pour les cas simples
var dto = new PersonDto 
{
    Id = person.Id,
    Name = person.Name
};

// vs AutoMapper – overhead inutile ici
var dto = mapper.Map<PersonDto>(person);
```

---

### ProjectTo : Optimisation Critique avec Entity Framework

Récupérer des entités complètes puis mapper en mémoire est inefficace. `ProjectTo()` génère une requête SQL optimisée :

```csharp
var dtos = await context.Orders
    .ProjectTo<OrderDto>(mapper.ConfigurationProvider)
    .ToListAsync();
```

Cela ne sélectionne que les colonnes nécessaires, réduisant l'utilisation mémoire et le temps d'exécution. Avec des milliers d'enregistrements, la différence est significative.

---

## Tester les Mappings

Une pratique clé avec AutoMapper consiste à valider votre configuration pour détecter les problèmes tôt :

```csharp
var config = new MapperConfiguration(cfg => {
    cfg.CreateMap<User, UserDto>();
});

config.AssertConfigurationIsValid(); // Lève une exception si les mappings sont invalides
```

Vous pouvez aussi écrire des unit tests pour garantir que les mappings restent valides au fil de l'évolution de vos modèles :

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

## Erreurs Courantes et Comment les Éviter

* **Propriétés non mappées :** AutoMapper ignore par défaut les propriétés non mappées, ce qui peut masquer des erreurs. Utilisez `AssertConfigurationIsValid()` pour les détecter.
* **Mapping après matérialisation :** ne récupérez pas des entités complètes en mémoire avant de mapper. Utilisez `ProjectTo()` avec les requêtes EF.
* **Sur-utiliser AutoMapper :** pour des mappings triviaux sur des hot paths, le mapping manuel peut rester plus rapide.
* **Configuration éparpillée :** gardez les mappings organisés dans des Profiles pour éviter la duplication et améliorer la maintenabilité.

---

## Bonnes Pratiques

* Organisez les mappings en **Profiles**.
* Validez la configuration avec `AssertConfigurationIsValid()`.
* Utilisez `ProjectTo()` plutôt que `Map()` avec EF.
* Documentez les mappings complexes pour votre équipe.

---

## Conclusion

AutoMapper est bien plus qu'un outil pour éviter du boilerplate répétitif : correctement configuré, il améliore à la fois la clarté et la performance de vos applications.

Utilisez-le avec discernement. Pour des mappings simples et critiques en performance, le mapping manuel peut rester le meilleur choix. Pour les collections, les propriétés imbriquées ou les projections EF, AutoMapper offre une solution propre et maintenable.

Deux pratiques font toute la différence : valider votre configuration dans les tests et exploiter `ProjectTo()` pour éviter un overhead inutile en base de données. Avec ces deux réflexes, la plupart des pièges courants sont évités.

---
