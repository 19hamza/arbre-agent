# Arbre Agent

Application Android Capacitor (HTML/CSS/JavaScript dans `www/`) qui affiche les décisions d'un agent externe et enregistre les arrosages réellement effectués.

## Fonctionnalités

- Accueil : dernière analyse en évidence, recommandation rouge si l'agent demande d'arroser, durée en secondes, prochain arrosage estimé (date fournie par l’agent, affichée en jours), conditions et dernier arrosage.
- Analyse : justification, météo, mesures Ecowitt (superficielles à 10 cm), décisions précédentes.
- Historique : ajouter, changer la date/l'heure/la durée ou supprimer logiquement un arrosage. Les modifications sont synchronisées entre téléphones via Sheets.
- Actualisation au démarrage, au retour au premier plan, manuellement et toutes les 30 secondes tant que l'écran est visible.
- L'application ne décide jamais de l'arrosage. Pour PAS_BESOIN ou A_PREVOIR, elle affiche le nombre de jours calendaires jusqu'à `ETAT_ACTUEL.prochain_arrosage_prevu` (date ISO calculée par l'agent), ou « Pas de date estimée » si la date n'est pas renseignée ou exploitable. L'estimation est masquée si l'analyse est en attente, périmée ou la synchronisation a échoué. Une modification incrémente `PARAMETRES.arrosages_revision` et crée une demande d'analyse dans le classeur. Tant que l'agent n'a pas analysé cette version, la recommandation est marquée en attente. L'automatisation de l'agent doit être configurée séparément.
- Notifications Android facultatives : vérification à chaque lecture et en arrière-plan environ toutes les 30 minutes (JobScheduler, réseau requis). Seul un statut ARROSER, avec notification_requise=TRUE, une analyse du jour et une révision à jour peut déclencher une notification. Une au plus par jour et par téléphone. Android peut retarder la tâche (économie d'énergie, restrictions, application forcée à l'arrêt) : ce n'est pas une alarme exacte à 18 h.

## Données et connexion

Le classeur Google Sheet existant possède les onglets ETAT_ACTUEL, ARROSAGES, MESURES, METEO, ANALYSES et PARAMETRES. L'agent suit le fichier AGENTS.md dans Google Drive. Ne change pas les noms de colonnes ou de clés sans faire évoluer le contrat de données.

Sans configuration, l'app conserve le mode **lecture seule** du projet initial via les exports CSV des onglets. Ce mode nécessite que le classeur soit accessible en lecture par lien. Le dépôt étant public, son identifiant historique est déjà public ; ne rends jamais le classeur modifiable par « toute personne disposant du lien ».

Pour les écritures, utilise le service Apps Script fourni dans `apps-script/`. Il exécute les opérations en tant que propriétaire du classeur, après validation d'une clé d'accès privée. Une seule transaction Sheets API applique l'arrosage, le numéro de révision et la demande d'analyse. Un verrou sérialise les opérations des téléphones et une vérification de date de modification empêche d'écraser silencieusement les modifications concurrentes. Aucun secret n'est intégré à l'APK ni au dépôt.

### Configuration initiale du service (à effectuer une seule fois)

1. Dans le Google Sheet, ouvre **Extensions → Apps Script** avec le compte propriétaire. Ou crée un projet Apps Script séparé dans ce compte.
2. Remplace le code de `Code.gs` par celui de [apps-script/Code.gs](apps-script/Code.gs). Dans les paramètres du projet, affiche le fichier manifeste `appsscript.json` et copie [apps-script/appsscript.json](apps-script/appsscript.json). Vérifie dans **Services** que Google Sheets API, version v4, est activé. Si le projet utilise un projet Google Cloud standard, active aussi Google Sheets API dans celui-ci.
3. Dans les paramètres du projet → **Propriétés du script**, ajoute :
   - `SPREADSHEET_ID` : identifiant du classeur Arbre-agent (entre /d/ et /edit dans son URL).
   - `ACCESS_TOKEN` : une clé aléatoire privée (par exemple générée localement avec `openssl rand -hex 32`). Ne copie jamais cette valeur dans le code ou GitHub.
   - `DOT_EMAIL` (facultatif) : adresse de réception de l’agent. Configure-la uniquement dans les propriétés du script ; ne la publie pas dans le dépôt.
