---
title: "7 Tipos de Constructores en C#"
summary: "Guía completa sobre los constructores en C#. Aprende los 7 tipos esenciales de constructores: por defecto, parametrizado, de copia, estático, privado, encadenado y con parámetros opcionales. Incluye ejemplos prácticos, casos de uso y buenas prácticas para la inicialización de objetos en C#."
date: "2025-10-06"
tags: ["C#", ".NET", "Constructors", "Object-Oriented Programming", "OOP", "Design Patterns", "Singleton", "Best Practices", "Clean Code", "Software Development"]
---

![7 Tipos de Constructores en C# – por Adrián Bailador Panero](Constructors.png)

Los constructores son métodos especiales que se ejecutan automáticamente cuando se crea una instancia de una clase. En C#, existen diferentes tipos de constructores que nos permiten inicializar objetos de varias formas. En este artículo exploraremos los 7 tipos principales de constructores con ejemplos prácticos.

## 1. Constructor por Defecto

El constructor por defecto no tiene parámetros y el compilador lo proporciona automáticamente si no definimos ningún constructor. Sin embargo, podemos definirlo explícitamente.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    // Constructor por defecto
    public Person()
    {
        Name = "No name";
        Age = 0;
    }
}

// Uso
Person person = new Person();
Console.WriteLine($"{person.Name}, {person.Age} years old");
```

## 2. Constructor Parametrizado

Este tipo de constructor acepta parámetros para inicializar el objeto con valores específicos en el momento de su creación.

```csharp
public class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
    
    // Constructor parametrizado
    public Person(string name, int age)
    {
        Name = name;
        Age = age;
    }
}

// Uso
Person person = new Person("Adri", 30);
Console.WriteLine($"{person.Name}, {person.Age} years old");
```

## 3. Constructor de Copia

Un constructor de copia crea un nuevo objeto copiando los valores de un objeto existente del mismo tipo.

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
    
    // Constructor de copia
    public Person(Person otherPerson)
    {
        Name = otherPerson.Name;
        Age = otherPerson.Age;
    }
}

// Uso
Person person1 = new Person("Anna", 25);
Person person2 = new Person(person1);
Console.WriteLine($"{person2.Name}, {person2.Age} years old");
// Salida: Anna, 25 years old
```

## 4. Constructor Estático

Un constructor estático se utiliza para inicializar los miembros estáticos de una clase. Se ejecuta solo una vez, antes de que se cree la primera instancia o se acceda a cualquier miembro estático.

```csharp
public class Configuration
{
    public static string BasePath { get; set; }
    public static int Timeout { get; set; }
    
    // Constructor estático
    static Configuration()
    {
        BasePath = "C:/App/";
        Timeout = 5000;
        Console.WriteLine("Static constructor executed");
    }
}

// Uso
Console.WriteLine(Configuration.BasePath);
// Salida: 
// Static constructor executed
// C:/App/
```

## 5. Constructor Privado

Un constructor privado evita la creación de instancias de una clase desde fuera de ella. Es útil para implementar patrones como Singleton o para clases que solo contienen métodos estáticos.

```csharp
public class Logger
{
    private static Logger instance;
    
    // Constructor privado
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

// Uso
Logger logger = Logger.GetInstance();
logger.Write("Application started");
// Salida:
// Logger initialised
// [LOG]: Application started
```

## 6. Encadenamiento de Constructores

El encadenamiento de constructores permite que un constructor llame a otro constructor de la misma clase usando la palabra clave `this`, evitando la duplicación de código.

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
    
    // Otro constructor encadenado
    public Product(string name) 
        : this(name, 0.0m, "General")
    {
    }
}

// Uso
Product p1 = new Product("Laptop", 999.99m, "Electronics");
Product p2 = new Product("Mouse", 19.99m);
Product p3 = new Product("Keyboard");
```

## 7. Constructor con Parámetros Opcionales

C# permite definir constructores con parámetros opcionales, proporcionando valores por defecto para algunos o todos los parámetros.

```csharp
public class Email
{
    public string Recipient { get; set; }
    public string Subject { get; set; }
    public string Body { get; set; }
    public bool IsUrgent { get; set; }
    
    // Constructor con parámetros opcionales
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

// Uso
Email email1 = new Email("user@example.com");
Email email2 = new Email("user@example.com", "Meeting");
Email email3 = new Email("user@example.com", "Urgent", "Need help", true);
```

## Conclusión

Los constructores son fundamentales en la programación orientada a objetos en C#. Cada tipo de constructor tiene su propósito específico:

- **Constructor por defecto**: para inicializaciones básicas sin parámetros
- **Constructor parametrizado**: cuando necesitamos valores específicos al crear objetos
- **Constructor de copia**: para duplicar objetos existentes
- **Constructor estático**: para inicializar los miembros estáticos de la clase
- **Constructor privado**: para controlar la creación de instancias (patrones Singleton)
- **Encadenamiento de constructores**: para reutilizar código entre constructores
- **Constructor con parámetros opcionales**: para mayor flexibilidad en la creación de objetos

Dominar estos conceptos te permitirá escribir código más limpio, mantenible y eficiente en C#.
