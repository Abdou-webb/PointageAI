# PointageAI

Saisie automatique des fiches de pointage : scan papier lu par OCR (Indra) et import des fichiers Excel du siège, validation par la RH, calcul des heures selon le Code du travail marocain, export vers la paie. Un assistant IA (Qwen) répond aux questions de la RH sur les employés, les congés et la productivité.

## Démarrer en local

Prérequis : Node 22, pnpm 9, Docker Desktop, Python 3.11 (seulement pour travailler sur le service OCR).

Profil léger, conçu pour un poste de 16 Go : seuls PostgreSQL et le service OCR tournent dans Docker, avec moins de 1 Go à eux deux. Le web et les workers tournent en natif.

Créer d'abord un fichier `.env` à la racine (il n'est pas versionné) :

```ini
DATABASE_URL=postgresql://pointage:pointage@localhost:5432/pointage?schema=public
STORAGE_DIR=data/files
AUTH_SECRET=<openssl rand -base64 32>
AUTH_URL=http://localhost:3000
AUTH_TRUST_HOST=true
OCR_SERVICE_URL=http://localhost:8000
```

Variables facultatives : `OCR_REVIEW_THRESHOLD` (0.85), `SCAN_RETENTION_DAYS` (730), `LOG_LEVEL` (info), `SENTRY_DSN` (vide = désactivé), `QWEN_API_KEY`, `QWEN_BASE_URL` et `QWEN_MODEL` pour l'assistant IA (voir [Assistant IA](#assistant-ia)), `WEBAUTHN_ORIGIN` pour fixer le domaine des clés d'accès en production.

Sous Windows, lancer les commandes depuis PowerShell (ou le terminal de VS Code), pas depuis Git Bash : Git Bash écrit le lecteur `D:` alors que pnpm a enregistré `d:`, Next est alors chargé en double et la page plante (« Application error »).

Première installation :

```bash
pnpm install
docker compose up -d            # postgres + ocr
pnpm --filter @pointage/db migrate:deploy
pnpm db:seed                    # comptes de démo
```

Ensuite, au quotidien :

```bash
docker compose up -d            # postgres + ocr (Indra)
pnpm dev                        # web sur http://localhost:3000 + workers
```

Pour arrêter : `Ctrl+C` dans le terminal de `pnpm dev`, puis `docker compose stop`.

Comptes de démo, tous avec le mot de passe `pointage-dev` :

| Compte                    | Profil          | Rôle                                                                   |
| ------------------------- | --------------- | ---------------------------------------------------------------------- |
| `admin@pointage.local`    | Administrateur  | Tout, plus les comptes, les règles de calcul et les modèles de fiches  |
| `rh@pointage.local`       | Gestionnaire RH | Dépôts, imports Excel, validation, périodes de paie, exports, employés |
| `pointeur@pointage.local` | Pointeur        | Dépose la photo ou le scan des fiches de ses chantiers, rien d'autre   |

### Comptes et sécurité

