# Journal des modifications

Version française de [`CHANGELOG.md`](CHANGELOG.md), qui fait foi. Toute modification est notée dans les deux fichiers.

Tous les changements notables de BankApp 2027. Le format suit [Keep a Changelog](https://keepachangelog.com/)
et la numérotation suit [SemVer](https://semver.org/) (voir `docs/versioning.md`).

## [Unreleased]

## [1.6.0] - 2026-12-27

Une version de sécurité. À lire avant de mettre à jour depuis la 1.5.0 ou une version antérieure.

### À vérifier avant de mettre à jour

- **Faites d'abord une sauvegarde** (`bash scripts/backup.sh`). Les mots de passe et les secrets du second facteur sont convertis au fil des connexions, et les anciennes versions ne savent pas les lire : revenir en arrière demande de restaurer cette sauvegarde.
- **HTTPS est désormais obligatoire**, sauf sur `localhost`. Pour continuer à ouvrir l'application en HTTP sur un réseau de confiance, mettez `COOKIE_SECURE=false` dans `.env`.
- **Tout le monde est déconnecté une fois.**
- **Le conteneur de la base est recréé** (il passe sur son propre réseau). Son volume de données n'est pas touché.
- **Scripts qui appellent l'API :** la connexion ne renvoie plus de jeton dans la réponse ; elle pose le cookie `bk_session`, dont la valeur peut aussi être envoyée en `Authorization: Bearer`.
- L'API refuse désormais de démarrer sans `ENCRYPTION_KEY` valide ou avec le mot de passe d'exemple de la base.

### Dépendances

- Le frontend n'utilise plus les écritures dépréciées par Svelte 5 (props de rappel, attachements, objets de classes, balises de déclaration), sans changement visible ; la CI les refuse désormais.
- Mises à jour mineures de 14 paquets (dont Svelte, Vite, ApexCharts, pdfkit, TypeScript 7.1) et de l'installation de Node dans la CI ; `@types/bcryptjs` retiré, `bcryptjs` fournit ses types.

### Sécurité

- La session est un cookie `HttpOnly`, `Secure`, `SameSite=Strict` au lieu d'un jeton dans le `localStorage`, avec un contrôle CSRF. Tout le monde est déconnecté une fois, et HTTPS est obligatoire (voir `docs/SECURITY.md`).
- Les mots de passe sont hachés avec Argon2id ; les anciennes empreintes sont remplacées à la connexion suivante.
- Les secrets du second facteur n'utilisent plus directement la clé des sauvegardes et sont liés à leur utilisateur.
- Les sessions duraient 9 ou 10 heures au lieu de 8, et les vérifications de connexion plus d'une heure au lieu de 5 minutes.
- La déconnexion depuis l'écran verrouillé et le changement de mot de passe ferment maintenant les sessions côté serveur.
- Les saisies sont bornées et contrôlées (longueurs, dates, montants, paramètres de recherche) ; les erreurs ne révèlent plus de messages internes.
- Exports, imports, sauvegardes et restaurations sont limités par utilisateur. Deux générations d'échéances ne peuvent plus créer de doublons.
- Les conteneurs ont moins de droits, la base a son propre réseau, et la production refuse de démarrer sans ses secrets.
- Rôle de base de données facultatif sans droits de superutilisateur (`scripts/create-app-role.sh`). Intégration continue pour les tests, les dépendances, les secrets et les images.
- Le journal du conteneur web n'enregistre plus les paramètres d'URL.

### Corrigé

- Renommer une catégorie échouait avec une erreur serveur.
- L'export PDF ouvrait une page « non autorisé ».
- Un mot de passe erroné à l'écran verrouillé, dans la double authentification ou au changement de mot de passe ne déconnecte plus.
- Recherche d'opérations : un montant se trouve aussi quand il est saisi comme il s'affiche, avec une virgule (`28,18`), et plus seulement avec un point.
- La suppression d'un utilisateur affichait un bout de code à la place de la question.
- Export : les fichiers CSV et PDF suivent maintenant la recherche et le filtre de catégorie en cours (ils étaient ignorés), avec la même correspondance que la liste.
- Recherche d'opérations : les caractères ajoutés affinent maintenant les résultats (ils restaient ceux de la première recherche).

### Modifié

- Les boutons de suppression se maintiennent enfoncés pour confirmer, y compris la suppression des opérations sélectionnées, qui n'avait aucune confirmation.
- Le menu d'un compte se déploie depuis ses trois points et s'ouvre vers le haut en bas de liste.
- Le mode sombre et la langue sont des interrupteurs dont le bouton s'étire en glissant. Celui de la langue est placé entre « FR » et « EN ».
- Le bouton de filtre « À pointer » disparaît : c'est la carte « À pointer » des soldes qui filtre, et elle affiche le nombre d'opérations restantes.
- Le champ de recherche des opérations est replié sur sa loupe et se déploie au survol ou au clic. Il est maintenant placé après les boutons de filtre.
- Le README existe en deux langues (`README.md`, `README.fr.md`). Son guide suit l'interface actuelle : noms des boutons, sauvegardes, export, échéancier et projection.

## [1.5.0] - 2026-12-26

### Ajouté
- Données d'essai : `node dist/demo.js` dans le conteneur de l'API remplit une instance vide avec un compte fictif (mot de passe aléatoire, affiché une fois) et écrit un relevé OFX et un CSV pour essayer l'import. La commande refuse de s'exécuter dès qu'un utilisateur existe.
- `docker-compose.quickstart.yml` : une pile pour essayer BankApp à partir d'images publiées, accessible depuis la machine seulement. Le dépôt public les publie à chaque tag de version, après un essai réel de la pile. Voir « Try it » dans le README.

## [1.4.1] - 2026-12-24

### Corrigé
- Sauvegarde manuelle : quand l'export de la base échouait tardivement, l'application pouvait annoncer un succès et garder un fichier vide ou tronqué. Le succès exige maintenant que l'export se soit terminé sans erreur. Vérifiez la taille des sauvegardes manuelles faites avec la 1.4.0 ou avant.
- Budgets : les revenus et remboursements étaient comptés comme des dépenses (tout montant positif de la période pour un budget sans catégorie). Seul l'argent sorti compte désormais, comme dans les statistiques.

## [1.4.0] - 2026-12-24

### Ajouté
- Adresses bannies (menu du profil, admins uniquement) : liste, bannissement de 1 heure à 30 jours, déblocage. Un admin ne peut bannir ni sa propre adresse ni une adresse locale.
- Le serveur web bannit lui-même les robots, quel que soit l'hôte : deux demandes de secrets ou de logiciels étrangers (`/.env`, `*.php`…) valent un jour de bannissement, trente refus de la limite de débit en une minute une heure, plus longtemps en cas de récidive. Les adresses privées ne sont jamais bannies.
- Le serveur web limite chaque adresse cliente à 10 requêtes par seconde, avec des salves de 30 ; au-delà, il répond 429.
- Une règle dont la catégorie n'existe pas (supprimée, ou jamais créée) est signalée sur la page Règles, avec un bouton pour la créer, et dans les fenêtres d'application.
- Animations dans toute l'interface : étapes de connexion et de double authentification, fenêtres, menus et changements de vue ; un mot de passe ou un code refusé secoue la carte, et une connexion ou un déverrouillage réussi est affiché avant l'ouverture. Tout est réduit quand le système demande moins d'animations.
- Une courte confirmation apparaît après une action réussie (opération, virement, compte, catégorie, règle, budget, échéance, mot de passe, double authentification).

### Modifié
- La fenêtre « appliquer toutes les règles » est refaite : compteurs et filtres pour les opérations sans catégorie et les remplacements, une case par règle, une ligne lisible par opération avec le changement apporté, et le nombre sélectionné.
- Code de double authentification : six cases séparées, envoi automatique au sixième chiffre. Un code de secours se saisit via un lien dédié.

### Sécurité
- Journal d'accès : il enregistrait la ligne de requête complète, paramètres compris, et un admin pouvait y lire les recherches, tiers et montants des autres utilisateurs. Il n'enregistre plus que le chemin, tel que le client l'a demandé (un chemin inconnu comme `/.env` n'apparaît pas comme `/index.html`).

### Corrigé
- Règles : « Créer une nouvelle catégorie » la crée réellement, et la liste des catégories du formulaire affiche les noms.
- Appliquer les règles : cliquer sur une règle ou sur ses conflits affiche de nouveau les opérations. Décocher toutes les opérations d'une règle les laisse désormais intactes (elles étaient quand même modifiées). Le même défaut d'affichage est corrigé dans la fenêtre d'une seule règle (nombre sur le bouton) et dans la corbeille (nombre après la restauration d'une opération).
- La touche Échap ferme les fenêtres quel que soit l'élément sélectionné, y compris juste après l'ouverture et pendant la saisie dans un champ. Un menu ouvert dans une fenêtre se ferme en premier. Les confirmations de suppression et le formulaire de budget y répondent aussi.

