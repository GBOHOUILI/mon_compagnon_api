# Modèle du domaine Mon Compagnon

## Objectif

Définir le schéma de données complet de la plateforme (au-delà de `users` et
`refresh_tokens`) pour que le front puisse quitter ses mocks, que l'argent
circule de façon fiable et traçable, et que la plateforme ait plusieurs
sources de revenus sans entamer la confiance des familles.

### Pourquoi

- Le pilote (≈ 50 familles) dégage 600 à 750 k FCFA de marge brute par mois
  pour 1 180 k FCFA d'OPEX fixe : l'abonnement seul ne suffit pas, il faut
  d'autres revenus (pub, puis boutique) et une meilleure rétention.
- L'actif principal est la **confiance** : une personne vérifiée entre chaque
  semaine chez le senior. Tout ce qui l'abîme coûte plus que ce qu'il rapporte.

### Décisions (Eldo, 2026-12-04)

- **Architecture A** : un seul backend NestJS modulaire, une base PostgreSQL,
  un schéma Postgres par domaine. Microservices et outils externes (CMS,
  serveur de pub) écartés.
- **Monétisation** : régie publicitaire maison d'abord, boutique ensuite.
  Chaque espace (proche, senior, accompagnant) a ses pubs ciblées ;
  annonceurs : marques, startups, autres.
- **Qui paie** : surtout la diaspora, mais le senior peut payer lui-même.
- **Espace senior** : sur le téléphone du senior, ou montré par
  l'accompagnant pendant la visite.
- **Super admin** au-dessus des admins.
- **Pas d'app de contenu de plus** : de la valeur ajoutée propre à Mon
  Compagnon, dans cet ordre : **cagnotte de la fratrie**, **signal précoce**,
  puis **livre de vie**.
- **Cagnotte incomplète à l'échéance : le titulaire complète** (option a).
- Documents et coûts du projet à refaire d'après cette conception (chantier
  séparé, voir fin du document).
- **Connexion par téléphone + code SMS**, l'e-mail restant possible.
- **Annulation tardive** (< 24 h) : la valeur de la visite est **gardée en
  crédit** pour une prochaine visite, et la famille paie une **amende**
  partagée entre l'accompagnant et la plateforme.
- **Wallet mixte** : Mobile Money pour entrer et sortir, solde Mon Compagnon
  non retirable pour le reste.
- La rémunération des accompagnants peut être revue à la baisse : décision
  dans le chantier documents et coûts.
- **Affiliation de tous les côtés** (2026-12-04) : toute personne peut en
  amener une autre (famille, senior, accompagnant, affilié extérieur), un seul
  niveau, récompenses selon le bénéficiaire (voir section 5 bis).

### Objectifs

- Couvrir tous les écrans existants du front (4 espaces) avec de vraies données.
- Argent juste au franc près, traçable, sans double encaissement.
- Cagnotte de la fratrie et signal précoce dans le premier lot.
- Régie pub prête à vendre, avec un ciblage qui ne peut pas toucher aux
  données de santé.

### Non-objectifs (ce lot)

- Boutique (commandes, stock, livraison) : le journal comptable est prévu
  pour l'accueillir, rien d'autre.
- Livre de vie : lot suivant.
- Fil de contenu / divertissement façon réseau social.
- Connexion Google/Facebook, Pixel Meta : lot pub (lot 2).
- Multi-pays, multi-devise : XOF uniquement.

### Anti-objectifs (échec même si ça marche)

- Une pub ciblée à partir des médicaments, des comptes rendus ou du signal
  précoce.
- Un accompagnant qui vend ou montre de la pub pendant une visite.
- Un senior qui dépense sans que sa famille le sache.
- Un paiement encaissé deux fois, ou une visite payée à l'accompagnant sans
  avoir été réalisée.
- Lire des cookies ou des données d'autres applications (impossible
  techniquement et illégal, loi 2017-20).

### Contraintes

- Conventions du socle : Prisma 7, tables et colonnes en `snake_case`
  (`@map`), ids UUID, un module = controller / service / repository /
  module / dto ; seul le repository touche Prisma.
- Un module ne lit ni n'écrit les tables d'un autre domaine : il passe par le
  service exporté de ce domaine.
- Montants en **entiers XOF** (`Int`), jamais de décimaux.
- Loi béninoise 2017-20 (Code du numérique, APDP) : données de santé =
  données sensibles.
- Budget infra ≈ 50 k FCFA/mois ; équipe de 4. Aucune nouvelle brique
  d'infrastructure hors stockage objet.
