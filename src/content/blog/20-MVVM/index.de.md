---
title: "MVVM in .NET"
summary: "MVVM ist ein leistungsstarkes Architekturmuster, das in .NET-Desktopanwendungen wie WPF, MAUI und WinUI eingesetzt wird. In diesem Artikel zerlegen wir das Muster anhand eines praktischen Beispiels, eines Diagramms, seiner Vor- und Nachteile sowie einer Schritt-für-Schritt-Anleitung zum Aufbau in Visual Studio Code."
date: "2025-06-01"
tags: [".NET", "MVVM", "WPF", "architecture", "CommunityToolkit"]
---

![MVVM in .NET – von Adrián Bailador Panero](MVVM.png)

---


## 🧠 Was ist MVVM?

MVVM basiert auf drei Hauptkomponenten:

- **Model** – Repräsentiert Daten und Geschäftslogik.
- **View** – Die Benutzeroberflächen-Schicht.
- **ViewModel** – Fungiert als Vermittler zwischen View und Model und stellt Properties, Commands und Zustand bereit.

Jede Komponente hat eine klare Rolle, was die Kopplung reduziert und die Anwendung leichter wartbar und testbar macht.

---

## 🔧 Beispielimplementierung in WPF

Schauen wir uns eine einfache WPF-Anwendung an, die MVVM und [CommunityToolkit.Mvvm](https://learn.microsoft.com/en-us/dotnet/communitytoolkit/mvvm/) verwendet.

### 1. Das Model

```csharp
public class User
{
    public string Name { get; set; }
    public int Age { get; set; }
}
```

⸻

2. Das ViewModel

Wir verwenden [ObservableProperty] und [RelayCommand] aus CommunityToolkit.

```csharp
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

public partial class UserViewModel : ObservableObject
{
    [ObservableProperty]
    private string name;

    [ObservableProperty]
    private int age;

    [RelayCommand]
    private void IncrementAge()
    {
        Age++;
    }
}
```

⸻

3. Die View (XAML)

```csharp
<Window x:Class="MVVMExample.MainWindow"
        xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:d="http://schemas.microsoft.com/expression/blend/2008"
        xmlns:local="clr-namespace:MVVMExample"
        xmlns:vm="clr-namespace:MVVMExample.ViewModels"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="MVVM Example" Height="200" Width="400">

    <Window.DataContext>
        <vm:UserViewModel />
    </Window.DataContext>

    <StackPanel Margin="20">
        <TextBox Text="{Binding Name, UpdateSourceTrigger=PropertyChanged}" />
        <TextBlock Text="{Binding Age}" Margin="0,10,0,0"/>
        <Button Content="Increase Age" Command="{Binding IncrementAgeCommand}" />
    </StackPanel>
</Window>

```
⸻

🧩 MVVM-Diagramm

![MVVM-Architekturdiagramm](MVVMArchitecturalDiagram.png)

⸻

✅ Vorteile von MVVM

| Vorteil                        | Beschreibung                                                             |
| -------------------------------- | --------------------------------------------------------------------------- |
| Trennung der Zuständigkeiten    | UI-Logik und Daten sind klar getrennt.                                  |
| Testbarkeit                     | ViewModels lassen sich ohne UI per Unit-Test prüfen.                    |
| Skalierbarkeit                  | Gut geeignet für größere Anwendungen mit vielen Views.                  |
| Tooling-Unterstützung           | Starke Visual-Studio-Unterstützung für Bindings und Design-Time-Daten.  |



⸻

❌ Nachteile von MVVM

| Nachteil                       | Beschreibung                                                             |
| --------------------------------- | ----------------------------------------------------------------------------- |
| Lernkurve                       | Kann für Einsteiger oder kleine Projekte komplex sein.                  |
| Boilerplate-Code                | Ohne Helfer wie `CommunityToolkit.Mvvm` kann der Code ausufern.         |
| Übertrieben für kleine Apps     | Nicht ideal für einfache oder einmalige Anwendungen.                    |



⸻

💡 Best Practices für sauberes MVVM

	•	Verwende CommunityToolkit.Mvvm, um Boilerplate zu reduzieren.
	•	Halte ViewModels frei von direkten UI-Aufrufen (kein MessageBox.Show()).
	•	Verwende ICommand und binde Aktionen korrekt.
	•	Beachte das Single-Responsibility-Prinzip in deinen ViewModels.


⸻

🔚 Fazit

MVVM hilft dir, deine .NET-Anwendungen übersichtlich und skalierbar zu strukturieren. Dank Tools wie CommunityToolkit.Mvvm kannst du einen Großteil des Boilerplate-Codes vereinfachen und dich auf klaren, testbaren Code konzentrieren. Ob Desktop- oder plattformübergreifende Anwendungen – MVVM bleibt eine solide architektonische Grundlage.

⸻