### Notes de mise à jour
- Le serveur web bannit et limite désormais par adresse cliente. Derrière un proxy inverse, vérifiez que `TRUSTED_PROXY_CIDR` le couvre : sinon tous les visiteurs ont l'adresse du proxy. Le déploiement ajoute un volume `ban_state` ; rien à créer.

## [1.3.0] - 2026-12-18

### Ajouté
- Import de relevés : fichiers OFX (versions 1 et 2) et tout CSV bancaire, en plus des exports BankPerfect. Les colonnes d'un CSV sont proposées, confirmées une fois et gardées avec le compte. Un fichier OFX à plusieurs comptes demande lequel importer, et un fichier d'un autre compte bancaire que la dernière fois est signalé (la migration ajoute `accounts.import_settings`).
- Import CSV : une ligne du même montant qu'une opération encore à pointer, à 4 jours près, confirme cette opération (planifiée ou saisie à la main) au lieu d'en ajouter une deuxième.
- Import CSV : les règles de catégorisation sont appliquées aux lignes importées, et la catégorie est visible dans l'aperçu.
- Import CSV : les 10 derniers imports sont listés et peuvent être annulés. Les opérations ajoutées vont dans la corbeille, celles confirmées repassent en attente (la migration ajoute `matched_ids`, `reconciled_ids` et `undone_at` à `imports`).
- Import CSV : un aperçu avant toute écriture, avec détection des doublons. Les lignes déjà présentes dans le compte sont écartées : importer deux fois le même fichier ou des relevés qui se chevauchent ne crée plus de doublons, et deux achats identiques le même jour sont bien gardés tous les deux. Les lignes qui ressemblent à une opération existante sous un autre nom, ou qui sont dans la corbeille, sont listées à part et peuvent être cochées. Une opération importée reste reconnue après avoir été renommée (la migration ajoute la table `imports`, `transactions.import_id` et `transactions.import_fingerprint`).
- Journal d'accès (Profil > Journal d'accès, admin uniquement) : une ligne par requête reçue par le serveur web, à la HAProxy (heure, adresse du client, utilisateur, code, taille, durée, requête, navigateur), avec un filtre texte et un interrupteur « Erreurs seulement ». Conservé dans deux fichiers de 10 Mo au plus, hors de la base. Le déploiement ajoute un volume `access_logs` partagé entre le serveur web et l'API.
- Sélecteur de catégorie (opérations nouvelles et modifiées, filtres, échéanciers) : pastilles de couleur au lieu d'une
  longue liste, catégories les plus utilisées en premier, navigation au clavier, et création d'une catégorie sur place
  en tapant son nom.
