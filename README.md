# Mon Compagnon — API

API de la plateforme Mon Compagnon : NestJS 12, PostgreSQL 17, Prisma 7.
Le front (Next.js) vit dans le dépôt `mon_compagnon`.

## Démarrage

Prérequis : Node 24, pnpm, Docker.

```bash
pnpm install
docker compose up -d          # PostgreSQL : dev sur 5442, tests sur 5443
cp .env.example .env
pnpm keys:generate            # clés JWT ES256, clé de chiffrement et poivre des codes, écrits dans .env
pnpm db:migrate               # applique les migrations
                              # (après la migration identity_v2 : `pnpm prisma migrate reset`
                              #  une fois, le téléphone devenant obligatoire)
pnpm db:seed                  # comptes de démo
pnpm start:dev                # http://localhost:4000/api/v1
```

Documentation interactive : <http://localhost:4000/api/docs>.

### Comptes de démo

Mot de passe commun : `MonCompagnon2026!` (variable `SEED_PASSWORD`).

| E-mail                       | Téléphone        | Rôle                      |
| ---------------------------- | ---------------- | ------------------------- |
| `nadege@moncompagnon.bj`     | `+2290190000001` | FAMILY (espace proche)    |
| `mme.adjovi@moncompagnon.bj` | `+2290190000002` | SENIOR                    |
| `julienne@moncompagnon.bj`   | `+2290190000003` | COMPANION (accompagnante) |
| `equipe@moncompagnon.bj`     | `+2290190000004` | ADMIN                     |
| `superadmin@moncompagnon.bj` | `+2290190000099` | SUPER_ADMIN               |

Le seed crée aussi le cercle de Mme Adjovi (Nadège titulaire, compte senior
relié, deux médicaments) et le profil vérifié de Julienne (lun.–ven. 8 h–12 h).

## Commandes

| Commande                                                                      | Rôle                                            |
| ----------------------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm start:dev`                                                              | serveur avec rechargement                       |
| `pnpm build` / `pnpm start:prod`                                              | build et exécution de production                |
| `pnpm test`                                                                   | tests unitaires (Vitest)                        |
| `pnpm test:e2e`                                                               | tests de bout en bout sur la base de test       |
| `pnpm lint` / `pnpm format` / `pnpm typecheck`                                | qualité                                         |
| `pnpm db:migrate`                                                             | crée et applique une migration (dev)            |
| `pnpm db:deploy`                                                              | applique les migrations (CI, production)        |
| `pnpm db:seed`                                                                | comptes de démo (idempotent)                    |
| `pnpm keys:generate`                                                          | nouveaux secrets locaux (JWT, chiffrement, SMS) |
| `pnpm admin:create-super -- --email … --phone … --first-name … --last-name …` | crée un super admin (mot de passe demandé)      |

## Structure

```
src/
  core/        infrastructure transverse : config, Prisma, erreurs, décorateurs
  modules/     une fonctionnalité = un dossier (health, users, auth, admin, audit…)
  cli/         scripts (seed)
