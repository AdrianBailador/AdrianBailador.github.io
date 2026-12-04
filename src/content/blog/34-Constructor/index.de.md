---
title: "7 Arten von Konstruktoren in C#"
summary: "Umfassender Leitfaden zu Konstruktoren in C#. Lerne die 7 wichtigsten Konstruktortypen: Standard, parametrisiert, Kopie, statisch, privat, verkettet und mit optionalen Parametern. Mit praktischen Beispielen, Anwendungsfällen und Best Practices für die Objektinitialisierung in C#."
date: "2025-10-06"
tags: ["C#", ".NET", "Constructors", "Object-Oriented Programming", "OOP", "Design Patterns", "Singleton", "Best Practices", "Clean Code", "Software Development"]
---

![7 Arten von Konstruktoren in C# – von Adrián Bailador Panero](Constructors.png)

Konstruktoren sind spezielle Methoden, die automatisch ausgeführt werden, wenn eine Instanz einer Klasse erstellt wird. In C# gibt es verschiedene Konstruktortypen, mit denen wir Objekte auf unterschiedliche Weise initialisieren können. In diesem Artikel untersuchen wir die 7 wichtigsten Konstruktortypen anhand praktischer Beispiele.

## 1. Standardkonstruktor

Der Standardkonstruktor hat keine Parameter und wird vom Compiler automatisch bereitgestellt, wenn wir keinen Konstruktor definieren. Wir können ihn jedoch auch explizit definieren.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    // Standardkonstruktor
    public Person()
    {
        Name = "No name";
        Age = 0;
    }
}

// Verwendung
Person person = new Person();
Console.WriteLine($"{person.Name}, {person.Age} years old");
```

## 2. Parametrisierter Konstruktor

Dieser Konstruktortyp akzeptiert Parameter, um das Objekt bei seiner Erstellung mit bestimmten Werten zu initialisieren.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    // Parametrisierter Konstruktor
    public Person(string name, int age)
    {
        Name = name;
        Age = age;
    }
}

// Verwendung
Person person = new Person("Adri", 30);
Console.WriteLine($"{person.Name}, {person.Age} years old");
```

## 3. Kopierkonstruktor

Ein Kopierkonstruktor erstellt ein neues Objekt, indem er die Werte eines vorhandenen Objekts desselben Typs kopiert.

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
    
    // Kopierkonstruktor
    public Person(Person otherPerson)
    {
        Name = otherPerson.Name;
        Age = otherPerson.Age;
    }
}

// Verwendung
Person person1 = new Person("Anna", 25);
Person person2 = new Person(person1);
Console.WriteLine($"{person2.Name}, {person2.Age} years old");
// Ausgabe: Anna, 25 years old
```

## 4. Statischer Konstruktor

Ein statischer Konstruktor wird verwendet, um statische Member einer Klasse zu initialisieren. Er wird nur einmal ausgeführt, bevor die erste Instanz erstellt oder auf ein statisches Member zugegriffen wird.

```csharp
public class Configuration
{
    public static string BasePath { get; set; }
    public static int Timeout { get; set; }
    
    // Statischer Konstruktor
    static Configuration()
    {
        BasePath = "C:/App/";
        Timeout = 5000;
        Console.WriteLine("Static constructor executed");
    }
}

// Verwendung
Console.WriteLine(Configuration.BasePath);
// Ausgabe: 
// Static constructor executed
// C:/App/
```

## 5. Privater Konstruktor

Ein privater Konstruktor verhindert, dass Instanzen einer Klasse von außerhalb erstellt werden. Er ist nützlich für die Implementierung von Patterns wie Singleton oder für Klassen mit ausschließlich statischen Methoden.

```csharp
public class Logger
{
    private static Logger instance;
    
    // Privater Konstruktor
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

// Verwendung
Logger logger = Logger.GetInstance();
logger.Write("Application started");
// Ausgabe:
// Logger initialised
// [LOG]: Application started
```

## 6. Konstruktorverkettung

Die Konstruktorverkettung erlaubt es einem Konstruktor, mit dem Schlüsselwort `this` einen anderen Konstruktor derselben Klasse aufzurufen, um Codeduplizierung zu vermeiden.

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
    
    // Ein weiterer verketteter Konstruktor
    public Product(string name) 
        : this(name, 0.0m, "General")
    {
    }
}

// Verwendung
Product p1 = new Product("Laptop", 999.99m, "Electronics");
Product p2 = new Product("Mouse", 19.99m);
Product p3 = new Product("Keyboard");
```

## 7. Konstruktor mit Optionalen Parametern

C# erlaubt die Definition von Konstruktoren mit optionalen Parametern, wobei für einige oder alle Parameter Standardwerte angegeben werden.

```csharp
public class Email
{
    public string Recipient { get; set; }
    public string Subject { get; set; }
    public string Body { get; set; }
    public bool IsUrgent { get; set; }
    
    // Konstruktor mit optionalen Parametern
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

// Verwendung
Email email1 = new Email("user@example.com");
Email email2 = new Email("user@example.com", "Meeting");
Email email3 = new Email("user@example.com", "Urgent", "Need help", true);
```

## Fazit

Konstruktoren sind grundlegend für die objektorientierte Programmierung in C#. Jeder Konstruktortyp hat seinen spezifischen Zweck:

- **Standardkonstruktor**: für einfache Initialisierungen ohne Parameter
- **Parametrisierter Konstruktor**: wenn wir bei der Objekterstellung bestimmte Werte benötigen
- **Kopierkonstruktor**: zum Duplizieren vorhandener Objekte
- **Statischer Konstruktor**: zur Initialisierung statischer Member der Klasse
- **Privater Konstruktor**: zur Kontrolle der Instanzerstellung (Singleton-Patterns)
- **Konstruktorverkettung**: zur Wiederverwendung von Code zwischen Konstruktoren
- **Konstruktor mit optionalen Parametern**: für mehr Flexibilität bei der Objekterstellung

Die Beherrschung dieser Konzepte ermöglicht dir, saubereren, besser wartbaren und effizienteren Code in C# zu schreiben.
