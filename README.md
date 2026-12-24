# Aura Home

Dashboard domotique natif : **ESP32 + MQTT + Express + MongoDB + React**, avec authentification **JWT** et mots de passe **bcrypt**.

## Binôme
- **Youssef El Ajbari**
- **Bougaidan Monssef**

## Sujet
Sujet 09 — Smart Home Automation System

## Démarrage
Mosquitto démarré sur `127.0.0.1:1883`, PlatformIO pour l'ESP32.

```bash
cp .env.example .env 
npm run setup # Pour MongoDB local + dépendances
npm run dev # MongoDB + API :5000 + dashboard :5173
```

| Accès | URL | Identifiants |
| --- | --- | --- |
| Dashboard | http://127.0.0.1:5173 | `user` / `user` |
| Dashboard admin | http://127.0.0.1:5173 | `admin` / `admin` |
| API | http://127.0.0.1:5000/api/health | — |

## Fonctionnalités

- Menu latéral : Vue d'ensemble, Appareils, Historique, Journal, Administration.
- Rôles `admin` / `user` (les actions admin renvoient `403` pour `user`).
- Scénarios **Auto**, **Présent**, **Nuit**, **Absent**, plage nocturne configurable.
- Éclairage automatique selon le seuil LDR, simulation de présence en mode absent.
- Index de confort, historique 24 h (TTL MongoDB), journal des événements.
- Gestion multi-ESP32, cibles de présence et sorties PWM `l1`/`l2`/`l3`.

## API

Toutes les routes protégées utilisent `Authorization: Bearer <token>`.

| Méthode | Route | Accès |
| --- | --- | --- |
| `GET` | `/api/health`, `/api/auth/me` | public / connecté |
| `POST` | `/api/auth/login`, `/api/auth/logout` | public |
| `GET` | `/api/state`, `/api/devices`, `/api/esps` | connecté |
| `GET` | `/api/journal`, `/api/history` | connecté |
| `POST` | `/api/devices/:id`, `/api/scenario`, `/api/presence` | connecté |
| `POST` | `/api/settings`, `/api/simulate`, `/api/esps`, `/api/esps/:id` | admin |
| `DELETE` | `/api/esps/:id`, `/api/journal` | admin |

```bash
TOKEN=$(curl -s -H 'Content-Type: application/json' \
  -d '{"username":"user","password":"user"}' \
  http://127.0.0.1:5000/api/auth/login | jq -r .token)

curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:5000/api/state
```

## MQTT

Préfixe par nœud : `home/<ESP_ID>/`.

| Topic | Sens | Payload |
| --- | --- | --- |
| `home/<id>/telemetry` | ESP32 → API | `{"temperature":21.5,"humidity":48,"light":32,"lightRaw":1200,"threshold":30}` |
| `home/<id>/status` | ESP32 → API | en ligne, IP, RSSI, uptime, firmware (retenu) |
| `home/<id>/presence` | ESP32 → API | `{"anyone":true,"people":[{"name":"Propriétaire","ip":"192.168.1.101","online":true}]}` |
| `home/<id>/ldr/threshold/set` | API → ESP32 | seuil LDR `0..100` (retenu) |
| `home/<id>/leds/<slot>/set` | API → ESP32 | `{"on":true,"level":80}` (retenu) |
| `home/<id>/leds/<slot>/state` | ESP32 → API | acquittement |
| `home/<id>/cmd` | API → ESP32 | `{"cmd":"report"}` ou `{"cmd":"config","presenceTargets":[...]}` |
