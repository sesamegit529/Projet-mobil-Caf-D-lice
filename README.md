# Cafe Delice - menu QR

Prototype Expo React Native pour scanner un QR code de table, afficher le menu d'un restaurant, composer un panier et passer une commande.

La base de donnees utilisee est MySQL/MariaDB via XAMPP. L'application Expo ne se connecte pas directement a MySQL : elle appelle une petite API Node dans `server/`, et cette API lit/ecrit dans la base XAMPP.

## Prerequis

- Node.js compatible Expo SDK 57.
- XAMPP installe.
- Dans XAMPP Control Panel, demarrez **Apache** et **MySQL**.

## Configuration

Copiez `.env.example` vers `.env`, puis adaptez si besoin :

```bash
EXPO_PUBLIC_API_URL=http://localhost:3001
API_PORT=3001
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_DATABASE=projetmenu
```

Par defaut XAMPP utilise l'utilisateur `root` sans mot de passe. Si vous avez ajoute un mot de passe dans phpMyAdmin, mettez-le dans `MYSQL_PASSWORD`.

Si vous testez avec Expo Go sur telephone, remplacez `localhost` dans `EXPO_PUBLIC_API_URL` par l'adresse IP de votre PC, par exemple `http://192.168.1.20:3001`.

## Initialiser la base XAMPP

Assurez-vous que MySQL est lance dans XAMPP, puis lancez :

```bash
npm.cmd run db:setup
```

Ce script cree la base `projetmenu`, cree les tables et ajoute le menu de depart.

Tables utilisees :

- `menu_items` : plats affiches dans le menu.
- `orders` : commandes.
- `order_items` : lignes de commande.

Vous pouvez voir la base dans phpMyAdmin :

```text
http://localhost/phpmyadmin
```

## Lancer le projet

Dans un terminal, lancez l'API :

```bash
npm.cmd run api
```

Dans un deuxieme terminal, lancez Expo :

```bash
npm.cmd start -- --port 8082
```

Ensuite, ouvrez l'application avec Expo Go ou lancez-la sur un emulateur Android/iOS.

## Tester rapidement

Sur l'ecran de scan, le bouton `Tester avec Table 5` ouvre directement le menu sans camera. Un vrai QR peut contenir par exemple :

- `table=5`
- `https://restaurant.local/menu?table=5`
- `{ "table": 5 }`

## Fonctionnalites

- Scan QR avec `expo-camera`
- Menu lu depuis MySQL/XAMPP via API
- Menu filtrable par categorie et recherche
- Panier avec quantites et total en DT
- Commandes sauvegardees dans MySQL/XAMPP
- Historique des commandes par table
