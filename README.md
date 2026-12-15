# Aura Home — Domotique IoT

Stack de domotique complète, exécutée nativement (sans Docker) :

- **ESP32** : DHT22, LDR, 3 sorties PWM, détection de présence par ping ICMP.
- **Mosquitto** : broker MQTT (service système, port `1883`).
- **Node.js / Express** : moteur d'automatisation, API REST, pont MQTT.
- **MongoDB** : persistance de l'état, des appareils, du journal et de l'historique.
- **React + Vite** : dashboard utilisateur et administration.
- **JWT + bcrypt** : authentification et rôles `admin` / `user`.

## Architecture

```text
ESP32 #1..#n ──MQTT 1883──▶ Mosquitto ──▶ Express API ──▶ MongoDB
                                              ▲
                                              │ REST /api (JWT Bearer)
                                              │
                                        React + Vite :5173
```

| Composant | Rôle |
| --- | --- |
| `esp32/` | Firmware PlatformIO : télémétrie, PWM, présence, reconnexion automatique. |
| `server/` | API Express, authentification JWT, moteur de scénarios, pont MQTT, Mongoose. |
| `frontend/` | Dashboard React : appareils, scénarios, présence, graphiques, journal, admin. |
| `scripts/` | Démarrage de MongoDB, installation locale, lancement du mode développement. |

Le backend est l'unique source de vérité : il reçoit la télémétrie MQTT, applique les
scénarios, persiste l'état dans MongoDB et publie les commandes retenues vers les ESP32.
Le frontend ne parle jamais directement à MQTT.

## Prérequis

- Node.js 20+ et npm
- Mosquitto installé et démarré (`mosquitto` sur `127.0.0.1:1883`)
- MongoDB 7/8 — ou installation automatique en espace utilisateur via `npm run setup`
- PlatformIO pour compiler le firmware

Sur Arch/CachyOS :

```bash
sudo pacman -S mosquitto
sudo systemctl enable --now mosquitto
```

La configuration par défaut de Mosquitto autorise les connexions anonymes en local.
Pour un déploiement réel, activez l'authentification (`password_file`) et reportez les
identifiants dans `.env` et `esp32/include/config.h`.

## Installation et démarrage

```bash
cp .env.example .env
# Modifiez au minimum JWT_SECRET, ADMIN_PASSWORD et USER_PASSWORD.

npm run setup   # MongoDB local + dépendances server/ et frontend/
npm run dev     # MongoDB + API :5000 + dashboard :5173
```

| Service | URL | Identifiants par défaut |
| --- | --- | --- |
| Dashboard React | http://127.0.0.1:5173 | `user` / `user` |
| Dashboard (admin) | http://127.0.0.1:5173 | `admin` / `admin` |
| API Express | http://127.0.0.1:5000/api/health | — |
| MongoDB | `mongodb://127.0.0.1:27017/aura_home` | — |
| MQTT | `mqtt://127.0.0.1:1883` | anonyme en développement |

Les comptes sont créés au premier démarrage avec un hash **bcrypt**. Modifier
`ADMIN_PASSWORD` ou `USER_PASSWORD` ensuite ne change pas un compte déjà existant :
supprimez la collection `users` (ou la base) pour les recréer.

### Scripts npm

| Commande | Effet |
| --- | --- |
| `npm run setup` | Installe MongoDB en espace utilisateur puis les dépendances npm. |
| `npm run db` | Démarre MongoDB avec les données dans `.data/mongodb`. |
| `npm run server` | Démarre l'API seule (`node --watch`). |
| `npm run client` | Démarre Vite seul. |
| `npm run dev` | Démarre MongoDB, l'API et Vite ensemble. |
| `npm run build` | Construit le frontend dans `frontend/dist/`. |

Pour arrêter MongoDB : `bash scripts/stop-db.sh`. Les logs sont dans
`.data/logs/mongod.log` et `.data/logs/api.log`.

## Utilisation

