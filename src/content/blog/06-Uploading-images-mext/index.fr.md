---
title: "Téléverser des images dans Next.js (File Uploads, Filestack)"
summary: "Téléverser des images dans Next.js est une tâche courante lors du développement d'applications web."
date: "Nov 02 2024"
draft: false
tags:
- Next.js
- Filestack
- Javascript
---

## 1. Introduction

Téléverser des images dans Next.js est une tâche courante lors du développement d'applications web. Dans ce tutoriel, nous allons explorer deux approches différentes :

- **Téléverser des fichiers directement** vers votre backend (avec Next.js).
- **Utiliser Filestack**, un service qui simplifie la gestion des fichiers dans le cloud.

### Prérequis :

- Avoir la dernière version de **Next.js** installée.
- Des connaissances de base en **React** et **Node.js**.
- Pour la partie Filestack, vous aurez besoin d'un **compte Filestack**.



## 2. Téléverser des images directement (File Uploads)

Voyons d'abord comment gérer le téléversement de fichiers directement dans Next.js, sans passer par des services externes.

### Étape 1 : Créer le formulaire de téléversement dans Next.js

Créez un formulaire dans le composant de votre choix pour sélectionner et téléverser une image. Ici, nous utilisons `useState` pour stocker le fichier et `fetch` pour l'envoyer au backend.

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

### Étape 2 : Créer l'API pour gérer le téléversement

Créez maintenant un endpoint dans Next.js pour traiter l'image côté backend. Nous utiliserons les API routes de Next.js pour gérer les opérations côté serveur.

Créez un fichier dans `pages/api/upload.js` :

```js
import fs from 'fs';
import path from 'path';

export const config = {
  api: {
    bodyParser: false, // Désactive le bodyParser pour pouvoir gérer les fichiers volumineux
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
      const filePath = path.resolve('.', 'uploads', 'image.png'); // Enregistre le fichier dans le dossier `uploads`

      fs.writeFileSync(filePath, buffer);
      res.status(200).json({ message: 'File uploaded successfully' });
    });
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}
```

### Étape 3 : Créer le dossier de téléversement

Assurez-vous d'avoir un dossier nommé `uploads` à la racine de votre projet. Vous pouvez le créer manuellement :

```bash
mkdir uploads
```

Avec cela, vous pouvez désormais sélectionner une image et la téléverser directement sur votre serveur.



## 3. Téléverser des images avec Filestack

Si vous préférez utiliser un service externe comme **Filestack**, qui propose l'hébergement de fichiers, un CDN et une gestion efficace des images, voici comment procéder.

### Étape 1 : Installer Filestack

Il faut d'abord installer le package Filestack dans votre projet Next.js.

```bash
npm install filestack-js
```

### Étape 2 : Configurer Filestack côté frontend

Configurons ensuite le widget Filestack dans un composant afin que les utilisateurs puissent sélectionner et téléverser des images. C'est très simple, car Filestack fournit un widget prêt à l'emploi.

Voici un exemple d'implémentation :

```jsx
import { useState } from 'react';
import * as filestack from 'filestack-js';

const client = filestack.init('YOUR_API_KEY'); // Clé d'API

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

### Étape 3 : Récupérer votre clé API Filestack

Pour que Filestack fonctionne, vous devez créer un compte sur [Filestack](https://www.filestack.com/) et générer votre **clé d'API**. Remplacez `YOUR_API_KEY` dans le code ci-dessus par celle qui vous a été fournie.

### Étape 4 : Afficher l'image téléversée

Une fois que l'utilisateur a téléversé une image, vous pouvez l'afficher en utilisant l'URL générée par Filestack :

```jsx
{imageUrl && <img src={imageUrl} alt="Uploaded Image" />}
```



## 4. Conclusion

Et voilà ! Vous disposez maintenant de deux approches pour gérer le téléversement d'images dans une application Next.js :

- **Téléversement direct** vers votre backend.
- **Téléversement avec Filestack**, qui offre une solution plus avancée et évolutive si vous ne souhaitez pas gérer vous-même le stockage des fichiers.