- Dépendances nouvelles soumises à accord : `pg-boss` (jobs), un client S3,
  une lib TOTP, le SDK FedaPay ou KkiaPay.

## Approches

| | A. Monolithe modulaire (**retenue**) | B. Cœur + CMS et serveur de pub externes |
|---|---|---|
| Principe | un module NestJS par domaine, un schéma Postgres par domaine, jobs `pg-boss` | Directus/Strapi pour le contenu, Revive Adserver pour la pub |
| Pour | un déploiement, une base à sauvegarder et sécuriser, règles métier au même endroit | interface d'édition rapide |
| Contre | il faut écrire l'admin de la régie | trois systèmes à sécuriser ; le ciblage exige d'exporter des données utilisateurs ; règle « pas de santé dans la pub » invérifiable |

Microservices écartés : coût d'exploitation sans rapport avec le volume du
pilote. Un domaine pourra être extrait plus tard grâce aux frontières de
schéma.

## Section 1 — Découpage en domaines

| Schéma Postgres | Module(s) NestJS | Contenu |
|---|---|---|
| `identity` | users, auth, admin | comptes, rôles, permissions admin, 2FA, sessions |
| `care` | seniors, circles, companions | profil senior, cercle familial, accompagnants, vérifications, disponibilités, médicaments |
| `visits` | plans, visits, wellbeing | formules, abonnements, visites, comptes rendus, photos, signal précoce, avis |
| `billing` | payments, ledger, payouts | paiements, cagnotte, échéances, journal comptable, versements |
| `growth` | referrals | programmes, codes et parrainages, récompenses |
| `ads` | ads | annonceurs, campagnes, créations, statistiques |
| `ops` | notifications, messaging, disputes, audit, consents | notifications, messagerie, litiges, SOS, journal d'audit, consentements |

Prisma : `previewFeatures`/`schemas` multi-schémas (`@@schema("care")`).
Les relations entre schémas restent déclarées pour l'intégrité référentielle ;
la règle « pas d'accès direct » est une règle de code (repository par module).

## Section 2 — Identité, rôles, super admin

- `Role` gagne `SUPER_ADMIN`.
- Un `ADMIN` reçoit des permissions par métier : `OPS` (vérifications,
  visites, alertes), `FINANCE` (paiements, versements, échéances), `ADS`
  (régie), `MODERATION` (photos, avis, litiges), `SUPPORT` (comptes).
- Le `SUPER_ADMIN` a tout, gère les admins et leurs permissions, la
  commission et les formules, et seul il lit le journal d'audit.
- **2FA TOTP obligatoire** pour `ADMIN` et `SUPER_ADMIN` : un admin sans 2FA
  activée ne peut rien faire d'autre que l'activer.
- **Connexion par téléphone** : numéro au format E.164, unique ; code à
  6 chiffres envoyé par SMS, haché en base, valable 5 minutes, 5 essais
  maximum, 3 envois par numéro et par heure. L'e-mail devient optionnel mais
  reste utilisable avec mot de passe. Les admins gardent mot de passe + TOTP.
- `User` gagne `countryCode` (diaspora / local, utilisé par le ciblage pub)
  et `deletedAt` (suppression douce).
- Le senior **peut ne pas avoir de compte** : `SeniorProfile.userId` est
  optionnel. Sans compte, son espace n'existe qu'en « mode visite », sur le
  téléphone de l'accompagnant, pendant une visite en cours.

## Section 3 — Cercle familial et cagnotte

- Un **cercle** par senior (`CareCircle`), créé par un **titulaire** (le proche
  qui inscrit le senior). Membres : proches invités, et le senior s'il a un
  compte.
- Invitation par lien (e-mail ou WhatsApp) : jeton à usage unique, haché,
  expirant à 7 jours.
- Répartition décidée par le titulaire : `EQUAL`, `FIXED` (montant par
  membre), `FREE`.
- **Échéance** (`BillingCycle`) : créée à J-10 du renouvellement ; relances
  J-7, J-3, J-1 aux membres qui n'ont pas payé leur part.
- Le jour J :
  - cagnotte ≥ montant dû → l'abonnement est renouvelé, le surplus reste dans
    la cagnotte pour l'échéance suivante ;
  - sinon → `HOLDER_CALLED` : le titulaire reçoit le reste à payer et a
    **5 jours** ; les visites continuent pendant ces 5 jours ;
  - passé ce délai → abonnement `SUSPENDED`, visites futures annulées ; ce qui
    a été versé reste en crédit dans la cagnotte.
