# Fournisseurs SMS pour le Bénin — comparaison (2026-12-09)

## Pourquoi

La connexion de tous les comptes clients (famille, senior, accompagnant,
partenaire) passe par un code reçu par SMS. Aujourd'hui `SMS_PROVIDER=console`
écrit le code dans les logs : **aucune mise en ligne n'est possible sans un
fournisseur réel.** Les rappels de cagnotte et les avis d'urgence partent aussi
par SMS.

Côté code, le travail est petit : `SmsSender` existe déjà
(`src/modules/auth/otp/sms.sender.ts`), il suffit d'un adaptateur par
fournisseur, choisi par `SMS_PROVIDER`.

## Ce qui compte pour nous

1. **Le code arrive vite et partout** : MTN, Moov et Celtiis, y compris sur de
   vieux téléphones. C'est le critère n° 1 : un code qui n'arrive pas, c'est
   un senior qui ne peut pas se connecter.
2. **Nom d'expéditeur « MonCompagnon »** (11 caractères au plus) plutôt qu'un
   numéro inconnu : rassurant pour un senior, et moins pris pour une arnaque.
3. **Accusés de réception** (savoir si le SMS est arrivé), pour le support.
4. **Paiement** : en FCFA / Mobile Money, ou carte internationale.
5. **API simple** (HTTP + JSON) et support joignable.

## Points réglementaires à vérifier avec chaque fournisseur

- **Enregistrement du nom d'expéditeur** : généralement exigé au Bénin, au
  moins chez MTN ; certaines sources citent une préinscription auprès de
  l'ARCEP. Les délais annoncés vont jusqu'à **50 jours ouvrés** : c'est à
  lancer tôt, avant même de coder l'adaptateur.
- Certaines sources évoquent une plage horaire d'envoi (8 h – 17 h) pour le
  marketing : à confirmer qu'elle ne s'applique pas aux codes de connexion.

Les sources ne sont pas d'accord entre elles : seule la réponse écrite du
fournisseur retenu fait foi.

## Les options

Les prix ci-dessous sont **indicatifs**, relevés sur des pages publiques non
toujours datées, dans des devises différentes. Ils servent à situer les
ordres de grandeur, **pas à décider** : demander un devis écrit et daté.

| Option                                                         | Exemples                                               | Prix public relevé (par SMS)                                                                                                                            | Pour                                                                                                                                   | Contre                                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Opérateurs en direct** (offre entreprise MTN, Moov, Celtiis) | MTN Bénin Business, Moov Africa Bénin                  | Non publié pour l'API. Un tiers cite 8 à 15 FCFA pour le SMS en masse MTN, sans source officielle.                                                      | Probablement le moins cher et le plus fiable sur le réseau de l'opérateur ; facturation locale                                         | Un contrat **par opérateur** (3 intégrations), démarches commerciales, API parfois moins documentées          |
| **Agrégateurs internationaux « premium »**                     | Twilio, Infobip, Sinch, CM.com, AWS End User Messaging | Twilio annoncé autour de 0,19 $ par un comparateur tiers (non vérifié)                                                                                  | Documentation et support excellents, accusés de réception, aide à l'enregistrement de l'expéditeur, un seul contrat pour les 3 réseaux | Le plus cher, paiement en dollars ou euros par carte                                                          |
| **Agrégateurs internationaux « économiques »**                 | BulkGate, BudgetSMS, Unimatrix, ASPSMS, D7 Networks    | De 0,03 € à 0,17 € selon l'opérateur et la route (ex. BulkGate : MTN 0,145 €, Moov 0,172 € ; BudgetSMS : Moov 0,085 €, MTN 0,11 € ; Unimatrix 0,0855 $) | Un seul contrat, inscription en ligne, API simple                                                                                      | Qualité de route très variable : les routes bon marché sont souvent celles qui perdent ou retardent les codes |
| **Revendeurs locaux** (packs en FCFA)                          | p. ex. TPEcloud (pack de 500 SMS affiché)              | Prix unitaire pas toujours clair                                                                                                                        | Paiement en FCFA, interlocuteur local                                                                                                  | Qualité et pérennité à vérifier au cas par cas                                                                |
| **WhatsApp (en complément)**                                   | API WhatsApp Business (Meta), via un fournisseur       | Tarif « authentification » Rest of Africa : chiffres tiers contradictoires, à lire sur la grille officielle Meta                                        | Souvent moins cher, très utilisé par les familles                                                                                      | Pas tous les seniors ; ne remplace pas le SMS, seulement une option de plus                                   |

