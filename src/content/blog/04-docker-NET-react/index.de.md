---
title: "Docker in .NET 8- und React-Projekten installieren"
summary: "Installation und Konfiguration von Docker für Dotnet 8 und React. Außerdem habe ich einige Befehle hinzugefügt, die uns dabei helfen werden."
date: "Feb 04 2024"
draft: false
tags:
- C#
- .NET
- React
- docker
---

## **Schritt 1: Docker installieren**
Zuerst müssen wir Docker auf unserem Rechner herunterladen und installieren. Wir laden es von der offiziellen Docker-Website herunter (https://www.docker.com/).

## **Schritt 2: Die .NET- und React-Projekte erstellen**
Erstelle ein neues .NET-8-Projekt und ein neues React-Projekt mit den folgenden Befehlen im Terminal:


**.NET-Projekt erstellen**
```powershell
dotnet new web -o MyDotNetProject
```


**React-Projekt erstellen**
```powershell
npx create-react-app my-react-project
```

Dadurch wird ein .NET-8-Projekt in einem Ordner namens MyDotNetProject und ein React-Projekt in einem Ordner namens my-react-project erzeugt.

## **Schritt 3: Das Dockerfile erstellen**
Erstelle im Stammverzeichnis jedes Projekts eine neue Datei namens Dockerfile, ohne Dateiendung. Diese Datei legt fest, wie Docker deine Anwendungen baut.

**Für die .NET-8-Anwendung:**


```dockerfile
# Base image
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS base
WORKDIR /app
EXPOSE 80

# Build stage
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY ["MyDotNetProject/MyDotNetProject.csproj", "MyDotNetProject/"]
RUN dotnet restore "MyDotNetProject/MyDotNetProject.csproj"
COPY . .
WORKDIR "/src/MyDotNetProject"
RUN dotnet build "MyDotNetProject.csproj" -c Release -o /app/build

# Publish stage
FROM build AS publish
RUN dotnet publish "MyDotNetProject.csproj" -c Release -o /app/publish

# Final stage
FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
ENTRYPOINT ["dotnet", "MyDotNetProject.dll"]
```


**Für die React-Anwendung:**


```dockerfile
# Base image
FROM node:14 AS build
WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm install

# Build the app
COPY . .
RUN npm run build

# Final image
FROM nginx:stable-alpine
COPY --from=build /app/build /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

## **Schritt 4: Die Docker-Container bauen und starten**
Baue und starte deine .NET- und React-Anwendungen in Docker-Containern:

**Für das .NET-Projekt:**


```powershell
cd MyDotNetProject
docker build -t mydotnetproject .
docker run -p 8080:80 mydotnetproject
```

**Für das React-Projekt:**


```powershell
cd ../my-react-project
docker build -t myreactproject .
docker run -p 3000:80 myreactproject
```

Rufe deine Anwendungen unter http://localhost:8080 bzw. http://localhost:3000 auf.

# **Docker-Befehle, die du gebrauchen könntest:**
## **Docker-Container anzeigen**
Um alle laufenden Docker-Container anzuzeigen:


```powershell
docker ps
```

## **Um alle Container anzuzeigen (auch nicht laufende):**


```powershell
docker ps -a
```

## **Einen Docker-Container stoppen**
Stoppe einen Docker-Container anhand seiner ID oder seines Namens:


```powershell
docker stop <container_ID_or_name>
```

## **Einen Docker-Container entfernen**
Entferne einen Docker-Container (nachdem du ihn gestoppt hast):


```powershell
docker rm <container_ID_or_name>
```

## **Docker-Images anzeigen**
Zeige alle Docker-Images auf deinem Rechner an:


```powershell
docker images
```

## **Ein Docker-Image entfernen**
Entferne ein Docker-Image:


```powershell
docker rmi <image_ID>
```

Achte darauf, Container zu stoppen, bevor du sie entfernst.