1. Se connecter avec `user` / `user` (ou `admin` / `admin`).
2. Naviguer avec le menu latéral : **Vue d'ensemble**, **Appareils**, **Historique**,
   **Journal** et, pour les administrateurs, **Administration**.
3. Allumer/éteindre les lampes, régler la luminosité, le ventilateur et le chauffage.
4. Choisir un scénario : **Auto**, **Présent**, **Nuit**, **Absent**.
5. Forcer la présence si nécessaire (capteurs, présent, absent).
6. Consulter l'index de confort, les graphiques 24 h et le journal.

Le rôle `user` peut piloter les appareils, les scénarios et la présence. Les actions
d'administration sont réservées au rôle `admin` (contrôles masqués dans l'UI et `403`
côté API) : réglages, gestion des nœuds ESP32, simulation de présence, purge du journal.

### Espace administrateur

- Réglages : seuil LDR, auto-light, plage nocturne, seuils de fraîcheur des données,
  plage de confort température/humidité, simulation d'absence.
- Nœuds ESP32 : ajout, édition, suppression, seuil LDR, cibles de présence et slots
  lumineux `l1`/`l2`/`l3`.
- Le nœud `esp32-01` est le nœud principal : il conserve les appareils
  `living_light`, `bedroom_light` et `hall_light`. Les nœuds suivants utilisent
  `<id>_l1..l3` pour chaque slot activé.

### Ajouter un ESP32

1. Flasher le firmware avec un `ESP_ID` unique, par exemple `esp32-02`.
2. Dans **Admin → ESP32 nodes**, cliquer sur **+ Add node**.
3. Renseigner l'ID, le nom, l'emplacement, le seuil LDR, les cibles de présence et
   les slots lumineux.
4. Enregistrer, puis alimenter l'ESP32 : le backend publie immédiatement le seuil,
   la configuration et l'état des lampes (messages retenus).

## Scénarios

| Scénario | Comportement |
| --- | --- |
| `auto` | `absent` sans présence, `night` dans la plage nocturne, sinon `present`. |
| `present` | Principal : l1 80 %, l2 éteint, l3 30 %. Autres nœuds : 50 %. Ventilateur ≥ 25 °C, chauffage ≤ 19 °C. |
| `night` | Principal : l1 éteint, l2 20 %, l3 10 %. Autres nœuds : 10 %. Ventilateur ≥ 27 °C, chauffage ≤ 19 °C. |
| `absent` | Tout éteint, ventilateur et chauffage inclus. |

- Plage nocturne par défaut : **22:00–07:00** (modifiable dans les réglages).
- **Auto-light** : allume la lampe principale au crépuscule (sous le seuil LDR) et
  l'éteint au retour du jour, uniquement en scénario `present`.
- **Présence** : les ESP32 pinguent les téléphones toutes les 30 s. Sans mise à jour
  pendant `presenceStaleSec` (120 s par défaut), la présence devient « stale » et le
  mode auto bascule sur `absent`. Un override manuel reste prioritaire.
- **Simulation d'absence** : en scénario `absent`, allume et éteint aléatoirement une
  lampe toutes les `SIMULATION_TICK_MS` (30 s) pour simuler une présence.
- **Index de confort** : `0,50 × température + 0,35 × humidité + 0,15 × lumière`,
  avec THI et heat index. Libellés : Excellent ≥ 85, Good ≥ 70, Fair ≥ 55, Poor.

## API REST

Toutes les routes protégées attendent `Authorization: Bearer <token>`. Le token JWT
est renvoyé par `/auth/login` et stocké dans `localStorage` côté frontend.

| Méthode | Route | Accès |
| --- | --- | --- |
| `GET` | `/api/health` | public |
| `POST` | `/api/auth/login` | public |
| `POST` | `/api/auth/logout` | public |
| `GET` | `/api/auth/me` | connecté |
| `GET` | `/api/state` | connecté |
| `GET` | `/api/devices`, `/api/esps` | connecté |
| `GET` | `/api/journal?limit=&category=&source=` | connecté |
| `GET` | `/api/history?metric=temperature\|humidity\|light&limit=` | connecté |
| `POST` | `/api/devices/:id` | connecté |
| `POST` | `/api/scenario` | connecté |
| `POST` | `/api/presence` | connecté |
| `POST` | `/api/settings` | admin |
| `POST` | `/api/simulate` | admin |
| `POST` | `/api/esps`, `/api/esps/:id` | admin |
| `DELETE` | `/api/esps/:id`, `/api/journal` | admin |

