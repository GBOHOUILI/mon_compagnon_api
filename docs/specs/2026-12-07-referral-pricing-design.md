# Parrainage par code promo et nouvelle grille de prix

Date : 2026-12-07 · Statut : validé par Eldo (conversation du 2026-12-07)
Modifie : `2026-12-07-lot1d2-payouts-design.md` (section Parrainage) et les
valeurs de démo des formules.

## Intention

Présenter un modèle qu'un investisseur lit comme rentable : une marge par
famille d'environ 50 %, une acquisition payée uniquement sur de l'argent déjà
encaissé et remboursée en moins d'un mois de marge, et un site public qui
affiche les mêmes prix que l'application. Payeur visé : surtout la diaspora.

## Décisions d'Eldo

- **Parrainage** : plus de parrainage d'accompagnants. Tout compte amène une
  famille ou un senior avec un **code promo**. L'apporteur touche **10 % de
  chaque mois payé pendant 3 mois** ; la personne amenée a **10 % de remise
  sur son premier mois**. Rien n'est dû si la famille ne paie pas.
- **Grille** (visites de 2 h, accompagnant 4 000 FCFA la visite) :
  Essentiel 4 visites 35 000 ; Confort 8 visites 65 000 ; Sérénité 12 visites
  90 000. Visite en plus 9 000 (4 000 accompagnant + 5 000 plateforme).

## Approches (parrainage)

A. 1 à 2 % pendant 3 mois : sûr, mais 660 à 1 320 FCFA par famille ne motive
personne. B. **10 % pendant 3 mois (retenue)** : 10 500 FCFA sur Essentiel,
payés sur l'encaissé, arrêtés si la famille part. C. Prime fixe au premier
mois : payée avant de savoir si la famille reste, plus exposée à la fraude.

## Design

### Parrainage

- Seuls une famille ou un senior peuvent être parrainés. Un code saisi par un
  accompagnant ou un partenaire à l'inscription est ignoré.
- Un programme vaut pour **tout apporteur** : à l'inscription, on prend le
  programme actif du couple exact (rôle apporteur → rôle filleul) s'il
  existe, sinon le programme actif `AFFILIATE` → rôle filleul.
- Qualification : nouvelle règle `FIRST_PAYMENT` — un cycle du cercle du
  filleul payé après le parrainage. La condition « première visite » et la
  règle `COMPANION_VISITS` ne sont plus proposées (les valeurs restent dans
  l'enum en base).
- Commission : inchangée (lot 1d-2) — ⌊montant du cycle × % ÷ 100⌋ par cycle
  payé, sur les `commissionMonths` premiers cycles créés après le parrainage,
  retenue `holdDays`, validation marketing au-dessus du seuil. Avoir en
  cagnotte pour un apporteur famille ou senior, dette versée au lot
  hebdomadaire sinon.
- Remise du filleul : nouvelle colonne `referredDiscountPercent` sur le
  programme. Au premier choix de formule d'un cercle, la remise
  (`referredDiscountXof` + ⌊prix de la formule × % ÷ 100⌋) est créditée dans
  la cagnotte, une fois, pour le parrainage du titulaire ou, à défaut, du
  senior du cercle.
- Code promo : champ dans le formulaire d'inscription (famille et senior),
  pré-rempli par le lien `?ref=`. Le site vérifie le code et annonce la
  remise ; un code inconnu est signalé mais n'empêche jamais l'inscription.

### Prix

- Démo (seed) : formules `ESSENTIEL_2026`, `CONFORT_2026`, `SERENITE_2026` ;
  historique bien-être dans Confort et Sérénité ; `STANDARD_2026` et
  `PREMIUM_2026` désactivées, jamais supprimées (un abonné garde sa formule).
- Réglages par défaut : `extraVisitPlatformFeeXof` 5 000, `payoutMinXof`
  2 000. L'amende d'annulation tardive reste à 2 500 dont 1 500 pour
  l'accompagnant (modifiable par Eldo).
- La page `/tarifs` lit les formules actives de l'API et ne promet que ce qui
  existe (pas de photos, de messagerie, de visite d'essai, de carte bancaire,
  de prorata).

### Schéma

Deux ajouts, aucune suppression : valeur `FIRST_PAYMENT` dans `QualifyRule` ;
colonne `referral_programs.referred_discount_percent` (entier, 0 par défaut).

## Mes choix

Repli sur le programme `AFFILIATE` pour tout apporteur ; remise du senior
parrainé créditée quand son titulaire choisit la formule ; programmes de démo
actifs à 10 % / 3 mois / 10 % ; Confort mise en avant sur `/tarifs` ; seuil
de validation des récompenses laissé à 0 (chaque commission attend une
validation marketing tant qu'Eldo ne le monte pas).

## Hors périmètre

Reprise des commissions si la famille est remboursée, paiement par carte,
changement de formule en cours de mois, points mineurs reportés des lots 1d.