- Les opérations nouvelles et modifiées proposent la catégorie déjà utilisée pour le même tiers.
- Les couleurs de catégorie sont enregistrées avec la catégorie (la migration ajoute `categories.color`) et choisies
  dans une palette depuis la fenêtre de catégorie : une catégorie a la même couleur sur tous les appareils.
- Chaque catégorie a une icône (choisie dans la fenêtre de catégorie, devinée d'après le nom en attendant). Les listes
  montrent l'icône dans la couleur de la catégorie avec le nom en texte normal : les catégories se distinguent par la
  forme, pas seulement par la couleur (la migration ajoute `categories.icon`).

### Modifié
- Opérations : le compteur dit ce qu'il compte (« 6 577 opérations », ou « 146 résultats sur 6 577 » quand une
  recherche ou un filtre est actif, avec le total du serveur et non les lignes chargées). Le champ de recherche est
  plus étroit. Une recherche ou un filtre sans correspondance affiche « Aucun résultat » au lieu de toute la liste.
- Sélecteur de langue dans la barre latérale : deux boutons, « Français » et « English », chacun nommé dans sa propre
  langue, à la place d'un interrupteur « FR / EN ».
- Filtres des opérations refondus : plus de case à cocher avant qu'un filtre fonctionne (il s'applique dès qu'il
  contient une valeur), le champ de texte en double a disparu (la barre de recherche est le seul), le montant est un
  seul contrôle (plus de, moins de, ≥, ≤, =, ou intervalle), périodes rapides (ce mois, mois dernier, 3 derniers mois,
  cette année), pointage en trois états partagé avec le bouton « À pointer », et les filtres en cours s'affichent en
  pastilles amovibles sous la barre d'outils, même panneau fermé, avec un bouton « Effacer les filtres » à côté. Le
  panneau ouvert a un fond légèrement teinté pour se distinguer des opérations.
