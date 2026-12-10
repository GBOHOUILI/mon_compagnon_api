# Déploiement

Des images amd64 et arm64 par commit sur `main` (GitHub Actions → GHCR) :

| Image | Rôle |
| ----- | ---- |
| `ghcr.io/gbohouili/mon-compagnon-api` | l'API (Node 24, utilisateur non root) |
| `ghcr.io/gbohouili/mon-compagnon-api-migrate` | `prisma migrate deploy`, lancé avant chaque version |
| `ghcr.io/gbohouili/mon-compagnon-web` | le site Next.js (sortie `standalone`) |

**Pilote : une seule machine Oracle Cloud gratuite**, voir
[`oracle/README.md`](oracle/README.md) (Caddy, base, stockage et sauvegardes
sur la machine). Kubernetes ci-dessous reste prévu pour plus tard.

Les fichiers (pièces des accompagnants) vont dans un stockage compatible S3,
chiffrés avant envoi : `STORAGE_PROVIDER=s3`. Le disque local reste pour le dev.

## Toute la plateforme sur une machine (Docker Compose)

```bash
# Secrets : les quatre clés de ton .env (pnpm keys:generate)
grep -E "^(JWT_PRIVATE_KEY|JWT_PUBLIC_KEY|DATA_ENCRYPTION_KEY|OTP_PEPPER)=" .env > deploy/compose.env
docker compose -f deploy/compose.yaml --env-file deploy/compose.env up --build
```

Site sur http://localhost:3080, base PostgreSQL et stockage S3 (SeaweedFS)
dans des volumes Docker. Les codes de connexion s'affichent dans les logs du
service `api`.

## Kubernetes (Kustomize)

```
deploy/k8s/
  base/                 API (2 pods, migrations en init container), site (2 pods), ingress
  overlays/staging/     + PostgreSQL et SeaweedFS dans le cluster, 1 pod chacun
  overlays/production/  base et S3 gérés par l'hébergeur, images épinglées par commit
```

Prérequis du cluster : ingress-nginx et cert-manager (ClusterIssuers
`letsencrypt` et `letsencrypt-staging`). Un seul domaine : `/api` va à l'API,
le reste au site, les cookies de session restent sur le domaine du site.

```bash
cd deploy/k8s/overlays/staging
cp secrets.example.env secrets.env      # à remplir, jamais commité
cp postgres.example.env postgres.env
kubectl apply -k .
```

Si les images GHCR sont privées, créer le secret de pull
(`kubectl create secret docker-registry ghcr …`) et l'ajouter aux pods.

**Production** : il faut les clés KkiaPay live et la clé Brevo
(`NODE_ENV=production` refuse les paiements fictifs et l'e-mail en console).
Les codes de connexion partent par e-mail (`OTP_CHANNELS=email`) en attendant
WhatsApp. Le staging reste en `development` pour garder les paiements fictifs.
