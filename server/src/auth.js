import jwt from 'jsonwebtoken';
import { config } from './config.js';

export function signToken(user) {
  const token = jwt.sign(
    { sub: String(user._id), username: user.username, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn },
  );
  const decoded = jwt.decode(token);
  return { token, expiresAt: decoded.exp * 1000 };
}

export function readToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

export function requireAuth(req, res, next) {
  const token = readToken(req);
  if (!token) {
    res.status(401).json({ ok: false, error: 'Authentification requise' });
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.user = {
      id: payload.sub,
      username: payload.username,
      role: payload.role,
    };
    next();
  } catch {
    res.status(401).json({ ok: false, error: 'Session invalide ou expirée' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    res.status(401).json({ ok: false, error: 'Authentification requise' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ ok: false, error: 'Rôle administrateur requis' });
    return;
  }
  next();
}