- Table de l'échéancier : même typographie que la liste des opérations : texte de 14 px, dates et montants en
  chasse fixe (montant en graisse 500, compteur n/N et solde restant en chasse fixe), et la graisse du solde
  prévisionnel suit.
- Solde prévisionnel : les chiffres sont calculés par le serveur avec la même règle que la génération des opérations
  planifiées. Une occurrence déjà insérée comme opération est comptée une seule fois (elle était comptée deux fois
  pendant les deux derniers jours d'un mois), les échéanciers en pause ou terminés sont exclus, et un échéancier de
  virement d'un autre compte qui crédite celui-ci est pris en compte. Les dépenses courantes qu'aucun échéancier ne
  couvre sont estimées sur les 3 derniers mois complets (interrupteur « Inclure les dépenses courantes », désactivé
  par défaut) : la courbe n'est plus beaucoup trop optimiste. Nouveau : une colonne « Net » et le solde prévisionnel
  le plus bas avec son mois. Le graphique suit les changements de thème et de langue, et la page se met à jour quand
  les opérations changent. La fenêtre de prévision inutilisée est supprimée.
- Statistiques : un interrupteur « Hors virements » (activé par défaut) écarte les virements entre vos comptes du
  graphique mensuel et des classements par catégorie. Les dépenses sans catégorie apparaissent sur leur propre ligne
  « Sans catégorie ». La moyenne par mois est maintenant calculée sur les mois calendaires de la période et non plus
  sur les seuls mois où la catégorie apparaît, et les 12 mois commencent au premier jour d'un mois : la première barre
  n'est plus partielle. La liste des années du sélecteur de mois suit l'année en cours. Le panneau des catégories
  s'ouvre sur le dernier mois avec des dépenses quand le mois en cours n'en a pas encore.
- Liste des opérations : le nombre d'opérations de chaque mois est plus lisible. Il suit le nom du mois derrière un
  filet fin, avec le chiffre dans la couleur d'accent et son libellé (« opérations ») en texte atténué, au lieu d'un
  petit chiffre gris.
- Les couleurs de catégorie ne dépendent plus du navigateur : les catégories existantes reçoivent une couleur
  distincte dans l'ordre de création, et une catégorie renommée garde sa couleur. L'ancienne attribution par
  navigateur disparaît.
- Page Opérations : le bouton « À pointer » a le même fond ambre que les opérations à pointer. Il bascule maintenant
  l'état « À pointer » du filtre de pointage : la recherche se fait sur le serveur et couvre toutes les opérations,
  pas seulement celles déjà chargées.

### Supprimé
- API : `POST /api/accounts/:id/schedules/generate-month`. Aucun écran ne l'utilisait, et elle recréait les mêmes opérations à chaque appel. Le bouton « Générer les opérations pour le mois prochain » utilise `generate-next-month`, qui ne change pas.

### Sécurité
- Import de relevés : les limites (100 000 lignes, 20 000 caractères et 200 colonnes par ligne, 100 comptes par fichier OFX) sont vérifiées avant de découper le fichier en mémoire : un seul gros fichier ne peut plus épuiser le serveur.
- Limitation des connexions : toutes les adresses d'un même /64 IPv6 partagent un seul budget d'échecs (un attaquant pouvait en obtenir un neuf à chaque adresse), et seuls les échecs comptent : se connecter avec succès ne bloque plus une adresse partagée au bout de cinq connexions. La limite est réservée avant la vérification du mot de passe : une rafale de tentatives en parallèle ne la dépasse plus.
- Déploiement : le guide et `.env.example` demandent de fixer `TRUSTED_PROXY_CIDR` à l'adresse unique du reverse proxy (par exemple `172.18.0.1/32`). La valeur par défaut `172.16.0.0/12` fait confiance à tous les réseaux Docker de l'hôte : un autre conteneur pouvait forger `X-Forwarded-For` et choisir son propre seau de limitation.
- Import CSV : une ligne au montant invalide (`abc`, `Infinity`) ou à la date inexistante (`31/02/2026`) refuse maintenant tout l'import en indiquant les numéros de ligne, au lieu d'enregistrer un montant `NaN` qui rendait tous les totaux du compte `NaN`. Un import est limité à 100 000 lignes.
- Serveur web : les corps de requête sont limités à 1 Mo sur toutes les routes sauf l'import CSV (60 Mo). Avant, la limite de 60 Mo s'appliquait à tout `/api/` et nginx lisait un tel corps avant que l'API puisse le refuser, même sans session.
- Premier administrateur : le premier compte créé sur une instance vide est maintenant l'admin, et la migration du démarrage ne promeut plus un utilisateur par son nom. Une base qui a des utilisateurs mais aucun admin voit son plus ancien compte promu. Avant, sur une nouvelle instance, celui qui s'inscrivait le premier sous un autre nom bloquait tout le monde sans aucun admin.
- Inscription : le comptage des utilisateurs, la vérification admin et l'insertion se font dans une seule transaction verrouillée : deux inscriptions simultanées sur une instance vide ne peuvent plus devenir toutes deux admin. Les appelants anonymes ou non admin sont refusés avant tout hachage de mot de passe et toute prise de verrou.
- Budgets : un budget ne peut viser qu'une catégorie de son propre compte (l'id de catégorie venait du client sans contrôle), et la mise à jour d'un budget n'écrit que des colonnes connues.
- Sauvegardes et restaurations : `pg_dump` et `psql` reçoivent la connexion à la base par des variables d'environnement `PG*` et non plus par une URL en argument : le mot de passe de la base n'apparaît plus dans la liste des processus du conteneur.
- API : toutes les réponses portent `Cache-Control: no-store` : les données des comptes et les sauvegardes ne sont jamais conservées par un cache de navigateur ou de proxy.
- Les sessions, défis du second facteur et appareils de confiance expirés sont maintenant supprimés toutes les heures (et au démarrage). Ils étaient refusés à la présentation mais jamais effacés : les tables ne faisaient que grossir.
- Validation des entrées : renommage et réordonnancement des comptes, suppression / restauration / catégorisation groupées, suppression par période et filtres d'export sont validés avec Zod. Une valeur mal formée donne maintenant un 400 sans écriture, au lieu d'une erreur de base.

