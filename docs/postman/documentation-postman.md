# Aura Home — Documentation Postman

Fichiers présents dans `docs/postman/` :
- `Aura-Home.postman_collection.json` — Collection **Aura Home — API** (18 requêtes réparties dans `1. Santé`, `2. Authentification`, `3. État et lecture`, `4. Commandes` et `5. Administration`) avec scripts de test automatiques (`pm.test`).
- `Aura-Home.postman_environment.json` — Environnement **Aura Home — Local** (`baseUrl` : `http://127.0.0.1:5000`, identifiants/limites par défaut et variables de connexion).

## Importation et authentification
1. Ouvrez Postman et importez les deux fichiers JSON depuis `docs/postman/`.
2. Sélectionnez l'environnement **Aura Home — Local**.
3. Exécutez **Connexion utilisateur** (enregistre la variable de collection `token`) et/ou **Connexion administrateur** (enregistre `token` et `adminToken`).
4. Les routes protégées utilisent `Authorization: Bearer {{token}}` ; le dossier **5. Administration** utilise `{{adminToken}}` (HTTP `403` pour le rôle `user`).

## Routes principales
- Publiques : `GET /api/health`, `POST /api/auth/login`, `POST /api/auth/logout`
- Authentifiées (`user` / `admin`) : `GET /api/auth/me`, `GET /api/state`, `GET /api/devices`, `GET /api/esps`, `GET /api/history`, `GET /api/journal`, `POST /api/devices/:id`, `POST /api/scenario`, `POST /api/presence`
- Administration uniquement (`403` pour `user`) : `POST /api/settings`, `POST /api/simulate`, `POST /api/esps`, `POST /api/esps/:id`, `DELETE /api/esps/:id`, `DELETE /api/journal`

## Remarques
- Remplacez les identifiants par défaut (`user`/`user`, `admin`/`admin`) et `JWT_SECRET` avant toute exposition hors environnement local.
- Manuel complet : `docs/rapport/manuel-utilisation.pdf`.
