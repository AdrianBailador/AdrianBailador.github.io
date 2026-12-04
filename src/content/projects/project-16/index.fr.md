---
title: "The Coffee Timer"
summary: "Un minuteur de concentration façon Pomodoro avec suivi des tâches, thèmes visuels et fonctionnalités premium comme la lecture Spotify et un calendrier de productivité. Backend en .NET avec Supabase, les vérifications d'abonnement étant gérées côté serveur."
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

![L'application The Coffee Timer, un minuteur de concentration façon Pomodoro avec suivi des tâches et un calendrier de productivité](screenshot.png)

The Coffee Timer est un minuteur de concentration façon Pomodoro : sessions de travail, pause courte et pause longue, une liste de tâches que l'on peut rattacher à une session, cinq thèmes visuels et un calendrier de productivité qui suit les sessions terminées au fil du temps. Le mode invité fonctionne sans compte ; se connecter synchronise les données entre les appareils et débloque la lecture Spotify pendant les sessions de concentration.

Le frontend communique avec un backend en .NET, Supabase gérant les données et l'authentification en arrière-plan — les vérifications d'abonnement et de feature flags s'exécutent côté serveur plutôt que d'appeler Supabase directement depuis le client, pour les raisons détaillées dans [Comment j'ai résolu le rate limiting de Supabase en production](/blog/52-Supabase-Rate-Limiting).
