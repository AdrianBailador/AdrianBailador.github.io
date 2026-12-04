---
title: "Das neue field-Schlüsselwort verbessert Properties in C# 14"
summary: "Entdecken Sie, wie das neue field-Schlüsselwort in C# 14 Boilerplate-Code eliminiert und einen eleganten Mittelweg zwischen Auto-Properties und vollständigen Properties bietet. Mit praktischen Anwendungsfällen zu Validierung, Lazy Initialization und INotifyPropertyChanged."
date: "2025-12-17"
tags: ["C#", ".NET", ".NET 10", "C# 14", "Properties", "Field Keyword", "Auto-Properties", "MVVM", "INotifyPropertyChanged", "Best Practices"]
---

![The New Field Keyword Improves Properties in C# 14 – by Adrian Bailador Panero](field.png)

C# 14, veröffentlicht zusammen mit .NET 10, führt ein mächtiges kontextbezogenes Schlüsselwort ein, auf das Entwickler seit 2008 gewartet haben: das Schlüsselwort `field`. Dieses Feature schlägt eine Brücke zwischen der Einfachheit automatisch implementierter Properties und der Flexibilität vollständiger Properties mit expliziten Backing-Fields.

## Das Problem: Das Dilemma der Auto-Property

Seit ihrer Einführung in C# 3.0 sind automatisch implementierte Properties ein beliebtes Mittel, um Boilerplate-Code zu reduzieren:

```csharp
public class Person
{
    public string FirstName { get; set; }
    public int Age { get; set; }
}
```

Im Hintergrund generiert der Compiler für jede Property ein privates Backing-Field. Das funktioniert hervorragend für einfache Szenarien — aber was passiert, wenn Validierung, Change-Notification oder andere eigene Logik dazukommen müssen?

Vor C# 14 musste man seine elegante Auto-Property in eine umständliche vollständige Property umwandeln:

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

Dieser Ansatz bringt mehrere Nachteile mit sich:

- **Mehr Boilerplate-Code**: Man muss separate Backing-Fields deklarieren und pflegen
- **Risiko, die Validierung zu umgehen**: Andere Methoden der Klasse können versehentlich `_firstName` statt `FirstName` verwenden und so die Validierungslogik umgehen
- **Inkonsistente Namensgebung**: Man muss Namenskonventionen zwischen Feldern und Properties aufrechterhalten

## Die Lösung: das `field`-Schlüsselwort

C# 14 führt das kontextbezogene Schlüsselwort `field` ein, das innerhalb der Property-Accessoren direkten Zugriff auf das vom Compiler generierte Backing-Field gibt. Diese elegante Lösung erlaubt es, eigene Logik hinzuzufügen, ohne die Kompaktheit von Auto-Properties zu verlieren.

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

Beachten Sie, dass der Getter weiterhin automatisch implementiert ist (`get;`), während der Setter eigene Logik enthält. Das Schlüsselwort `field` verweist auf das vom Compiler generierte Backing-Field und macht explizite Felddeklarationen überflüssig.

## Wichtige Vorteile

### 1. Eingekapselte Backing-Fields

Das vom Compiler erzeugte Backing-Field ist nur über das Schlüsselwort `field` innerhalb der Property-Accessoren zugänglich. Das verhindert versehentlichen Missbrauch durch andere Methoden oder Properties:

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
        // Sie MÜSSEN die Property verwenden, wodurch die Validierung immer ausgeführt wird
        Balance += amount;
        
        // Dies würde NICHT kompilieren - field ist hier nicht zugänglich:
        // field += amount;
    }
}
```

### 2. Weniger Boilerplate-Code

Die Code-Reduktion ist erheblich. Betrachten Sie ein ViewModel mit mehreren Properties, die `INotifyPropertyChanged` benötigen:

**Vor C# 14:**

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

**Mit C# 14:**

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

### 3. Flexible Kombinationen von Accessoren

Sie können automatisch implementierte und eigene Accessoren in jeder beliebigen Kombination mischen:

```csharp
public class Product
{
    // Automatischer Getter, eigener Setter mit Validierung
    public decimal Price
    {
        get;
        set => field = value >= 0 
            ? value 
            : throw new ArgumentOutOfRangeException(nameof(value), "Price cannot be negative.");
    }

    // Eigener Getter mit Lazy Initialization, automatischer Setter
    public string Description
    {
        get => field ??= "No description available";
        set;
    }

    // Beide Accessoren individuell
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

## Praktische Anwendungsfälle

### Validierung

Der häufigste Anwendungsfall ist das Hinzufügen von Eingabevalidierung, ohne die Einfachheit von Auto-Properties zu verlieren:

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

### Lazy Initialization

Das Schlüsselwort `field` funktioniert elegant zusammen mit der Null-Coalescing-Zuweisung für Lazy Initialization:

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

### Change-Notification (INotifyPropertyChanged)

Wie bereits erwähnt, ist dies einer der wirkungsvollsten Anwendungsfälle, besonders für MVVM-Anwendungen:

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

### Datentransformation

Sie können `field` nutzen, um Daten bei der Zuweisung zu transformieren oder zu normalisieren:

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
        
