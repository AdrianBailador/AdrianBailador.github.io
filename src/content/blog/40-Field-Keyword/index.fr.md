---
title: "Le nouveau mot-clé field améliore les propriétés en C# 14"
summary: "Découvrez comment le nouveau mot-clé field en C# 14 élimine le code répétitif et offre un compromis élégant entre les propriétés automatiques et les propriétés complètes. Cas d'usage concrets : validation, initialisation différée et INotifyPropertyChanged."
date: "2025-12-17"
tags: ["C#", ".NET", ".NET 10", "C# 14", "Properties", "Field Keyword", "Auto-Properties", "MVVM", "INotifyPropertyChanged", "Best Practices"]
---

![The New Field Keyword Improves Properties in C# 14 – by Adrian Bailador Panero](field.png)

C# 14, sorti avec .NET 10, introduit un mot-clé contextuel puissant que les développeurs attendaient depuis 2008 : le mot-clé `field`. Cette fonctionnalité fait le pont entre la simplicité des propriétés auto-implémentées et la flexibilité des propriétés complètes avec champs de support explicites.

## Le problème : le dilemme des propriétés automatiques

Depuis leur introduction en C# 3.0, les propriétés auto-implémentées sont un outil de choix pour réduire le code répétitif :

```csharp
public class Person
{
    public string FirstName { get; set; }
    public int Age { get; set; }
}
```

En coulisses, le compilateur génère un champ de support privé pour chaque propriété. Cela fonctionne très bien pour des scénarios simples, mais que se passe-t-il quand il faut ajouter de la validation, une notification de changement, ou une logique personnalisée ?

Avant C# 14, il fallait transformer votre élégante propriété automatique en une propriété complète et verbeuse :

```csharp
public class Person
{
    private string _firstName;
    private int _age;

    public string FirstName
    {
        get => _firstName;
        set
        {
            if (string.IsNullOrWhiteSpace(value))
                throw new ArgumentException("First name cannot be empty.");
            _firstName = value;
        }
    }

    public int Age
    {
        get => _age;
        set
        {
            if (value < 0 || value > 150)
                throw new ArgumentOutOfRangeException(nameof(value), "Age must be between 0 and 150.");
            _age = value;
        }
    }
}
```

Cette approche présente plusieurs inconvénients :

- **Plus de code répétitif** : il faut déclarer et maintenir des champs de support séparés
- **Risque de contournement de la validation** : d'autres méthodes de la classe peuvent accidentellement utiliser `_firstName` au lieu de `FirstName`, et ainsi contourner votre logique de validation
- **Nommage incohérent** : il faut maintenir des conventions de nommage entre champs et propriétés

## La solution : le mot-clé `field`

C# 14 introduit le mot-clé contextuel `field`, qui donne un accès direct au champ de support généré par le compilateur, à l'intérieur des accesseurs de la propriété. Cette solution élégante permet d'ajouter une logique personnalisée tout en conservant la concision des propriétés automatiques.

```csharp
public class Person
{
    public string FirstName
    {
        get;
        set
        {
            if (string.IsNullOrWhiteSpace(value))
                throw new ArgumentException("First name cannot be empty.");
            field = value;
        }
    }

    public int Age
    {
        get;
        set
        {
            if (value < 0 || value > 150)
                throw new ArgumentOutOfRangeException(nameof(value), "Age must be between 0 and 150.");
            field = value;
        }
    }
}
```

Remarquez que le getter reste auto-implémenté (`get;`) tandis que le setter contient une logique personnalisée. Le mot-clé `field` fait référence au champ de support généré par le compilateur, ce qui élimine le besoin de déclarations de champs explicites.

## Avantages clés

### 1. Champs de support encapsulés

Le champ de support créé par le compilateur n'est accessible qu'à travers le mot-clé `field`, à l'intérieur des accesseurs de la propriété. Cela empêche toute mauvaise utilisation accidentelle depuis d'autres méthodes ou propriétés :

```csharp
public class BankAccount
{
    public decimal Balance
    {
        get;
        set
        {
            if (value < 0)
                throw new InvalidOperationException("Balance cannot be negative.");
            field = value;
        }
    }

    public void ProcessTransaction(decimal amount)
    {
        // Vous DEVEZ passer par la propriété, garantissant que la validation s'exécute toujours
        Balance += amount;
        
        // Ceci ne compilerait PAS - field n'est pas accessible ici :
        // field += amount;
    }
}
```

### 2. Moins de code répétitif

La réduction de code est significative. Prenons un ViewModel avec plusieurs propriétés nécessitant `INotifyPropertyChanged` :

**Avant C# 14 :**

```csharp
public class CustomerViewModel : INotifyPropertyChanged
{
    private string _name;
    private string _email;
    private int _orderCount;

    public string Name
    {
        get => _name;
        set
        {
            if (_name != value)
            {
                _name = value;
                OnPropertyChanged();
            }
        }
    }

    public string Email
    {
        get => _email;
        set
        {
            if (_email != value)
            {
                _email = value;
                OnPropertyChanged();
            }
        }
    }

    public int OrderCount
    {
        get => _orderCount;
        set
        {
            if (_orderCount != value)
            {
                _orderCount = value;
                OnPropertyChanged();
            }
        }
    }

    public event PropertyChangedEventHandler? PropertyChanged;

    protected virtual void OnPropertyChanged([CallerMemberName] string? propertyName = null)
    {
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
    }
}
```

**Avec C# 14 :**

```csharp
public class CustomerViewModel : INotifyPropertyChanged
{
    public string Name
    {
        get;
        set
        {
            if (field != value)
            {
                field = value;
                OnPropertyChanged();
            }
        }
    }

    public string Email
    {
        get;
        set
        {
            if (field != value)
            {
                field = value;
                OnPropertyChanged();
            }
        }
    }

    public int OrderCount
    {
        get;
        set
        {
            if (field != value)
            {
                field = value;
                OnPropertyChanged();
            }
        }
    }

    public event PropertyChangedEventHandler? PropertyChanged;

    protected virtual void OnPropertyChanged([CallerMemberName] string? propertyName = null)
    {
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
    }
}
```

### 3. Combinaisons flexibles d'accesseurs

Vous pouvez combiner accesseurs auto-implémentés et personnalisés dans n'importe quelle combinaison :

```csharp
public class Product
{
    // Getter automatique, setter personnalisé avec validation
    public decimal Price
    {
        get;
        set => field = value >= 0 
            ? value 
            : throw new ArgumentOutOfRangeException(nameof(value), "Price cannot be negative.");
    }

    // Getter personnalisé avec initialisation différée, setter automatique
    public string Description
    {
        get => field ??= "No description available";
        set;
    }

    // Les deux accesseurs personnalisés
    public int Stock
    {
        get
        {
            Console.WriteLine($"Stock accessed: {field}");
            return field;
        }
        set
        {
            if (value < 0)
                throw new ArgumentOutOfRangeException(nameof(value));
            Console.WriteLine($"Stock changed from {field} to {value}");
            field = value;
        }
    }
}
```

## Cas d'usage pratiques

### Validation

Le cas d'usage le plus courant consiste à ajouter de la validation d'entrée sans perdre la simplicité des propriétés automatiques :

```csharp
public class EmailConfiguration
{
    public string SmtpServer
    {
        get;
        set => field = !string.IsNullOrWhiteSpace(value) 
            ? value 
            : throw new ArgumentException("SMTP server cannot be empty.");
    }

    public int Port
    {
        get;
        set => field = value is >= 1 and <= 65535 
            ? value 
            : throw new ArgumentOutOfRangeException(nameof(value), "Port must be between 1 and 65535.");
    }

    public string SenderEmail
    {
        get;
        set
        {
            if (!IsValidEmail(value))
                throw new ArgumentException("Invalid email format.");
            field = value;
        }
    }

    private static bool IsValidEmail(string email) =>
        !string.IsNullOrWhiteSpace(email) && email.Contains('@');
}
```

### Initialisation différée

Le mot-clé `field` fonctionne élégamment avec l'affectation par coalescence nulle pour l'initialisation différée :

```csharp
public class ReportGenerator
{
    public ILogger Logger
    {
        get => field ??= new ConsoleLogger();
        set;
    }

    public List<string> CachedReports
    {
        get => field ??= LoadReportsFromDatabase();
        set;
    }

    private List<string> LoadReportsFromDatabase()
    {
        Console.WriteLine("Loading reports from database...");
        return new List<string> { "Q1 Report", "Q2 Report", "Q3 Report" };
    }
}
```

### Notification de changement (INotifyPropertyChanged)

Comme mentionné plus haut, c'est l'un des cas d'usage à plus fort impact, en particulier pour les applications MVVM :

```csharp
public class SettingsViewModel : INotifyPropertyChanged
{
    public bool IsDarkMode
    {
        get;
        set
        {
            if (field != value)
            {
                field = value;
                OnPropertyChanged();
                ApplyTheme(value);
            }
        }
    }

    public int FontSize
    {
        get;
        set
        {
            if (field != value && value is >= 8 and <= 72)
            {
                field = value;
                OnPropertyChanged();
            }
        }
    }

    private void ApplyTheme(bool isDark) =>
        Console.WriteLine($"Theme changed to: {(isDark ? "Dark" : "Light")}");

    public event PropertyChangedEventHandler? PropertyChanged;

    protected virtual void OnPropertyChanged([CallerMemberName] string? propertyName = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
}
```

### Transformation de données

Vous pouvez utiliser `field` pour transformer ou normaliser des données au moment de l'affectation :

```csharp
public class UserProfile
{
    public string Username
    {
        get;
        set => field = value?.Trim().ToLowerInvariant() 
            ?? throw new ArgumentNullException(nameof(value));
    }

    public string PhoneNumber
    {
        get;
        set => field = NormalisePhoneNumber(value);
    }

    private static string NormalisePhoneNumber(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone))
            return string.Empty;
        
        // Supprime tous les caractères qui ne sont pas des chiffres
        return new string(phone.Where(char.IsDigit).ToArray());
    }
}
```

## Points importants à considérer

### Initialiseurs de propriétés

Lorsque vous utilisez un initialiseur de propriété avec le mot-clé `field`, l'initialiseur définit directement le champ de support sans invoquer le setter :

```csharp
public class Configuration
{
    public int MaxRetries
    {
        get;
        set
        {
            Console.WriteLine("Setter invoked!"); // PAS appelé lors de l'initialisation
            field = value;
        }
    } = 3; // Définit directement le champ de support
}
```

Si vous avez besoin que la logique du setter s'exécute lors de l'initialisation, affectez plutôt la valeur dans le constructeur :

```csharp
public class Configuration
{
    public Configuration()
    {
        MaxRetries = 3; // Ceci invoquera bien le setter
    }

    public int MaxRetries
    {
        get;
        set
        {
            Console.WriteLine("Setter invoked!");
            field = value;
        }
    }
}
```

### Conflits de nommage

Comme `field` est un mot-clé contextuel (et non un mot réservé), vous pouvez avoir du code existant avec des variables ou des champs nommés `field`. À l'intérieur des accesseurs de propriété, le mot-clé a priorité :

```csharp
public class Legacy
{
    private int field; // Champ existant nommé "field"

    public int Value
    {
        get;
        set
        {
            field = value; // Fait référence au champ de support, PAS au champ privé
            
            // Pour accéder au membre de classe nommé "field", utilisez :
            this.field = value; // ou @field = value;
        }
    }
}
```

Le compilateur émettra un avertissement s'il détecte une ambiguïté potentielle, vous invitant à utiliser `@field` ou `this.field` pour référencer votre membre explicitement déclaré.

### Non disponible pour les événements

Le mot-clé `field` est spécifiquement conçu pour les propriétés et les indexeurs. Il ne peut pas être utilisé dans les accesseurs add/remove des événements.

### Sécurité des threads

Le mot-clé `field` ne fournit aucune garantie supplémentaire de thread-safety. Si vous avez besoin d'une initialisation différée thread-safe, continuez à utiliser `Lazy<T>` :

```csharp
public class ThreadSafeService
{
    private readonly Lazy<ExpensiveResource> _resource = new(() => new ExpensiveResource());

    public ExpensiveResource Resource => _resource.Value;
}
```

## Prise en main

Pour utiliser le mot-clé `field`, vous avez besoin de :

- **.NET 10** ou supérieur (ou .NET 9 avec la version de langage `preview`)
- Version de langage **C# 14**

Mettez à jour votre fichier de projet :

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <!-- Ou pour la preview .NET 9 -->
    <!-- <TargetFramework>net9.0</TargetFramework> -->
    <!-- <LangVersion>preview</LangVersion> -->
  </PropertyGroup>
</Project>
```

## Résumé

Le mot-clé `field` en C# 14 représente une évolution réfléchie de la syntaxe des propriétés, en apportant :

- **Un code plus propre** : plus besoin de déclarer des champs de support explicites
- **Une meilleure encapsulation** : les champs de support ne sont accessibles qu'à l'intérieur des accesseurs de la propriété
- **De la flexibilité** : combinez accesseurs auto-implémentés et personnalisés selon vos besoins
- **Une compatibilité ascendante** : fonctionne parfaitement avec le code et les patterns existants

Cette fonctionnalité est particulièrement précieuse pour :

- **Les scénarios de validation** : ajoutez des contrôles d'entrée sans code répétitif
- **Les applications MVVM** : simplifiez les implémentations d'`INotifyPropertyChanged`
- **L'initialisation différée** : syntaxe propre pour la création d'objets différée
- **La transformation de données** : normalisez ou transformez des valeurs lors de l'affectation

Le mot-clé `field` trouve un équilibre élégant entre simplicité et contrôle, ce qui en fait un ajout bienvenu au langage C# que les développeurs utiliseront régulièrement.

## Références

- [Microsoft Learn: The field contextual keyword](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/field)
- [What's new in C# 14](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-14)
- [C# Language Specification: Field-backed properties](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/proposals/csharp-14.0/field-keyword)
