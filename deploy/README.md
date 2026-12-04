# Déploiement

Deux images par commit sur `main` (GitHub Actions → GHCR) :

| Image | Rôle |
| ----- | ---- |
| `ghcr.io/gbohouili/mon-compagnon-api` | l'API (Node 24, utilisateur non root) |
| `ghcr.io/gbohouili/mon-compagnon-api-migrate` | `prisma migrate deploy`, lancé avant chaque version |
| `ghcr.io/gbohouili/mon-compagnon-web` | le site Next.js (sortie `standalone`) |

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

**Production bloquée volontairement** : avec `NODE_ENV=production`, l'API
refuse de démarrer tant que l'envoi des codes par WhatsApp n'existe pas
(`SMS_PROVIDER`). Le staging tourne en `development` pour cette raison.
