# Production sur Oracle Cloud (offre gratuite « Always Free »)

Toute la plateforme sur une seule machine Arm : Caddy (HTTPS automatique),
l'API, le site, PostgreSQL, le stockage des fichiers (SeaweedFS) et une
sauvegarde quotidienne de la base. Adresse : `https://moncompagnon.zerotoone.bj`.

> **Avant de commencer** : l'API refuse de démarrer en production sans les
> clés KkiaPay **live** (`KKIAPAY_SANDBOX=false`) et sans la clé Brevo. Tant
> qu'elles manquent, la machine peut être préparée, mais pas lancée.

## 1. Créer la machine (Eldo)

1. Créer le compte sur <https://www.oracle.com/cloud/free/>. Oracle demande une
   carte bancaire pour vérifier l'identité (aucun débit sur l'offre gratuite).
   **La région d'origine ne se change plus ensuite** : prendre une région
   européenne proche du Bénin (Paris ou Marseille).
2. *Compute › Instances › Create instance* :
   - image **Ubuntu 24.04** ;
   - forme **VM.Standard.A1.Flex**, **2 OCPU, 12 Go** (le maximum gratuit) ;
   - volume de démarrage 100 Go ;
   - coller sa clé SSH publique.
   Si Oracle répond « Out of host capacity », réessayer plus tard ou changer de
   domaine de disponibilité.
3. *Networking › Virtual cloud network › Security list* : ajouter des règles
   d'entrée **TCP 80**, **TCP 443** et **UDP 443** depuis `0.0.0.0/0`.
4. Noter l'**adresse IP publique** de la machine.

## 2. DNS (Open Solution)

Enregistrement **A** : `moncompagnon` → l'IP publique (zone `zerotoone.bj`).
Attendre qu'il réponde : `dig +short moncompagnon.zerotoone.bj`.

## 3. Préparer la machine

```bash
ssh ubuntu@IP
sudo apt update && sudo apt install -y docker.io docker-compose-v2
sudo usermod -aG docker ubuntu && exit   # se reconnecter ensuite

# Les images Ubuntu d'Oracle bloquent tout sauf SSH dans iptables.
sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

## 4. Installer la plateforme

Depuis le poste de dev :

```bash
scp -r deploy/oracle ubuntu@IP:~/moncompagnon
pnpm keys:generate   # les quatre clés, à recopier dans le .env du serveur
```

Sur le serveur :

```bash
cd ~/moncompagnon
cp env.example .env && chmod 600 .env
nano .env            # tout remplir ; POSTGRES_PASSWORD : openssl rand -base64 32
```

Les images GHCR sont privées : se connecter avec un jeton GitHub
(*Settings › Developer settings › Personal access tokens*, droit
`read:packages` seulement), saisi par Eldo :

```bash
docker login ghcr.io -u gbohouili
docker compose pull && docker compose up -d
docker compose logs -f api    # « Nest application successfully started »
```

Caddy obtient le certificat HTTPS au premier accès (ports 80 et 443 ouverts,
DNS en place).

## 5. Brancher les services externes

| Service | Réglage |
| ------- | ------- |
| Brevo | *Sécurité › IP autorisées* : ajouter l'IP publique de la machine |
| KkiaPay | webhook `https://moncompagnon.zerotoone.bj/api/v1/payments/kkiapay/webhook`, même « hash secret » que `KKIAPAY_WEBHOOK_SECRET` |
| Meta (plus tard) | webhook `https://moncompagnon.zerotoone.bj/api/v1/auth/otp/whatsapp/webhook`, puis `OTP_CHANNELS=whatsapp,email` et les quatre `WHATSAPP_*` |

## Mettre à jour

Chaque commit sur `main` publie les images (amd64 et arm64) avec son SHA :

```bash
cd ~/moncompagnon
sed -i 's/^TAG=.*/TAG=<sha du commit>/' .env
docker compose pull && docker compose up -d   # les migrations passent d'abord
```

Revenir en arrière : remettre l'ancien SHA (une migration déjà appliquée, elle,
ne s'annule pas : la restaurer depuis une sauvegarde si besoin).

## Sauvegardes

Un dump par jour dans `~/moncompagnon/backups`, les 14 derniers gardés.
**Les copier hors de la machine** (une fois par semaine au moins) :

```bash
scp ubuntu@IP:moncompagnon/backups/*.dump ./sauvegardes/
```

Restaurer :

```bash
docker compose stop api
docker compose exec -T db pg_restore -U moncompagnon -d moncompagnon --clean --if-exists < backups/moncompagnon-AAAA-MM-JJ.dump
docker compose start api
```

Les fichiers (pièces, photos) sont dans le volume Docker `moncompagnon_s3` :
à sauvegarder aussi (`docker run --rm -v moncompagnon_s3:/d -v $PWD:/o alpine tar czf /o/fichiers.tgz -C /d .`).
