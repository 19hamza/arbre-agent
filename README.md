# Arbre Agent

Application web (dossier `www/`) empaquetée en application Android avec [Capacitor](https://capacitorjs.com/).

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
