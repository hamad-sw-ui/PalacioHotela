# Palacio Hotel

Site hôtelier bilingue FR/EN avec réservations, devis PDF en XAF TTC, paiement sur place ou en ligne, espace client et backoffice.

## Démarrer

Consultez [INSTALLATION.md](./INSTALLATION.md) pour le guide complet (Windows,
PostgreSQL, variables d'environnement, intégrations, VPS, sauvegardes et
dépannage). En bref :

1. Copier `.env.example` vers `.env` et configurer PostgreSQL ainsi que les
   identifiants administrateur.
2. Installer les dépendances : `npm ci`.
3. Créer/synchroniser les tables : `npx drizzle-kit push`.
4. Démarrer : `npm run dev` ou `npm run build && npm run start`.

Le compte administrateur est créé à partir de `ADMIN_EMAIL` et
`ADMIN_PASSWORD` si aucun compte correspondant n'existe. Aucun mot de passe
administrateur de démonstration n'est garanti ; ne démarrez pas une instance de
production sans définir ces variables et un `SESSION_SECRET` aléatoire.

### Connexion (onglet normal et aperçu intégré)

La session fonctionne aussi lorsque le site est affiché dans l'iframe d'un autre site (aperçu d'un outil de création, par exemple), là où les navigateurs refusent les cookies `SameSite=Lax`. Trois supports portent le même jeton signé :

1. un cookie `SameSite=Lax` pour un onglet classique ;
2. un cookie `SameSite=None; Secure; Partitioned`, accepté dans un aperçu intégré ;
3. un jeton envoyé par la page (`Authorization: Bearer`) lorsque le navigateur bloque tous les cookies, comme Safari.

Les modifications effectuées dans l'administration exigent ce jeton ou une requête émise depuis le site lui-même, ce qui protège contre les attaques CSRF. L'écran de connexion propose aussi d'ouvrir le backoffice dans un nouvel onglet.

## Fonctionnement

- `/reservation` : sélection de prestation, contrôle de disponibilité, demande de réservation, paiement sur place ou redirection vers Stripe / PayPal si configurés. La confirmation de la réservation reste manuelle dans `/admin` même après un paiement reçu.
- `/devis` : panier multi-prestations en JSON `selected_items` (hébergement, restauration, salles, services), brouillon local persistant, configurations restaurant (repas, dates, heure et parent), et assistant facultatif qui transforme le texte « Racontez-nous votre projet » en proposition structurée validable par le client. La demande est enregistrée sous `DEV-YYYY-NNNNN` et accompagnée d’un accusé de réception PDF. Le backoffice renseigne le montant **global TTC en XAF**, les conditions, la signature et le cachet de l’hôtel, puis envoie le PDF de devis. Le lien privé du client permet de suivre, télécharger, signer et accepter le devis. Les devis finalisés utilisent le modèle PDF thématique version 2 ; les anciennes demandes restent lisibles avec leur modèle historique. Aucun devis n'est converti automatiquement en facture.
- `/admin` : gestion CRUD des réservations, devis, prestations, pages éditoriales, comptes et messages ; notifications, historique d'activité, contenu bilingue, images, logo, thèmes et géolocalisation GPS.
- Dans **Paramètres → Identité & thème**, les administrateurs peuvent choisir un préréglage ou personnaliser la palette, vérifier le contraste, prévisualiser le site et réinitialiser les couleurs. Les nouveaux e-mails et PDF utilisent la palette enregistrée ; les devis déjà envoyés conservent leur palette figée.
- `/compte` : inscription / connexion et consultation des demandes associées au compte.
- Assistant conversationnel : réponses locales sans clé, ou API OpenAI-compatible / Ollama selon la configuration. Le chatbot n'affirme jamais qu'une réservation est confirmée.
- Liens WhatsApp directs et messages de réservation préremplis.

## Configuration des services

### E-mails

Configurer `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` et `SMTP_FROM` ; `SMTP_SECURE=true` pour le port 465 ou TLS/STARTTLS pour 587. Les e-mails bilingues sont personnalisés et les devis comportent le PDF en pièce jointe. **Sans SMTP, les demandes et notifications du backoffice fonctionnent toujours, mais aucun e-mail externe n'est délivré.** Le backoffice indique l'état de la connexion.

### Carte bancaire (Stripe)

Configurer `STRIPE_SECRET_KEY` et `STRIPE_WEBHOOK_SECRET`. Créer un endpoint Stripe pointant vers `https://votre-domaine/api/payments/stripe/webhook` et écouter `checkout.session.completed` et `checkout.session.async_payment_succeeded`. Les prix sont envoyés en **XAF, sans multiplication par 100**. Les signatures webhooks et les montants sont vérifiés avant de marquer la réservation comme payée.

### PayPal

Configurer `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV=sandbox|live` et `PAYPAL_XAF_PER_EUR` avec le taux commercial que vous choisissez d'appliquer. L'API REST PayPal ne prend pas en charge le XAF : le prix hôtelier demeure en XAF et le client est informé que PayPal lui présentera le montant converti en EUR avant de payer. La capture vérifie l'identifiant et le montant de la commande.

### IA

Configurer `AI_API_KEY` / `OPENAI_API_KEY` et éventuellement `AI_BASE_URL`, `AI_MODEL`, `AI_PROVIDER` pour un fournisseur compatible OpenAI. Pour Ollama, choisir `ollama` dans le backoffice et indiquer son URL (par défaut `http://127.0.0.1:11434`) et son modèle. Le mode local FAQ reste toujours disponible en secours.

### Médias

Le backoffice permet d'importer des JPEG, PNG ou WebP (5 Mo maximum) via une route protégée. Les fichiers sont stockés localement dans `public/uploads/media/` et servis par `/api/media/`. Pour un déploiement avec stockage éphémère, raccorder cette route à un stockage persistant (S3 ou équivalent) avant production.

### Déploiement sur un VPS (Ubuntu)

Le guide d'installation complet et les commandes Ubuntu sont dans
[INSTALLATION.md](./INSTALLATION.md). Deux scripts VPS sont aussi présents à la
racine du projet :

- `setup-server.sh` — script historique qui modifie le système, la base et Nginx. Relisez-le et adaptez-le avant toute exécution avec les privilèges root ; suivez le guide plutôt que de le lancer à l'aveugle.
- `deploy.sh` — redéploiement sur une instance déjà configurée : installe les dépendances si `package-lock.json` a changé, synchronise le schéma Drizzle, reconstruit Next.js, redémarre PM2 et vérifie `/api/health`. Options : `bash deploy.sh --quick` (sans dépendances ni schéma), `bash deploy.sh --db` (force aussi la synchronisation du schéma). Sauvegardez la base et les médias avant un déploiement.

Le cron quotidien de statut des réservations doit être planifié côté VPS, par exemple avec `crontab -e` :

```
15 1 * * * curl -s -H "Authorization: Bearer $CRON_SECRET" https://votre-domaine/api/cron/booking-status
```

### Transfert vers une autre machine

Le script PowerShell `scripts/transfer-data.ps1` sauvegarde la base PostgreSQL et les médias importés dans un dossier de transfert. Depuis la racine du projet, remplacez `E:` par la lettre de la clé USB :

```powershell
.\scripts\transfer-data.ps1 -Action backup -Path E:\
```

Copiez aussi le projet sur l'autre machine. Installez PostgreSQL, configurez le fichier `.env` du projet pour pointer `DATABASE_URL` vers la base PostgreSQL de cette machine, puis lancez depuis la racine du projet :

```powershell
.\scripts\transfer-data.ps1 -Action restore -Path "E:\PalacioBackup-AAAAMMJJ-HHMMSS"
```

La restauration crée la base si elle n'existe pas. Si elle existe déjà, le script demande confirmation et remplace ses tables. Le fichier `.env` et les secrets ne sont pas inclus dans la sauvegarde. Les brouillons et sessions stockés dans le navigateur ne sont pas transférés. Protégez la clé USB : le dump contient les données du site.

## Notes

- Données et montants du devis en XAF TTC ; pas de ventilation TVA ni génération de facture.
- Les réservations `pending` bloquent les disponibilités jusqu'à traitement manuel ; une demande de devis n'effectue pas de pré-réservation.
- Variables secrètes uniquement côté serveur. Ne jamais exposer les clés de paiement, SMTP et IA dans le navigateur.
- Les réservations confirmées passent automatiquement à « séjour en cours » le jour d’arrivée et à « séjour terminé » le jour du départ, selon le fuseau `Africa/Douala`. Sur Vercel, le Cron Job défini dans `vercel.json` exécute cette mise à jour chaque jour à 01:15, heure de Douala. Définir `CRON_SECRET` avec un secret aléatoire dans les variables d’environnement de production. Sur un autre hébergeur, planifier un appel GET quotidien à `/api/cron/booking-status` avec l’en-tête `Authorization: Bearer <CRON_SECRET>`. Les réservations en attente et annulées ne sont jamais avancées automatiquement.
