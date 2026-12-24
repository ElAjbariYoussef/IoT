# Aura Home — Postman Documentation

Files included in this folder:
- `Aura-Home.postman_collection.json` — API requests organized by folder (`Santé`, `Authentification`, `État et lecture`, `Commandes`, `Administration`) with test scripts.
- `Aura-Home.postman_environment.json` — Local environment (`Aura Home Local`) with base URL, credentials, and runtime variables.

## Import & Auth
1. Open Postman and import both JSON files from `docs/postman/`.
2. Select the **Aura Home Local** environment.
3. Run **Connexion utilisateur** or **Connexion administrateur** so the JWT is saved automatically to `token`.
4. Send protected `/api/*` requests (`Authorization: Bearer {{token}}`).

## Key Endpoints
- Public: `GET /api/health`, `POST /api/auth/login`, `POST /api/auth/logout`
- Authenticated (`user` / `admin`): `GET /api/auth/me`, `GET /api/state`, `GET /api/devices`, `GET /api/esps`, `GET /api/journal`, `GET /api/history`, `POST /api/devices/:id`, `POST /api/scenario`, `POST /api/presence`
- Admin only (`403` for `user`): `POST /api/settings`, `POST /api/simulate`, `POST /api/esps`, `POST /api/esps/:id`, `DELETE /api/esps/:id`, `DELETE /api/journal`

## Notes
- Change default credentials (`admin/admin`, `user/user`) and `JWT_SECRET` before any non-local deployment.
- Full usage manual is in `docs/rapport/manuel-utilisation.pdf`.