### Exemples

```bash
# Connexion et récupération de l'état
TOKEN=$(curl -s -H 'Content-Type: application/json' \
  -d '{"username":"user","password":"user"}' \
  http://127.0.0.1:5000/api/auth/login | jq -r .token)

curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:5000/api/state

# Allumer une lampe à 60 %
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"on":true,"level":60}' \
  http://127.0.0.1:5000/api/devices/living_light

# Changer de scénario
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"mode":"auto"}' http://127.0.0.1:5000/api/scenario

# Forcer la présence (auto / présente / absente)
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"override":true}' http://127.0.0.1:5000/api/presence

# Ajouter un nœud ESP32 (admin)
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"id":"esp32-02","name":"Bedroom Node","location":"Bedroom","ldrThreshold":30}' \
  http://127.0.0.1:5000/api/esps
```

`POST /api/devices/:id` accepte `on` (booléen) et `level` (0–100). Le niveau est
mémorisé pour restaurer la luminosité lors du prochain allumage.

## Contrat MQTT

Chaque nœud utilise le préfixe `home/<ESP_ID>/`.

| Topic | Sens | Payload |
| --- | --- | --- |
| `home/<id>/telemetry` | ESP32 → backend | `{"temperature":21.5,"humidity":48,"light":32,"lightRaw":1200,"threshold":30}` |
| `home/<id>/status` | ESP32 → backend | en ligne, IP, RSSI, uptime, firmware, free heap (retenu) |
| `home/<id>/presence` | ESP32 → backend | `{"people":[{"name":"Owner","ip":"192.168.1.101","online":true}],"anyone":true}` |
| `home/<id>/ldr/threshold/set` | backend → ESP32 | seuil LDR `0..100` (retenu) |
| `home/<id>/leds/<slot>/set` | backend → ESP32 | `{"on":true,"level":80}` (retenu) |
| `home/<id>/leds/<slot>/state` | ESP32 → backend | acquittement `{"on":true,"level":80}` |
| `home/<id>/cmd` | backend → ESP32 | `{"cmd":"report"}` ou `{"cmd":"config","presenceTargets":[...]}` |

- Slots : `l1`, `l2`, `l3` (GPIO 25, 26, 27).
- Les anciens topics `home/presence`, `home/leds/<device>/state` et
  `home/esp/*` restent mappés vers le nœud principal.
- Le backend s'abonne à `home/+/telemetry`, `home/+/status`, `home/+/presence`,
  `home/+/leds/+/state`, `home/leds/+/state` et `home/presence`.

Test rapide sans matériel :

```bash
mosquitto_pub -t home/esp32-01/status -r -m \
  '{"online":true,"ip":"192.168.1.50","firmware":"1.0.0","uptime":120}'

mosquitto_pub -t home/esp32-01/telemetry -m \
  '{"temperature":22.4,"humidity":51,"light":38,"lightRaw":1400,"threshold":30}'

mosquitto_pub -t home/esp32-01/presence -m \
  '{"anyone":true,"people":[{"name":"Owner","ip":"192.168.1.101","online":true}]}'
```

## ESP32

### Câblage

| Fonction | GPIO |
| --- | --- |
| Slot `l1` | 25 |
| Slot `l2` | 26 |
| Slot `l3` | 27 |
| DHT22 | 4 |
| LDR | 34 |

Utilisez un transistor/MOSFET pour les lampes réelles, jamais le GPIO directement.
Le DHT22 est alimenté en 3,3 V avec une résistance de tirage de 10 kΩ.

### Configuration

Éditez `esp32/include/config.h`, ou créez `esp32/include/secrets.h` (ignoré par git)
pour surcharger les valeurs sans les committer :