- Le senior qui paie : un achat du senior notifie tous les proches du cercle ;
  le titulaire fixe un **plafond mensuel** (0 = le senior ne peut pas payer).
- N'importe quel membre peut acheter une visite supplémentaire.

## Section 4 — Visites et signal précoce

- `Plan` en base (Standard, Premium…) : prix, visites incluses, rémunération
  accompagnant par visite. Changer un prix = nouvelle formule, jamais
  modification d'une formule souscrite.
- `Visit` : `INCLUDED` (consomme l'abonnement) ou `EXTRA` (payée à l'unité).
  Statuts : `PLANNED → CONFIRMED → IN_PROGRESS → DONE`, ou `CANCELLED`,
  `NO_SHOW`. Début et fin pointés par l'accompagnant (`checkInAt`,
  `checkOutAt`).
- **Annulation tardive** (moins de 24 h avant, délai réglable) :
  - visite incluse : le droit à visite est rendu au cercle (`VisitCredit`),
    utilisable sur une prochaine visite ; visite sup : son montant est rendu
    en crédit ;
  - une **amende** (`lateCancelFeeXof`, réglable, valeur initiale 2 500 FCFA)
    est prélevée sur la cagnotte ; si la cagnotte ne suffit pas, le titulaire
    est appelé comme pour une échéance ;
  - l'amende est **partagée** entre l'accompagnant qui avait bloqué le
    créneau et la plateforme (Eldo) ; part accompagnant réglable
    (`lateCancelCompanionShareXof`, valeur initiale 1 500 FCFA, choix de
    Claude), le reste en revenu plateforme.
- Une visite n'est **payable à l'accompagnant** que si elle est `DONE` avec
  compte rendu et signal précoce remplis.
- **Signal précoce** (`WellbeingCheck`, un par visite) : appétit, humeur,
  mobilité, mémoire, logement, médicaments restants, notés 1 à 3, + case
  « urgent » + note libre (chiffrée).
- Règles d'alerte (`WellbeingAlert`), sans IA :
  - `URGENT` : case cochée → alerte immédiate ;
  - `TWO_DROPS` : un indicateur baisse deux visites de suite ;
  - `SHARP_DROP` : un indicateur perd 2 points d'une visite à l'autre.
  Destinataires : proches du cercle ayant le droit de voir le signal, équipe
  `OPS`. Statuts : `OPEN → ACKNOWLEDGED → RESOLVED`.
- Accès selon la formule : **Standard** voit le dernier état ; **Premium**
  voit l'historique et reçoit les alertes `TWO_DROPS` / `SHARP_DROP`.
  `URGENT` part toujours, quelle que soit la formule (sécurité avant revenu).
- Le signal n'existe que si un consentement `WELLBEING` est actif pour le
  senior.

## Section 5 — Argent

- **Paiement entrant** (`Payment`) : FedaPay ou KkiaPay (Mobile Money MTN,
  Moov, et carte). `idempotencyKey` unique côté client, `providerRef` unique
  côté prestataire ; un paiement n'est `SUCCEEDED` qu'après webhook signé
  **et** vérification auprès de l'API du prestataire.
- Objet du paiement (`purpose`) : `POT_CONTRIBUTION`, `HOLDER_TOP_UP`,
  `EXTRA_VISIT`, `AD_CAMPAIGN` ; plus tard `ORDER`.
- **Journal en double écriture** : chaque événement financier est une
  `LedgerTransaction` dont les `LedgerEntry` s'annulent (somme = 0). Comptes
  (`LedgerAccount`) : prestataire de paiement (encaissements en transit),
  cagnotte de chaque cercle, dette envers chaque accompagnant, revenu
  plateforme (abonnements, visites sup, pub), frais prestataire.
- Exemple, renouvellement Standard : cagnotte −22 000 ; revenu plateforme
  +12 000 ; dette accompagnant(s) +10 000 au fil des visites réalisées.
- Les soldes se calculent depuis le journal ; aucune colonne « solde » qu'on
  modifierait à la main.
- **Wallet (Eldo : option mixte)** : le Mobile Money sert à entrer et sortir ;
  chez Mon Compagnon, un **solde non retirable** par cercle (cagnotte +
  avoirs : visites rendues, surplus, remboursements en avoir), utilisable
  uniquement sur nos services. Pas de retrait vers Mobile Money pour les
  familles (sinon émission de monnaie électronique, agrément BCEAO). Côté
  accompagnant, le solde est un affichage de la dette ; le versement réel est
  le lot hebdomadaire. Statut juridique de l'avoir à faire confirmer par un
  juriste avant lancement.
