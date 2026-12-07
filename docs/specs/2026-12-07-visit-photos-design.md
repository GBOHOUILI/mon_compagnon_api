# Photos de visite

Date : 2026-12-07 · Statut : validé par Eldo (option A, conversation du 2026-12-07)

## Intention

Donner à la famille qui paie depuis l'étranger la preuve la plus forte qu'une
visite a eu lieu et que son proche va bien : des photos jointes au
compte-rendu. Le site public ne les promet plus depuis le 2026-12-07 ; elles
pourront y revenir une fois ce lot livré.

## Buts, non-buts, à éviter

- Buts : l'accompagnant joint jusqu'à 5 photos à une visite en cours ; le
  cercle les voit avec le compte-rendu ; rien ne sort sans le consentement
  « Photos » du senior.
- Non-buts : vidéo, galerie par senior, téléchargement groupé, partage hors
  de l'application, retouche, miniatures, modération automatique.
- À éviter : qu'une photo ratée empêche de terminer la visite (donc de
  rémunérer l'accompagnant) ; un lien public vers une photo ; une photo qui
  reste après le retrait du consentement.

## Existant réutilisé

- `FileStorage` (`put/get/delete`, local chiffré ou S3) et `detectFileType`
  (type lu sur les premiers octets), `MAX_UPLOAD_BYTES` = 5 Mo, déjà utilisés
  pour les documents de vérification (`FileInterceptor('file')`).
- Consentement `PHOTOS` : présent dans `ConsentType` et `SENIOR_CONSENTS`
  (accordé ou retiré par le titulaire ou le senior), lu nulle part.
- `GET /visits/:id/report` : contrôle d'accès au compte-rendu et audit
  `visit.report.read`.
- Front : `UploadZone` (zone de dépôt qui n'envoie rien).

## Approches

A. **Une photo par envoi pendant la visite (retenue)** : chaque photo est une
requête ; une photo ratée se renvoie seule et la fin de visite ne dépend
jamais des photos. B. Photos envoyées avec le compte-rendu : un seul envoi,
mais tout échoue sur une mauvaise connexion et la rémunération dépendrait de
l'envoi. C. Envoi direct vers S3 : pas de contrôle du fichier côté serveur,
impossible avec le stockage local.

## Design

### Règles

- Seul l'accompagnant de la visite envoie ou retire une photo, et seulement
  tant que la visite est `IN_PROGRESS`.
- Envoi refusé sans consentement `PHOTOS` actif du senior.
- JPEG ou PNG (premiers octets), 5 Mo au plus, 5 photos par visite au plus.
- Lecture : toute personne qui peut lire le compte-rendu de la visite
  (mêmes règles que `GET /visits/:id/report`), et l'accompagnant pour ses
  propres visites. Les photos sont servies par l'API après ce contrôle,
  jamais par une URL publique ni mises en cache partagé.
- Retrait du consentement `PHOTOS` : toutes les photos du senior sont
  supprimées (fichiers et lignes), pas masquées.
- Le navigateur réduit chaque photo à 1 600 px de grand côté et la réencode
  en JPEG avant l'envoi (canvas, sans dépendance) : elle passe sous 5 Mo et
  perd ses métadonnées, dont le GPS.

### Données

Table `visits.visit_photos` : `id`, `visit_id` (→ visits, index),
`storage_key`, `content_type`, `size_bytes`, `created_at`. Clé de stockage
`visits/<visitId>/<uuid>`. Aucune autre modification de schéma.

### API

| Route | Qui | Réponse |
|---|---|---|
| `POST /visits/:id/photos` (multipart `file`) | accompagnant de la visite | 201 `{ id, createdAt }` |
| `DELETE /visits/:id/photos/:photoId` | accompagnant de la visite | 204 |
| `GET /visits/:id/photos/:photoId` | lecteurs du compte-rendu, accompagnant de la visite | le fichier, `Cache-Control: private, no-store` |

Erreurs : 404 visite ou photo inconnue ou pas la sienne ; 409
`Visit is not in progress` ; 409 `No photo consent` ; 409
`Too many photos` ; 400 `File must be a JPEG or PNG` ; 413 au-delà de 5 Mo.

`GET /visits/:id/report` gagne `photos: { id, createdAt }[]`. Les visites de
l'accompagnant (`GET /companions/me/visits`) gagnent `photoConsent: boolean`
et, pour une visite en cours, `photos: { id }[]`.

### Front

- Écran de fin de visite de l'accompagnant : `UploadZone` envoie réellement
  (réduction, envoi une par une, état par photo, retrait) ; sans
  consentement, la zone est remplacée par « Le senior n'a pas autorisé les
  photos ».
- Compte-rendu côté famille et senior : les photos sous le texte, ouvertes
  en grand au clic.
- Réglage du consentement « Photos » : s'il n'est pas déjà affiché à côté du
  consentement bien-être, il l'est ; le retrait prévient que les photos
  existantes seront supprimées.

## Mes choix

Pas de photo après la fin de visite ; une seule taille (pas de miniature
serveur) ; suppression au retrait du consentement ; la lecture d'une photo
n'ajoute pas de ligne d'audit (celle du compte-rendu suffit) ; les
métadonnées ne sont retirées que par le navigateur — un envoi qui contourne
le site les garde, les retirer côté serveur demanderait une bibliothèque
d'images.

## Laissé au plan

Découpage en tâches, noms des fichiers, forme exacte de l'affichage en grand,
nettoyage des fichiers orphelins si la base échoue après l'écriture (même
approche que les documents : suppression du fichier en cas d'erreur).

## Hors périmètre

Messagerie, remise des photos sur le site public, purge automatique après une
durée, export des photos avec les données du senior.