### Corrigé
- Modifier un remboursement par carte ou une autre opération positive ne la transforme plus en dépense : le signe ne change que si le type change.
- Sauvegardes : restaurer l'instantané d'un compte échouait (« Erreur interne », rien n'était modifié) au-delà d'environ 3 800 opérations. Les opérations sont maintenant restaurées par lots.
- Import CSV : les montants avec séparateur de milliers sont lus correctement (`1 234,56` était enregistré 1 et `1.234,56` 1,23). Un montant lisible de deux façons (`1.234`) est refusé.
- Import CSV : le signe écrit dans le fichier est respecté, donc un remboursement par carte ou des intérêts ne sont plus enregistrés en dépense. Dans un fichier sans signes, le type décide toujours, et un type inconnu est refusé au lieu de devenir une dépense.
- Import CSV : les lignes ignorées faute de date ou de montant sont maintenant signalées, et un fichier aux colonnes différentes reçoit un message clair au lieu d'une erreur interne. Le README décrit les colonnes réellement attendues.
- Icônes de catégorie : les catégories liées aux sorties, bars ou boissons affichaient un vide au lieu du verre à vin.
- Champs de date : l'indication du mois était rognée (« mm » s'affichait tronqué).
- Statistiques : le sélecteur de mois ne décale plus d'un jour (il incluait le dernier jour du mois précédent et
  retirait le dernier jour du mois choisi). L'historique du solde compte maintenant tout le premier mois.
- Champs de date : cliquer sur le mois ou l'année garde le curseur à cet endroit au lieu de sauter au jour.

## [1.2.0] - 2026-11-25

### Notes de mise à jour
- `git pull`, puis `docker compose up -d --build`. La migration de base de données s'exécute au démarrage et ajoute
  seulement une colonne (`categorization_rules.deleted_at`).
- Les règles inactives avant la mise à jour restent masquées : jusqu'à la 1.1.0, désactiver une règle et la
  supprimer revenaient au même. Recréez celles que vous voulez garder.
- Si vous aviez modifié `SCHEDULE` ou `BACKUP_KEEP_*` dans `docker-compose.yml`, indiquez vos valeurs dans le bloc
  `x-backup-policy` en haut du fichier.

### Ajouté
- Sauvegardes : la fenêtre liste chaque niveau (quotidien, hebdomadaire, mensuel, manuel, avant une restauration du
  serveur), avec la politique appliquée à chacun, la prochaine sauvegarde planifiée et un avertissement quand une
  sauvegarde de nuit a été manquée. Chaque niveau peut être téléchargé et restauré ; les sauvegardes hebdomadaires et
  mensuelles ne peuvent pas être supprimées à la main.
