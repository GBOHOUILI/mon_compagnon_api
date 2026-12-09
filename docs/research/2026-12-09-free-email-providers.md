# Envoi d'e-mails gratuit — comparaison (2026-12-09)

## Besoin

Les e-mails de notification décrits dans
`docs/specs/2026-12-09-email-notifications-design.md` : vérification de
l'adresse, alertes, urgences, comptes-rendus, visites, messages regroupés.
Au pilote, quelques dizaines d'e-mails par jour au plus. Il faut une API
(ou du SMTP) et un **domaine expéditeur à nous** (SPF, DKIM, DMARC), sans
quoi les e-mails partent en indésirables.

## Offres gratuites relevées

Chiffres publics relevés le 2026-12-09 : ils changent souvent, à revérifier
à l'inscription.

| Service                            | Gratuit                                                                                                 | Limite qui gêne                                            | Remarques                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Brevo** (France)                 | 300 e-mails / jour, sans limite de durée                                                                | plafond **par jour** (non cumulable)                       | API REST + SMTP, webhooks ; société européenne (RGPD plus simple) ; fait aussi du SMS (payant) |
| **Mailjet** (France, groupe Sinch) | 6 000 / mois, 200 / jour                                                                                | 200 / jour                                                 | API + SMTP, sans carte bancaire                                                                |
| **Resend**                         | 3 000 / mois, 100 / jour                                                                                | 100 / jour                                                 | API très simple ; quota compte aussi les e-mails reçus                                         |
| **SMTP2GO**                        | 1 000 / mois, 200 / jour                                                                                | 25 / heure tant que le domaine n'est pas vérifié           | SMTP + API                                                                                     |
| **Amazon SES**                     | plus d'offre gratuite propre aux nouveaux comptes depuis juillet 2026 (crédits AWS généraux à la place) | —                                                          | écarté pour le gratuit                                                                         |
| Gmail / boîte perso en SMTP        | ~500 / jour                                                                                             | expéditeur @gmail, conditions d'utilisation, délivrabilité | écarté                                                                                         |

## Recommandation

**Brevo, offre gratuite**, via son API HTTP (`fetch`, aucune dépendance) :

- le plafond le plus haut par jour (300), ce qui compte puisque les envois
  sont quotidiens et non mensuels ;
- société et données en Europe : plus simple pour la politique de
  confidentialité (sous-traitant à déclarer) ;
- l'adaptateur est isolé derrière `MailSender` : passer à Mailjet ou Resend
  plus tard = un fichier.

Points à vérifier à l'inscription : mention ou logo Brevo ajouté aux e-mails
sur l'offre gratuite, et conditions d'usage (e-mails transactionnels
uniquement, pas de prospection).

## Ce qu'il faut faire hors code

1. Créer le compte Brevo au nom de Zero To One (je ne crée pas de compte à
   ta place).
2. Accès DNS du domaine (`zerotoone.bj` ou un sous-domaine comme
   `notifications.zerotoone.bj`) pour ajouter SPF, DKIM et DMARC.
3. Générer une clé API et la mettre dans `MAIL_API_KEY` sur le serveur,
   jamais dans le dépôt.
4. Politique de confidentialité : e-mail utilisé pour les notifications,
   Brevo comme sous-traitant.

## Sources (consultées le 2026-12-09)

- Brevo, API e-mail : https://www.brevo.com/features/email-api/
- Brevo, offres : https://help.brevo.com/hc/en-us/articles/208589409
- Resend, limites : https://resend.com/docs/knowledge-base/resend-sending-limits
- Resend, tarifs : https://resend.com/pricing
- Mailjet, tarifs : https://www.mailjet.com/fr/pricing/
- SMTP2GO, FAQ : https://www.smtp2go.com/faq
- Amazon SES, tarifs : https://aws.amazon.com/ses/pricing/
- Comparatif tiers : https://hackceleration.com/labs/free/transactional-email
