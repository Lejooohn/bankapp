# BankApp 💰

[English](README.md) | **Français**

Une application de gestion de finances personnelles pour organiser, catégoriser et analyser les opérations bancaires de plusieurs comptes.

> **Auto-hébergée et gratuite.** BankApp est un logiciel que vous faites tourner vous-même. Ce n'est pas une banque, elle ne se connecte à aucun compte bancaire et elle n'envoie vos données nulle part.
> Le serveur, les sauvegardes et la clé `ENCRYPTION_KEY` qui les protège sont sous votre responsabilité.

[![CI](https://github.com/Lejooohn/bankapp/actions/workflows/ci.yml/badge.svg)](https://github.com/Lejooohn/bankapp/actions/workflows/ci.yml) [![Dernière release](https://img.shields.io/github/v/release/Lejooohn/bankapp)](https://github.com/Lejooohn/bankapp/releases/latest) [![Licence](https://img.shields.io/badge/Licence-AGPL--3.0-blue)](LICENSE)

**Dernière version : 1.6.0** (2026-12-27). [Les nouveautés, et ce qu'il faut vérifier avant de mettre à jour](CHANGELOG.fr.md#160---2026-12-27)

## 📸 Captures d'écran

Les captures utilisent un compte de démonstration fictif (noms, montants et dates inventés). L'interface existe en français et en anglais.

| Connexion | Opérations | Budgets | Statistiques |
|---|---|---|---|
| ![Connexion](docs/screenshots/1.6.0/fr-login.png) | ![Opérations](docs/screenshots/1.6.0/fr-operations.png) | ![Budgets](docs/screenshots/1.6.0/fr-budgets.png) | ![Statistiques](docs/screenshots/1.6.0/fr-statistics.png) |

---

## ✨ Fonctionnalités

### 📊 L'essentiel
- **Plusieurs comptes** – Gérez plusieurs comptes bancaires, avec leur solde à jour
- **Catégorisation automatique** – Des règles que vous définissez classent les opérations
- **Import de relevés** – Fichiers OFX, CSV de n'importe quelle banque (colonnes choisies une fois par compte) ou exports BankPerfect, avec aperçu, détection des doublons et annulation
- **Recherche** – Recherche insensible aux accents sur les tiers et les détails
- **Échéancier** – Dépenses et revenus mensuels, trimestriels, semestriels et annuels
- **Budgets** – Limites de dépenses par catégorie ou par compte (jour, semaine, mois ou année), avec une couleur par budget
- **Statistiques** – Revenus et dépenses mensuels sur 12 mois, dépenses par catégorie, top 10 des catégories
- **Projection mensuelle** – Solde prévisionnel d'après l'échéancier, avec le point le plus bas à venir
- **Corbeille** – Les opérations supprimées restent récupérables 30 jours ; les plus anciennes sont purgées au démarrage du serveur
- **Virements** – Entre vos propres comptes
- **Sauvegarde et restauration** – Chaque utilisateur peut copier les données de son compte à la demande ; les administrateurs peuvent aussi créer et télécharger des sauvegardes de toute la base. La restauration des opérations, catégories, règles ou de l'échéancier se fait vers le compte actuel (après une copie de sécurité automatique) ou vers un nouveau compte. Toutes les sauvegardes sont chiffrées au repos (voir Sécurité).

### 🔐 Sécurité et vie privée
- **Identifiant et mot de passe** – Mots de passe hachés avec bcrypt, aucun mode anonyme
- **Double authentification (facultative)** – Codes TOTP (toute application d'authentification), dix codes de secours à usage unique, et « se souvenir de cet appareil » pendant 20 jours. S'active par utilisateur depuis le menu du profil.
- **Rôles** – Administrateur et utilisateur ; seuls les administrateurs créent, renomment ou suppriment des comptes utilisateurs et réinitialisent le mot de passe d'autrui
- **Verrouillage de session** – Après 15 minutes d'inactivité, le mot de passe est demandé
- **Sauvegardes chiffrées** – Manuelles, par compte et automatiques, en AES-256-GCM
- **Données cloisonnées** – Chaque compte, opération, échéance, budget et sauvegarde appartient à un utilisateur
- **Protection par adresse IP** – Intégrée au serveur web, quel que soit l'hébergement : limite de requêtes par adresse et bannissement temporaire des scanners ; les administrateurs voient, ajoutent et lèvent les bannissements. Voir [Protection IP](#protection-ip)
- **Aucune synchronisation cloud** – Vos données restent chez vous

### 🌍 Langues et interface
- **Deux langues** – Français et anglais
- **Thème clair ou sombre** – Mémorisé, avec bascule jour/nuit programmable
- **Adaptative** – Ordinateur et tablette

---

## 🧪 Essayer

Images publiées et compte de démonstration, à partir de la version 1.5.0. Il faut Docker avec Compose, Git et `openssl`.

```bash
git clone https://github.com/Lejooohn/bankapp.git bankapp-try
cd bankapp-try
[ -e .env ] || printf 'POSTGRES_PASSWORD=%s\nENCRYPTION_KEY=%s\n' "$(openssl rand -hex 16)" "$(openssl rand -hex 32)" > .env
docker compose -f docker-compose.quickstart.yml up -d --wait
docker compose -f docker-compose.quickstart.yml exec backend node dist/demo.js
```

La dernière commande affiche une seule fois le mot de passe du compte `demo`. Ouvrez http://localhost:5173, connectez-vous, ouvrez le compte de démonstration, puis importez `quickstart-backups/demo-statement.ofx` : vous verrez des lignes déjà connues, des échéances que la banque confirme, et de nouvelles lignes classées par vos règles. Importez ensuite `demo-statement.csv` : les lignes déjà apportées par le fichier OFX sont reconnues.

L'essai ne répond que sur cette machine. Pour l'ouvrir sous une autre adresse (serveur, NAS), ajoutez `WEB_BIND=0.0.0.0` et `CORS_ORIGINS=http://<adresse>:5173` dans `.env`, après la commande de démonstration ou votre propre inscription : le premier compte est l'administrateur.

`docker compose -f docker-compose.quickstart.yml down -v` supprime l'essai et sa base. Pour une installation durable, suivez le démarrage rapide ci-dessous.

---

## 🚀 Démarrage rapide

### Prérequis
- [Docker](https://www.docker.com/) et [Docker Compose](https://docs.docker.com/compose/)
- Git

### Installation

```bash
# Cloner le dépôt
git clone https://github.com/Lejooohn/bankapp.git
cd bankapp

# Créer le fichier d'environnement (voir Configuration pour le rôle de chaque variable)
cp .env.example .env   # ou à la main
# Renseignez au minimum POSTGRES_PASSWORD et ENCRYPTION_KEY : les deux sont obligatoires,
# la pile refuse de démarrer sans. ENCRYPTION_KEY ne doit pas être composée de zéros.

# Créer une fois le volume de la base et le réseau. Compose ne les crée pas, pour qu'un nom mal saisi
# ne puisse jamais démarrer l'application sur une base vide. Reprenez vos noms si vous les changez dans .env.
docker volume create bankapp-pgdata
docker network create bankapp-net

# Construire et démarrer les conteneurs (PostgreSQL, backend, frontend, sauvegarde)
docker compose up -d --build

# Attendre environ 15 secondes, puis ouvrir :
# Interface : http://localhost:5173 (WEB_PORT)
# API : http://127.0.0.1:3000/api/health (cette machine seulement)

# Mise en production : voir docs/DEPLOYMENT.md (en anglais)
```

**Première connexion :** quand la base est vide, le premier compte se crée depuis l'écran d'inscription et il est administrateur. Les suivants sont créés par un administrateur depuis la gestion des utilisateurs.

### Arrêt

```bash
docker compose down
```

---

## 📖 Guide d'utilisation

Les noms de boutons sont ceux de l'interface en français. La langue se change en bas de la barre latérale.

### 1. Créer votre premier compte

1. Cliquez sur **« Nouveau compte »**
2. Saisissez le nom du compte (par exemple « Compte courant »)
3. Ajoutez si vous voulez la banque et une description
4. Cliquez sur **« Créer le compte »**

Le compte apparaît dans la barre latérale. Cliquez dessus pour voir ses opérations.

### 2. Importer un relevé bancaire

1. Ouvrez le menu du compte (⋮) et cliquez sur **« Importer un relevé »** (absent des comptes d'épargne)
2. Choisissez un fichier OFX, un CSV de votre banque ou un export BankPerfect. Préférez l'OFX si votre banque le propose : il n'y a rien à régler
3. Pour un CSV bancaire, vérifiez les colonnes proposées ; elles sont gardées pour les fichiers suivants du compte
4. Vérifiez l'aperçu : les nouvelles lignes sont cochées, celles déjà présentes ne le sont pas. Rien n'est encore écrit
5. Cliquez sur **« Importer »**

**Les exports BankPerfect** sont reconnus quand ils ont ces colonnes, dans cet ordre : `Date`, `Mode` (type d'opération), `Tiers`, `Détails`, `Catégorie`, `Sous-catégorie`, `Montant`, `Pointage` (`P` = pointée). La première ligne est l'en-tête, elle n'est pas lue.

```
Date;Mode;Tiers;Détails;Catégorie;Sous-catégorie;Montant;Pointage
15/01/2026;Carte;Amazon;Achat;Courses;;-49,99;P
16/01/2026;Virement reçu;Salaire;Salaire mensuel;Revenus;;2 500,00;
```

- Les dates sont au format `JJ/MM/AAAA`. Les montants acceptent la virgule ou le point décimal et les séparateurs de milliers (`1 234,56`, `1.234,56`). `1.234` est refusé, car il se lit de deux façons.
- Le signe écrit dans le fichier est utilisé. Sans signe, le type d'opération décide : `Carte`, `Prélèvement`, `Virement émis`, `Retrait DAB` et `Chèque émis` sont des dépenses ; `Versement`, `Virement reçu`, `Dépôt de chèque` et `Solde initial` sont des revenus. Tout autre type demande un `+` ou un `-`.
- Une seule ligne illisible fait refuser tout le fichier, avec les numéros de ligne. Les lignes sans date ou sans montant sont ignorées et signalées.

### 3. Catégoriser les opérations

#### À la main
- Cliquez sur la catégorie d'une opération
- Choisissez ou créez une catégorie
- Le changement est enregistré aussitôt

#### Automatiquement, avec des règles
1. Ouvrez **« Règles »**
2. Cliquez sur **« Nouvelle règle »**
3. Saisissez les motifs de tiers ou de détails (séparés par `|`, par exemple `Amazon|AWS|Amazon Prime`)
4. Choisissez la catégorie et cliquez sur **« Créer la règle »**
5. Cliquez sur **« Appliquer toutes les règles »**, vérifiez les opérations concernées, puis confirmez

La comparaison **ignore les accents** (« Crédit » correspond à « credit »).

### 4. Suivre les dépenses récurrentes

1. Ouvrez **« Échéancier »**
2. Cliquez sur **« Nouvelle échéance »**
3. Renseignez :
   - **Description** – De quelle dépense s'agit-il ?
   - **Montant** – Positif (revenu) ou négatif (dépense)
   - **Fréquence** – Mensuelle, trimestrielle, semestrielle, annuelle
   - **Jour du mois** – De 1 à 31, ajusté si le mois est plus court
   - **Date de début** et **date de fin** facultative
   - **Décaler si week-end** – Reporter au lundi suivant
4. Enregistrez

L'échéancier affiche les totaux du mois et la liste des échéances, avec le reste à payer (ou à recevoir) quand la date de fin est connue. **« Générer les opérations pour le mois prochain »** propose une **Simulation**, qui n'enregistre rien, ou une **Insertion réelle**, qui crée les opérations et avance les échéances.

### 5. Définir un budget

1. Ouvrez **« Budgets »**
2. Cliquez sur **« Nouveau budget »**
3. Indiquez un nom, un montant, une devise, une période (jour, semaine, mois, année), une catégorie et une couleur facultatives, et une date de fin facultative
4. Suivez les dépenses par rapport au budget dans la même vue

### 6. Statistiques et projection

- L'en-tête du compte affiche le solde et le solde pointé.
- **« Statistiques »** montre les revenus et dépenses des 12 derniers mois (hors virements), les moyennes mensuelles, les dépenses par catégorie et le top 10 des catégories.
- **« Projection mensuelle »** montre le solde prévisionnel et son point le plus bas, d'après l'échéancier.

---

## 🔧 Configuration

### Variables d'environnement

Créez un fichier `.env` à la racine du projet (ignoré par git, ne le commitez jamais) ; `.env.example` sert de modèle :

```env
# Obligatoire : mot de passe du rôle PostgreSQL. Compose s'en sert pour construire DATABASE_URL
# et définir le mot de passe du rôle ; la pile refuse de démarrer sans.
POSTGRES_PASSWORD=choisissez_un_mot_de_passe_fort

# Obligatoire : chiffre au repos chaque sauvegarde et chaque secret de double authentification
# (AES-256-GCM). Exactement 64 caractères hexadécimaux (32 octets), pas uniquement des zéros.
# Ne la réutilisez nulle part ailleurs et ne la commitez jamais. Sans elle, les sauvegardes et
# les secrets existants sont illisibles.
ENCRYPTION_KEY=chaine_hexadecimale_de_64_caracteres

# Obligatoire en pratique : origines autorisées à appeler l'API, séparées par des virgules.
# Toute autre origine reçoit un 403.
CORS_ORIGINS=http://localhost:5173

# Facultatif : dossier des sauvegardes sur la machine hôte (./backups par défaut)
BACKUP_DIR=./backups

# Facultatif : noms de la pile et ports (valeurs par défaut ci-dessous)
CONTAINER_PREFIX=bankapp   # conteneurs : <préfixe>-db, -api, -web, -backup
PGDATA_VOLUME=bankapp-pgdata # volume externe de la base ; à créer à la main
NETWORK_NAME=bankapp-net   # réseau Docker externe
WEB_PORT=5173                   # port web publié (le conteneur écoute sur 8080)
API_PORT=3000                   # port de l'API (cette machine seulement)
DB_PORT=5433                    # port PostgreSQL (cette machine seulement)

# Facultatif : reverse proxies devant la pile. X-Forwarded-For n'est accepté que depuis
# ces adresses ; l'API fait confiance à un seul saut (le conteneur web).
TRUSTED_PROXY_CIDR=172.16.0.0/12   # plage d'adresses du proxy (conteneur web)
TRUST_PROXY_HOPS=1

NODE_ENV=production
PORT=3000
```

**Pour générer une `ENCRYPTION_KEY` sûre :**
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Langue et thème

- La **langue** (français ou anglais) et le **thème** (clair ou sombre, avec bascule jour/nuit facultative) se choisissent en bas de la barre latérale
- Les deux sont conservés d'une session à l'autre

---

## 🏗️ Architecture

### Pile technique

**Backend** (image Node.js 26) :
- Express 5.3, TypeScript 7 (ESM)
- PostgreSQL 18 (`pg` 8)
- Validation : Zod 4 pour les requêtes ; règles de calendrier et de budget partagées via `shared/`
- Second facteur : TOTP (RFC 6238) écrit avec `node:crypto`, sans dépendance supplémentaire
- Lecture CSV, tâches planifiées, génération PDF
- Vitest 5 pour les tests unitaires et de routes

**Frontend** (servi par nginx en production) :
- Svelte 5.57, Vite 8.3, Tailwind CSS 4.3, TypeScript 5.9
- ApexCharts pour les statistiques ; `qrcode` pour l'enrôlement du second facteur

**Base de données :**
- PostgreSQL 18, un volume nommé, externe à compose
- Index trigrammes pour la recherche insensible aux accents
- Migrations automatiques et additives dans `backend/src/db.ts` (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`)

### Arborescence

```
bankapp/
├── backend/
│   ├── src/
│   │   ├── index.ts              # Initialisation, authentification, routeurs, tâches planifiées, démarrage
│   │   ├── db.ts                 # Schéma et migrations additives
│   │   ├── routes/               # Un routeur par domaine
│   │   │   ├── auth.ts               # Connexion, second facteur, enrôlement, changement de mot de passe
│   │   │   ├── admin.ts              # Utilisateurs, réinitialisations (administrateur)
│   │   │   ├── me.ts, about.ts       # Utilisateur courant, version et build
│   │   │   ├── accounts.ts, transactions.ts, categories.ts, rules.ts, schedules.ts, budgets.ts
│   │   │   ├── stats.ts, export.ts, import.ts
│   │   │   ├── backup-restore.ts     # Copies de compte, restauration (base complète : administrateur)
│   │   │   ├── backup-status.ts      # Inventaire des sauvegardes et état du WAL (administrateur)
│   │   │   └── events.ts             # Événements serveur (mises à jour en direct)
│   │   ├── services/
│   │   │   ├── encryption.ts             # AES-256-GCM pour tous les fichiers chiffrés
│   │   │   ├── totp.ts, mfa.ts           # Codes RFC 6238 ; codes de secours, cookie d'appareil, secrets
│   │   │   ├── backup-create.ts          # Sauvegarde complète (administrateur)
│   │   │   ├── backup-restore-extract.ts # Lecture d'un pg_dump pour une restauration sélective
│   │   │   ├── backup-restore-apply.ts   # Restauration dans une seule transaction
│   │   │   ├── backup-auto-encrypt.ts    # Chiffre les dumps en clair du service de sauvegarde
│   │   │   └── wal-monitor.ts, retry.ts, schedule-generate.ts, budgets.ts
│   │   ├── lib/
│   │   │   ├── shared.ts             # Limites de débit, contrôle de propriété, errMsg, hachage des jetons
│   │   │   ├── schemas.ts            # Schémas Zod des requêtes
│   │   │   └── security-headers.ts   # En-têtes de l'API, lecture de TRUST_PROXY_HOPS
│   │   ├── security/                 # Tests : régressions de sécurité, parcours du second facteur
│   │   └── config/infra.test.ts      # Tests : compose, Dockerfiles, nginx, schéma
│   ├── test/harness.ts               # Fausse base et harnais HTTP des tests de routes
│   ├── Dockerfile                    # Étapes : prod (compilé), dev (tsx watch)
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── App.svelte                # Composant racine (authentification, verrouillage)
│   │   ├── components/               # Vues, fenêtres, Login.svelte, MfaSettingsModal.svelte
│   │   ├── lib/
│   │   │   ├── api.js                # Client HTTP, jeton, appels du second facteur
│   │   │   ├── i18n.ts               # Textes français et anglais
│   │   │   └── theme.ts              # Thème clair ou sombre
│   │   └── utils/categoryColor.js
│   ├── public/theme-init.js          # Thème appliqué avant le premier affichage (pas de script en ligne)
│   ├── deploy/                       # Modèle nginx, en-têtes de sécurité, bannissement (image de production)
│   ├── Dockerfile                    # Image de développement (Vite)
│   ├── Dockerfile.prod               # Image de production (vite build, nginx)
│   └── package.json
├── shared/                           # Règles de calendrier et de budget communes
├── docs/                             # API, base, déploiement, restauration, migration (en anglais)
├── scripts/                          # Scripts de sauvegarde et de restauration
├── CHANGELOG.md
├── docker-compose.yml                # Pile de production : postgres, backend, frontend, sauvegarde
└── .env                              # Configuration (ignoré par git)
```

---

## 🐳 Reverse proxy et sauvegardes

### Reverse proxy (facultatif mais recommandé)

Si l'application est accessible hors de votre réseau local, placez un reverse proxy qui termine le TLS devant le
port web (`WEB_PORT`). Le conteneur web relaie lui-même `/api`, le proxy n'a donc besoin que d'une route :

```nginx
server {
    listen 443 ssl;
    server_name bankapp.example.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://localhost:5173;   # WEB_PORT
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

- Ajoutez `https://bankapp.example.com` à `CORS_ORIGINS` une fois le domaine en place.
- Réglez `TRUSTED_PROXY_CIDR` sur la plage d'où ce proxy se connecte, pour que les limites de débit portent sur
  l'adresse réelle du client. Vérifiez ensuite le journal d'accès du conteneur web.
- Le cookie « se souvenir de cet appareil » est `Secure` : le navigateur ne le garde qu'en HTTPS (ou sur
  `localhost`). Utilisez l'adresse HTTPS au quotidien.

### Protection IP

Le conteneur web se protège seul ; il n'y a rien à installer ni à activer, quel que soit l'hébergement.

- Chaque adresse est limitée à 10 requêtes par seconde, avec des pointes de 30 (429 au-delà).
- Deux demandes de secrets ou de logiciels étrangers (`/.env`, `/.git`, `*.php`, `*.aspx`…) bannissent l'adresse
  un jour ; trente refus en une minute la bannissent une heure. Les récidivistes sont bannis plus longtemps,
  jusqu'à 30 jours.
- Les adresses du réseau local ne sont jamais bannies.

Les administrateurs gèrent les bannissements dans l'application (menu du profil > **Adresses bannies**). Si
l'adresse d'un administrateur est bannie, levez le bannissement depuis la machine hôte :

```bash
docker compose exec frontend wget -qO- http://127.0.0.1:8081/bans                                  # liste
docker compose exec frontend wget -qO- 'http://127.0.0.1:8081/bans?action=unban&ip=203.0.113.7'    # lever
```

Derrière un reverse proxy, `TRUSTED_PROXY_CIDR` doit couvrir son adresse, sinon l'application ne distingue pas
les visiteurs : avec un proxy privé, personne n'est banni et tous partagent la même limite ; un proxy public ou
un CDN hors de cette plage pourrait lui-même être banni. Ne publiez jamais le port 8081.

### Sauvegardes

Des sauvegardes PostgreSQL quotidiennes, hebdomadaires et mensuelles tournent selon le planning du service `backup` (`SCHEDULE` dans `docker-compose.yml`), dans `./backups/{daily,weekly,monthly}` (ou votre `BACKUP_DIR`). Le backend chiffre sous 15 minutes tout nouveau dump en clair qu'il y trouve. Chaque utilisateur connecté peut aussi copier son compte à la demande ; les administrateurs peuvent créer, télécharger, restaurer et supprimer des sauvegardes complètes depuis l'interface (les manuelles sont dans `./backups/manual` et gardées 30 jours). La fenêtre Sauvegardes affiche chaque niveau et la politique appliquée, définie une fois dans `x-backup-policy` (`docker-compose.yml`). Voir **Sécurité** ci-dessous.

`bash scripts/backup.sh` (depuis le dossier du projet) crée un dump chiffré supplémentaire dans `backups/manual/`. Il n'y a pas de test de restauration automatique : voir `docs/RESTORE_RUNBOOK.md` pour tester à la main.

---

## 🔍 Tâches courantes

### Exporter des opérations

1. Ouvrez un compte ; filtrez ou cherchez pour restreindre l'export
2. Cliquez sur l'icône **« Exporter »** au-dessus de la liste
3. Choisissez la période
4. Cliquez sur **CSV** ou **PDF**

### Pointer les opérations

Cochez une opération pour la pointer. Le **« Solde pointé »** change en conséquence. Cliquez sur la carte **« À pointer »** pour lister ce qui reste à vérifier, et cliquez de nouveau pour tout revoir.

### Récupérer des opérations supprimées

1. Cliquez sur l'icône **« Corbeille »** au-dessus de la liste
2. Sélectionnez les opérations
3. Cliquez sur **« Restaurer »**

*Les opérations supprimées restent récupérables 30 jours.*

### Choisir le compte par défaut

1. Ouvrez le menu du compte (⋮)
2. Cliquez sur **« Définir comme défaut »**

Le compte par défaut s'ouvre au démarrage de l'application.

### Sauvegarder vos données

1. Sélectionnez un compte, puis cliquez sur **« Sauvegardes »** dans la barre latérale
2. Cliquez sur **« Créer maintenant »** : les opérations, catégories, règles et échéances du compte sont copiées

Aucun droit d'administrateur n'est nécessaire. Seules les copies les plus récentes de chaque compte sont gardées.

### Créer et télécharger une sauvegarde complète (administrateur)

1. Cliquez sur **« Sauvegardes »**, puis **« Créer maintenant »** : toute la base est sauvegardée
2. Utilisez l'icône de téléchargement pour en garder une copie hors du serveur. Le fichier est déchiffré à la volée en un `.sql.gz` ordinaire

Les utilisateurs ordinaires ne peuvent ni créer, ni lister, ni télécharger ces sauvegardes, qui contiennent les données de tous.

### Restaurer une sauvegarde

1. Sélectionnez le compte, puis cliquez sur **« Sauvegardes »**
2. Cliquez sur l'icône de restauration d'une copie
3. **Copie d'un compte :** elle remplace toutes les données du compte. Tapez `RESTAURER` pour confirmer
4. **Sauvegarde complète (administrateur) :** choisissez les données (opérations, catégories, règles, échéancier) et la destination :
   - **Nouveau compte (sans risque)** – ne touche à rien d'autre
   - **Compte actuel** – remplace les données choisies ; tapez `RESTAURER` pour confirmer

Avant de remplacer des données, BankApp en garde une copie : **« Revenir avant une restauration »** annule la restauration. Une restauration n'écrit jamais que les données de la personne qui la lance.

### Activer la double authentification

1. Ouvrez le menu du profil et choisissez **« Double authentification »**.
2. Saisissez votre mot de passe, puis scannez le QR code avec une application d'authentification (Google Authenticator, Aegis, 1Password…), ou recopiez la clé affichée dessous.
3. Saisissez le code à 6 chiffres. Vous recevez dix codes de secours : téléchargez le fichier et conservez-le hors de cet ordinateur. Chaque code sert une fois.
4. La connexion demande désormais un code. Cochez **« Se souvenir de cet appareil pendant 20 jours »** pour en être dispensé sur ce navigateur.

Pour la désactiver, saisissez votre mot de passe et un code en cours (ou un code de secours). Si vous perdez votre téléphone et vos codes de secours, un administrateur peut réinitialiser le facteur avec `POST /api/admin/users/:id/mfa/reset` (il n'y a pas encore de bouton pour cela).

*Changer votre mot de passe, ou sa réinitialisation par un administrateur, met fin à tous les appareils de confiance.*

---

## 🐛 Dépannage

### « Impossible de contacter le serveur »
- Consultez les journaux du backend : `docker compose logs backend`
- Vérifiez que PostgreSQL tourne : `docker compose ps`
- Vérifiez `DATABASE_URL` et `POSTGRES_PASSWORD` dans `.env`

### La pile ne démarre pas / « POSTGRES_PASSWORD must be set »
- `POSTGRES_PASSWORD` et `ENCRYPTION_KEY` sont obligatoires : compose s'arrête si l'une manque dans `.env`

### Appels bloqués / erreur CORS dans la console du navigateur
- Ajoutez à `CORS_ORIGINS` l'origine exacte que vous utilisez (protocole, hôte, port), puis recréez le conteneur backend

### L'import ne passe pas
- Préférez le fichier OFX quand votre banque le propose
- Pour un CSV, utilisez **« Modifier les colonnes »** dans l'aperçu : un format de date ou une colonne de montant erronés sont la cause habituelle
- Un export BankPerfect demande ses 8 colonnes, dans l'ordre donné plus haut, et des dates `JJ/MM/AAAA`

### Problèmes de connexion
- Nouvelle installation : créez le premier compte depuis l'écran de connexion ; il est administrateur
- Ensuite, seul un administrateur crée des utilisateurs
- Cinq connexions échouées depuis une même adresse en 30 minutes renvoient `429` jusqu'à la fin de la période. Les compteurs sont en mémoire et repartent à zéro au redémarrage du backend. Aucun compte n'est bloqué globalement.
- Les mots de passe font au moins 12 caractères, avec une majuscule, une minuscule et un chiffre

### Problèmes de double authentification
- **Code refusé** : l'horloge du téléphone est peut-être décalée (activez l'heure automatique), ou le code date d'une période passée. Chaque code sert une fois ; attendez le suivant.
- **Vérification expirée** : elle dure 5 minutes, ou une connexion plus récente l'a remplacée. Reconnectez-vous.
- **Code demandé à chaque connexion** : le cookie d'appareil n'est pas gardé. Vérifiez que vous utilisez l'adresse HTTPS et que le navigateur accepte les cookies.
- **Téléphone et codes de secours perdus** : un administrateur réinitialise le facteur par l'API (voir plus haut), puis vous l'activez à nouveau.
- **La connexion échoue pour un compte protégé** : `ENCRYPTION_KEY` doit être celle avec laquelle les secrets ont été enregistrés.

### Le thème ou la langue ne sont pas conservés
- Vérifiez que le navigateur garde les données du site (la navigation privée les oublie)
- Rechargez la page

### Chargement lent des opérations
- Les opérations arrivent par pages de 100 ; faites défiler pour la suite
- Utilisez la recherche ou les filtres

### Échec d'une migration de la base
- Consultez les journaux de PostgreSQL : `docker compose logs postgres`
- Vérifiez les droits de l'utilisateur de la base
- Si la base est endommagée, restaurez la dernière sauvegarde : voir `docs/RESTORE_RUNBOOK.md`

---

## 🤝 Contribuer

Les contributions sont les bienvenues.

1. **Forker et cloner :**
```bash
git clone https://github.com/Lejooohn/bankapp.git
cd bankapp
```

2. **Créer une branche :**
```bash
git checkout -b feature/ma-fonctionnalite
```

3. **Modifier et tester :**
```bash
docker compose up -d --build
# Modifier, tester en local
cd backend && npx tsc --noEmit && npm test   # types, puis tests Vitest
cd shared && npm test                        # règles de calendrier et de budget
cd frontend && npm run build                 # pas encore de tests frontend ; le build doit passer
```

4. **Commiter et pousser :**
```bash
git add .
git commit -m "Add: description des changements"
git push origin feature/ma-fonctionnalite
```

5. **Ouvrir une Pull Request** sur GitHub

### Conventions

- **Commits :** un changement par commit ; gardez ensemble les modifications backend et frontend liées
- **Validation :** toujours Zod pour les entrées
- **Erreurs :** utiliser `errMsg()`
- **Dates :** utiliser `parseLocalDate()` pour éviter les décalages de fuseau
- **Traductions :** ajouter les clés dans `i18n.ts` et utiliser `$t()`
- **Propriété :** tout point d'entrée qui lit ou écrit les données d'un compte vérifie d'abord qu'il appartient au demandeur
- **Sécurité :** un correctif vient avec un test qui échoue sur le code précédent (voir `backend/src/security/`)
- **Changelog :** chaque changement va sous `## [Unreleased]` dans `CHANGELOG.md` (anglais, fait foi) et `CHANGELOG.fr.md` (français), dans le même commit (voir `docs/versioning.md`)

---

## 📋 Feuille de route

- [ ] Application mobile (React Native)
- [ ] Synchronisation WebSocket entre onglets
- [ ] Exports avancés (QuickBooks, YNAB)
- [ ] Alertes de budget (approche ou dépassement)
- [ ] Plus de tests automatisés (le backend a des tests de routes sur l'application réelle ; le frontend n'en a pas, seulement le build)
- [ ] Documentation OpenAPI/Swagger
- [ ] Connexion SSO / OAuth (en plus de l'identifiant et mot de passe)
- [ ] Notifications par courriel
- [ ] TLS sur la connexion PostgreSQL (elle repose aujourd'hui sur le réseau Docker privé)

---

## 🔐 Sécurité

Cette section décrit la sécurité telle qu'elle est : ce qui est en place et ce qui ne l'est pas. Le dernier audit
(2026-11-16) et ses points ouverts sont dans `CHANGELOG.fr.md` et `docs/api.md`.

### Authentification
- Identifiant et mot de passe. Les mots de passe sont hachés avec **Argon2id** (19 Mio, 2 passes) et jamais journalisés. Les anciennes empreintes bcrypt sont remplacées à la connexion suivante.
- Politique alignée sur l'**exigence 8.3.6 de PCI DSS v4.0** : 12 caractères au moins, avec une majuscule, une minuscule et un chiffre.
- **Second facteur facultatif (TOTP, RFC 6238)** : le secret est chiffré en AES-256-GCM, lié à son utilisateur, avec `TOTP_ENCRYPTION_KEY` ou une clé dérivée de `ENCRYPTION_KEY`. Les codes de secours et les jetons de vérification et d'appareil sont stockés sous forme d'empreintes SHA-256. Un code n'est accepté qu'une fois. Une vérification permet cinq essais et dure cinq minutes.
- Appareils de confiance : un cookie `HttpOnly`, `Secure`, `SameSite=Strict` de 20 jours. Un changement de mot de passe, ou une réinitialisation par un administrateur, y met fin.
- Activer ou désactiver le facteur, et changer de mot de passe, demandent le mot de passe actuel. La confirmation du facteur met fin aux autres sessions de l'utilisateur.
- Les sessions sont des jetons aléatoires de 256 bits (pas des JWT), dans un cookie `HttpOnly`, `Secure`, `SameSite=Strict` qu'aucun script ne peut lire. Seule leur empreinte SHA-256 est stockée. Elles expirent au bout de 8 heures ; la déconnexion et le changement de mot de passe les ferment côté serveur.
- Une requête de modification authentifiée par le cookie doit porter l'en-tête propre à l'application et ne pas venir d'un autre site.
- Les limites de débit sont en mémoire et par processus (détails dans `docs/api.md`). Elles freinent les essais sans les garantir impossibles : elles repartent à zéro au redémarrage.
- **Choix assumé :** il n'y a pas de blocage global d'un compte, qui permettrait à n'importe qui de bloquer son propriétaire. Les comptes **sans** second facteur n'ont donc pas de plafond d'essais depuis de nombreuses adresses. Le second facteur est la protection d'un compte.
- L'interface se verrouille après 15 minutes d'inactivité et demande le mot de passe.

### Autorisations et cloisonnement
- Deux rôles : `admin` et `user`. Les administrateurs gèrent les utilisateurs (créer, renommer, réinitialiser mot de passe ou second facteur, supprimer). Ce rôle ne donne jamais accès aux données financières d'autrui.
- Chaque point d'entrée lié à un compte vérifie que le demandeur en est propriétaire avant de lire ou d'écrire, verrouillage d'opération compris.
- Les sauvegardes complètes et les restaurations de base complète sont **réservées aux administrateurs**. Une restauration n'écrit que les lignes du demandeur.
- L'inscription n'est ouverte que si la base n'a aucun utilisateur. Les comptes suivants sont créés par un administrateur.

### Sauvegardes
- **Toute sauvegarde est chiffrée au repos en AES-256-GCM** : base complète, copies de compte et dumps planifiés du service `postgres-backup-local` (le backend les chiffre sous 15 minutes).
- Téléchargement et restauration déchiffrent à la volée. Un `.sql.gz` téléchargé est un dump PostgreSQL ordinaire.
- Chaque restauration prépare ses données dans son propre schéma, supprimé à la fin de la requête.
- `ENCRYPTION_KEY` doit être propre à chaque environnement, jamais commitée et conservée hors du serveur. La valeur composée de zéros est refusée.

### Réseau et navigateur
- CORS est limité à `CORS_ORIGINS`. Les autres origines reçoivent un `403`.
- PostgreSQL et l'API ne sont publiés que sur l'adresse locale ; le conteneur web est le point d'entrée public et relaie `/api`.
- L'API envoie `nosniff`, `X-Frame-Options: DENY`, une politique de référent et `Cross-Origin-Resource-Policy`. L'image web envoie une Content-Security-Policy qui n'autorise que les scripts de même origine, sans script en ligne.
- `X-Forwarded-For` n'est pris en compte que si la connexion vient de `TRUSTED_PROXY_CIDR` ; le conteneur web le remplace par l'adresse de la connexion.
- Les erreurs renvoyées au client ne contiennent jamais de message brut de la base (`errMsg()`).
- La base est sur son propre réseau, que le conteneur web ne rejoint pas. Le conteneur de l'API est en lecture seule et n'a presque aucune capacité Linux.
- Notes d'exploitation (secrets, rotation, rôle de base de données) : [`docs/SECURITY.md`](docs/SECURITY.md).
- La pile ne repose pas sur IPv6.

### Limites connues (non traitées)
- **L'écran verrouillé ne ferme pas la session.** Elle reste valide derrière lui ; déconnectez-vous pour y mettre fin.
- **Essais sans second facteur** non plafonnés par compte (voir Authentification) : depuis de nombreuses adresses, seules les limites par adresse s'appliquent.
- **Limites de débit en mémoire.** Un redémarrage les remet à zéro.
- **L'import CSV rapproche une échéance à 4 jours près, au montant exact.** Si la banque la passe plus tard ou pour un autre montant, les deux opérations sont gardées.
- **Pas de second facteur par courriel ni par clé matérielle** : seulement TOTP et codes de secours.
- **Pas de TLS sur la connexion PostgreSQL.** Le backend et la base comptent sur le réseau Docker privé.
- **Pas de chiffrement par colonne dans la base.** Seules les sauvegardes sont chiffrées ; soldes et opérations sont en clair dans PostgreSQL.
- **HTTPS est obligatoire** (ou `localhost`) : les cookies de session et d'appareil sont `Secure`. `COOKIE_SECURE=false` permet la session en HTTP, au prix de son exposition sur ce réseau.

### Divers
- **Aucune synchronisation cloud** – Les données ne quittent pas votre infrastructure.
- **Auto-hébergement seulement** – Vous gardez la maîtrise de vos données financières.
- **Corbeille** – Les opérations supprimées sont récupérables 30 jours, puis purgées.

---

## ❤️ Soutenir le projet

BankApp est gratuite et le restera. Toutes les fonctions sont offertes à tout le monde, sans version payante.
Si elle vous est utile et que vous voulez soutenir son développement, vous pouvez envoyer une contribution libre :
[PayPal](https://paypal.me/lejooohn). Elle est facultative et ne débloque rien.

---

## 📄 Licence

GNU Affero General Public License v3.0 (AGPL-3.0) – voir [LICENSE](LICENSE).

Si vous exploitez une version modifiée de BankApp comme service en réseau, vous devez en proposer le code source aux utilisateurs de ce service.

---

## 💬 Aide et questions

- Consultez la section [Dépannage](#-dépannage)
- Relisez les [Tâches courantes](#-tâches-courantes)
- Ouvrez une [issue GitHub](https://github.com/Lejooohn/bankapp/issues)

---

**Fait avec ❤️ pour la gestion des finances personnelles.**