        // Entfernt alle Zeichen, die keine Ziffern sind
        return new string(phone.Where(char.IsDigit).ToArray());
    }
}
```

## Wichtige Überlegungen

### Property-Initialisierer

Bei Verwendung eines Property-Initialisierers zusammen mit dem `field`-Schlüsselwort setzt der Initialisierer das Backing-Field direkt, ohne den Setter aufzurufen:

```csharp
public class Configuration
{
    public int MaxRetries
    {
        get;
        set
        {
            Console.WriteLine("Setter invoked!"); // Wird während der Initialisierung NICHT aufgerufen
            field = value;
        }
    } = 3; // Setzt das Backing-Field direkt
}
```

Wenn die Setter-Logik während der Initialisierung ausgeführt werden soll, weisen Sie den Wert stattdessen im Konstruktor zu:

```csharp
public class Configuration
{
    public Configuration()
    {
        MaxRetries = 3; // Dies RUFT den Setter auf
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

### Namenskonflikte

Da `field` ein kontextbezogenes Schlüsselwort ist (kein reserviertes Wort), kann es bereits bestehenden Code mit Variablen oder Feldern namens `field` geben. Innerhalb von Property-Accessoren hat das Schlüsselwort Vorrang:

```csharp
public class Legacy
{
    private int field; // Bestehendes Feld namens "field"

    public int Value
    {
        get;
        set
        {
            field = value; // Bezieht sich auf das Backing-Field, NICHT auf das private Feld
            
            // Um auf das Klassenmitglied namens "field" zuzugreifen, verwenden Sie:
            this.field = value; // oder @field = value;
        }
    }
}
```

Der Compiler gibt eine Warnung aus, wenn er eine mögliche Ambiguität erkennt, und fordert Sie auf, `@field` oder `this.field` zu verwenden, um auf Ihr explizit deklariertes Mitglied zu verweisen.

### Nicht für Events verfügbar

Das Schlüsselwort `field` ist speziell für Properties und Indexer gedacht. Es kann nicht in add/remove-Accessoren von Events verwendet werden.

### Thread-Sicherheit

Das Schlüsselwort `field` bietet keine zusätzlichen Thread-Sicherheitsgarantien. Wenn Sie threadsichere Lazy Initialization benötigen, verwenden Sie weiterhin `Lazy<T>`:

```csharp
public class ThreadSafeService
{
    private readonly Lazy<ExpensiveResource> _resource = new(() => new ExpensiveResource());

    public ExpensiveResource Resource => _resource.Value;
}
```

## Erste Schritte

Um das Schlüsselwort `field` zu nutzen, benötigen Sie:

- **.NET 10** oder höher (oder .NET 9 mit der Sprachversion `preview`)
- Sprachversion **C# 14**

Aktualisieren Sie Ihre Projektdatei:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <!-- Oder für die .NET 9 Preview -->
    <!-- <TargetFramework>net9.0</TargetFramework> -->
    <!-- <LangVersion>preview</LangVersion> -->
  </PropertyGroup>
</Project>
```

## Zusammenfassung

Das Schlüsselwort `field` in C# 14 stellt eine durchdachte Weiterentwicklung der Property-Syntax dar und bietet:

- **Saubereren Code**: keine Notwendigkeit, explizite Backing-Fields zu deklarieren
- **Bessere Kapselung**: Backing-Fields sind nur innerhalb der Property-Accessoren zugänglich
- **Flexibilität**: Mischen Sie automatisch implementierte und eigene Accessoren nach Bedarf
- **Abwärtskompatibilität**: funktioniert nahtlos mit bestehendem Code und bestehenden Patterns

Dieses Feature ist besonders wertvoll für:

- **Validierungsszenarien**: Eingabeprüfung ohne Boilerplate hinzufügen
- **MVVM-Anwendungen**: `INotifyPropertyChanged`-Implementierungen vereinfachen
- **Lazy Initialization**: saubere Syntax für verzögerte Objekterstellung
- **Datentransformation**: Werte bei der Zuweisung normalisieren oder transformieren

Das Schlüsselwort `field` findet eine elegante Balance zwischen Einfachheit und Kontrolle und ist damit eine willkommene Ergänzung der Sprache C#, die Entwickler regelmäßig einsetzen werden.

## Referenzen

- [Microsoft Learn: The field contextual keyword](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/field)
- [What's new in C# 14](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-14)
- [C# Language Specification: Field-backed properties](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/proposals/csharp-14.0/field-keyword)