- **Rémunération accompagnant** : portée par chaque formule
  (`companionFeeXof`), donc révisable sans changer le schéma ; le montant est
  décidé dans le chantier documents et coûts.
- **Versements aux accompagnants** (`Payout`) : lot hebdomadaire des visites
  payables, validé par un admin `FINANCE`, versé en Mobile Money.
- Commission plateforme : portée par la formule (prix − rémunération
  accompagnant) et par un réglage `extraVisitPlatformFeeXof` pour les visites
  sup, modifiable par le super admin.

## Section 5 bis — Affiliation (décidée le 2026-12-04)

- **Qui parraine** : tout compte (famille, senior, accompagnant) et un
  nouveau rôle `AFFILIATE` (pharmacie, paroisse, association de la diaspora,
  influenceur), inscrit par téléphone comme les autres. L'équipe crée aussi
  des **codes de campagne** (`EGLISE-AKPAKPA`) sans propriétaire.
- **Code et lien** : un code personnel par compte, lien `/?ref=CODE` gardé
  30 jours dans le navigateur, rattaché à l'inscription. **Premier parrain
  gagnant, définitif** : une personne n'a qu'un parrain (`Referral.referredId`
  unique). Un code invalide n'empêche jamais l'inscription.
- **Un seul niveau** : le parrain du parrain ne touche rien (pas de
  cascade, assimilable à une vente pyramidale).
- **Récompenses selon le bénéficiaire** :
  - famille ou senior : **avoir non retirable** sur la cagnotte (contrainte
    BCEAO du wallet mixte) ;
  - accompagnant : **prime en argent** ajoutée au versement hebdomadaire ;
  - affilié : **commission** en pourcentage des premiers mois payés, versée
    en Mobile Money ;
  - la personne amenée : **remise de bienvenue** (parrainage double).
