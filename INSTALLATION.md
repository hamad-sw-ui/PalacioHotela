# Installation et configuration — Palacio Hotel

Ce guide décrit l'installation locale et la mise en production d'une instance
neuve. Les commandes de production n'importent pas les données du site en ligne.

## 1. Prérequis

- Node.js 22 LTS (Node.js 20.9 ou supérieur est requis par Next.js 16).
- npm fourni avec Node.js.
- PostgreSQL accessible par l'application.
- Git pour récupérer le dépôt.

## 2. Récupérer le projet

```sh
git clone https://github.com/hamad-sw-ui/PalacioHotela.git
cd PalacioHotela
npm ci
```

Si le dépôt est privé, authentifiez Git auprès de GitHub avant le clonage. Ne
placez jamais un jeton Git dans une URL enregistrée ou partagée.

## 3. Créer une base PostgreSQL

Créez un utilisateur dédié et une base vide appartenant à cet utilisateur.
Exemple à exécuter dans `psql` avec un compte PostgreSQL administrateur :

```sql
CREATE ROLE palacio_app LOGIN;
\password palacio_app
CREATE DATABASE palaciohotel OWNER palacio_app;
```

La commande `\password` demande le mot de passe sans l'inscrire dans la commande.
Utilisez un mot de passe fort composé de caractères hexadécimaux, ou encodez les
caractères réservés au format URL avant de l'insérer dans `DATABASE_URL`.

## 4. Configurer l'environnement

Copiez le modèle, puis modifiez uniquement le fichier local `.env` :

```powershell
Copy-Item .env.example .env
```

```sh
cp .env.example .env
```

Renseignez au minimum ces variables avant le premier démarrage :

```dotenv
DATABASE_URL=postgresql://palacio_app:REMPLACER_PAR_LE_MOT_DE_PASSE@127.0.0.1:5432/palaciohotel
ADMIN_EMAIL=admin@votre-domaine.com
ADMIN_PASSWORD=REMPLACER_PAR_UN_MOT_DE_PASSE_LONG_ET_UNIQUE
SESSION_SECRET=REMPLACER_PAR_UN_SECRET_ALEATOIRE
CRON_SECRET=REMPLACER_PAR_UN_AUTRE_SECRET_ALEATOIRE
```

Générez chaque secret indépendamment, par exemple avec Node.js :

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Ne réutilisez pas les valeurs d'exemple dans un environnement public. Le fichier
`.env` est ignoré par Git : ne le commitez pas, ne l'envoyez pas dans un ticket et
ne partagez pas sa sortie dans des journaux.

`ADMIN_EMAIL` et `ADMIN_PASSWORD` servent à créer le compte administrateur lors
de l'initialisation si aucun utilisateur correspondant n'existe. Modifier ces
variables ne réinitialise pas le mot de passe d'un compte existant ; changez-le
depuis l'administration.

## 5. Initialiser le schéma et démarrer en local

La configuration Drizzle lit `DATABASE_URL` depuis `.env`. La commande
`push` synchronise le schéma déclaré dans `src/db/schema.ts` avec la base :

```sh
npx drizzle-kit push
npm run dev
```

Ouvrez `http://localhost:3000`, puis connectez-vous à `/admin` avec les
identifiants configurés. Le premier accès initialise les données de démonstration
manquantes ; il ne remplace pas les données déjà présentes.

Commandes de validation avant une publication :

```sh
npm run typecheck
npm run test:news
npm run build
```

## 6. Variables facultatives et intégrations

Le fichier `.env.example` recense les variables reconnues par l'application.
Les intégrations facultatives peuvent également être configurées depuis
`/admin` → **Intégrations**.

| Fonction | Variables principales | Comportement si non configurée |
|---|---|---|
| Connexion Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optionnel `GOOGLE_REDIRECT_URI` | Connexion par e-mail et mot de passe uniquement |
| Envoi d'e-mails | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS` | Les demandes restent enregistrées, mais aucun e-mail externe n'est envoyé |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, optionnel `STRIPE_XAF_PER_EUR` | Paiement Stripe indisponible jusqu'à configuration |
| PayPal | `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV`, optionnel `PAYPAL_XAF_PER_EUR` | Paiement PayPal indisponible jusqu'à configuration |
| Assistant IA | `AI_PROVIDER`, `AI_API_KEY` ou `OPENAI_API_KEY`, optionnel `AI_BASE_URL`, `AI_MODEL` | Le mode FAQ local reste disponible |
| Assistant de devis | `QUOTE_ASSISTANT_ENABLED` | Activé par défaut ; `false` pour le désactiver |
| Modèles PDF de devis | `QUOTE_PDF_V3_ENABLED` | Version 3 active ; `false` crée les nouveaux devis en version 2 |
| Signature des devis | `QUOTE_REQUIRE_CLIENT_SIGNATURE` | La signature est exigée ; `false` désactive cette exigence |

Ne mettez aucune clé secrète dans une variable préfixée par `NEXT_PUBLIC_` ni
dans du code livré au navigateur. Les clés des services peuvent être saisies
dans le back-office plutôt que dans `.env`, lorsque l'écran **Intégrations** le
permet.

Pour Google, configurez l'URI de rappel exacte :
`https://VOTRE-DOMAINE/api/auth/google/callback`.
Pour Stripe, configurez l'endpoint webhook
`https://VOTRE-DOMAINE/api/payments/stripe/webhook` et les événements de
paiement attendus par le code.

## 7. Mise en production sur Ubuntu

### 7.1 Préparer le serveur

Utilisez un serveur Ubuntu 22.04 ou 24.04 et configurez le DNS du domaine vers
son adresse IP avant de demander le certificat HTTPS. Depuis un compte
administrateur :

