import express from 'express';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { config } from './config.js';
import { requireAdmin, requireAuth, signToken } from './auth.js';
import { User } from './models/User.js';
import { HttpError } from './httpError.js';

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

const sourceOf = (req) => {
  const source = req.body && typeof req.body.source === 'string' ? req.body.source : 'api';
  return source.replace(/[^\w:-]/g, '').slice(0, 28) || 'api';
};

export function createApiRouter({ engine, mqtt }) {
  const router = express.Router();

  router.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      service: 'aura-home-api',
      version: '1.0.0',
      time: Date.now(),
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      mqtt: {
        url: config.mqtt.url,
        connected: mqtt.connected,
      },
    });
  });

  router.post(
    '/auth/login',
    asyncRoute(async (req, res) => {
      const username = String(req.body?.username || '').toLowerCase().trim();
      const password = String(req.body?.password || '');
      if (!username || !password) {
        throw new HttpError("Nom d'utilisateur et mot de passe requis", 400);
      }

      const user = await User.findOne({ username });
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        throw new HttpError("Nom d'utilisateur ou mot de passe incorrect", 401);
      }

      user.lastLoginAt = new Date();
      await user.save();
      const { token, expiresAt } = signToken(user);
      res.json({
        ok: true,
        token,
        expiresAt,
        user: { username: user.username, role: user.role },
      });
    }),
  );

  router.post('/auth/logout', (req, res) => {
    res.json({ ok: true, message: 'Déconnecté' });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ ok: true, user: req.user });
  });

  router.get(
    '/state',
    requireAuth,
    asyncRoute(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.json(await engine.getState());
    }),
  );

  router.get(
    '/devices',
    requireAuth,
    asyncRoute(async (req, res) => {
      const state = await engine.getState();
      res.json({ ok: true, devices: state.devices });
    }),
  );

  router.get(
    '/esps',
    requireAuth,
    asyncRoute(async (req, res) => {
      const state = await engine.getState();
      res.json({ ok: true, esps: state.esps });
    }),
  );

  router.get(
    '/journal',
    requireAuth,
    asyncRoute(async (req, res) => {
      const limit = Math.min(250, Math.max(1, parseInt(req.query.limit, 10) || 50));
      const category = req.query.category ? String(req.query.category).slice(0, 30) : undefined;
      const source = req.query.source ? String(req.query.source).slice(0, 30) : undefined;
      const result = await engine.getJournal(limit, category, source);
      res.json({ ok: true, ...result });
    }),
  );

  router.delete(
    '/journal',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const result = await engine.clearJournal(sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.get(
    '/history',
    requireAuth,
    asyncRoute(async (req, res) => {
      const metric = String(req.query.metric || 'temperature');
      const limit = Math.min(240, Math.max(1, parseInt(req.query.limit, 10) || 120));
      const result = await engine.getHistory(metric, limit);
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/devices/:id',
    requireAuth,
    asyncRoute(async (req, res) => {
      const patch = {};
      if (req.body.on !== undefined) patch.on = Boolean(req.body.on);
      if (req.body.level !== undefined) patch.level = req.body.level;
      const result = await engine.setDevice(req.params.id, patch, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/scenario',
    requireAuth,
    asyncRoute(async (req, res) => {
      const result = await engine.setScenario(req.body?.mode, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/presence',
    requireAuth,
    asyncRoute(async (req, res) => {
      if (req.body?.override === undefined) {
        throw new HttpError('override doit être true, false ou null', 400);
      }
      const result = await engine.setOverride(req.body.override, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/settings',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const patch = {};
      for (const [key, value] of Object.entries(req.body || {})) {
        if (key !== 'source') patch[key] = value;
      }
      const result = await engine.updateSettings(patch, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/simulate',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const result = await engine.simulate(sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/esps',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const result = await engine.addEsp(req.body, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/esps/:id',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const result = await engine.updateEsp(req.params.id, req.body, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  router.delete(
    '/esps/:id',
    requireAuth,
    requireAdmin,
    asyncRoute(async (req, res) => {
      const result = await engine.deleteEsp(req.params.id, sourceOf(req));
      res.json({ ok: true, ...result });
    }),
  );

  return router;
}
