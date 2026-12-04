---
title: "La nueva palabra clave field mejora las propiedades en C# 14"
summary: "Descubre cómo la nueva palabra clave field en C# 14 elimina código repetitivo y ofrece un punto medio elegante entre las propiedades automáticas y las propiedades completas. Aprende casos de uso prácticos: validación, inicialización diferida e INotifyPropertyChanged."
date: "2025-12-17"
tags: ["C#", ".NET", ".NET 10", "C# 14", "Properties", "Field Keyword", "Auto-Properties", "MVVM", "INotifyPropertyChanged", "Best Practices"]
---

![The New Field Keyword Improves Properties in C# 14 – by Adrian Bailador Panero](field.png)

C# 14, lanzado junto con .NET 10, introduce una palabra clave contextual muy potente que los desarrolladores llevaban esperando desde 2008: la palabra clave `field`. Esta característica tiende un puente entre la simplicidad de las propiedades autoimplementadas y la flexibilidad de las propiedades completas con campos de respaldo explícitos.

## El problema: el dilema de las propiedades automáticas

Desde su introducción en C# 3.0, las propiedades autoimplementadas han sido una herramienta favorita para reducir el código repetitivo:

```csharp
public class Person
{
    public string FirstName { get; set; }
    public int Age { get; set; }
}
```

Por detrás, el compilador genera un campo de respaldo privado para cada propiedad. Esto funciona de maravilla en escenarios simples, pero ¿qué ocurre cuando necesitas añadir validación, notificación de cambios o cualquier lógica personalizada?

Antes de C# 14, tenías que convertir tu elegante propiedad automática en una propiedad completa y verbosa:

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

Este enfoque tiene varios inconvenientes:

- **Más código repetitivo**: debes declarar y mantener campos de respaldo independientes
- **Riesgo de saltarse la validación**: otros métodos de la clase pueden usar accidentalmente `_firstName` en lugar de `FirstName`, evitando tu lógica de validación
- **Nomenclatura inconsistente**: necesitas mantener convenciones de nombres entre campos y propiedades

## La solución: la palabra clave `field`

C# 14 introduce la palabra clave contextual `field`, que proporciona acceso directo al campo de respaldo generado por el compilador dentro de los accesores de la propiedad. Esta solución elegante te permite añadir lógica personalizada sin perder la concisión de las propiedades automáticas.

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

Observa cómo el getter sigue siendo autoimplementado (`get;`) mientras que el setter contiene lógica personalizada. La palabra clave `field` hace referencia al campo de respaldo generado por el compilador, eliminando la necesidad de declaraciones de campo explícitas.

## Beneficios clave

### 1. Campos de respaldo encapsulados

El campo de respaldo creado por el compilador solo es accesible a través de la palabra clave `field` dentro de los accesores de la propiedad. Esto evita el uso indebido accidental desde otros métodos o propiedades:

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
        // Debes usar la propiedad obligatoriamente, garantizando que la validación siempre se ejecute
        Balance += amount;
        
        // Esto NO compilaría - field no es accesible aquí:
        // field += amount;
    }
}
```

### 2. Menos código repetitivo

La reducción de código es considerable. Piensa en un ViewModel con varias propiedades que requieren `INotifyPropertyChanged`:

**Antes de C# 14:**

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

**Con C# 14:**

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

### 3. Combinaciones flexibles de accesores

Puedes combinar accesores autoimplementados y personalizados en cualquier combinación:

```csharp
public class Product
{
    // Getter automático, setter personalizado con validación
    public decimal Price
    {
        get;
        set => field = value >= 0 
            ? value 
            : throw new ArgumentOutOfRangeException(nameof(value), "Price cannot be negative.");
    }

    // Getter personalizado con inicialización diferida, setter automático
    public string Description
    {
        get => field ??= "No description available";
        set;
    }

    // Ambos accesores personalizados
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

## Casos de uso prácticos

### Validación

El caso de uso más común es añadir validación de entrada sin perder la simplicidad de las propiedades automáticas:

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

### Inicialización diferida

La palabra clave `field` funciona de forma elegante con la asignación por coalescencia nula para la inicialización diferida:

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

### Notificación de cambios (INotifyPropertyChanged)

Como se mencionó antes, este es uno de los casos de uso con más impacto, especialmente en aplicaciones MVVM:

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

### Transformación de datos

Puedes usar `field` para transformar o normalizar datos durante la asignación:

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
        
