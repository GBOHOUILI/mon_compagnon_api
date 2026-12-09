# Notifications par e-mail

Date : 2026-12-09 · Statut : design validé dans son principe par Eldo (e-mail
d'abord, SMS plus tard) ; **implémentation reportée** jusqu'au budget d'un
service d'envoi.

## Intention

Une famille qui vit à Paris ou à Montréal n'ouvre pas l'application tous les
jours. Sans notification, un message de l'accompagnant, une alerte de
bien-être ou un compte-rendu attendent qu'elle pense à venir voir. L'e-mail
est le canal le moins cher pour la prévenir ; le SMS viendra ensuite pour ceux
qui n'ont pas d'e-mail (seniors, une partie des accompagnants).

## Buts, non-buts, à éviter

- Buts : prévenir par e-mail des événements qui demandent une action ou
  rassurent ; laisser chacun choisir ce qu'il reçoit ; ne rien perdre si
  l'envoi échoue.
- Non-buts : SMS, notifications push, cloche dans l'application (elle pourra
  lire la même table plus tard), e-mails marketing, lettre d'information.
- À éviter : une donnée de santé ou le texte d'un message dans un e-mail
  (une boîte mail se partage, se pirate, se transfère) ; un e-mail par
  message envoyé dans un fil actif ; un envoi vers une adresse jamais
  vérifiée ; qu'une panne du service d'envoi bloque une visite, un paiement
  ou un message.

## Événements

| Événement                           | Qui reçoit                                                                 | Quand                                                                         | Contenu (jamais de détail de santé)                              |
| ----------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Nouveau message dans un fil         | membres du fil sauf l'auteur                                               | 15 min après le premier message non lu, au plus 1 e-mail par fil et par heure | « Nouveau message de Julienne dans le fil de Mme Adjovi » + lien |
| Alerte de bien-être (visite)        | membres du cercle avec accès au signal                                     | tout de suite                                                                 | « Une alerte a été signalée pour Mme Adjovi » + lien             |
| Signalement d'urgence par le cercle | autres membres du cercle, et `contact@zerotoone.bj` pour l'équipe          | tout de suite                                                                 | qui a signalé, pour quel senior, + lien                          |
| Compte-rendu de visite disponible   | membres du cercle                                                          | à la fin de la visite                                                         | « Le compte-rendu de la visite du 10 décembre est prêt »         |
| Visite acceptée, refusée ou annulée | titulaire et membre qui a réservé ; accompagnant si annulée par la famille | tout de suite                                                                 | date, heure, nom de l'accompagnant                               |

Les alertes et l'urgence partent même si la personne a coupé les autres
catégories : seule l'adresse manquante ou non vérifiée les empêche.

## Adresse e-mail

- Aujourd'hui l'e-mail est facultatif à l'inscription et jamais vérifié ; il
  n'existe pas de page pour le modifier.
- Ajout : `PATCH /users/me/email` (enregistre l'adresse comme non vérifiée et
  envoie un lien), `POST /users/me/email/verify` (jeton à usage unique,
  24 h, seule l'empreinte est stockée, comme les invitations). Une adresse
  non vérifiée ne reçoit rien d'autre que le lien de vérification.
- Front : carte « E-mail et notifications » dans les profils famille et
  accompagnant (adresse, état « vérifiée / en attente », renvoyer le lien,
  choix des catégories). Le senior n'a pas cette carte dans un premier temps.

## Préférences

- Catégories : `MESSAGES`, `REPORTS`, `VISITS` (désactivables) ; `ALERTS`
  (toujours envoyée, voir plus haut).
- Tout est activé par défaut une fois l'adresse vérifiée.
- Chaque e-mail porte un lien « Ne plus recevoir ce type d'e-mail » (jeton
  signé, sans connexion), qui coupe la catégorie.

## Architecture

- **Boîte d'envoi en base** (`ops.notifications`) : destinataire, catégorie,
  type, identifiants utiles (senior, visite, fil), état (`PENDING`, `SENT`,
  `FAILED`, `SKIPPED`), tentatives, date d'envoi. L'événement métier écrit la
  ligne dans sa propre transaction : si l'envoi échoue, rien n'est perdu et
  l'action de l'utilisateur n'est jamais bloquée.
- **Envoi** par une tâche pg-boss, comme la facturation (`JobsModule`) :
  toutes les minutes, elle prend les lignes dues, construit l'e-mail et
  l'envoie ; 5 tentatives espacées, puis `FAILED`.
- **Regroupement des messages** : la ligne d'un nouveau message est créée
  avec une date d'envoi à +15 min ; au moment d'envoyer, si le destinataire
  a lu le fil entre-temps, la ligne passe en `SKIPPED`.
- **Envoyeur** : interface `MailSender` sur le modèle de `SmsSender`, avec
  `ConsoleMailSender` (dev, affiche dans les logs), `MemoryMailSender`
  (tests) et un adaptateur pour le service retenu, choisi par
  `MAIL_PROVIDER`. Tout le lot peut donc être construit et testé avant de
  payer un service.
- **Modèles d'e-mail** : texte simple + HTML sobre aux couleurs de la
  marque, en français, générés dans l'API sans dépendance de templating.
- Module `notifications` (controller, service, repository, dto) ; les autres
  modules appellent `NotificationsService.queue(...)` et ne connaissent pas
  l'envoi.

## Prérequis hors code

- Choisir le service d'envoi (Brevo, Resend, Amazon SES, Mailjet…) : la
  plupart ont une offre gratuite limitée, à comparer au moment du choix
  (volume, hébergement des données, prix au-delà).
- Configurer le domaine expéditeur (enregistrements SPF, DKIM, DMARC) pour
  que les e-mails n'arrivent pas en indésirables.
- Mettre à jour la politique de confidentialité : e-mail utilisé pour les
  notifications, service d'envoi comme sous-traitant.

## Approches écartées

- **Envoi direct au moment de l'événement** : plus simple, mais un service
  lent ou en panne ralentit ou fait échouer l'envoi d'un message ou la fin
  d'une visite, et les e-mails ratés sont perdus.
- **Contenu complet dans l'e-mail** (texte du message, détail de l'alerte) :
  plus pratique à lire, mais fait sortir des données de santé et des échanges
  privés de la plateforme.

## Laissé au plan

Découpage en tâches, texte exact de chaque e-mail, réglages ajustables par
le super admin (délai de regroupement), page admin des envois en échec.

## Ordre de construction proposé, le moment venu

1. Adresse e-mail et vérification (utile même sans notification).
2. Boîte d'envoi, tâche d'envoi, `ConsoleMailSender`, alertes et urgence.
3. Messages (regroupement), comptes-rendus, visites, préférences.
4. Branchement du service retenu et configuration du domaine.
