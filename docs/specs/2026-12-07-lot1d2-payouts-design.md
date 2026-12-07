# Lot 1d-2 — « Décaisser » : versements et récompenses de parrainage

Date : 2026-12-07 · Statut : à valider par Eldo
Spec parente : `2026-12-04-domain-model-design.md` (sections 5 et 5 bis).
Lot précédent : `docs/plans/2026-12-05-lot1d1-billing.md` (encaisser), fusionné.

## Intention

Le lot 1d-1 fait entrer l'argent (cagnotte, cycles, visites en plus). Ce lot
le fait sortir correctement : chaque visite faite crée une dette envers
l'accompagnant, la finance la règle chaque semaine, et le parrainage produit
enfin ses récompenses. Sans ce lot, un accompagnant n'a aucune trace de ce
qu'on lui doit et les montants de parrainage saisis par Eldo ne servent à rien.

## Objectifs

- Une dette exacte par accompagnant et par affilié, lue dans le journal.
- Un versement hebdomadaire préparé par le système, validé et tracé par la
  finance, payé à la main en Mobile Money.
- Des récompenses de parrainage qualifiées, retenues 14 jours, puis versées
  selon le bénéficiaire (avoir, prime, commission).
- Des écrans réels à la place des données fictives : gains de l'accompagnant,
  versements et récompenses côté admin, commissions côté partenaire.

## Hors périmètre

- Décaissement automatique par un prestataire (voir Approches).
- Reprise d'une récompense déjà versée (clawback), litiges, reçus PDF,
  fiscalité des primes.
- Les points mineurs reportés du lot 1d-1 et les alertes Dependabot.
- Retrait de la cagnotte par une famille : jamais (BCEAO).

## Ce qu'il ne faut surtout pas produire

- Une dette payée deux fois (deux versements pour les mêmes écritures, ou un
  versement « envoyé » enregistré deux fois).
- Une récompense créée deux fois pour le même fait (même parrainage, même
  cycle), ou versée avant la fin de la rétention.
- Un versement marqué « envoyé » sans référence de l'opérateur.
- Un montant fixé par le code : tous les montants viennent des formules, des
  programmes et des réglages qu'Eldo saisit.

## Contraintes

- Règles du projet inchangées : un module par domaine (controller, service,
  repository, module, dto), seuls les repositories touchent Prisma, montants
  entiers en FCFA, pas de nouvelle dépendance.
- Journal du lot 1d-1 : écritures équilibrées, solde = somme des écritures,
  `(kind, referenceId)` unique, argent passé dans la transaction du fait qui
  le cause.
- KkiaPay ne documente aucune API d'envoi vers le numéro d'un tiers
  (seulement le reversement vers le compte du marchand). À confirmer auprès
  de leur support ; le design n'en dépend pas.
- Numéros Mobile Money chiffrés en base, comme les autres données sensibles.

## Approches

1. **Versement manuel tracé (retenue par Eldo, 2026-12-07).** Le système
   calcule le lot, la finance valide, envoie le Mobile Money à la main, puis
   saisit la référence de l'opérateur. Pas de prestataire, pas de dépendance,
   tenable à 50 familles. Coût : une saisie par bénéficiaire et par semaine.
2. Même chose derrière une interface de décaissement, pour brancher un
   prestataire plus tard. Écartée pour l'instant : du code sans gain
   immédiat. Le service de versement reste isolé, donc le passage se fera
   sans réécriture.
3. Second prestataire dès maintenant. Écartée : nouveau contrat, nouvelles
   clés, nouveaux frais, rien de testable sans compte.

## Design

### Journal

Deux comptes en plus : `AFFILIATE_PAYABLE` (propriétaire : l'utilisateur
affilié) et `MARKETING_EXPENSE` (compte plateforme). Les dettes grandissent
avec des écritures positives ; `MARKETING_EXPENSE` prend les contreparties.

| Fait | kind | referenceId | Écritures |
|---|---|---|---|
| Visite terminée | `VISIT_EARNED` | visite | revenu − rémunération ; dette accompagnant + rémunération |
| Versement envoyé | `PAYOUT` | versement | dette − montant ; `PSP_CLEARING` + montant |
| Récompense disponible (avoir) | `REFERRAL_REWARD` | récompense | cagnotte + montant ; dépense marketing − montant |
| Récompense disponible (argent) | `REFERRAL_REWARD` | récompense | dette (accompagnant ou affilié) + montant ; dépense marketing − montant |
| Remise de bienvenue | `REFERRAL_REWARD` | récompense | cagnotte du filleul + montant ; dépense marketing − montant |