        // Elimina todos los caracteres que no sean dígitos
        return new string(phone.Where(char.IsDigit).ToArray());
    }
}
```

## Consideraciones importantes

### Inicializadores de propiedades

Cuando usas un inicializador de propiedad junto con la palabra clave `field`, el inicializador establece directamente el campo de respaldo sin invocar el setter:

```csharp
public class Configuration
{
    public int MaxRetries
    {
        get;
        set
        {
            Console.WriteLine("Setter invoked!"); // NO se llama durante la inicialización
            field = value;
        }
    } = 3; // Establece directamente el campo de respaldo
}
```

Si necesitas que la lógica del setter se ejecute durante la inicialización, asigna el valor en el constructor en su lugar:

```csharp
public class Configuration
{
    public Configuration()
    {
        MaxRetries = 3; // Esto SÍ invocará el setter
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

### Conflictos de nomenclatura

Dado que `field` es una palabra clave contextual (no una palabra reservada), es posible que tengas código existente con variables o campos llamados `field`. Dentro de los accesores de propiedad, la palabra clave tiene prioridad:

```csharp
public class Legacy
{
    private int field; // Campo existente llamado "field"

    public int Value
    {
        get;
        set
        {
            field = value; // Hace referencia al campo de respaldo, NO al campo privado
            
            // Para acceder al miembro de la clase llamado "field", usa:
            this.field = value; // o @field = value;
        }
    }
}
```

El compilador emitirá una advertencia si detecta una posible ambigüedad, indicándote que uses `@field` o `this.field` para hacer referencia a tu miembro declarado explícitamente.

### No disponible para eventos

La palabra clave `field` está diseñada específicamente para propiedades e indexadores. No se puede usar en los accesores add/remove de eventos.

### Seguridad en entornos multihilo

La palabra clave `field` no proporciona garantías adicionales de seguridad en entornos multihilo. Si necesitas inicialización diferida segura para hilos, sigue usando `Lazy<T>`:

```csharp
public class ThreadSafeService
{
    private readonly Lazy<ExpensiveResource> _resource = new(() => new ExpensiveResource());

    public ExpensiveResource Resource => _resource.Value;
}
```

## Primeros pasos

Para usar la palabra clave `field`, necesitas:

- **.NET 10** o posterior (o .NET 9 con la versión de lenguaje `preview`)
- Versión de lenguaje **C# 14**

Actualiza tu archivo de proyecto:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <!-- O para la vista previa de .NET 9 -->
    <!-- <TargetFramework>net9.0</TargetFramework> -->
    <!-- <LangVersion>preview</LangVersion> -->
  </PropertyGroup>
</Project>
```

## Resumen

La palabra clave `field` en C# 14 representa una evolución reflexiva de la sintaxis de propiedades, aportando:

- **Código más limpio**: no es necesario declarar campos de respaldo explícitos
- **Mejor encapsulación**: los campos de respaldo solo son accesibles dentro de los accesores de la propiedad
- **Flexibilidad**: combina accesores autoimplementados y personalizados según necesites
- **Compatibilidad retroactiva**: funciona sin fricción con el código y los patrones existentes

Esta característica resulta especialmente valiosa para:

- **Escenarios de validación**: añade comprobación de entradas sin código repetitivo
- **Aplicaciones MVVM**: simplifica las implementaciones de `INotifyPropertyChanged`
- **Inicialización diferida**: sintaxis limpia para la creación de objetos diferida
- **Transformación de datos**: normaliza o transforma valores durante la asignación

La palabra clave `field` logra un equilibrio elegante entre simplicidad y control, convirtiéndose en una incorporación bienvenida al lenguaje C# que los desarrolladores acabarán usando de forma habitual.

## Referencias

- [Microsoft Learn: The field contextual keyword](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/field)
- [What's new in C# 14](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-14)
- [C# Language Specification: Field-backed properties](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/proposals/csharp-14.0/field-keyword)