## Recommandation

1. **Démarrer avec un agrégateur qui couvre MTN, Moov et Celtiis**, accusés
   de réception compris, et qui prend en charge l'enregistrement du nom
   « MonCompagnon ». C'est un seul contrat et un seul adaptateur ; le prix
   par SMS compte moins au pilote, où les volumes sont faibles.
2. **Avant de signer, faire un test réel** : 20 codes envoyés vers des numéros
   MTN, Moov et Celtiis, en mesurant le délai et le taux d'arrivée. Je peux
   préparer un petit script de test une fois une clé d'essai obtenue.
3. **Lancer tout de suite la demande d'enregistrement de l'expéditeur**, vu
   les délais.
4. **Plus tard, si les volumes montent** : négocier avec MTN et Moov en
   direct, et garder l'agrégateur en secours. L'API peut basculer vers un
   second fournisseur si le premier refuse l'envoi (petit ajout à
   `SmsSender`).

## Questions à poser aux fournisseurs (devis)

- Prix par SMS **par opérateur** (MTN, Moov, Celtiis), en FCFA ou en euros,
  et ce qui change avec le volume.
- Route utilisée : directe chez l'opérateur, ou via un intermédiaire ?
- Délai moyen d'arrivée et taux de délivrance mesurés au Bénin.
- Nom d'expéditeur : qui fait la démarche, délai, coût, documents à fournir.
- Accusés de réception : disponibles pour les 3 réseaux ?
- Moyens de paiement (Mobile Money, virement, carte) et facture conforme pour
  une entreprise béninoise.
- Crédit d'essai pour le test réel.

## Sources (consultées le 2026-12-09)

- Twilio, tarifs SMS Bénin : https://www.twilio.com/en-us/sms/pricing/bj
- Twilio, règles SMS Bénin : https://www.twilio.com/en-us/guidelines/bj/sms
- BulkGate, tarifs Bénin : https://www.bulkgate.com/en/pricing/sms/bj/benin/
- BudgetSMS, tarifs Bénin : https://www.budgetsms.net/sms-gateway-pricing/bj/benin/
- Unimatrix, tarifs Bénin : https://www.unimtx.com/sms/bj
- ASPSMS, réseaux Bénin : https://www.aspsms.com/en/networks/benin/
- TPEcloud, API SMS Orange, MTN, Moov : https://tpecloud.me/store/transactional-otp-2fa-marketing-cpaas-sms-whatsapp-voice-email
- Sent.dm, comparatif et règles Bénin : https://sent.dm/resources/benin-sms-pricing — https://sent.dm/en/resources/sms-compliance/bj-sms-guidance
- AWS, enregistrement au Bénin : https://docs.aws.amazon.com/end-user-messaging/latest/userguide/nx-country-reg-bj.md
- Telnyx, règles Bénin : https://support.telnyx.com/en/articles/6596235-benin-sms-guidelines
- D7 Networks, règles Bénin : https://d7networks.com/sms/benin/sms-regulations/
- ClickSend, Bénin : https://help.clicksend.com/en/articles/46356-benin-229
- Link Mobility, nom d'expéditeur Bénin : https://docs.linkmobility.com/regulatory-guidelines/sender-id/benin
- Meta, tarifs WhatsApp Business : https://developers.facebook.com/docs/whatsapp/pricing
