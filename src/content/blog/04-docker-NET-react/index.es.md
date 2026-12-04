---
title: "Instalar Docker en proyectos de .NET 8 y React"
summary: "Instalación y configuración de Docker para Dotnet 8 y React. También he añadido algunos comandos que nos serán de ayuda."
date: "Feb 04 2024"
draft: false
tags:
- C#
- .NET
- React
- docker
---

## **Paso 1: Instalar Docker**
Primero tenemos que descargar e instalar Docker en nuestra máquina. Lo descargaremos desde la web oficial de Docker (https://www.docker.com/).

## **Paso 2: Crear los proyectos de .NET y React**
Crea un nuevo proyecto de .NET 8 y un nuevo proyecto de React usando los siguientes comandos en la terminal:


**Crear el proyecto de .NET**
```powershell
dotnet new web -o MyDotNetProject
```


**Crear el proyecto de React**
```powershell
npx create-react-app my-react-project
```

Esto generará un proyecto de .NET 8 en una carpeta llamada MyDotNetProject y un proyecto de React en una carpeta llamada my-react-project.

## **Paso 3: Crear el Dockerfile**
En la raíz de cada proyecto, crea un nuevo archivo llamado Dockerfile, sin extensión. Este archivo define cómo Docker construye tus aplicaciones.

**Para la aplicación de .NET 8:**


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


**Para la aplicación de React:**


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

## **Paso 4: Construir y ejecutar los contenedores Docker**
Construye y ejecuta tus aplicaciones de .NET y React en contenedores Docker:

**Para el proyecto de .NET:**


```powershell
cd MyDotNetProject
docker build -t mydotnetproject .
docker run -p 8080:80 mydotnetproject
```

**Para el proyecto de React:**


```powershell
cd ../my-react-project
docker build -t myreactproject .
docker run -p 3000:80 myreactproject
```

Accede a tus aplicaciones en http://localhost:8080 y http://localhost:3000 respectivamente.

# **Comandos de Docker que podrías necesitar:**
## **Ver los contenedores de Docker**
Para ver todos los contenedores de Docker en ejecución:


```powershell
docker ps
```

## **Para ver todos los contenedores (incluidos los que no están en ejecución):**


```powershell
docker ps -a
```

## **Detener un contenedor de Docker**
Detén un contenedor de Docker usando su ID o nombre:


```powershell
docker stop <container_ID_or_name>
```

## **Eliminar un contenedor de Docker**
Elimina un contenedor de Docker (después de detenerlo):


```powershell
docker rm <container_ID_or_name>
```

## **Ver las imágenes de Docker**
Consulta todas las imágenes de Docker en tu máquina:


```powershell
docker images
```

## **Eliminar una imagen de Docker**
Elimina una imagen de Docker:


```powershell
docker rmi <image_ID>
```

Asegúrate de detener los contenedores antes de eliminarlos.