La rémunération est `companionFeeXof` de la formule de la visite, pour une
visite incluse comme pour une visite en plus. L'écriture est passée dans la
transaction qui termine la visite. Aucune rétention sur les visites.

### Versements

Table `Payout` (schéma `billing`) : bénéficiaire (utilisateur), compte de
dette visé (type + propriétaire), montant, statut, numéro et opérateur
copiés au moment de la création, référence de l'opérateur (unique),
validé par, envoyé par, note d'échec, dates.

Statuts : `DRAFT` → `APPROVED` → `SENT`, ou `FAILED` depuis `APPROVED`.
Un seul versement ouvert (`DRAFT` ou `APPROVED`) par compte de dette, garanti
par un index unique partiel.

- **Création** : le lundi à 6 h (heure du Bénin), une tâche planifiée crée un
  brouillon par compte dont la dette est positive, au moins égale au réglage
  `payoutMinXof` (0 par défaut), et qui a un numéro Mobile Money. Montant =
  solde de la dette à cet instant. La finance peut aussi lancer la création
  à la main ; relancer ne crée rien en double. Un brouillon resté non validé
  est recalculé sur le solde du moment à chaque création ; un versement
  validé ne change plus.
- **Détail affiché** : les écritures du compte depuis le dernier versement
  envoyé (visites, primes, parts d'annulation tardive).
- **Validation** (`FINANCE`) : `DRAFT` → `APPROVED`. Le montant ne change plus.
- **Envoi** (`FINANCE`) : saisie de la référence de l'opérateur, obligatoire ;
  `APPROVED` → `SENT`, écriture `PAYOUT` dans la même transaction, SMS au
  bénéficiaire : `Mon Compagnon : votre versement de {amount} FCFA a été
  envoyé sur votre Mobile Money. Référence : {ref}.`
- **Échec** (`FINANCE`) : `APPROVED` → `FAILED` avec une note, aucune écriture ;
  la dette reste entière et repart dans le lot suivant.
- **Sans numéro** : pas de brouillon ; le bénéficiaire apparaît dans une liste
  « numéro manquant » côté admin.

Numéro de versement : l'accompagnant garde celui de son profil
(`momoNumberEnc`, `momoOperator`). L'affilié le saisit dans son espace ;
nouvelle table `PayoutAccount` (utilisateur unique, numéro chiffré,
opérateur).

### Parrainage

Tout est évalué par une tâche planifiée (toutes les 15 minutes, comme la
facturation), jamais dans le chemin d'un paiement ou d'une visite. Chaque
étape est rejouable sans effet double.

**Qualification** d'un parrainage `PENDING` qui a un programme :
- `FIRST_PAID_VISIT` : un cercle dont le filleul est titulaire (ou dont il
  est le senior, pour un filleul senior) a un cycle payé et une visite
  terminée. Partout ci-dessous, « cercle du filleul » désigne ce cercle.
- `COMPANION_VISITS` : le filleul est accompagnant vérifié et a terminé
  `qualifyCount` visites.

À la qualification : parrain et filleul membres actifs d'un même cercle →
`REJECTED` (« même cercle ») ; plafond mensuel du parrain atteint
(`monthlyCapPerReferrer`, mois calendaire du Bénin) → `REJECTED`
(« plafond atteint ») ; sinon `QUALIFIED` et création de la récompense du
parrain, `HELD`, disponible à `maintenant + holdDays`.

**Récompense du parrain**, selon le programme et le rôle du parrain :
- famille ou senior : avoir (`CREDIT`) de `referrerRewardXof`, dans la
  cagnotte du cercle dont il est titulaire, sinon du premier cercle dont il
  est membre ; sans cercle, la récompense reste `HELD` jusqu'à ce qu'il en
  ait un ;
- accompagnant : prime (`CASH`) de `referrerRewardXof`, ajoutée à sa dette ;
- programme avec `commissionPercent` (prévu pour les affiliés) : pas de
  montant fixe ; à chaque cycle payé du cercle du filleul, pour les
  `commissionMonths` premiers cycles, une récompense `CASH` de
  ⌊montant du cycle × `commissionPercent` ÷ 100⌋, `HELD` pendant `holdDays`.
  Un code de campagne n'a pas de propriétaire : aucune récompense de parrain.

**Remise de bienvenue** (`referredDiscountXof` > 0) : quand le filleul
titulaire choisit sa première formule, un avoir du montant de la remise est
crédité dans la cagnotte du cercle, une seule fois par parrainage, sans
rétention. Le premier mois coûte donc le prix moins la remise ; l'avoir ne
peut pas être retiré.

**Sortie de rétention** : une récompense `HELD` dont la date est passée
devient `AVAILABLE` et son écriture est passée, si son montant est inférieur
ou égal au réglage `rewardAutoApproveMaxXof` (0 par défaut : tout attend une
validation) ou si un admin `MARKETING` l'a validée. Un avoir passe aussitôt
`PAID`. Une récompense en argent passe `PAID` quand le versement qui la
contient est envoyé (elle reçoit le `payoutId` à la création du brouillon).
Le parrainage passe `REWARDED` à la première récompense disponible.

**Annulation** : un admin `MARKETING` peut annuler une récompense `HELD`
(fraude), avec un motif ; elle ne sera jamais versée.

**Unicité** : `ReferralReward` reçoit une colonne `sourceId` (le parrainage
pour la récompense fixe et la remise, le cycle pour une commission) et un
type (`REFERRER`, `WELCOME`, `COMMISSION`), uniques ensemble avec le
parrainage.

### API

- `GET /companions/me/earnings` : dette actuelle, détail en attente,
  versements passés.
- `GET /payout-account`, `PUT /payout-account` (affilié).
- `GET /admin/payouts?status=`, `POST /admin/payouts/generate`,
  `POST /admin/payouts/:id/approve`, `/sent` (`{ operatorRef }`), `/failed`
  (`{ note }`) — `FINANCE`.
- `GET /admin/payments` (derniers paiements reçus) et
  `GET /admin/finance/summary` (revenu du mois, dettes totales) — `FINANCE`,
  pour remplacer les chiffres fictifs de l'admin.
- `GET /admin/referral-rewards?status=`, `POST /admin/referral-rewards/:id/approve`,
  `/cancel` (`{ reason }`) — `MARKETING`.
- `GET /referrals/me` ajoute, par filleul, l'état et le montant de la
  récompense.

Audit : `payout.approved`, `payout.sent`, `payout.failed`,
`referral.qualified`, `referral.rejected`, `reward.approved`,
`reward.cancelled`.

### Écrans

- Accompagnant, « Gains » : ce qui est dû, le détail, l'historique des
  versements avec leur référence.
- Admin, « Versements » : brouillons à valider, validés à envoyer (numéro et
  opérateur visibles, champ référence), envoyés, échecs, numéros manquants.
- Admin, « Paiements » et tableau de bord : paiements reçus et revenu du mois
  réels.
- Admin, « Parrainage » : récompenses retenues à valider ou annuler.
- Partenaire : commissions (retenues, disponibles, versées) et numéro de
  versement.
- Carte de parrainage (famille, senior, accompagnant) : état de la récompense
  par filleul.

### Réglages ajoutés

`payoutMinXof` (0), `rewardAutoApproveMaxXof` (0). Modifiables par le super
admin, comme les autres.

## Mes choix (à vérifier en lisant)

- Remise de bienvenue créditée au choix de la première formule, sans
  rétention.
- Avoir du parrain famille : cercle dont il est titulaire, sinon premier
  cercle.
- Seuil de validation marketing à 0 par défaut : toute récompense attend une
  validation tant qu'Eldo n'a pas fixé de seuil.
- Minimum de versement à 0 par défaut.
- Commission calculée sur le montant dû du cycle (prix de la formule), pas
  sur les visites en plus.
- Le plafond mensuel compte les parrainages qualifiés dans le mois, pas les
  commissions.
- Les versements partent le lundi à 6 h ; la finance peut aussi les générer
  à la main.
- Un code de campagne ne rapporte rien à personne côté parrain ; seule la
  remise du filleul s'applique.
- Texte du SMS de versement.
- L'admin « Paiements » et le revenu du mois passent en données réelles dans
  ce lot.

## Reprise de l'existant

Les visites terminées avant ce lot n'ont pas d'écriture `VISIT_EARNED`. Il
n'y a que des données de démo : le seed crée l'écriture de la visite de démo,
aucune reprise en production n'est nécessaire.

## Laissé au constructeur

Noms exacts des fichiers et des méthodes, forme des réponses au-delà des
champs cités, pagination des listes admin, mise en page des écrans dans le
style existant, données de démo du seed.

## Points ouverts hors code

- Confirmer auprès de KkiaPay l'absence d'API d'envoi vers un tiers.
- Statut juridique de l'avoir non retirable (déjà noté dans la spec parente).
- Montants des programmes de parrainage : toujours à 0 tant qu'Eldo ne les a
  pas saisis.