4. **Déployer → Nouveau déploiement → Application Web**. Exécuter en tant que **Moi** ; accès **Tout le monde** (l'accès HTTP ne requiert pas une session Google ; le code authentifie ensuite chaque requête POST à l'aide de la clé privée). Autorise uniquement les permissions nécessaires. Si cette option est interdite par l'administrateur Workspace, il faut une autre méthode d'authentification ; ne contourne pas cette restriction. N'utilise pas une version du script non vérifiée.
5. Copie l'URL de déploiement se terminant par `/exec`. Sur chaque téléphone, ouvre ⚙ dans l'application, colle l'URL et la clé, puis sélectionne Connecter. La connexion est vérifiée avant d'être mémorisée dans le stockage privé Android. L'application n'inclut ni mot de passe Google ni compte de service. Après connexion, active les notifications et accepte l'autorisation Android si souhaité.
6. Tu peux alors retirer le partage public en lecture du classeur : les téléphones connectés passent par le service authentifié. En cas de perte d'un téléphone, change la propriété ACCESS_TOKEN dans Apps Script et reconnecte les appareils autorisés. Ne partage jamais la clé dans une URL, un ticket ou une capture. Les propriétés du script ne sont accessibles qu'aux éditeurs du projet : limite ces accès.

**Notification de l’agent :** lorsque `DOT_EMAIL` est configuré, le service envoie un email « ARBRE_AGENT — Nouvelle analyse » après chaque nouvelle mutation validée (ajout, modification, suppression). Le destinataire ne peut pas être modifié par l'application. Aucun email n'est envoyé pour une répétition idempotente ou une écriture refusée. L'email contient uniquement la révision et les instructions de recalcul, jamais la clé privée. Si l'envoi échoue, l’arrosage reste enregistré et la demande d’analyse reste dans le classeur. L'agent doit être capable de recevoir et de traiter ces emails ; vérifie ce fonctionnement avec un test. Le manifeste demande l’autorisation Google d’envoyer des emails via MailApp, sans accès à la boîte de réception.

**Mise à jour d’un service existant :** enregistre les nouveaux fichiers et propriétés, puis modifie le déploiement existant pour sélectionner une nouvelle version. Autorise l’envoi de mails lorsque Google le demande. L’URL et la clé de l'application restent identiques. Le déclencheur quotidien de 18 h nécessite toujours une planification distincte ; il sert aussi de rattrapage si un email n'a pas été traité. En attendant l’agent, l’application affiche « Analyse en attente ».

## Développer et tester

```sh
npm ci
node --test test/*.test.js
npx cap sync android
cd android
./gradlew assembleDebug
```

Java 21 et le SDK Android configuré dans `android/variables.gradle` sont nécessaires. Les tests Node couvrent le modèle de données et le service Apps Script simulé : CSV, statuts, dates, validation, authentification, enregistrement atomique, conflit, suppression logique. Vérifie également les scénarios réels sur téléphone avec le service déployé avant utilisation quotidienne.

Chaque push déclenche le workflow [Build APK](.github/workflows/build-apk.yml) ; les branches de travail produisent un artefact APK, seule `main` publie une release. Les fichiers sources restent dans ce dépôt. Les changements ne nécessitent aucune modification du moteur de décision de l'agent.

## Installation et signature

Sur Android 8 ou plus récent, ouvre <https://github.com/19hamza/arbre-agent/releases/latest> pour la version publiée de main. Pour une branche de travail, récupère l'artefact ZIP de son exécution GitHub Actions et extrais l'APK.

L'APK de publication est signé à l'aide des secrets GitHub `ANDROID_KEYSTORE_BASE64` et `ANDROID_KEYSTORE_PASSWORD` (alias `arbre-agent`, PKCS12). Conserve une copie de la clé de signature. Le stockage privé de la connexion est exclu des sauvegardes Android ; si tu réinstalles l'application, configure à nouveau la connexion.