```sh
sudo apt update
sudo apt install -y postgresql nginx certbot python3-certbot-nginx git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install --global pm2
node --version
npm --version
```

Créez un utilisateur système dédié et le répertoire de l'application :

```sh
sudo adduser --disabled-password --gecos "" palacio
sudo install -d -o palacio -g palacio /var/www/palacio
```

### 7.2 Installer le projet et sa base

Clonez le dépôt et installez les dépendances en tant qu'utilisateur `palacio` :

```sh
sudo -iu palacio
git clone https://github.com/hamad-sw-ui/PalacioHotela.git /var/www/palacio
cd /var/www/palacio
npm ci
```

Dans une autre session administrateur, créez la base et l'utilisateur dédiés
avec les commandes de la section 3. De retour dans le compte `palacio`, créez
`/var/www/palacio/.env` à partir de `.env.example`, puis renseignez les valeurs
de production, en particulier `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`,
`SESSION_SECRET` et `CRON_SECRET` :

```sh
cp .env.example .env
nano .env
chmod 600 .env
```

Avant le premier démarrage, appliquez le schéma et construisez l'application :

```sh
npx drizzle-kit push
npm run typecheck
npm run build
```

Lancez une seule instance Next.js sur le port 3000 et configurez PM2 pour
restaurer le processus au redémarrage :

```sh
pm2 start npm --name palaciohotel -- run start
pm2 save
pm2 startup
```

Exécutez la commande `sudo` que `pm2 startup` affiche, puis vérifiez
`pm2 status` et le healthcheck de la section 8.

### 7.3 Configurer Nginx et HTTPS

En tant qu'administrateur, créez `/etc/nginx/sites-available/palacio` en
remplaçant `VOTRE-DOMAINE` par le domaine réel :

```nginx
server {
    listen 80;
    server_name VOTRE-DOMAINE www.VOTRE-DOMAINE;
    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Activez et vérifiez cette configuration, puis demandez le certificat :

```sh
sudo ln -s /etc/nginx/sites-available/palacio /etc/nginx/sites-enabled/palacio
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d VOTRE-DOMAINE -d www.VOTRE-DOMAINE
```

N'exposez au public que SSH, HTTP et HTTPS ; le port PostgreSQL ne doit pas être
ouvert à Internet. Ne démarrez pas le site publiquement tant que le schéma et
les identifiants administrateur ne sont pas configurés.

Le dépôt contient `setup-server.sh` et `deploy.sh` pour les opérations VPS.
`setup-server.sh` modifie le système et la configuration Nginx : relisez-le et
adaptez-le à votre serveur avant exécution. Pour les mises à jour d'une instance
déjà configurée, `deploy.sh` effectue le build, le redémarrage PM2 et le
healthcheck. Faites une sauvegarde de la base et des médias avant toute
modification du schéma ou déploiement.

Pour mettre à jour le code après un premier déploiement, faites une sauvegarde,
puis exécutez sous l'utilisateur de service :

```sh
cd /var/www/palacio
git pull --ff-only
bash deploy.sh
```

Le script synchronise aussi le schéma de la base. Relisez les changements du
schéma et vérifiez que la sauvegarde est disponible avant de le lancer.

## 8. Vérifier la mise en service

Depuis le serveur :

```sh
curl -fsS http://127.0.0.1:3000/api/health
```

Une installation saine renvoie `{"ok":true}`. Vérifiez également le site public,
la connexion à `/admin`, l'envoi d'un e-mail de test si SMTP est configuré, et
un paiement de test dans les environnements sandbox des fournisseurs.

Planifiez l'appel quotidien de mise à jour des statuts avec un ordonnanceur
sécurisé. Exemple cron à 01 h 15, heure du serveur :

```cron
15 1 * * * curl --fail --silent --show-error -H "Authorization: Bearer VOTRE_CRON_SECRET" https://VOTRE-DOMAINE/api/cron/booking-status
```

Le secret doit être identique à `CRON_SECRET`. Sur Vercel, le cron déclaré dans
`vercel.json` est prévu pour cet endpoint ; configurez également `CRON_SECRET`
dans les variables de l'environnement de déploiement.

## 9. Médias, sauvegardes et restauration

Les images importées par le back-office sont stockées dans
`public/uploads/media/`. Ce stockage doit persister entre les déploiements et
être inclus dans les sauvegardes. Une plateforme à système de fichiers
éphémère nécessite un stockage persistant externe avant la mise en production.

Le script `scripts/transfer-data.ps1` sauvegarde PostgreSQL et les médias depuis
Windows. Il nécessite les outils PostgreSQL client (`pg_dump`, `pg_restore`,
`psql`) et un `DATABASE_URL` valide dans `.env`. Les sauvegardes contiennent des
données personnelles : stockez-les de façon chiffrée et contrôlez leur accès.
La restauration sur une base existante peut remplacer ses données ; vérifiez la
destination et conservez une sauvegarde préalable.

## 10. Dépannage

- **`DATABASE_URL is required`** : vérifiez que `.env` existe à la racine et que
  l'URL PostgreSQL est valide.
- **Connexion PostgreSQL refusée** : vérifiez que le service tourne, que la base
  existe, que l'utilisateur a les droits et que l'hôte/port sont accessibles.
- **Pas de compte administrateur** : définissez `ADMIN_EMAIL` et
  `ADMIN_PASSWORD` avant le premier accès, puis vérifiez que l'initialisation a
  pu se connecter à la base. Pour un compte existant, utilisez la procédure de
  changement de mot de passe prévue dans le back-office.
- **Images absentes après redéploiement** : vérifiez la persistance du dossier
  `public/uploads/media/`.
- **E-mails ou paiements indisponibles** : contrôlez les variables ou les
  intégrations du back-office et leurs secrets, puis consultez les journaux
  serveur sans y copier de clés.