- **Déclencheurs** (rien à l'inscription) : famille amenée → premier paiement
  réussi **et** première visite `DONE` ; accompagnant amené → `VERIFIED` puis
  5 visites `DONE`. Puis **14 jours de rétention** avant disponibilité.
- **Garde-fous** : pas d'auto-parrainage (même personne, même cercle), plafond
  mensuel par parrain, gros montants validés par un admin `MARKETING`
  (nouvelle permission).
- **Montants en base** : `ReferralProgram` versionné comme `Plan` (on crée un
  nouveau programme, on ne modifie pas un programme utilisé) ; valeurs
  décidées dans le chantier coûts.
- **Comptabilité** : chaque récompense passe par le journal (avoir sur
  `CIRCLE_POT`, dette `AFFILIATE_PAYABLE` / `COMPANION_PAYABLE`, contrepartie
  sur un compte `MARKETING_EXPENSE`).
- **Découpage** : modèles, codes et capture à l'inscription en **1c** ;
  qualification, récompenses, journal et versements en **1d**.
- Schéma Postgres `growth` : `ReferralProgram`, `ReferralCode`, `Referral`,
  `ReferralReward`.

## Section 6 — Régie publicitaire (lot 2)

- Annonceurs gérés par l'équipe `ADS` (pas de compte annonceur au pilote).
- `Campaign` : espaces visés (`FAMILY`, `SENIOR`, `COMPANION`), villes,
  audience (`DIASPORA`, `LOCAL`, `ALL`), langues, dates, tarification
  (`FLAT` forfait ou `CPM` pour 1 000 affichages), budget.
- **Le ciblage ne peut porter que sur ces champs** : le schéma n'a aucune
  relation entre `ads` et les données de santé, et le service de diffusion ne
  reçoit que espace, ville, pays, langue.
- Validation obligatoire par un admin `ADS` avant diffusion ; catégories
  interdites : médicaments et soins, crédit, jeux d'argent, religion,
  politique.
- **Mode visite** : aucune bannière ; seul un `SPONSORED_CARD` explicitement
  marqué « offert par » peut apparaître.
- Statistiques agrégées par jour, création et espace (`AdStatDaily`) : pas
  de trace individuelle des affichages.
- Codes promo et liens tracés par création pour prouver l'effet aux
  annonceurs.

## Section 7 — Sécurité et conformité

- Chiffrement applicatif (AES-256-GCM, clé hors base) des champs sensibles :
  adresse, allergies, notes, médicaments, textes des comptes rendus, note du
  signal précoce, numéros Mobile Money. Colonnes suffixées `Enc`, type `Bytes`.
- Les notes 1 à 3 du signal précoce restent en clair (calcul des tendances),
  dans une table à accès restreint, chaque lecture journalisée.
- Pièces d'identité et photos : stockage objet privé, URL signées courtes,
  jamais d'URL publique.
- `Consent` horodaté, révocable : `PHOTOS`, `WELLBEING`, `AD_TARGETING`,
  `MARKETING_PIXEL`, `SENIOR_PURCHASES`.
- `AuditLog` en ajout seul (l'utilisateur Postgres de l'app n'a pas
  `UPDATE`/`DELETE` dessus) : actions admin, lectures de données de santé,
  mouvements d'argent manuels.
- Export et effacement des données sur demande ; l'effacement anonymise les
  écritures comptables au lieu de les supprimer.
- Limitation de débit sur auth, paiements, invitations.

## Section 8 — Schéma proposé

Résumé des modèles ajoutés ou modifiés (`@map` snake_case et `@@schema`
omis pour la lisibilité, ils suivent la convention du socle).

```prisma
// ---------- identity ----------
enum Role { FAMILY SENIOR COMPANION ADMIN SUPER_ADMIN }
enum AdminPermission { OPS FINANCE ADS MODERATION SUPPORT }

model User {
  // existing fields…; email becomes optional, phone required
  email         String?   @unique
  phone         String    @unique // E.164
  phoneVerifiedAt DateTime?
  countryCode   String?   // ISO 3166-1 alpha-2
  totpSecretEnc Bytes?
  totpEnabledAt DateTime?
  deletedAt     DateTime?
  adminGrants   AdminGrant[]
}

model AdminGrant {
  id         String          @id @default(uuid()) @db.Uuid
  userId     String          @db.Uuid
  permission AdminPermission
  grantedBy  String          @db.Uuid
  createdAt  DateTime        @default(now())
  @@unique([userId, permission])
}

model OtpChallenge {
  id         String    @id @default(uuid()) @db.Uuid
  phone      String
  codeHash   String
  attempts   Int       @default(0)
  expiresAt  DateTime
  consumedAt DateTime?
  createdAt  DateTime  @default(now())
  @@index([phone, createdAt])
}

// ---------- care ----------
model SeniorProfile {
  id                String    @id @default(uuid()) @db.Uuid
  userId            String?   @unique @db.Uuid   // null: no own account
  firstName         String
  lastName          String
  birthYear         Int?
  city              String
  district          String?
  addressEnc        Bytes?
  language          String    @default("fr")
  allergiesEnc      Bytes?
  notesEnc          Bytes?
  emergencyName     String?
  emergencyPhone    String?
  monthlySpendCapXof Int      @default(0)
  deletedAt         DateTime?
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt
}

enum ShareMode { EQUAL FIXED FREE }
enum CircleRole { HOLDER MEMBER SENIOR }
enum MemberStatus { INVITED ACTIVE LEFT }

model CareCircle {
  id        String    @id @default(uuid()) @db.Uuid
  seniorId  String    @unique @db.Uuid
  holderId  String    @db.Uuid
  shareMode ShareMode @default(EQUAL)
  createdAt DateTime  @default(now())
}

model CircleMember {
  id             String       @id @default(uuid()) @db.Uuid
  circleId       String       @db.Uuid
  userId         String       @db.Uuid
  role           CircleRole
  status         MemberStatus @default(ACTIVE)
  fixedShareXof  Int?
  canSeeWellbeing Boolean     @default(true)
  joinedAt       DateTime     @default(now())
  @@unique([circleId, userId])
}

model CircleInvitation {
  id         String    @id @default(uuid()) @db.Uuid
  circleId   String    @db.Uuid
  invitedBy  String    @db.Uuid
  contact    String    // e-mail or phone
  tokenHash  String    @unique
  expiresAt  DateTime
  acceptedAt DateTime?
  revokedAt  DateTime?
}

enum VerificationStatus { INCOMPLETE PENDING VERIFIED REJECTED SUSPENDED }
enum DocumentType { ID_CARD CRIMINAL_RECORD PROOF_OF_ADDRESS PHOTO OTHER }
enum DocumentStatus { RECEIVED ACCEPTED REJECTED }

model CompanionProfile {
  id                 String             @id @default(uuid()) @db.Uuid
  userId             String             @unique @db.Uuid
  city               String
  district           String?
  languages          String[]
  bio                String?
  momoNumberEnc      Bytes?
  momoOperator       String?
  verificationStatus VerificationStatus @default(INCOMPLETE)
  verifiedAt         DateTime?
  createdAt          DateTime           @default(now())
  updatedAt          DateTime           @updatedAt
}

model VerificationDocument {
  id          String         @id @default(uuid()) @db.Uuid
  companionId String         @db.Uuid
  type        DocumentType
  storageKey  String
  status      DocumentStatus @default(RECEIVED)
  reviewedBy  String?        @db.Uuid
  reviewedAt  DateTime?
  rejectReason String?
  createdAt   DateTime       @default(now())
}

model AvailabilitySlot {
  id          String @id @default(uuid()) @db.Uuid
  companionId String @db.Uuid
  weekday     Int    // 1 = Monday … 7 = Sunday
  startMin    Int    // minutes since midnight
  endMin      Int
}

model Medication {
  id              String    @id @default(uuid()) @db.Uuid
  seniorId        String    @db.Uuid
  nameEnc         Bytes
  instructionsEnc Bytes?
  times           String[]  // "HH:MM"
  active          Boolean   @default(true)
  createdAt       DateTime  @default(now())
}

// ---------- visits ----------
enum SubscriptionStatus { ACTIVE HOLDER_CALLED SUSPENDED CANCELLED }
enum VisitKind { INCLUDED EXTRA }
enum VisitStatus { PLANNED CONFIRMED IN_PROGRESS DONE CANCELLED NO_SHOW }

model Plan {
  id                 String  @id @default(uuid()) @db.Uuid
  code               String  @unique   // STANDARD_2026, PREMIUM_2026…
  name               String
  priceXof           Int
  visitsIncluded     Int
  visitMinutes       Int     @default(120)
  companionFeeXof    Int     // per visit
  wellbeingHistory   Boolean @default(false)
  active             Boolean @default(true)
}

model Subscription {
  id                 String             @id @default(uuid()) @db.Uuid
  seniorId           String             @unique @db.Uuid
  circleId           String             @db.Uuid
  planId             String             @db.Uuid
  status             SubscriptionStatus @default(ACTIVE)
  currentPeriodStart DateTime
  currentPeriodEnd   DateTime
  createdAt          DateTime           @default(now())
  updatedAt          DateTime           @updatedAt
}

model Visit {
  id             String      @id @default(uuid()) @db.Uuid
  seniorId       String      @db.Uuid
  companionId    String?     @db.Uuid
  subscriptionId String?     @db.Uuid
  kind           VisitKind
  status         VisitStatus @default(PLANNED)
  scheduledStart DateTime
  scheduledEnd   DateTime
  activity       String?
  checkInAt      DateTime?
  checkOutAt     DateTime?
  cancelledBy    String?     @db.Uuid
  cancelReason   String?
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt
  @@index([companionId, scheduledStart])
  @@index([seniorId, scheduledStart])
}

model VisitCredit {
  id            String    @id @default(uuid()) @db.Uuid
  circleId      String    @db.Uuid
  sourceVisitId String    @unique @db.Uuid // the late-cancelled visit
  usedByVisitId String?   @unique @db.Uuid
  expiresAt     DateTime? // policy to decide in the plan
  createdAt     DateTime  @default(now())
}

model VisitReport {
  id        String   @id @default(uuid()) @db.Uuid
  visitId   String   @unique @db.Uuid
  textEnc   Bytes
  createdAt DateTime @default(now())
}

model VisitPhoto {
  id         String   @id @default(uuid()) @db.Uuid
  visitId    String   @db.Uuid
  storageKey String
  hiddenAt   DateTime? // moderation
  createdAt  DateTime @default(now())
}

model WellbeingCheck {
  id        String   @id @default(uuid()) @db.Uuid
  visitId   String   @unique @db.Uuid
  seniorId  String   @db.Uuid
  appetite  Int      // 1..3, CHECK constraint in migration
  mood      Int
  mobility  Int
  memory    Int
  home      Int
  medsStock Int
  urgent    Boolean  @default(false)
  noteEnc   Bytes?
  createdAt DateTime @default(now())
  @@index([seniorId, createdAt])
}

enum AlertRule { URGENT TWO_DROPS SHARP_DROP }
enum AlertStatus { OPEN ACKNOWLEDGED RESOLVED }

model WellbeingAlert {
  id             String      @id @default(uuid()) @db.Uuid
  seniorId       String      @db.Uuid
  checkId        String      @db.Uuid
  indicator      String?     // null for URGENT
  rule           AlertRule
  status         AlertStatus @default(OPEN)
  handledBy      String?     @db.Uuid
  resolutionNote String?
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt
}

model VisitReview {
  id        String   @id @default(uuid()) @db.Uuid
  visitId   String   @unique @db.Uuid
  authorId  String   @db.Uuid
  stars     Int      // 1..5
  comment   String?
  hiddenAt  DateTime?
  createdAt DateTime @default(now())
}

// ---------- billing ----------
enum PaymentProvider { FEDAPAY KKIAPAY }
enum PaymentPurpose { POT_CONTRIBUTION HOLDER_TOP_UP EXTRA_VISIT AD_CAMPAIGN }
enum PaymentStatus { PENDING SUCCEEDED FAILED REFUNDED }
enum CycleStatus { OPEN FUNDED HOLDER_CALLED PAID DEFAULTED }

model BillingCycle {
  id               String      @id @default(uuid()) @db.Uuid
  subscriptionId   String      @db.Uuid
  periodStart      DateTime
  periodEnd        DateTime
  amountDueXof     Int
  dueAt            DateTime
  holderDeadlineAt DateTime?
  status           CycleStatus @default(OPEN)
  createdAt        DateTime    @default(now())
  @@unique([subscriptionId, periodStart])
}

model Payment {
  id             String          @id @default(uuid()) @db.Uuid
  payerId        String          @db.Uuid
  purpose        PaymentPurpose
  amountXof      Int
  provider       PaymentProvider
  providerRef    String?         @unique
  idempotencyKey String          @unique
  status         PaymentStatus   @default(PENDING)
  circleId       String?         @db.Uuid
  cycleId        String?         @db.Uuid
  visitId        String?         @db.Uuid
  campaignId     String?         @db.Uuid
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
}

// CIRCLE_POT holds contributions and credits (non-withdrawable balance).
enum LedgerAccountType { PSP_CLEARING CIRCLE_POT COMPANION_PAYABLE PLATFORM_REVENUE PSP_FEES }

model LedgerAccount {
  id      String            @id @default(uuid()) @db.Uuid
  type    LedgerAccountType
  ownerId String?           @db.Uuid // circle or companion
  @@unique([type, ownerId])
}

model LedgerTransaction {
  id          String   @id @default(uuid()) @db.Uuid
  kind        String   // RENEWAL, CONTRIBUTION, VISIT_EARNED, PAYOUT…
  referenceId String?  @db.Uuid
  createdBy   String?  @db.Uuid // admin for manual entries
  createdAt   DateTime @default(now())
}

model LedgerEntry {
  id            String @id @default(uuid()) @db.Uuid
  transactionId String @db.Uuid
  accountId     String @db.Uuid
  amountXof     Int    // signed; entries of a transaction sum to 0
  @@index([accountId])
}

enum PayoutStatus { DRAFT APPROVED SENT FAILED }

model Payout {
  id          String       @id @default(uuid()) @db.Uuid
  companionId String       @db.Uuid
  periodStart DateTime
  periodEnd   DateTime
  amountXof   Int
  visitIds    String[]     @db.Uuid
  status      PayoutStatus @default(DRAFT)
  approvedBy  String?      @db.Uuid
  providerRef String?      @unique
  createdAt   DateTime     @default(now())
}

model PlatformSetting {
  key       String   @id
  value     Json
  updatedBy String   @db.Uuid
  updatedAt DateTime @updatedAt
}

// ---------- ads (lot 2) ----------
enum AdSpace { FAMILY SENIOR COMPANION }
enum Audience { DIASPORA LOCAL ALL }
enum Pricing { FLAT CPM }
enum CampaignStatus { DRAFT PENDING_REVIEW APPROVED REJECTED RUNNING PAUSED ENDED }
enum CreativeFormat { BANNER SPONSORED_CARD }

model Advertiser {
  id        String   @id @default(uuid()) @db.Uuid
  name      String
  category  String
  contact   String
  active    Boolean  @default(true)
  createdAt DateTime @default(now())
}

model Campaign {
  id           String         @id @default(uuid()) @db.Uuid
  advertiserId String         @db.Uuid
  name         String
  spaces       AdSpace[]
  cities       String[]
  audience     Audience       @default(ALL)
  languages    String[]
  pricing      Pricing
  budgetXof    Int
  cpmXof       Int?
  startsAt     DateTime
  endsAt       DateTime
  status       CampaignStatus @default(DRAFT)
  reviewedBy   String?        @db.Uuid
  rejectReason String?
  createdAt    DateTime       @default(now())
}

model Creative {
  id         String         @id @default(uuid()) @db.Uuid
  campaignId String         @db.Uuid
  format     CreativeFormat
  title      String
  body       String?
  imageKey   String?
  targetUrl  String?
  promoCode  String?
}

model AdStatDaily {
  creativeId  String   @db.Uuid
  day         DateTime @db.Date
  space       AdSpace
  impressions Int      @default(0)
  clicks      Int      @default(0)
  @@id([creativeId, day, space])
}

// ---------- ops ----------
enum ConsentType { PHOTOS WELLBEING AD_TARGETING MARKETING_PIXEL SENIOR_PURCHASES }

model Consent {
  id        String      @id @default(uuid()) @db.Uuid
  subjectId String      @db.Uuid // user or senior profile
  type      ConsentType
  grantedBy String      @db.Uuid
  grantedAt DateTime    @default(now())
  revokedAt DateTime?
  @@index([subjectId, type])
}

model Notification {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @db.Uuid
  type      String
  payload   Json
  readAt    DateTime?
  createdAt DateTime  @default(now())
  @@index([userId, createdAt])
}

model Conversation {
  id        String   @id @default(uuid()) @db.Uuid
  seniorId  String?  @db.Uuid
  createdAt DateTime @default(now())
}

model ConversationMember {
  conversationId String    @db.Uuid
  userId         String    @db.Uuid
  lastReadAt     DateTime?
  @@id([conversationId, userId])
}

model Message {
  id             String   @id @default(uuid()) @db.Uuid
  conversationId String   @db.Uuid
  authorId       String   @db.Uuid
  body           String
  createdAt      DateTime @default(now())
  @@index([conversationId, createdAt])
}

enum DisputeStatus { OPEN RESOLVED }

model Dispute {
  id          String        @id @default(uuid()) @db.Uuid
  visitId     String?       @db.Uuid
  openedBy    String        @db.Uuid
  title       String
  description String
  status      DisputeStatus @default(OPEN)
  resolvedBy  String?       @db.Uuid
  resolution  String?
  createdAt   DateTime      @default(now())
}

model SosAlert {
  id          String    @id @default(uuid()) @db.Uuid
  seniorId    String    @db.Uuid
  raisedBy    String    @db.Uuid
  handledBy   String?   @db.Uuid
  createdAt   DateTime  @default(now())
  resolvedAt  DateTime?
}

model AuditLog {
  id        BigInt   @id @default(autoincrement())
  actorId   String?  @db.Uuid
  action    String
  entity    String
  entityId  String?
  ip        String?
  metadata  Json?
  createdAt DateTime @default(now())
  @@index([entity, entityId])
}
```

## Section 9 — Lots

1. **Lot 1, pilote** : identity (super admin, permissions, 2FA), care,
   visits + signal précoce, billing + cagnotte (FedaPay **ou** KkiaPay, un
   seul au départ), ops. Branchement du front domaine par domaine.
2. **Lot 2, revenus** : régie pub, consentements marketing, Pixel Meta,
   connexion Google/Facebook.
3. **Lot 3** : livre de vie, puis boutique (commandes, livraison par
   l'accompagnant hors temps de visite).

Chaque lot a son propre plan ; chaque module son propre cycle de tests.

## Chantier séparé — documents et coûts

Après validation de ce document : nouvelles versions du Business Model Canvas
et du modèle financier 36 mois dans `mon compagnon/docs-projet/`
(originaux conservés), intégrant cagnotte, signal précoce (argument Premium),
régie pub, boutique, et les coûts nouveaux (stockage objet, SMS/WhatsApp,
frais Mobile Money, 2FA).

## Choix laissés au constructeur / pris par Claude

- Durées (J-10, relances, 5 jours, 7 jours d'invitation) : réglages en
  `PlatformSetting`, valeurs initiales ci-dessus.
- Versements hebdomadaires validés par un admin `FINANCE`.
- Surplus de cagnotte reporté à l'échéance suivante ; crédit conservé en cas
  de suspension.
- Notes du signal précoce en clair dans une table restreinte (tendances).
- Statistiques pub agrégées par jour, sans suivi individuel.
- Choix FedaPay vs KkiaPay : comparaison des frais au moment du plan.
- Part accompagnant de l'amende d'annulation : 1 500 FCFA sur 2 500.
- Durée de validité d'un crédit de visite : à fixer dans le plan.
