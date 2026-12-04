---
title: "The Coffee Timer"
summary: "Un temporizador de enfoque al estilo Pomodoro con seguimiento de tareas, temas visuales y funciones premium como reproducción de Spotify y un calendario de productividad. Backend en .NET con Supabase, con las comprobaciones de suscripción gestionadas en el servidor."
date: "Sep 06 2026"
draft: false
tags:
- dotnet
- csharp
- supabase
- productivity
- pomodoro
demoUrl: https://thecoffeetimer.com/
---

![La app The Coffee Timer, un temporizador de enfoque al estilo Pomodoro con seguimiento de tareas y un calendario de productividad](screenshot.png)

The Coffee Timer es un temporizador de enfoque al estilo Pomodoro: sesiones de trabajo, descanso corto y descanso largo, una lista de tareas que puedes asociar a una sesión, cinco temas visuales y un calendario de productividad que registra las sesiones completadas a lo largo del tiempo. El modo invitado funciona sin cuenta; iniciar sesión sincroniza los datos entre dispositivos y desbloquea la reproducción de Spotify durante las sesiones de enfoque.

El frontend se comunica con un backend en .NET, con Supabase gestionando los datos y la autenticación por detrás —las comprobaciones de suscripción y feature flags se ejecutan en el servidor en lugar de llamar a Supabase directamente desde el cliente, por los motivos explicados en [Cómo solucioné el rate limiting de Supabase en producción](/blog/52-Supabase-Rate-Limiting).
