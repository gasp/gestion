# Déploiement sur une VM (sans chaîne de CD, sans DNS)

Le jeu est un **site statique** : `npm run build` le produit dans `dist/`, et n'importe quel
serveur de fichiers peut le servir. Ce dossier contient de quoi le garder à jour tout seul
sur une VM : un petit script (`deploy.sh`), lancé en permanence par systemd, tire la branche
`main` toutes les ~30 s, reconstruit le jeu dès qu'un nouveau commit arrive et le sert sur
un port. On ouvre simplement `http://<IP-VM>:<port>` dans un navigateur.

## Prérequis sur la VM

- Debian/Ubuntu récent (une petite VPS suffit, ex. 1 vCPU / 1 Go de RAM).
- `git`, `node` (≥ 20.19), `npm`.
- Le port d'écoute ouvert dans le pare-feu (8080 par défaut).

## Installation (à faire une fois sur la VM)

```bash
# 1. Outils de base
sudo apt update && sudo apt install -y git curl
# 2. Node (exemple via NodeSource — adaptez à votre distribution)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 3. Récupère le dépôt (pour avoir le script de déploiement)
sudo mkdir -p /opt/flex-survival
sudo chown -R "$USER":"$USER" /opt/flex-survival
git clone https://github.com/projetlecharcutier/gestion.git /opt/flex-survival/repo
cp /opt/flex-survival/repo/deploy/deploy.sh /opt/flex-survival/deploy.sh
chmod +x /opt/flex-survival/deploy.sh

# 4. Installe le service systemd (démarrage auto au boot + relance si crash)
sudo cp /opt/flex-survival/repo/deploy/flex.service /etc/systemd/system/flex.service
#    ↳ Éditez REPO_URL / PORT si besoin : sudo nano /etc/systemd/system/flex.service
sudo systemctl daemon-reload
sudo systemctl enable --now flex

# 5. Vérifie
systemctl status flex
journalctl -u flex -f      # logs du watcher
```

Au premier démarrage, le watcher clone le dépôt dans `/opt/flex-survival/app`, installe les
dépendances, construit le jeu et le sert. Il est alors disponible sur `http://<IP-VM>:8080`.

### Une VM qui faisait tourner l'ancien jeu

L'ancien watcher lançait `server/index.js`, qui n'existe plus. Le script installé sur la VM
est une **copie** : il faut la remplacer une fois, à la main, quand `main` passe à cette
version.

```bash
cd /opt/flex-survival/repo && git pull
cp deploy/deploy.sh /opt/flex-survival/deploy.sh
sudo cp deploy/flex.service /etc/systemd/system/flex.service
sudo systemctl daemon-reload && sudo systemctl restart flex
```

## Comment ça marche

- `deploy/deploy.sh` : le watcher. Boucle infinie qui `git fetch` la branche `main` toutes
  les `POLL_INTERVAL` secondes. Si le commit a changé, il `reset --hard`, réinstalle les
  dépendances si `package-lock.json` a bougé, construit le jeu dans `dist.next/`, puis
  remplace `dist/` et redémarre le serveur. Si la construction échoue, la version en ligne
  reste servie. Il relance aussi le serveur s'il a crashé.
- Le serveur est `vite preview`, qui sert `dist/` ; il tourne comme **processus enfant** du
  watcher.
- `deploy/flex.service` : service systemd qui lance le watcher au boot et le relance
  (`Restart=always`) s'il crashe.

## Variables configurables

| Variable        | Défaut                                  | Rôle                           |
|-----------------|-----------------------------------------|--------------------------------|
| `REPO_URL`      | détecté depuis `origin` du dépôt local | URL Git à suivre               |
| `BRANCH`        | `main`                                  | Branche à déployer             |
| `APP_DIR`       | `/opt/flex-survival/app`                | Checkout de travail            |
| `PORT`          | `8080`                                  | Port HTTP                      |
| `POLL_INTERVAL` | `30`                                    | Secondes entre 2 vérifications |
| `NODE_BIN`      | `node`                                  | Binaire Node                   |

Pour changer le port, éditez l'`Environment=PORT=...` du service, puis
`sudo systemctl restart flex`.

## Logs

- Logs du watcher : `journalctl -u flex -f`
- Logs du serveur : `/opt/flex-survival/app/server.log`

## Mises à jour

Il n'y a **rien à faire** : poussez sur `main`, le watcher détecte le nouveau commit dans
les ~30 s, reconstruit et redémarre.

## Sans systemd (test / VM sans init systemd)

```bash
REPO_URL=https://github.com/projetlecharcutier/gestion.git \
PORT=8080 \
nohup /opt/flex-survival/deploy.sh > /opt/flex-survival/watcher.log 2>&1 &
```
