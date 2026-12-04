---
title: "7 Types de Constructeurs en C#"
summary: "Guide complet sur les constructeurs en C#. Découvrez les 7 types essentiels de constructeurs : par défaut, paramétré, de copie, statique, privé, chaîné et à paramètres optionnels. Avec des exemples pratiques, des cas d'usage et les bonnes pratiques pour l'initialisation d'objets en C#."
date: "2025-10-06"
tags: ["C#", ".NET", "Constructors", "Object-Oriented Programming", "OOP", "Design Patterns", "Singleton", "Best Practices", "Clean Code", "Software Development"]
---

![7 Types de Constructeurs en C# – par Adrián Bailador Panero](Constructors.png)

Les constructeurs sont des méthodes spéciales qui s'exécutent automatiquement lors de la création d'une instance d'une classe. En C#, il existe différents types de constructeurs qui permettent d'initialiser des objets de diverses manières. Dans cet article, nous explorerons les 7 principaux types de constructeurs à travers des exemples pratiques.

## 1. Constructeur par Défaut

Le constructeur par défaut n'a aucun paramètre et est fourni automatiquement par le compilateur si nous ne définissons aucun constructeur. Nous pouvons toutefois le définir explicitement.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    // Constructeur par défaut
    public Person()
    {
        Name = "No name";
        Age = 0;
    }
}

// Utilisation
Person person = new Person();
Console.WriteLine($"{person.Name}, {person.Age} years old");
```

## 2. Constructeur Paramétré

Ce type de constructeur accepte des paramètres pour initialiser l'objet avec des valeurs spécifiques au moment de sa création.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    // Constructeur paramétré
    public Person(string name, int age)
    {
        Name = name;
        Age = age;
    }
}

// Utilisation
Person person = new Person("Adri", 30);
Console.WriteLine($"{person.Name}, {person.Age} years old");
```

## 3. Constructeur de Copie

Un constructeur de copie crée un nouvel objet en copiant les valeurs d'un objet existant du même type.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    public Person(string name, int age)
    {
        Name = name;
        Age = age;
    }
    
    // Constructeur de copie
    public Person(Person otherPerson)
    {
        Name = otherPerson.Name;
        Age = otherPerson.Age;
    }
}

// Utilisation
Person person1 = new Person("Anna", 25);
Person person2 = new Person(person1);
Console.WriteLine($"{person2.Name}, {person2.Age} years old");
// Sortie : Anna, 25 years old
```

## 4. Constructeur Statique

Un constructeur statique est utilisé pour initialiser les membres statiques d'une classe. Il ne s'exécute qu'une seule fois, avant la création de la première instance ou l'accès à un membre statique quelconque.

```csharp
public class Configuration
{
    public static string BasePath { get; set; }
    public static int Timeout { get; set; }
    
    // Constructeur statique
    static Configuration()
    {
        BasePath = "C:/App/";
        Timeout = 5000;
        Console.WriteLine("Static constructor executed");
    }
}

// Utilisation
Console.WriteLine(Configuration.BasePath);
// Sortie : 
// Static constructor executed
// C:/App/
```

## 5. Constructeur Privé

Un constructeur privé empêche la création d'instances d'une classe depuis l'extérieur. Il est utile pour implémenter des patrons comme le Singleton, ou pour des classes ne comportant que des méthodes statiques.

```csharp
public class Logger
{
    private static Logger instance;
    
    // Constructeur privé
    private Logger()
    {
        Console.WriteLine("Logger initialised");
    }
    
    public static Logger GetInstance()
    {
        if (instance == null)
        {
            instance = new Logger();
        }
        return instance;
    }
    
    public void Write(string message)
    {
        Console.WriteLine($"[LOG]: {message}");
    }
}

// Utilisation
Logger logger = Logger.GetInstance();
logger.Write("Application started");
// Sortie :
// Logger initialised
// [LOG]: Application started
```

## 6. Chaînage de Constructeurs

Le chaînage de constructeurs permet à un constructeur d'appeler un autre constructeur de la même classe grâce au mot-clé `this`, évitant ainsi la duplication de code.

```csharp
public class Product
{
    public string Name { get; set; }
    public decimal Price { get; set; }
    public string Category { get; set; }
    
    
    public Product(string name, decimal price, string category)
    {
        Name = name;
        Price = price;
        Category = category;
    }
    
    
    public Product(string name, decimal price) 
        : this(name, price, "General")
    {
    }
    
    // Un autre constructeur chaîné
    public Product(string name) 
        : this(name, 0.0m, "General")
    {
    }
}

// Utilisation
Product p1 = new Product("Laptop", 999.99m, "Electronics");
Product p2 = new Product("Mouse", 19.99m);
Product p3 = new Product("Keyboard");
```

## 7. Constructeur avec Paramètres Optionnels

C# permet de définir des constructeurs avec des paramètres optionnels, en fournissant des valeurs par défaut pour certains ou tous les paramètres.

```csharp
public class Email
{
    public string Recipient { get; set; }
    public string Subject { get; set; }
    public string Body { get; set; }
    public bool IsUrgent { get; set; }
    
    // Constructeur avec paramètres optionnels
    public Email(string recipient, 
                 string subject = "No subject", 
                 string body = "", 
                 bool isUrgent = false)
    {
        Recipient = recipient;
        Subject = subject;
        Body = body;
        IsUrgent = isUrgent;
    }
}

// Utilisation
Email email1 = new Email("user@example.com");
Email email2 = new Email("user@example.com", "Meeting");
Email email3 = new Email("user@example.com", "Urgent", "Need help", true);
```

## Conclusion

Les constructeurs sont fondamentaux dans la programmation orientée objet en C#. Chaque type de constructeur a un objectif spécifique :

- **Constructeur par défaut** : pour des initialisations basiques sans paramètres
- **Constructeur paramétré** : lorsque nous avons besoin de valeurs spécifiques à la création des objets
- **Constructeur de copie** : pour dupliquer des objets existants
- **Constructeur statique** : pour initialiser les membres statiques de la classe
- **Constructeur privé** : pour contrôler la création d'instances (patrons Singleton)
- **Chaînage de constructeurs** : pour réutiliser du code entre les constructeurs
- **Constructeur avec paramètres optionnels** : pour plus de flexibilité dans la création d'objets

Maîtriser ces concepts vous permettra d'écrire un code plus propre, plus maintenable et plus efficace en C#.
