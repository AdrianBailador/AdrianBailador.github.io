---
title: "MVVM en .NET"
summary: "MVVM es un potente patrón arquitectónico utilizado en aplicaciones de escritorio .NET como WPF, MAUI y WinUI. En este artículo desglosamos el patrón con un ejemplo práctico, un diagrama, sus ventajas e inconvenientes, y las instrucciones paso a paso para construirlo en Visual Studio Code."
date: "2025-06-01"
tags: [".NET", "MVVM", "WPF", "architecture", "CommunityToolkit"]
---

![MVVM en .NET – por Adrián Bailador Panero](MVVM.png)

---


## 🧠 ¿Qué es MVVM?

MVVM se basa en tres componentes principales:

- **Model** – Representa los datos y la lógica de negocio.
- **View** – La capa de interfaz de usuario.
- **ViewModel** – Actúa como mediador entre la View y el Model, exponiendo propiedades, comandos y estado.

Cada componente tiene un rol claro, lo que ayuda a reducir el acoplamiento y facilita el mantenimiento y las pruebas de la aplicación.

---

## 🔧 Ejemplo de implementación en WPF

Vamos a recorrer una sencilla aplicación WPF que usa MVVM y [CommunityToolkit.Mvvm](https://learn.microsoft.com/en-us/dotnet/communitytoolkit/mvvm/).

### 1. El Model

```csharp
public class User
{
    public string Name { get; set; }
    public int Age { get; set; }
}
```

⸻

2. El ViewModel

Usaremos [ObservableProperty] y [RelayCommand] de CommunityToolkit.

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

🧩 Diagrama de MVVM

![Diagrama arquitectónico de MVVM](MVVMArchitecturalDiagram.png)

⸻

✅ Ventajas de MVVM

| Ventaja                          | Descripción                                                                |
| --------------------------------- | --------------------------------------------------------------------------- |
| Separación de responsabilidades   | La lógica de la UI y los datos están claramente separados.                 |
| Testabilidad                      | Los ViewModels se pueden probar con pruebas unitarias sin la UI.           |
| Escalabilidad                     | Muy adecuado para aplicaciones grandes con muchas vistas.                  |
| Soporte de herramientas           | Fuerte soporte de Visual Studio para bindings y datos en tiempo de diseño. |



⸻

❌ Desventajas de MVVM

| Desventaja                       | Descripción                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| Curva de aprendizaje              | Puede resultar compleja para principiantes o proyectos pequeños.           |
| Código repetitivo (boilerplate)   | Sin ayudas como `CommunityToolkit.Mvvm`, el código puede volverse verboso. |
| Excesiva para apps pequeñas       | No es ideal para aplicaciones sencillas o puntuales.                       |



⸻

💡 Buenas prácticas para un MVVM limpio

	•	Usa CommunityToolkit.Mvvm para reducir el código repetitivo.
	•	Mantén los ViewModels libres de llamadas directas a la UI (nada de MessageBox.Show()).
	•	Usa ICommand y enlaza las acciones correctamente.
	•	Respeta el principio de responsabilidad única en tus ViewModels.


⸻

🔚 Conclusión

MVVM te ayuda a estructurar tus aplicaciones .NET de forma limpia y escalable. Gracias a herramientas como CommunityToolkit.Mvvm, puedes simplificar gran parte del código repetitivo y centrarte en escribir código claro y testable. Tanto si construyes aplicaciones de escritorio como multiplataforma, MVVM sigue siendo una base arquitectónica sólida.

⸻

