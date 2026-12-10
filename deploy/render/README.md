# Démo en ligne : Netlify + Render + Supabase (gratuit, sans carte)

Pour montrer Mon Compagnon complet (inscription, espaces, sondage) en attendant
la machine Oracle. **Paiement en ligne coupé** (`PAYMENT_PROVIDER=none`) : les
cagnottes s'alimentent par un versement enregistré par l'équipe.

| Élément | Service | Limite à connaître |
| ------- | ------- | ------------------ |
| Site | Netlify | — |
| API | Render (gratuit) | s'endort après 15 min sans appel : UptimeRobot la garde éveillée |
| Base + fichiers | Supabase (gratuit) | 500 Mo de base, 1 Go de fichiers ; projet mis en pause après 7 jours **sans activité** |

Les comptes sont créés par Eldo (mots de passe, clés et codes saisis par lui).

## 1. Supabase (base et fichiers)

1. Créer un projet `moncompagnon`, région **West EU (Paris)**. Noter le mot de
   passe de la base.
2. *Connect* : copier l'URL du **Session pooler** (port 5432, IPv4) : c'est
   `DATABASE_URL`, mot de passe compris.
3. *Storage* : créer un bucket **privé** `moncompagnon`.
4. *Storage › S3 Connection* : noter l'endpoint (`S3_ENDPOINT`) et la région
   (`S3_REGION`), puis créer une clé d'accès (`S3_ACCESS_KEY_ID`,
   `S3_SECRET_ACCESS_KEY`).

## 2. Préparer la base (une fois, depuis le poste de dev)

Dans `deploy/render/.env` (ignoré par git), mettre la seule ligne
`DATABASE_URL=…` copiée plus haut, puis :

```bash
set -a; . deploy/render/.env; set +a
pnpm exec prisma migrate deploy
pnpm admin:create-super -- --email <e-mail> --phone <téléphone> --first-name <prénom> --last-name <nom>
# le mot de passe (12 caractères minimum) est demandé et tapé par Eldo
```

**Ne jamais lancer `pnpm db:seed` sur cette base** : il crée des comptes de
démonstration dont le mot de passe est dans le dépôt.

À chaque nouvelle migration, relancer `pnpm exec prisma migrate deploy`.

## 3. Render (API)

1. Se connecter à Render avec GitHub, *New › Blueprint*, choisir le dépôt
   `mon_compagnon_api` : Render lit `render.yaml`.
2. Remplir les valeurs demandées : `DATABASE_URL`, les quatre clés de
   `pnpm keys:generate` (nouvelles, propres à la démo), `MAIL_API_KEY`, et les
   quatre `S3_*` de Supabase.
3. Attendre « Live », puis ouvrir `https://<service>.onrender.com/api/v1/health`.

Chaque push sur `main` redéploie l'API.

## 4. Netlify (site)

1. *Add new site › Import from Git*, dépôt `mon_compagnon` (le site).
   `netlify.toml` donne la commande de build.
2. Variable d'environnement : `API_URL=https://<service>.onrender.com`
   (sans `/` final), puis redéployer.
3. *Domain management* : ajouter `moncompagnon.zerotoone.bj`. Chez Open
   Solution, un enregistrement **CNAME** `moncompagnon` → `<site>.netlify.app`.
   Netlify active le HTTPS tout seul.

## 5. Services autour

| Service | Réglage |
| ------- | ------- |
| UptimeRobot (gratuit) | moniteur HTTP toutes les 5 min sur `https://<service>.onrender.com/api/v1/health` |
| Brevo | *Sécurité › IP autorisées* : désactiver le blocage (Render n'a pas d'IP fixe) |

## 6. Premiers pas dans la démo

1. Se connecter en super admin (e-mail + mot de passe), activer
   l'application d'authentification.
2. *Administration › Formules* : créer les formules (par exemple Essentiel
   35 000, Confort 65 000, Sérénité 90 000 FCFA) affichées sur la page Tarifs.
3. Pour qu'un testeur puisse réserver des visites : *Administration*, fiche du
   senior, « Enregistrer un paiement en espèces » sur sa cagnotte.

## Passer ensuite sur Oracle

`pg_dump` depuis Supabase, `pg_restore` sur la machine, copie des fichiers du
bucket, puis changement du DNS : voir [`../oracle/README.md`](../oracle/README.md).