- Sauvegardes : suppression de toutes les sauvegardes manuelles d'un coup, avec une confirmation saisie
  (`POST /api/backup/manual/delete-bulk`). Seules les sauvegardes listées à l'ouverture de la fenêtre sont supprimées.
- `GET /api/accounts/:id/transactions` accepte `since` (`YYYY-MM-DD`) : la page contient toutes les opérations depuis ce jour.
- Échéancier : un échéancier dont la fin est connue affiche le montant restant et le nombre d'occurrences sous son
  montant (occurrences pas encore insérées dans les opérations).

### Modifié
- Barre latérale et écran des opérations redessinés : surfaces neutres avec un seul accent bleu, police IBM Plex, un
  seul jeu d'icônes, lignes de même hauteur, texte secondaire lisible. Une opération à pointer garde une ligne ambre
  clair avec un cercle en pointillés, une opération pointée montre une coche. Les débits sont rouges et les crédits
  verts ; chaque solde prend la couleur de son état (bleu pointé, ambre à pointer, vert ou rouge final), le compteur
  d'occurrences (2/3) est bleu. Le bouton de corbeille devient rouge quand elle contient des opérations.
- Les montants des opérations suivent la langue de l'interface (2 647,73 € en français, €2,647.73 en anglais).
- Opérations : le mois en cours est ouvert par défaut, même quand des opérations d'un mois ultérieur existent ; c'était
  le mois le plus récent.
- Barre latérale : chaque compte est un bloc à la couleur de son type (bleu courant, vert épargne, violet
  placement), et le menu du compte ouvert se déplie à l'intérieur.
- Liste des opérations : tiers à pleine intensité sur chaque ligne, modes de paiement et catégories dans leur
  couleur, date à pleine intensité tant que l'opération est à pointer.
- Catégories : une carte par catégorie avec sa couleur, son nombre d'opérations et sa part d'utilisation ; tri par
  nom ou par usage. La suppression demande confirmation dans la fenêtre propre à l'application.
- Règles de catégorisation : regroupées par catégorie, avec les conditions détaillées (ou / et), une recherche, les
  erreurs affichées sur la page et une confirmation avant de supprimer une règle.
- Les libellés de catégorie suivent le thème partout (échéancier, budgets, sélecteurs, fenêtres de règles).
- Thème clair : gris-bleu doux et encre au lieu de blanc et noir, couleurs plus calmes, aussi dans l'échéancier et
  les graphiques.