- **Comptes** (menu de l'administrateur) : création, profil, sites du pointeur, désactivation, réinitialisation du mot de passe, déblocage. Un nouveau compte reçoit un mot de passe provisoire, affiché une seule fois, à remplacer à la première connexion.
- **Mon compte** : chacun change son mot de passe (10 caractères minimum, au moins une lettre et un chiffre). La personne est ensuite déconnectée.
- **Blocage** : 5 échecs de connexion bloquent le compte 15 minutes. Le blocage est inscrit au journal d'audit et l'administrateur peut débloquer avant.
- **Sessions** : vérifiées en base à chaque requête. Une désactivation, un changement de profil, de sites ou de mot de passe coupe tout de suite les sessions ouvertes de la personne.
- L'administrateur ne peut pas retirer son propre accès, et il reste toujours au moins un administrateur actif.

### Sur téléphone : Face ID et empreinte

L'application s'installe sur l'écran d'accueil (Android : menu de Chrome > « Installer l'application » ; iPhone : Safari > Partager > « Sur l'écran d'accueil ») et s'ouvre alors en plein écran comme une application.

La connexion par Face ID ou empreinte repose sur les clés d'accès du téléphone (WebAuthn / passkeys). La reconnaissance du visage ou du doigt se fait dans le téléphone : le serveur ne reçoit ni image ni donnée biométrique, seulement une signature vérifiée avec une clé publique enregistrée dans la table `passkeys`.

- **Pointeur** : enregistre son téléphone dans « Mon compte », puis se connecte avec le bouton « Se connecter avec Face ID ou empreinte », sans e-mail ni mot de passe. Le mot de passe reste utilisable en secours.
- **RH et Admin** : la clé d'accès s'ajoute au mot de passe. Dès qu'un appareil est enregistré, il est demandé après le mot de passe à chaque connexion. Le bouton Face ID seul est refusé pour ces profils. Enregistrer deux appareils évite d'être bloqué si l'un est perdu.
- **Téléphone perdu** : l'administrateur ouvre le compte (Comptes > Modifier) et clique sur « Retirer Face ID / empreinte ». Les sessions ouvertes de la personne sont coupées.
- Chaque connexion est inscrite au journal d'audit avec sa méthode (mot de passe, clé d'accès ou les deux), ainsi que les ajouts et retraits d'appareils. 5 appareils au maximum par compte.

Les clés d'accès n'existent que dans un contexte sécurisé : `http://localhost` sur le poste de développement, ou HTTPS avec un nom de domaine. Elles ne fonctionnent pas depuis un téléphone sur `http://192.168.x.x:3000`. Pour essayer sur un téléphone en local, passer par un tunnel HTTPS : `tailscale funnel 3000` (Tailscale installé, Funnel autorisé sur le compte). L'adresse en `.ts.net` reste la même à chaque lancement, donc l'application installée et les clés d'accès restent valables. Elle est accessible depuis Internet : changer d'abord les mots de passe du jeu de départ. Ctrl+C coupe l'accès.

Pour un essai sur téléphone, lancer l'application compilée plutôt que `pnpm dev` : `pnpm preview` (depuis PowerShell, conteneurs démarrés). La commande compile le web, puis lance le web et les workers. En mode dev, chaque page envoie environ 8 Mo de JavaScript non optimisé et se compile au premier affichage, ce qui rend l'application lente à travers le tunnel. Compilée, la première page fait environ 200 Ko. Dans `.env`, mettre `AUTH_URL` en commentaire le temps de l'essai : sinon les redirections de connexion renvoient le téléphone vers `localhost`.

En production, `WEBAUTHN_ORIGIN` vaut `https://${PUBLIC_HOST}` (voir `infra/docker-compose.prod.yml`). Les clés sont liées à ce domaine : en changer oblige chacun à réenregistrer ses appareils.

`pnpm dev` recompile à la volée et consomme plus de mémoire. `pnpm preview` est plus léger aussi pour l'usage courant sur le poste.

Tout en conteneurs (CI, machine plus confortable) : `docker compose --profile full up -d --build`. Construire l'image web demande environ 3 Go de mémoire libre dans la VM Docker : à éviter sur un poste chargé.

## Organisation

| Dossier            | Contenu                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| `apps/web`         | Next.js 15 : écrans, Server Actions, routes `/api/*`, auth et RBAC, assistant IA  |
| `apps/ocr-service` | FastAPI : prétraitement OpenCV, grille, Indra OCR, normalisation                  |
| `workers`          | Travaux en file (pg-boss) : import Excel, OCR, purge planifiée                    |
| `packages/db`      | Schéma Prisma, migrations, audit, recalcul des heures, rapprochement des employés |
| `packages/rules`   | Moteur de calcul (44 h, HS 25/50/100 %, jour/nuit, fériés)                        |
| `packages/excel`   | Lecture des classeurs, détection de format, dépivotage, exports paie              |
| `packages/shared`  | Schémas Zod, rôles, gabarits de fiche, contrat OCR, calculs de l'assistant        |
| `packages/storage` | Fichiers déposés, sur disque (`STORAGE_DIR`)                                      |
| `infra`, `scripts` | Production (compose, nginx), sauvegardes, déploiement                             |

## Parcours d'un document

1. Le navigateur envoie le fichier (`POST /api/documents`). Le serveur calcule le SHA-256, refuse les doublons, range le fichier dans `STORAGE_DIR`.
2. Un job part dans la file pg-boss, stockée dans PostgreSQL. L'écran de dépôt suit l'avancement en SSE.
3. **Scan** : le worker envoie le fichier et le gabarit au service OCR, stocke le JSON brut (jamais réécrit) et l'aperçu redressé, rapproche les employés (matricule puis trigram sur le nom) et crée les lignes « à valider ».
   **Excel** : format reconnu par l'empreinte des en-têtes, sinon écran d'association des colonnes. Aperçu valides / rejetées, puis écriture en une transaction.
4. La RH corrige et valide côte à côte (image + grille). Chaque modification est tracée, la semaine de l'employé est recalculée. Une fiche illisible se refuse avec un motif (« Refuser la fiche »), que le pointeur voit aussitôt.
5. La RH suit l'écran de clôture, verrouille la période et exporte vers la paie (XLSX ou CSV).

### Contrôles à la validation

- **Heures comptées deux fois** : une ligne dont les horaires en chevauchent une autre déjà validée pour le même employé est refusée, même à quelques minutes près et même après minuit. Le lien « Comparer » ouvre l'autre fiche. Deux équipes distinctes dans la journée sont acceptées.
- **Semaine à cheval sur deux mois** : c'est la date de chaque jour qui décide, pas la période choisie au dépôt. Un jour qui tombe dans une période clôturée ne peut pas être validé ; le tableau de bord le signale à la RH, qui rejette la ligne ou fait rouvrir la période. Les heures d'une période clôturée ne sont jamais recalculées.
- **Plafonds légaux** : 10 h par jour, 60 h par semaine et contingent annuel d'heures supplémentaires. Un dépassement est affiché à la validation et sur le tableau de bord, sans bloquer.

### Français et arabe

Le lien **العربية** / **Français**, en bas du menu, change la langue de toute l'application ; le choix est gardé sur l'appareil. Les textes sont dans `apps/web/messages/fr.json` et `ar.json` (mêmes clés dans les deux fichiers). Les messages d'erreur sont écrits en français dans le code et traduits à l'affichage par `apps/web/messages/errors-ar.json` : un message absent de ce fichier s'affiche en français.

Restent en français : la fiche imprimée (l'OCR attend ce tracé), les fichiers exportés vers la paie, les titres des tableaux de l'assistant et les données elles-mêmes (noms, périodes, jours fériés, motifs saisis).

### Suivi des fiches

Le menu **Suivi des fiches** montre, site par site et semaine par semaine, ce qui est arrivé. On compte les employés, pas les fichiers : un site peut envoyer deux fiches, ou un seul classeur pour le mois.

| État          | Signification                                          |
| ------------- | ------------------------------------------------------ |
| Manquante     | Semaine terminée, aucune ligne                         |
| Incomplète    | Des employés actifs n'ont aucune ligne, même d'absence |
| À reprendre   | Fiche refusée ou illisible, pas encore remplacée       |
| En traitement | Fiche en lecture, ou classeur à confirmer              |
| À valider     | Fiche reçue, la RH doit la valider                     |
| Validée       | Chaque employé actif a une ligne validée               |
| En cours      | Semaine pas encore terminée                            |

Un clic sur une case donne les fiches reçues, les employés sans ligne et les pointeurs du site. Le tableau de bord de la RH reprend les semaines en retard, et le pointeur voit les siennes sur son accueil. Une semaine sans jour ouvré n'est pas réclamée (du lundi au samedi, au vendredi pour un siège, hors jours fériés). Un site sans employé actif n'attend rien. L'application ne connaît pas les dates d'embauche : un nouvel employé apparaît sans ligne pour les semaines d'avant son arrivée.

**Ligne oubliée** : dans l'écran de validation, « Ajouter une ligne » saisit les jours d'un employé que la lecture n'a pas vu. Le bouton sert aussi à saisir à la main une fiche dont la lecture a échoué.

### Clôture d'un mois

**Périodes de paie > Préparer la clôture** déroule cinq étapes :

1. lignes et fiches en attente, qui bloquent le verrouillage ;
2. semaines incomplètes, à vérifier puis à confirmer : la confirmation est inscrite au journal d'audit avec la liste des semaines ;
3. employés sans heures, plafonds dépassés et écarts de plus d'une journée et de 20 % avec le mois précédent ;
4. verrouillage ;
5. export.

### Employés

**Employés** permet de créer et de modifier une fiche, en plus de l'import CSV. Chaque fiche montre le calendrier du mois, les cumuls de l'année et le contingent d'heures supplémentaires. Au départ d'une personne, décocher « Actif » : elle n'est plus attendue sur les fiches et son historique est conservé. Un changement de site recalcule les heures des mois ouverts, jamais celles des mois clos.

### Côté pointeur

Le pointeur a trois écrans, pensés pour le téléphone : **Tableau de bord** (fiches à reprendre, semaines pas encore envoyées, derniers envois), **Déposer** (site, semaine et modèle préremplis, aperçu avant envoi, photo gardée en cas de coupure réseau) et **Mes fiches** (en lecture, à valider, validée, à reprendre avec le motif, remplacée). Ces écrans ne contiennent aucun nom ni matricule ; seule la fiche papier à imprimer, limitée à ses sites, en porte.

## Lecture d'une fiche scannée

Déposer un scan (photo, PDF, ou prise de vue depuis un téléphone) dans **Dépôt** suffit : la lecture démarre seule. Il faut que le conteneur `ocr` et les workers tournent, sinon le document reste « en attente ».

| Étape                                                           | Où                                                           |
| --------------------------------------------------------------- | ------------------------------------------------------------ |
| Envoi du fichier et du gabarit au service OCR                   | [workers/src/jobs/ocr.ts](workers/src/jobs/ocr.ts)           |
| Réception (`POST /ocr`), modèles Indra chargés au démarrage     | [apps/ocr-service/app/main.py](apps/ocr-service/app/main.py) |
| Pages extraites, perspective, ombres, inclinaison               | [preprocess.py](apps/ocr-service/app/preprocess.py)          |
| Traits du tableau détectés, découpe en cases, traits effacés    | [grid.py](apps/ocr-service/app/grid.py)                      |
| Lecture du texte par Indra                                      | [engines/indra.py](apps/ocr-service/app/engines/indra.py)    |
| Texte affecté aux cases, relecture des cases encrées oubliées   | [pipeline.py](apps/ocr-service/app/pipeline.py)              |
| Heures et matricules normalisés (`8h3O` -> `08:30`), score      | [normalize.py](apps/ocr-service/app/normalize.py)            |
| QR site + semaine                                               | [qr.py](apps/ocr-service/app/qr.py)                          |
| Cases regroupées en lignes, employés retrouvés, pointages créés | [workers/src/ocr/assemble.ts](workers/src/ocr/assemble.ts)   |

Le service renvoie, pour chaque case, la valeur, le texte brut, la confiance et la position sur l'image. Les lignes sous le seuil de confiance (0,85) sont mises en évidence à la validation. Indra est un moteur parmi d'autres derrière [engines/base.py](apps/ocr-service/app/engines/base.py) ; Tesseract sert de point de comparaison sur le jeu de test.

Le modèle de fiche choisi au dépôt doit correspondre à la mise en page de la feuille : chaque case est lue d'après la position des colonnes du modèle. Une autre mise en page demande un nouveau modèle (Modèles de fiches). La fiche imprimée depuis l'application donne la meilleure lecture.

## Assistant IA

Menu **Assistant IA**, pour l'administrateur et le gestionnaire RH (jamais le pointeur). On pose une question en français ou en arabe, un modèle Qwen choisit quoi chercher, l'application calcule et affiche les résultats en tableaux, et le modèle les résume en quelques phrases.

### Ce qu'on peut lui demander

| Besoin                    | Exemple de question                                               | Outil utilisé           |
| ------------------------- | ----------------------------------------------------------------- | ----------------------- |
| Retrouver un employé      | « Est-ce que Karim Alaoui est toujours actif ? »                  | `chercher_employes`     |
| Situation à une date      | « Où en était S3001 le 10 novembre ? Est-il en congé ? »          | `situation_employes`    |
| Absences et congés        | « Qui est en congé cette semaine ? » « Les maladies de novembre » | `lister_absences`       |
| Productivité, classements | « Productivité du chantier Anfa en novembre, par heures »         | `analyser_productivite` |

La situation d'un employé vaut présent (avec ses heures), en congé (avec les dates de début et de fin), malade, absent, inactif (sorti des effectifs) ou sans pointage. L'analyse de productivité donne pour chacun les jours travaillés, les heures, les heures supplémentaires, la moyenne par jour, les jours et le taux d'absence. Elle peut être triée par heures, heures sup, absences ou moyenne. Les lignes rejetées par la RH sont exclues ; si des lignes restent à valider, la réponse précise que les chiffres sont provisoires.

### Configuration

Dans `.env`, puis redémarrer `pnpm dev`, car les variables ne sont lues qu'au démarrage :

```ini
QWEN_API_KEY=<clé Groq, gsk_...>
QWEN_BASE_URL=https://api.groq.com/openai/v1
QWEN_MODEL=qwen/qwen3.8-27b
```

| Clé                                   | `QWEN_BASE_URL`                                          | `QWEN_MODEL`           |
| ------------------------------------- | -------------------------------------------------------- | ---------------------- |
| Groq (`gsk_...`)                      | `https://api.groq.com/openai/v1`                         | `qwen/qwen3.8-27b`     |
| Alibaba Cloud Model Studio (`sk-...`) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `qwen-plus`            |
| Ollama sur le serveur, sans transfert | `http://localhost:11434/v1` (clé quelconque, non vide)   | `qwen3:4b` par exemple |

La liste des modèles Qwen d'un compte Groq évolue : `GET https://api.groq.com/openai/v1/models`. Sans clé, l'écran indique que l'assistant n'est pas configuré et le reste de l'application fonctionne normalement.

### Fonctionnement

Code : [apps/web/src/lib/assistant](apps/web/src/lib/assistant) (client, outils, boucle de l'agent) et [packages/shared/src/assistant.ts](packages/shared/src/assistant.ts) (pseudonymisation, indicateurs).

1. Les noms d'employés présents dans la question sont remplacés par leurs matricules : « Karim Alaoui » devient « S3001 ». Un nom de famille partagé devient la liste des matricules possibles.
2. Le modèle reçoit la question, la date du jour, la liste des sites et la description des quatre outils. Il ne lit jamais la base lui-même.
3. Il demande un ou plusieurs outils. L'application les exécute avec les droits de l'utilisateur connecté et lui renvoie des matricules et des chiffres, jamais de noms. Au plus 4 allers-retours par question.
4. Le modèle rédige un court résumé. L'application y remet les noms (« ALAOUI Karim (S3001) ») et affiche dessous les tableaux, calculés à partir de la base.

### Données personnelles

- Le modèle est hébergé hors du Maroc (Groq aux États-Unis, ou Alibaba Cloud). Seuls partent les matricules, les noms de sites, les dates et les heures. Ni noms, ni CIN, ni CNSS, ni salaires.
- Chaque question est inscrite au journal d'audit telle qu'elle a été envoyée, c'est-à-dire pseudonymisée, avec le modèle utilisé.
- 40 questions par heure et par utilisateur au plus, pour maîtriser le coût de l'API.
- Loi 09-08 : ce transfert hors du Maroc demande une autorisation préalable de la CNDP, à obtenir avant la mise en production. Pour éviter tout transfert, faire tourner Qwen sur le serveur avec Ollama (ligne « Ollama » du tableau ci-dessus).

### En cas de problème

| Message                                       | Cause probable                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| « Clé d'API Qwen refusée »                    | Clé d'un autre fournisseur que `QWEN_BASE_URL` : une clé `gsk_` va avec Groq, une clé `sk-` avec Alibaba |
| « Assistant non configuré »                   | `QWEN_API_KEY` vide, ou `pnpm dev` pas redémarré après la modification de `.env`                         |
| « Le modèle n'a pas répondu à temps »         | Service saturé ou modèle local trop lent ; réessayer, ou prendre un modèle plus petit                    |
| « Limite de 40 questions par heure atteinte » | Garde-fou de coût, remis à zéro au fil de l'heure                                                        |
| Réponse à côté de la question                 | Préciser la période (« novembre 2026 ») et le site, ou passer à un modèle plus grand                     |

## Tests

```bash
pnpm test                                   # vitest : règles, Excel, assemblage OCR, rôles, assistant
cd apps/ocr-service && pytest               # prétraitement, grille, QR, API
pnpm --filter @pointage/web test:e2e        # Playwright, stack lancée et amorcée
```

Avant le premier lancement des tests Playwright, installer leur navigateur : `pnpm --filter @pointage/web exec playwright install chromium`.

Mesure de précision OCR (jalon 1) : voir [docs/jeu-de-test.md](docs/jeu-de-test.md).

## Points à connaître

- **Composants volontairement réduits** : pas de Redis (file pg-boss dans PostgreSQL) ni de stockage S3 (dossier sur disque, sauvegardé par rsync). À ~30 fiches par mois, ils n'apportaient que de la consommation mémoire. Un stockage S3 peut revenir derrière l'interface de `packages/storage` si le volume l'exige.
- **Indra OCR** : version épinglée (`indra-ocr==1.2.0`), modèles intégrés à l'image Docker, aucun appel réseau à l'exécution. Licence des poids : OpenRAIL-M modifiée, gratuite sous 20 M$ de chiffre d'affaires ou de levée. Au-delà, licence commerciale Datalab.
- **Fiche papier** : la fiche imprimée depuis l'application (Modèles de fiches > Imprimer) respecte exactement la géométrie du gabarit, pré-imprime matricules et noms, et porte un QR site + semaine. C'est ce qui donne la meilleure lecture.
- **Jours fériés religieux** : dates 2026 estimées dans le seed, à corriger chaque année dans Règles.
- **À trancher avec la paie** : traitement des heures un jour férié, contingent annuel d'HS, colonnes exactes de l'export.

Exploitation, sauvegardes et conformité : [docs/exploitation.md](docs/exploitation.md).
