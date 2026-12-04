---
title: "Bilder hochladen in Next.js (File Uploads, Filestack)"
summary: "Das Hochladen von Bildern in Next.js ist eine häufige Aufgabe bei der Entwicklung von Webanwendungen."
date: "Nov 02 2024"
draft: false
tags:
- Next.js
- Filestack
- Javascript
---

## 1. Einführung

Das Hochladen von Bildern in Next.js ist eine häufige Aufgabe bei der Entwicklung von Webanwendungen. In diesem Tutorial betrachten wir zwei verschiedene Ansätze:

- **Dateien direkt hochladen** zu deinem Backend (mit Next.js).
- **Filestack verwenden**, einen Dienst, der die Dateiverwaltung in der Cloud vereinfacht.

### Voraussetzungen:

- Die aktuelle Version von **Next.js** installiert haben.
- Grundlegende Kenntnisse in **React** und **Node.js**.
- Für den Filestack-Abschnitt benötigst du ein **Filestack-Konto**.



## 2. Bilder direkt hochladen (File Uploads)

Schauen wir uns zunächst an, wie du Datei-Uploads direkt in Next.js verarbeiten kannst, ohne externe Dienste zu nutzen.

### Schritt 1: Das Upload-Formular in Next.js erstellen

Erstelle in der gewünschten Komponente ein Formular zum Auswählen und Hochladen eines Bildes. Hier verwenden wir `useState`, um die Datei zu speichern, und `fetch`, um sie an das Backend zu senden.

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

### Schritt 2: Die API zur Verarbeitung des Uploads erstellen

Erstelle nun einen Endpunkt in Next.js, um das Bild im Backend zu verarbeiten. Wir verwenden dafür die API-Routen von Next.js, um serverseitige Operationen auszuführen.

Erstelle eine Datei unter `pages/api/upload.js`:

```js
import fs from 'fs';
import path from 'path';

export const config = {
  api: {
    bodyParser: false, // Deaktiviert den bodyParser, um große Dateien verarbeiten zu können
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
      const filePath = path.resolve('.', 'uploads', 'image.png'); // Speichert die Datei im Ordner `uploads`

      fs.writeFileSync(filePath, buffer);
      res.status(200).json({ message: 'File uploaded successfully' });
    });
  } else {
    res.status(405).json({ message: 'Method not allowed' });
  }
}
```

### Schritt 3: Den Upload-Ordner erstellen

Stelle sicher, dass im Stammverzeichnis deines Projekts ein Ordner namens `uploads` existiert. Du kannst ihn manuell anlegen:

```bash
mkdir uploads
```

Damit kannst du jetzt ein Bild auswählen und direkt auf deinen Server hochladen.



## 3. Bilder mit Filestack hochladen

Wenn du lieber einen externen Dienst wie **Filestack** nutzen möchtest, der Datei-Hosting, ein CDN und eine effiziente Bildverwaltung bietet, erfährst du hier, wie das geht.

### Schritt 1: Filestack installieren

Zuerst müssen wir das Filestack-Paket in deinem Next.js-Projekt installieren.

```bash
npm install filestack-js
```

### Schritt 2: Filestack im Frontend einrichten

Als Nächstes richten wir das Filestack-Widget in einer Komponente ein, damit Nutzer Bilder auswählen und hochladen können. Das ist denkbar einfach, da Filestack ein fertiges Widget bereitstellt.

Hier ist ein Beispiel für die Implementierung:

```jsx
import { useState } from 'react';
import * as filestack from 'filestack-js';

const client = filestack.init('YOUR_API_KEY'); // API-Schlüssel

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

### Schritt 3: Deinen Filestack API-Schlüssel erhalten

Damit Filestack funktioniert, musst du ein Konto auf [Filestack](https://www.filestack.com/) erstellen und deinen **API-Schlüssel** generieren. Ersetze `YOUR_API_KEY` im obigen Code durch den dir zugewiesenen Schlüssel.

### Schritt 4: Das hochgeladene Bild anzeigen

Sobald der Nutzer ein Bild hochgeladen hat, kannst du es über die von Filestack generierte URL anzeigen:

```jsx
{imageUrl && <img src={imageUrl} alt="Uploaded Image" />}
```



## 4. Fazit

Und das war's! Du hast jetzt zwei Ansätze, um das Hochladen von Bildern in einer Next.js-Anwendung umzusetzen:

- **Direkter Upload** zu deinem Backend.
- **Upload mit Filestack**, was dir eine fortschrittlichere und skalierbarere Lösung bietet, falls du die Dateispeicherung nicht selbst verwalten möchtest.
