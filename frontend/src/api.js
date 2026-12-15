const TOKEN_KEY = 'aura.token';
const USER_KEY = 'aura.user';
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API_BASE}${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  let data = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok || data?.ok === false) {
    throw new ApiError(data?.error || `Request failed (HTTP ${response.status})`, response.status);
  }
  return data;
}

const post = (path, body = {}) =>
  request(path, { method: 'POST', body: JSON.stringify({ source: 'react', ...body }) });

export const api = {
  login: (username, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => post('/api/auth/logout'),
  me: () => request('/api/auth/me'),

  getState: () => request('/api/state'),
  health: () => request('/api/health'),

  setDevice: (id, patch) => post(`/api/devices/${encodeURIComponent(id)}`, patch),
  setScenario: (mode) => post('/api/scenario', { mode }),
  setOverride: (override) => post('/api/presence', { override }),

  updateSettings: (patch) => post('/api/settings', patch),
  addEsp: (body) => post('/api/esps', body),
  updateEsp: (id, body) => post(`/api/esps/${encodeURIComponent(id)}`, body),
  deleteEsp: (id) => request(`/api/esps/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  simulate: () => post('/api/simulate'),
  clearJournal: () => request('/api/journal', { method: 'DELETE' }),
};
