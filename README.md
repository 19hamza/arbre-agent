# Arbre Agent

Application web (dossier `www/`) empaquetée en application Android avec [Capacitor](https://capacitorjs.com/).

## Données

L'application affiche le contenu du premier onglet du Google Sheets `arbre-agent`
(dossier Drive `arbre-agent`). Il est relu à l'ouverture et au retour dans l'application ;
une connexion Internet est nécessaire.

Le fichier doit être partagé avec « Tous les utilisateurs disposant du lien » en **lecteur**.
Son identifiant est dans [www/app.js](www/app.js). Le dépôt étant public, le contenu du fichier
est lisible par tous : ne rien y mettre de confidentiel.

## Installer l'application

Sur le téléphone (Android 8 ou plus récent), ouvrir
<https://github.com/19hamza/arbre-agent/releases/latest>, télécharger le fichier `.apk`,
puis l'ouvrir et autoriser l'installation depuis le navigateur.

## Développer

Modifier les fichiers de `www/`, puis committer. Chaque push déclenche le workflow
[Build APK](.github/workflows/build-apk.yml), qui publie une nouvelle release.

Pour que chaque commit soit poussé automatiquement, activer le hook une fois après le clonage :

```sh
git config core.hooksPath .githooks
```

Pour le désactiver : `git config --unset core.hooksPath`.

## Signature

L'APK est signé avec une clé stockée dans les secrets GitHub `ANDROID_KEYSTORE_BASE64` et
`ANDROID_KEYSTORE_PASSWORD` (alias `arbre-agent`, format PKCS12). Conserver une copie de cette
clé : sans elle, il faut désinstaller l'application avant d'installer une nouvelle version.