prisma/        schéma et migrations
test/          tests de bout en bout
```

Chaque module suit le même découpage : `*.controller.ts` (HTTP uniquement),
`*.service.ts` (règles métier), `*.repository.ts` (seul accès à Prisma),
`*.module.ts`, `dto/` (entrées validées, sorties explicites).

Toutes les routes sont protégées par défaut ; `@Public()` ouvre une route,
`@Roles(Role.ADMIN)` la restreint à un rôle.

Erreurs, toujours au même format :

```json
{
  "statusCode": 404,
  "error": "Not Found",
  "message": "…",
  "path": "/api/v1/…",
  "timestamp": "…"
}
```

## Authentification

### Familles, seniors, accompagnants : téléphone + code (WhatsApp ou SMS)

- `POST /api/v1/auth/otp/request` `{ phone, channel? }` envoie un code à 6 chiffres ;
  réponse `202 { sent: true, channel, sms }` identique que le numéro ait un
  compte ou non : `channel` dit où regarder (`WHATSAPP` ou `SMS`), `sms` si
  « Recevoir par SMS » (`channel: "SMS"`) est possible.
- `POST /auth/register` `{ phone, code, firstName, lastName, role, email?, password?, countryCode? }`
  (rôles FAMILY, SENIOR, COMPANION) ; `POST /auth/otp/login` `{ phone, code, remember? }`.
- Numéros acceptés au format local (`01 97 00 00 00`) ou international, stockés
  en E.164 (`+2290197000000`). `countryCode` vaut `BJ` pour un numéro béninois
  si rien n'est précisé.
- Code valable 5 minutes, 5 essais, 3 envois par numéro et par heure ; une
  nouvelle demande annule les codes précédents ; stocké haché (HMAC, `OTP_PEPPER`).
- `POST /auth/login` (e-mail + mot de passe) reste possible pour qui a un mot
  de passe.
- **Canaux** : `OTP_CHANNELS` les essaie dans l'ordre (`whatsapp`, `email`,
  `sms`) ; un refus immédiat passe au suivant ; la limite horaire est commune.
- **E-mail** (`email`, envoyé par `MAIL_PROVIDER`) : le code d'un compte part
  uniquement à son adresse vérifiée ; pour une inscription, à l'adresse saisie
  (`email` de `POST /auth/otp/request`), qui doit être la même à
  `POST /auth/register` et devient alors vérifiée (le téléphone, lui, ne l'est
  pas). Sans adresse connue, rien n'est envoyé mais la réponse est identique.
- **WhatsApp** (`WHATSAPP_PROVIDER=meta`) : modèle d'authentification Meta
  (Cloud API) avec bouton « Copier le code », nom `WHATSAPP_TEMPLATE`, langue
  `WHATSAPP_TEMPLATE_LANG`. Webhook de statut à déclarer chez Meta :
  `GET|POST /api/v1/auth/otp/whatsapp/webhook` (jeton `WHATSAPP_VERIFY_TOKEN`,
  signature `X-Hub-Signature-256` avec `WHATSAPP_APP_SECRET`). Un échec de
  livraison signalé pour un code encore valable en renvoie un nouveau par SMS
  si le SMS est actif. `console` affiche les codes dans les logs.
- **SMS** : aucun fournisseur n'est encore branché. `SMS_PROVIDER=console`
  affiche les codes dans les logs ; en production, `OTP_CHANNELS` ne doit pas
  contenir `sms` tant qu'un vrai fournisseur SMS n'est pas ajouté (`email`
  seul en attendant WhatsApp).

### Équipe : rôles, permissions, double authentification

- `ADMIN` reçoit des permissions par métier : `OPS`, `FINANCE`, `ADS`,
  `MODERATION`, `SUPPORT`, `MARKETING` (`@RequirePermission(...)`), relues en base à chaque
  requête. `SUPER_ADMIN` a toutes les permissions.
- Un `SUPER_ADMIN` se crée uniquement par `pnpm admin:create-super` ; l'API ne
  crée que des `ADMIN` (`POST /admin/admins`, super admin seulement).
- **TOTP obligatoire** pour `ADMIN` et `SUPER_ADMIN` : tant qu'il n'est pas
  activé, seules `/auth/me` et `/auth/mfa/setup|enable` répondent.
  Une fois activé, `POST /auth/login` renvoie `{ mfaRequired: true }` et un
  cookie `mc_mfa` (5 min), puis `POST /auth/mfa/verify` `{ code }` ouvre la
  session. Un code TOTP ne sert qu'une fois ; 5 codes faux de suite bloquent la
  double authentification du compte pendant 15 minutes (réponse 429). La connexion par SMS est refusée
  aux admins.
- `PATCH /admin/users/:id/status` (`SUPPORT`) suspend un compte et ferme ses
  sessions ; seul un super admin touche aux comptes de l'équipe ; le dernier
  super admin actif ne peut pas être suspendu.
- Journal d'audit en ajout seul (`ops.audit_logs`, un trigger refuse
  `UPDATE`/`DELETE`), lisible par le super admin : `GET /admin/audit`.

### Cookies et jetons

- Cookies httpOnly, `SameSite=Lax`, `Secure` en production :
  - `mc_access` : JWT signé ES256, 15 minutes, contient `sub`, `role`,
    `status`, `mfa` ;
  - `mc_refresh` : jeton opaque limité à `/api/v1/auth`, 30 jours avec
    « se souvenir de moi », sinon le temps de la session du navigateur.
- Le refresh token est stocké haché et renouvelé à chaque usage. Réutiliser
  un ancien jeton révoque toute la session (sauf dans les 10 s qui suivent
  un renouvellement, pour ne pas déconnecter deux onglets simultanés).
- Le middleware Next.js vérifie `mc_access` avec la **clé publique**
  (`JWT_PUBLIC_KEY`) uniquement ; la clé privée ne quitte jamais l'API.
- En production, `COOKIE_DOMAIN` doit être le domaine parent commun au front
  et à l'API (ex. `.moncompagnon.bj`), et `FRONT_ORIGIN` l'URL du front.

### Données sensibles

Les champs sensibles (secret TOTP, adresse, allergies et notes du senior,
médicaments, numéro Mobile Money, fichiers des pièces de vérification) sont
chiffrés en AES-256-GCM avec `DATA_ENCRYPTION_KEY`, jamais stockée en base.
Chaque lecture des médicaments ou d'une pièce est inscrite au journal d'audit.

## Accompagnement (`care`)

| Route                                                | Qui                                  | Rôle                                                   |
| ---------------------------------------------------- | ------------------------------------ | ------------------------------------------------------ |
| `POST /seniors`                                      | proche (FAMILY)                      | crée le profil ; l'auteur devient titulaire du cercle  |
| `GET /seniors`, `GET /seniors/:id`                   | membres du cercle                    | profil déchiffré + `myRole`                            |
| `PATCH /seniors/:id`                                 | titulaire                            | profil, plafond de dépense mensuel du senior           |
| `GET/PATCH /seniors/:id/circle`                      | membres / titulaire                  | mode de partage de la cagnotte                         |
| `PATCH/DELETE /seniors/:id/members/:userId`          | titulaire (ou soi-même pour quitter) | part fixe, accès au signal précoce                     |
| `POST/GET/DELETE /seniors/:id/invitations`           | titulaire                            | lien d'invitation (7 jours, usage unique)              |
| `GET /invitations/:token`                            | public                               | aperçu de l'invitation                                 |
| `POST /invitations/:token/accept`                    | proche ou senior connecté            | rejoint le cercle                                      |
| `GET/POST/PATCH/DELETE /seniors/:id/medications`     | proches ; le senior en lecture       | liste chiffrée, lectures auditées                      |
| `PUT/DELETE …/medications/:medId/intakes/:day/:time` | le senior seul                       | coche ou décoche une prise (jour à ±1 du jour courant) |
| `GET /seniors/:id/medications/intakes?date=`         | membres du cercle                    | prises cochées d'un jour, lectures auditées            |
| `PUT/GET /companions/me`, `…/availability`           | accompagnant                         | profil, Mobile Money masqué, semaine type              |
| `POST/GET /companions/me/documents`                  | accompagnant                         | pièces (PDF, JPEG, PNG, 5 Mo max)                      |
| `GET /companions?city=`                              | proches, seniors                     | accompagnants vérifiés seulement                       |
| `GET /admin/users?role=&status=&q=&cursor=`          | équipe avec `SUPPORT`                | comptes clients, 50 par page, lecture auditée          |
| `GET /admin/visits?status=&from=&to=&cursor=`        | équipe avec `OPS`                    | toutes les visites, 50 par page                        |
| `GET /admin/stats`                                   | équipe avec `OPS`                    | comptes, abonnements, visites du mois, alertes         |
| `/admin/verifications…`                              | équipe avec `OPS`                    | file d'attente, lecture des pièces, décisions          |

Quelqu'un hors du cercle reçoit `404 Senior not found`, exactement comme pour un
identifiant inconnu.

**Invitation :** le titulaire crée l'invitation et reçoit une fois le lien
`FRONT_ORIGIN/invitation/<token>` à partager (WhatsApp, SMS). Seule l'empreinte
SHA-256 du jeton est stockée.

**Fichiers :** stockés chiffrés sur le disque local (`STORAGE_DIR`) en attendant
un stockage objet. La production refuse de démarrer avec `STORAGE_PROVIDER=local`.

## Visites et signal précoce (`visits`)

- **Formules** (`GET /plans`) : créées par le super admin, jamais modifiées
  (on crée une nouvelle formule). Le titulaire en choisit une
  (`PUT /seniors/:id/subscription`) ; elle reste `PENDING` jusqu'à
  l'activation par un admin `FINANCE` (paiement hors application tant que le
  lot facturation n'existe pas).
- **Réservation** (`POST /seniors/:id/visits`, titulaire ou membre) :
  abonnement actif, accompagnant vérifié, créneau dans ses disponibilités
  (heure du Bénin, UTC+1), au moins 12 h avant, au plus 60 jours. Visites
  incluses d'abord, puis crédit de visite, sinon 409. Le chevauchement est
  refusé par PostgreSQL (contraintes d'exclusion), même pour deux demandes
  simultanées.
- **Accompagnant** : `GET /companions/me/visits`, `accept`, `decline`,
  `check-in` (30 min avant le début au plus tôt), `complete` (compte rendu
  et signal précoce, dans une seule transaction). L'adresse n'est visible
  qu'une fois la visite acceptée.
- **Annulation** (`POST /visits/:id/cancel`) : moins de 24 h avant une visite
  confirmée, l'amende est enregistrée sur la visite (prélevée par la
  facturation) et la visite devient un crédit valable 90 jours.
- **Signal précoce** : seulement avec le consentement `WELLBEING`
  (`PUT /seniors/:id/consents/WELLBEING`, titulaire ou senior). Règles
  `URGENT`, `SHARP_DROP`, `TWO_DROPS`. L'urgence part toujours ; l'historique
  et les alertes de tendance sont réservés aux formules avec historique.
  L'équipe `OPS` traite les alertes (`/admin/alerts`).
- **Signalement par le cercle** (`POST /seniors/:id/alerts`, tout membre,
  senior compris) : crée une alerte `URGENT` d'origine `FAMILY` ou `SENIOR`,
  sans visite ; une seule ouverte à la fois par senior. Personne n'est
  prévenu en temps réel : l'alerte attend dans `/admin/alerts`.
- **Réglages** (`/admin/settings`, super admin) : délais et montants
  ci-dessus, modifiables sans déploiement.

### Photos de visite

- L'accompagnant de la visite joint des photos tant qu'elle est en cours
  (`POST /visits/:id/photos`, multipart `file`) et peut en retirer
  (`DELETE /visits/:id/photos/:photoId`). JPEG ou PNG reconnus sur leurs
  premiers octets, 5 Mo et 5 photos par visite au plus.
- Rien sans le consentement `PHOTOS` du senior
  (`PUT /seniors/:id/consents/PHOTOS`, titulaire ou senior). Le retirer
  **supprime** toutes les photos du senior, fichiers compris.
- Lecture (`GET /visits/:id/photos/:photoId`) : le cercle du senior et
  l'accompagnant de la visite, toujours à travers l'API
  (`Cache-Control: private, no-store`), jamais par une URL publique. Le
  compte rendu (`GET /visits/:id/report`) liste les photos.
- Le site réduit chaque photo à 1 600 px et la réencode avant l'envoi, ce qui
  retire ses métadonnées (GPS). L'API ne le fait pas : un envoi qui contourne
  le site garde les siennes.

## Messagerie du cercle (`care`)

- Un fil par senior, partagé par son cercle (famille et senior) et par
  l'accompagnant qui a une visite acceptée avec lui, à venir ou terminée depuis
  moins de 30 jours. Tout autre compte reçoit `404 Senior not found`.
- `GET /conversations` (mes fils, dernier message, non-lus),
  `GET /seniors/:id/messages?before=` (50 par page, dans l'ordre de lecture),
  `POST /seniors/:id/messages` (2 000 caractères, chiffré en base, 30 par
  minute), `POST /seniors/:id/messages/read`.
- Pas de temps réel : le front relit le fil à intervalle régulier.

## Senior autonome

- Un senior qui a un compte tient sa propre fiche (`PATCH /seniors/:id`, sauf
  `monthlySpendCapXof`, réservé au titulaire), son nom (`PATCH /users/me`, la
  fiche et le compte gardent le même nom), ses médicaments et ses
  autorisations. Le cercle, les invitations et la cagnotte restent au
  titulaire ; un simple membre lit la fiche sans la modifier.
- Un senior peut aussi s'inscrire seul : `POST /seniors/me` (compte senior,
  contact d'urgence obligatoire, nom repris du compte) crée sa fiche et son
  cercle, dont il est le titulaire (`circle.holderId`) en gardant le rôle
  `SENIOR`. Il choisit sa formule, réserve et annule ses visites, invite ses
  proches et paie sa cagnotte sans plafond. Les réponses portent `iAmHolder`.
  Une seule fiche par compte senior : il ne peut plus devenir le senior d'une
  autre famille.
- Les alertes vues par l'équipe indiquent `senior.alone` (aucun proche dans le
  cercle) et le contact d'urgence à appeler.

## Avis sur les visites (`visits`)

- Le senior et chaque membre de son cercle laissent au plus un avis par visite
  terminée (1 à 5 étoiles, commentaire de 500 caractères chiffré), modifiable
  ou retirable pendant 14 jours : `PUT|DELETE /visits/:id/review`. Les visites
  terminées portent `reviewOpenUntil`.
- `GET /seniors/:id/reviews` (le cercle), `GET /companions/me/reviews`
  (l'accompagnant : moyenne et avis, sans auteur).
- `GET /companions` donne `rating` (moyenne, seulement à partir de 3 avis),
  `reviewCount` et `visitsDone`. Les commentaires ne sortent jamais vers les
  autres familles.
- Équipe (OPS) : `GET /admin/reviews?low=true` (2 étoiles ou moins, lecture
  auditée), `POST /admin/reviews/:id/hide` avec un motif (audité, l'avis ne
  compte plus).

## Site public (`public`)

Routes sans connexion, en cache court ; rien d'inventé, rien sans accord.

- `GET /public/companions` : au plus 8 accompagnants **vérifiés** qui ont
  choisi d'apparaître (`PUT /companions/me/public` `{ visible }`, audité).
  Prénom et initiale, ville, langues, présentation, photo
  (`GET /public/companions/:id/photo`, servie seulement dans ce cas), note à
  partir de 3 avis.
- `GET /public/testimonials` : au plus 6 commentaires d'avis dont l'auteur a
  accepté la citation (`publish: true` dans `PUT /visits/:id/review`) et que
  l'équipe a publiés (`POST /admin/reviews/:id/publish|unpublish`, OPS,
  audités ; `GET /admin/reviews?publishable=true`). Prénom, rôle et ville de
  l'auteur. Modifier le commentaire, retirer son accord
  (`DELETE /visits/:id/review/publication`, à tout moment) ou masquer l'avis
  le retire du site.
- `GET /public/stats` : visites réalisées (à partir de 20), accompagnants
  vérifiés (à partir de 5) et villes couvertes (avec les visites) ; `null` ou
  vide en dessous.

## Notifications dans l'application (`notifications`)

Une ligne par destinataire et par événement dans `ops.notifications`, écrite
quand l'action est faite (un échec est journalisé, jamais l'action annulée).
Un titre (qui, quand) et un lien vers la page de l'espace du destinataire :
**jamais de détail de santé**.

- `GET /notifications/me` : les 30 plus récentes et le nombre de non lues.
- `POST /notifications/me/read` `{ id? }` : une seule, ou toutes.
- Événements : nouveau message (une ligne par fil tant qu'elle n'est pas lue ;
  lire le fil la marque lue), alerte bien-être (proches qui voient le signal),
  urgence signalée par le cercle, compte-rendu prêt, visite demandée
  (accompagnant), acceptée, refusée ou annulée (l'autre partie : titulaire et
  auteur de la demande, ou accompagnant), dossier d'accompagnant prêt à
  vérifier (équipe OPS et super admins).
- Purge chaque nuit (pg-boss) au-delà de 90 jours.

### E-mails

Les mêmes lignes portent leur copie e-mail (`email_status`), envoyée par une
tâche pg-boss chaque minute (`MailOutbox`). Le contenu reste un titre et un
lien : rien de privé ne sort de la plateforme.

- Adresse : `PATCH /users/me/email` (enregistrée non vérifiée, lien valable
  24 h, seule l'empreinte du jeton est gardée), `POST /users/me/email/resend`,
  `POST /users/me/email/verify` `{ token }` (sans connexion). Les adresses de
  l'équipe servent à la connexion : refusé (403).
- Préférences : `GET|PUT /notifications/me/preferences` `{ muted }` parmi
  `MESSAGES`, `REPORTS`, `VISITS`. Les alertes et l'urgence partent toujours.
  Lien de désinscription signé en bas de chaque e-mail :
  `POST /notifications/unsubscribe` `{ token }` (sans connexion).
- Envoyé seulement à une adresse vérifiée. Un message attend
  `messageEmailDelayMinutes` (15) et n'est pas envoyé si le fil a été lu
  entre-temps ou si un e-mail du même fil est parti dans l'heure.
- Quota `emailDailyQuota` (300, offre gratuite Brevo) par jour du Bénin :
  les alertes passent d'abord, le reste attend le lendemain. 5 tentatives
  espacées, puis `FAILED`.
- Visite demandée (accompagnant) et dossier à vérifier (équipe) restent dans
  la cloche. L'urgence part aussi tout de suite à `TEAM_ALERT_EMAIL`.
- `MAIL_PROVIDER` : `console` (logs), `memory` (tests), `brevo`
  (`MAIL_API_KEY`, `MAIL_FROM` sur un domaine dont SPF et DKIM sont
  configurés dans Brevo). Production exige `brevo`.

## Profil et photos

- `PATCH /users/me` : prénom et nom (1 à 60 caractères), audité. Refusé à
  l'accompagnant en cours de
  vérification ou vérifié (`409`, le nom est celui de la pièce d'identité).
- `PUT|DELETE /users/me/photo`, `GET /users/:id/photo` ; `PUT|DELETE|GET
  /seniors/:id/photo` (titulaire ou senior pour modifier). La photo du senior
  est aussi l'avatar de son compte.
- Chaque photo, comme les photos de visite, est réencodée en JPEG par `sharp` :
  les métadonnées, dont la position GPS, disparaissent. Profil : carré de
  512 px ; visite : 1 600 px au plus.
- Lecture : soi-même, le cercle, l'accompagnant d'un fil commun (règle des
  30 jours), toute personne connectée pour un accompagnant vérifié, le support
  (et OPS pour un accompagnant). Sinon `404`.
- Les réponses portent `photoUrl` (`…/photo?v=<date>`, ou `null`). Un
  accompagnant n'est vérifié qu'avec une photo de profil.

## Sondage public (`growth`)

- `POST /survey-responses` : ouvert à tous, 5 envois par minute, refusé sans
  `consent: true`. Le contact n'est conservé que si la personne demande à
  être recontactée.
- `GET /admin/survey-responses?cursor=` (équipe avec `MARKETING`) : réponses
  par 50 et totaux (nombre, intérêt moyen, demandes de rappel), lecture
  auditée.

## Parrainage (`growth`)

- Chaque compte a un code personnel (`GET /referrals/me`, lien
  `/?ref=CODE`). Le code envoyé à l'inscription (`referralCode`) rattache le
  nouveau compte à son parrain : un seul parrain, définitif ; un code inconnu
  n'empêche jamais l'inscription.
- Rôle `AFFILIATE` (partenaires extérieurs), inscription par téléphone.
- Permission `MARKETING` : codes de campagne sans propriétaire et programmes
  de récompense (`/admin/referral-codes`, `/admin/referral-programs`).
- Les récompenses (avoir, prime, commission) sont calculées et versées par
  le lot facturation ; ce lot ne fait que les enregistrer.

## Cagnotte et paiements (`billing`)

- Chaque cercle a une **cagnotte** : la famille (et le senior, si un plafond
  mensuel est fixé) y verse de l'argent par Mobile Money. La cagnotte paie la
  formule, les visites en plus (prix accompagnant + frais plateforme) et les
  annulations tardives. Pas de retrait (contrainte BCEAO).
- Un paiement ne compte qu'après **vérification serveur** auprès de KkiaPay
  (`POST /api/v1/transactions/status`) : bon statut, bon montant, transaction
  jamais utilisée. Le webhook (`POST /payments/kkiapay/webhook`, en-tête
  `x-kkiapay-secret`) ne fait que relancer cette vérification.
- Comptabilité en partie double (`billing.ledger_*`) : un solde est la somme
  des écritures, jamais une colonne ; un même événement n'est jamais
  enregistré deux fois.
- Cycles : choisir une formule ouvre un premier cycle ; la cagnotte le paie
  dès qu'elle suffit. Ensuite, toutes les 15 minutes (pg-boss) : nouveau
  cycle `billingLeadDays` avant la fin de période, rappels à J-7/J-3/J-1 (cloche + e-mail, de 8 h à 20 h),
  appel au titulaire à l'échéance (délai `holderGraceDays`), puis suspension
  et annulation des visites à venir ; chaque étape prévient par la cloche et
  l'e-mail (non désactivables), comme le versement d'un senior à sa famille. L'argent versé reste dans la cagnotte.
- Espèces : la finance enregistre un versement (`POST /admin/seniors/:id/pot/manual`).
- En dev, `PAYMENT_PROVIDER=fake` : le front propose « Simuler le paiement ».
  Avec KkiaPay en sandbox, numéros de test : MTN `97000000` (succès),
  `97000002` (solde insuffisant), Moov `95000000` (succès).

## Versements et récompenses (`payouts`, `referrals`)

- Chaque visite terminée crée une **dette** envers l'accompagnant, du montant
  `companionFeeXof` de la formule (écriture `VISIT_EARNED`). La part
  accompagnant d'une annulation tardive s'y ajoute.
- **Versement manuel tracé** : le lundi à 6 h (Bénin), un brouillon est créé
  par dette positive qui a un numéro Mobile Money (`payoutMinXof` fixe un
  minimum). La finance valide (`/admin/payouts/:id/approve`), envoie l'argent
  à la main, puis saisit la référence de l'opérateur (`/sent`) : la dette est
  soldée (`PAYOUT`) et le bénéficiaire est prévenu (cloche + e-mail). Un échec (`/failed`) ne
  passe aucune écriture ; la dette repart au lot suivant. Aucun prestataire
  n'est appelé.
- Un brouillon suit la dette jusqu'à sa validation ; un versement validé ne
  change plus (montant et numéro). Valider un brouillon dont la dette a bougé
  est refusé : il faut régénérer.
- **Parrainage par code promo** : tout compte a un code. Seuls une famille
  ou un senior peuvent être parrainés ; le code se saisit à l'inscription
  (`GET /referral-codes/:code`, public, dit s'il est valide et ce qu'il
  donne). Le programme appliqué est celui du couple exact de rôles, sinon le
  programme `AFFILIATE` → rôle du filleul, qui vaut pour tout apporteur.
- Toutes les 15 minutes, les parrainages sont qualifiés (règle
  `FIRST_PAYMENT` : un mois payé après le parrainage, dans un cercle qui
  n'avait jamais payé avant) ou refusés (même cercle, plafond mensuel).
- `commissionPercent` verse à l'apporteur ce pourcentage de chaque mois payé,
  pendant `commissionMonths` mois. La commission est retenue `holdDays`
  jours, puis libérée : avoir dans la cagnotte (famille, senior), dette
  versée avec le lot suivant (accompagnant, partenaire). Au-dessus de
  `rewardAutoApproveMaxXof` (0 par défaut : toujours), elle attend une
  validation `MARKETING` (`/admin/referral-rewards`).
- La remise de bienvenue (`referredDiscountXof` + `referredDiscountPercent`
  du prix de la formule) est créditée dans la cagnotte au premier choix de
  formule du cercle, pour le parrainage du titulaire, sinon du senior.
- Données de démo : formules Essentiel (35 000, 4 visites), Confort (65 000,
  8 visites), Sérénité (90 000, 12 visites), accompagnant 4 000 la visite ;
  programmes `PROMO_FAMILY_2026` et `PROMO_SENIOR_2026` (10 % sur 3 mois,
  remise de 10 %). Frais plateforme d'une visite en plus : 5 000 par défaut ;
  minimum de versement : 2 000.
- Chiffres finance : `GET /admin/finance/summary`, `GET /admin/payments`.
