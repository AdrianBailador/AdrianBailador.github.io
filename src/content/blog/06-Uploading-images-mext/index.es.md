---
title: "Subida de imágenes en Next.js (File Uploads, Filestack)"
summary: "Subir imágenes en Next.js es una tarea habitual al desarrollar aplicaciones web."
date: "Nov 02 2024"
draft: false
tags:
- Next.js
- Filestack
- Javascript
---

## 1. Introducción

Subir imágenes en Next.js es una tarea habitual al desarrollar aplicaciones web. En este tutorial exploraremos dos enfoques diferentes:

- **Subir archivos directamente** a tu backend (con Next.js).
- **Usar Filestack**, un servicio que simplifica la gestión de archivos en la nube.

### Requisitos previos:

- Tener instalada la última versión de **Next.js**.
- Conocimientos básicos de **React** y **Node.js**.
- Para la sección de Filestack, necesitarás una **cuenta de Filestack**.



## 2. Subir imágenes directamente (File Uploads)

Primero, veamos cómo gestionar la subida de archivos directamente en Next.js sin usar servicios externos.

### Paso 1: Crear el formulario de subida en Next.js

Crea un formulario en el componente que quieras para seleccionar y subir una imagen. Aquí usamos `useState` para almacenar el archivo y `fetch` para enviarlo al backend.

```jsx
import { useState } from 'react';

export default function UploadForm() {
  const [selectedFile, setSelectedFile] = useState(null);

  const handleFileChange = (event) => {
    setSelectedFile(event.target.files[0]);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const formData = new FormData();
    formData.append('file', selectedFile);

    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    if (response.ok) {
      console.log('File uploaded successfully');
    } else {
      console.error('Error uploading file');
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <input type="file" onChange={handleFileChange} />
      <button type="submit">Upload</button>
    </form>
  );
}
```

### Paso 2: Crear la API para gestionar la subida

Ahora, crea un endpoint en Next.js para procesar la imagen en el backend. Usaremos las API routes de Next.js para gestionar las operaciones del lado del servidor.

Crea un archivo en `pages/api/upload.js`:

```js
import fs from 'fs';
import path from 'path';

export const config = {
  api: {
    bodyParser: false, // Desactiva el bodyParser para poder gestionar archivos grandes
  },
};

export default async function handler(req, res) {
  if (req.method === 'POST') {
    const chunks = [];

    req.on('data', (chunk) => {
      chunks.push(chunk);
    });

    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const filePath = path.resolve('.', 'uploads', 'image.png'); // Guarda el archivo en la carpeta `uploads`

      fs.writeFileSync(filePath, buffer);
      res.status(200).json({ message: 'File uploaded successfully' });
    });
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}
```

### Paso 3: Crear la carpeta de subidas

Asegúrate de tener una carpeta llamada `uploads` en la raíz de tu proyecto. Puedes crearla manualmente:

```bash
mkdir uploads
```

Con esto, ya puedes seleccionar una imagen y subirla directamente a tu servidor.



## 3. Subir imágenes con Filestack

Ahora, si prefieres usar un servicio externo como **Filestack**, que ofrece hosting de archivos, CDN y una gestión eficiente de imágenes, aquí tienes cómo hacerlo.

### Paso 1: Instalar Filestack

Primero, necesitamos instalar el paquete de Filestack en tu proyecto Next.js.

```bash
npm install filestack-js
```

### Paso 2: Configurar Filestack en el frontend

A continuación, configuremos el widget de Filestack en un componente para que los usuarios puedan seleccionar y subir imágenes. Es muy sencillo, ya que Filestack proporciona un widget listo para usar.

Aquí tienes un ejemplo de implementación:

```jsx
import { useState } from 'react';
import * as filestack from 'filestack-js';

const client = filestack.init('YOUR_API_KEY'); // Clave de API

export default function FilestackUpload() {
  const [imageUrl, setImageUrl] = useState('');

  const handleUpload = async () => {
    const result = await client.picker({
      onUploadDone: (res) => {
        setImageUrl(res.filesUploaded[0].url);
        console.log('File uploaded: ', res.filesUploaded[0].url);
      },
    }).open();
  };

  return (
    <div>
      <button onClick={handleUpload}>Upload Image with Filestack</button>
      {imageUrl && <img src={imageUrl} alt="Uploaded Image" />}
    </div>
  );
}
```

### Paso 3: Obtener tu API Key de Filestack

Para que Filestack funcione, necesitas crear una cuenta en [Filestack](https://www.filestack.com/) y generar tu **API Key**. Sustituye `YOUR_API_KEY` en el código anterior por la que te hayan proporcionado.

### Paso 4: Mostrar la imagen subida

Una vez que el usuario sube una imagen, puedes mostrarla usando la URL generada por Filestack:

```jsx
{imageUrl && <img src={imageUrl} alt="Uploaded Image" />}
```



## 4. Conclusión

¡Y eso es todo! Ahora tienes dos enfoques para gestionar la subida de imágenes en una aplicación Next.js:

- **Subida directa** a tu backend.
- **Subida con Filestack**, que te ofrece una solución más avanzada y escalable si no quieres gestionar tú mismo el almacenamiento de archivos.