```cpp
#define WIFI_SSID     "..."
#define WIFI_PASSWORD "..."
#define MQTT_HOST     "192.168.1.10"  // IP LAN du serveur
#define MQTT_PORT     1883
#define MQTT_USER     ""              // vide = broker anonyme local
#define MQTT_PASSWORD ""
#define ESP_ID        "esp32-02"      // unique, doit correspondre au portail admin
```

Les cibles de présence (`PresenceTargets`) et le seuil LDR reçus depuis l'admin sont
stockés en NVS et conservés après redémarrage. Utilisez des réservations DHCP : le
ping ICMP cible des adresses IP, pas des adresses MAC.

### Compilation

```bash
cd esp32
pio run
pio run -t upload
pio device monitor -b 115200
```

## Données MongoDB

| Collection | Contenu |
| --- | --- |
| `users` | Comptes, hash bcrypt, rôle, dernière connexion. |
| `esps` | Nœuds ESP32, capteurs, présence, configuration. |
| `devices` | Appareils physiques et virtuels, état, luminosité. |
| `homestates` | État global : scénario, réglages, capteurs agrégés, confort. |
| `journals` | Journal horodaté : commandes, scénarios, présence, réglages, simulation. |
| `readings` | Historique température/humidité/lumière, TTL **24 h**. |

L'historique est échantillonné à chaque trame de télémétrie et purgé automatiquement
par un index TTL MongoDB (`HISTORY_TTL_SECONDS=86400`).

## Sécurité

- Changez `JWT_SECRET`, `ADMIN_PASSWORD` et `USER_PASSWORD` avant tout déploiement.
- Servez le dashboard en HTTPS et placez l'API derrière un reverse proxy.
- N'exposez jamais Mosquitto (`1883`) ni MongoDB (`27017`) sur Internet.
- Activez l'authentification Mosquitto et reportez les identifiants dans `.env` et
  `esp32/include/config.h`.
- Pour un vrai déploiement, ajoutez TLS et éventuellement des certificats client MQTT.
- Le JWT est stocké dans `localStorage` : adaptez la politique CSP/HTTPS en conséquence.
- Sauvegardez `.data/mongodb` et la configuration Mosquitto.

## Dépannage

| Problème | Piste |
| --- | --- |
| `mongod not found` | Lancez `npm run setup` ou installez MongoDB. |
| API en 500 au démarrage | Vérifiez MongoDB (`npm run db`) et `MONGODB_URI`. |
| Login en 401 | Identifiants incorrects ; les comptes existants ne suivent pas `.env`. |
| API en 403 | Action admin avec le rôle `user`. |
| `EADDRINUSE :5000` | Une API tourne déjà. `npm run dev` réutilise une API saine ; sinon arrêtez l'autre processus ou changez `PORT`. |
| Dashboard vide | Vérifiez `GET /api/state` et le proxy Vite (`/api` → `:5000`). |
| ESP32 hors ligne | Vérifiez Wi-Fi 2,4 GHz, `MQTT_HOST`, port `1883`, `ESP_ID`. |
| Télémétrie reçue mais nœud hors ligne | Horloge serveur/ESP32 ou `espStaleSec` trop court. |
| Présence instable | Les téléphones ignorent l'ICMP en veille ; réservations DHCP + override manuel. |
| Port occupé | Modifiez `PORT`, le port Vite ou `MONGO_PORT`. |

Logs utiles :

```bash
tail -f .data/logs/mongod.log
# API et Vite écrivent dans le terminal de `npm run dev`
journalctl -u mosquitto -f     # service système
```

## Migration depuis l'ancienne stack

L'implémentation précédente (Node-RED + Docker Compose + nginx + Mosquitto en
conteneur) a été retirée du dépôt. Les images et volumes Docker associés ont été
supprimés ; la stack actuelle tourne nativement avec le Mosquitto du système.
Une copie de l'ancienne version est conservée dans `/tmp/opencode/iot-legacy-backup/`.
