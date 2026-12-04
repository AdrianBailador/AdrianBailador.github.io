---
title: "Installer Docker dans des projets .NET 8 et React"
summary: "Installation et configuration de Docker pour Dotnet 8 et React. J'ai également ajouté quelques commandes qui nous seront utiles."
date: "Feb 04 2024"
draft: false
tags:
- C#
- .NET
- React
- docker
---

## **Étape 1 : Installer Docker**
Commençons par télécharger et installer Docker sur notre machine. Nous le téléchargerons depuis le site officiel de Docker (https://www.docker.com/).

## **Étape 2 : Créer les projets .NET et React**
Créez un nouveau projet .NET 8 et un nouveau projet React en utilisant les commandes suivantes dans le terminal :


**Créer le projet .NET**
```powershell
dotnet new web -o MyDotNetProject
```


**Créer le projet React**
```powershell
npx create-react-app my-react-project
```

Cela générera un projet .NET 8 dans un dossier nommé MyDotNetProject et un projet React dans un dossier nommé my-react-project.

## **Étape 3 : Créer le Dockerfile**
À la racine de chaque projet, créez un nouveau fichier nommé Dockerfile, sans extension. Ce fichier définit comment Docker construit vos applications.

**Pour l'application .NET 8 :**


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


**Pour l'application React :**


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

## **Étape 4 : Construire et exécuter les conteneurs Docker**
Construisez et exécutez vos applications .NET et React dans des conteneurs Docker :

**Pour le projet .NET :**


```powershell
cd MyDotNetProject
docker build -t mydotnetproject .
docker run -p 8080:80 mydotnetproject
```

**Pour le projet React :**


```powershell
cd ../my-react-project
docker build -t myreactproject .
docker run -p 3000:80 myreactproject
```

Accédez à vos applications sur http://localhost:8080 et http://localhost:3000 respectivement.

# **Commandes Docker qui pourraient vous être utiles :**
## **Afficher les conteneurs Docker**
Pour afficher tous les conteneurs Docker en cours d'exécution :


```powershell
docker ps
```

## **Pour afficher tous les conteneurs (y compris ceux arrêtés) :**


```powershell
docker ps -a
```

## **Arrêter un conteneur Docker**
Arrêtez un conteneur Docker en utilisant son ID ou son nom :


```powershell
docker stop <container_ID_or_name>
```

## **Supprimer un conteneur Docker**
Supprimez un conteneur Docker (après l'avoir arrêté) :


```powershell
docker rm <container_ID_or_name>
```

## **Afficher les images Docker**
Affichez toutes les images Docker présentes sur votre machine :


```powershell
docker images
```

## **Supprimer une image Docker**
Supprimez une image Docker :


```powershell
docker rmi <image_ID>
```

Veillez à arrêter les conteneurs avant de les supprimer.