- Petits écrans : la barre latérale se replie en un bouton de menu.
- Grands écrans : le contenu occupe toute la fenêtre (jusqu'à 2400 px), les opérations tiennent sur une ligne avec
  leurs détails à côté du tiers, et les statistiques tiennent sur une seule rangée.
- Statistiques : un graphique principal (dépenses en accent, revenus en neutre) ; les deux camemberts deviennent des
  listes classées avec de fines barres, chacune avec sa part.
- Les polices sont incluses dans l'application et la Content-Security-Policy n'autorise aucun hôte externe : les pages
  n'appellent plus Google Fonts.
- Opérations : toute l'année en cours est chargée, seul le mois en cours est ouvert. Les mois masqués par un filtre
  gardent leur état replié, et « tout sélectionner » ne prend que les lignes dépliées (ou chaque résultat de recherche).
- Fenêtre des sauvegardes redessinée : une tuile par type de sauvegarde avec sa couleur, la rétention affichée en
  pastilles (pleine : sauvegarde présente, vide : place restante), chaque sauvegarde menée par sa date. Les
  instantanés de compte s'appellent « revenir en arrière avant une restauration » et ne s'affichent que s'il y en a.
- La politique de sauvegarde se définit une seule fois (`x-backup-policy` dans `docker-compose.yml`) et est donnée
  au conteneur de sauvegarde comme à l'API.
- Un échéancier passe à inactif quand sa dernière occurrence est insérée, ou une fois sa date de fin dépassée
  (vérifié au démarrage et chaque nuit). Repousser sa date de fin le réactive.

### Corrigé
- Sauvegardes : supprimer, télécharger et restaurer fonctionnent sur les sauvegardes que la fenêtre liste. La liste
  lisait `daily/` et `manual/`, mais les trois actions ne regardaient que dans `last/` et refusaient les noms des
  sauvegardes planifiées.
- La fenêtre de restauration s'ouvrait derrière celle des sauvegardes, et sa version anglaise demandait RESTORE alors
  que seul RESTAURER était accepté.
- Restaurer un instantané de compte ne demande plus quelles données restaurer : le choix était ignoré.
- Désactiver une règle de catégorisation ne la supprime plus : elle reste dans la liste et peut être réactivée. La
  suppression a sa propre colonne `deleted_at` ; les règles déjà inactives restent masquées, y compris quand une
  ancienne sauvegarde est restaurée.
- Créer une règle identique à une règle supprimée fonctionne de nouveau (elle était refusée comme doublon).
- Le graphique des statistiques suit tout de suite un changement de thème ou de langue.
- La table de l'échéancier n'élargit plus la page ; en dessous de sa largeur minimale elle défile dans son propre cadre.
- Activer ou désactiver un échéancier n'efface plus ses détails, sa catégorie, sa date de fin ni son compte cible de
  virement : `PATCH /api/schedules/:id` garde les champs non envoyés, et valide ses entrées.
- L'occurrence suivante après une insertion suit la fréquence, le jour et la date de fin de l'échéancier.
- Les opérations montrent leur propre rang dans l'échéancier (1/3, 2/3, 3/3) au lieu de la progression globale.
- Les totaux de l'échéancier ne tombent plus à zéro quand chaque prochaine occurrence est l'année suivante : ils
  couvrent les échéanciers actifs et non terminés dus le mois prochain, dans l'année en cours.
- La colonne Occurrences compte les paiements des échéanciers trimestriels, semestriels et annuels à partir du jour
  du mois et non du jour de départ, et les échéanciers de fin de mois ne sautent plus les mois courts. Le badge de
  dernière occurrence utilise le même compte.
- Créer un échéancier trimestriel, semestriel ou annuel déjà commencé fixe sa prochaine occurrence d'après sa
  fréquence (c'était toujours le mois suivant).

### Supprimé
- `counts` dans la réponse de `GET /api/backup/status` (remplacé par `policy`, `nextRun` et `automatic`).

## [1.1.0] - 2026-11-16

### Ajouté
- Second facteur (TOTP, RFC 6238), optionnel par utilisateur : enrôlement par QR code ou clé manuelle, dix codes de
  secours à usage unique (téléchargeables en fichier texte), vérification à la connexion, « se souvenir de cet
  appareil » pendant 20 jours (cookie HttpOnly, Secure, SameSite=Strict). L'administrateur peut réinitialiser le
  second facteur d'un utilisateur.
- En-têtes de sécurité sur l'API (`nosniff`, `X-Frame-Options: DENY`, politique de référent, CORP) et une
  Content-Security-Policy sur l'image web (scripts de même origine uniquement, pas de script en ligne).
- `TRUSTED_PROXY_CIDR` (image web) et `TRUST_PROXY_HOPS` (API) : où le `X-Forwarded-For` du reverse proxy est approuvé.
- Tests automatisés : 122 tests backend (Vitest), dont des tests de routes à travers l'application réelle, les
  vecteurs RFC 6238 et des garde-fous de configuration de déploiement. Paquet partagé : 27 tests.
- `docs/DEPLOYMENT.md` : comment la pile du NAS est déployée et vérifiée.
- `docs/architecture.md`, `docs/features.md`, `docs/database.md` : documents de référence sur le code actuel.

### Modifié
- Connexion : un mot de passe erroné est compté par adresse client et nom d'utilisateur (5 par 30 minutes) ; les
  connexions réussies ne le sont pas. La limite par IP de 5 connexions par 30 minutes est inchangée. Pas de
  verrouillage du compte entier.
- Les vérifications de mot de passe faites avec une session (verify-password, change-password, enrôlement,
  confirmation et désactivation du second facteur) partagent un même budget de 5 par utilisateur par 30 minutes.
- Enrôler ou confirmer un second facteur demande le mot de passe du compte. La confirmation met fin aux autres
  sessions de l'utilisateur.
- Un changement de mot de passe, une réinitialisation de mot de passe par l'administrateur et une réinitialisation
  du facteur par l'administrateur mettent fin aux appareils de confiance de l'utilisateur et à toute vérification de
  second facteur en cours.
- La restauration depuis un dump complet de la base est réservée à l'administrateur (elle était ouverte à tout
  utilisateur connecté). Chaque demande de restauration place ses données dans son propre schéma.
- Compose de production : le backend exécute le code compilé (`node dist/index.js`) sans les dépendances de
  développement ; l'image web est servie par nginx et relaie `/api` ; aucun code source n'est monté.
- Postgres et l'API sont publiés sur 127.0.0.1 uniquement. Le port web est inchangé (`WEB_PORT`, 5173 par défaut),
  il correspond maintenant à l'écoute nginx sur 8080.
- nginx écrase `X-Forwarded-For` avec l'adresse de la connexion et ne prend l'adresse réelle du client que depuis
  `TRUSTED_PROXY_CIDR`.
- `ENCRYPTION_KEY` réglée sur l'espace réservé composé de zéros est refusée ; `.env.example` ne fournit plus de clé.
- Les scripts du NAS (sauvegarde, contrôle de santé, contrôle WAL, restauration, test de restauration) prennent leur
  dossier d'après leur propre emplacement et les noms de conteneurs d'après `CONTAINER_PREFIX` dans `.env` (par défaut
  `bankapp-2027`). `restore.sh` arrête et démarre les conteneurs API et web actuels ; il nommait des conteneurs qui
  n'existent plus.

### Supprimé
- `POST /api/settings/change-password` (ancienne vérification de mot de passe, non utilisée par l'application).
- `POST /api/dev/clear-categories` (effaçait les catégories de tous les utilisateurs).

### Corrigé
- Les réponses d'erreur n'incluent plus les messages bruts de la base de données.
- La recherche d'une opération verrouillée sur PATCH et DELETE est limitée à l'utilisateur qui fait la demande (elle
  révélait si l'opération d'un autre utilisateur existait et était verrouillée).
- La table de limitation de débit est bornée (les fenêtres expirées sont purgées).
- Les imports CSV de plus de 1 Mo étaient refusés avec `413` : l'analyseur JSON global s'exécutait avant celui de 50 Mo
  de la route d'import. La route d'import reçoit maintenant la limite plus large ; toutes les autres gardent 1 Mo.
  Le grand analyseur ne s'exécute qu'après authentification : une requête non authentifiée est refusée avant la
  lecture de son corps.
- Le contrôle WAL signalait CRITICAL à chaque exécution : il utilisait `bc`, absent du NAS. Il utilise `awk` maintenant.
- Le contrôle de santé pouvait compter un second `0` quand l'API ne répondait pas, ce qui faussait sa comparaison.
- Le contrôle de santé interrogeait le port 3000 même quand la pile publie l'API sur `API_PORT` (3100 sur le NAS).
- Le texte d'alerte du contrôle WAL disait « threshold: 10 MB » ; les seuils appliqués sont 1 Mo et 50 Mo.
- `backup.sh` écrivait des dumps gzip non chiffrés dans le dossier de sauvegarde, contre la politique de chiffrement.
  Il chiffre maintenant le dump dans l'image backend, avant qu'il n'atteigne le disque, et écrit `manual/` au format
  de l'application.
- `restore.sh` appelait `node` sur l'hôte, absent du NAS : aucun dump ne pouvait être validé. Il déchiffre dans
  l'image backend, comme `restore-test.sh`.
- `restore-test.sh` restaurait dans PostgreSQL 15, qui ne peut pas charger un dump PostgreSQL 18 : le test
  hebdomadaire échouait depuis la migration. Il utilise PostgreSQL 18 maintenant et a réussi le 2026-11-16.

## [1.0.0] - 2026-11-16

Première version de BankApp 2027 : la réécriture de BankApp sur la pile actuelle.

### Modifié
- Backend sur Node.js 26, Express 5, Zod 4, TypeScript 7, PostgreSQL 18 (c'était Node 20, PostgreSQL 15).
- Frontend sur Svelte 5, Vite 8, Tailwind CSS 4, ApexCharts 8 (c'était Svelte 4).
- Backend découpé par domaine (`routes/`, `services/`, `lib/`) ; calendrier des échéanciers et schémas Zod partagés
  via `@bankapp/shared`.
- Échéancier et liste des opérations découpés en composants plus petits.
- Calendrier : Pâques (et donc le lundi de Pâques, l'Ascension et le lundi de Pentecôte) calculé correctement.
- Les textes de l'interface sont traduits (français et anglais).
- Image frontend de production servie par nginx ; noms, ports et volume de compose configurables.

### Corrigé
- Les mises à jour de budget renvoyaient 500 ; la création d'un budget sans date de début renvoyait 500.
- Les virements planifiés pouvaient viser le compte d'un autre utilisateur ; les opérations générées n'avaient pas de
  propriétaire.
- Les opérations générées par `generate-month` n'étaient pas visibles dans les listes.
- La liste des sauvegardes et l'instantané de compte échouaient sur une installation neuve.
- Organisation des volumes de PostgreSQL 18.
