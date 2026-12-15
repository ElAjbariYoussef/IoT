import { useCallback, useEffect, useState } from 'react';
import { api, clearSession, getStoredUser, getToken, saveSession } from './api';

export function useAuth() {
  const [user, setUser] = useState(() => getStoredUser());
  const [checking, setChecking] = useState(() => Boolean(getToken()));
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!getToken()) {
      setChecking(false);
      return () => {
        cancelled = true;
      };
    }
    api
      .me()
      .then((data) => {
        if (cancelled) return;
        setUser(data.user);
        localStorage.setItem('aura.user', JSON.stringify(data.user));
      })
      .catch(() => {
        if (cancelled) return;
        clearSession();
        setUser(null);
        setNotice('Votre session a expiré. Veuillez vous reconnecter.');
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (username, password) => {
    const data = await api.login(username.trim(), password);
    saveSession(data.token, data.user);
    setUser(data.user);
    setNotice('');
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // The API is stateless; a failed logout must not keep the UI signed in.
    }
    clearSession();
    setUser(null);
  }, []);

  const expire = useCallback(() => {
    clearSession();
    setUser(null);
    setNotice('Your session expired. Please sign in again.');
  }, []);

  return { user, checking, notice, login, logout, expire };
}
