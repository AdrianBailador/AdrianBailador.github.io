---
title: "MVVM en .NET"
summary: "MVVM est un patron architectural puissant utilisé dans les applications de bureau .NET telles que WPF, MAUI et WinUI. Dans cet article, nous décomposons le patron à l'aide d'un exemple pratique, d'un diagramme, de ses avantages et inconvénients, et d'instructions étape par étape pour le construire dans Visual Studio Code."
date: "2025-06-01"
tags: [".NET", "MVVM", "WPF", "architecture", "CommunityToolkit"]
---

![MVVM en .NET – par Adrián Bailador Panero](MVVM.png)

---


## 🧠 Qu'est-ce que MVVM ?

MVVM repose sur trois composants principaux :

- **Model** – Représente les données et la logique métier.
- **View** – La couche d'interface utilisateur.
- **ViewModel** – Agit comme médiateur entre la View et le Model, en exposant des propriétés, des commandes et un état.

Chaque composant a un rôle clair, ce qui aide à réduire le couplage et facilite la maintenance et les tests de l'application.

---

## 🔧 Exemple d'implémentation en WPF

Parcourons une application WPF simple utilisant MVVM et [CommunityToolkit.Mvvm](https://learn.microsoft.com/en-us/dotnet/communitytoolkit/mvvm/).

### 1. Le Model

```csharp
public class User
{
    public string Name { get; set; }
    public int Age { get; set; }
}
```

⸻

2. Le ViewModel

Nous allons utiliser [ObservableProperty] et [RelayCommand] de CommunityToolkit.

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

3. La View (XAML)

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

🧩 Diagramme MVVM

![Diagramme architectural MVVM](MVVMArchitecturalDiagram.png)

⸻

✅ Avantages de MVVM

| Avantage                           | Description                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| Séparation des responsabilités      | La logique de l'UI et les données sont clairement séparées.                |
| Testabilité                         | Les ViewModels peuvent être testés unitairement sans l'UI.                 |
| Scalabilité                         | Bien adapté aux grandes applications comportant de nombreuses vues.        |
| Support des outils                  | Excellent support de Visual Studio pour les bindings et les données de conception. |



⸻

❌ Inconvénients de MVVM

| Inconvénient                      | Description                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| Courbe d'apprentissage              | Peut être complexe pour les débutants ou les petits projets.               |
| Code répétitif (boilerplate)        | Sans aides comme `CommunityToolkit.Mvvm`, le code peut devenir verbeux.    |
| Excessif pour les petites apps      | Pas idéal pour des applications simples ou ponctuelles.                    |



⸻

💡 Bonnes pratiques pour un MVVM propre

	•	Utilisez CommunityToolkit.Mvvm pour réduire le code répétitif.
	•	Gardez les ViewModels libres de tout appel direct à l'UI (pas de MessageBox.Show()).
	•	Utilisez ICommand et liez correctement les actions.
	•	Respectez le principe de responsabilité unique dans vos ViewModels.


⸻

🔚 Conclusion

MVVM vous aide à structurer vos applications .NET de manière propre et évolutive. Grâce à des outils comme CommunityToolkit.Mvvm, vous pouvez simplifier une grande partie du code répétitif et vous concentrer sur l'écriture d'un code clair et testable. Que vous construisiez des applications de bureau ou multiplateformes, MVVM reste une base architecturale solide.

⸻

