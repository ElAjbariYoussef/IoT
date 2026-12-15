import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

const POLL_MS = 4000;

export function useHome({ enabled, onUnauthorized }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const unauthorized = useRef(onUnauthorized);

  useEffect(() => {
    unauthorized.current = onUnauthorized;
  }, [onUnauthorized]);

  const load = useCallback(
    async ({ quiet = true } = {}) => {
      if (!enabled || inFlight.current) return;
      inFlight.current = true;
      try {
        const data = await api.getState();
        if (!mounted.current) return;
        setState(data);
        setLastUpdated(Date.now());
        setError('');
      } catch (err) {
        if (err?.status === 401) {
          unauthorized.current?.();
          return;
        }
        if (mounted.current) setError(err.message || "Impossible de joindre l'API");
      } finally {
        inFlight.current = false;
        if (mounted.current) setLoading(false);
      }
    },
    [enabled],
  );

  useEffect(() => {
    mounted.current = true;
    if (!enabled) {
      setState(null);
      setError('');
      setLoading(true);
      setLastUpdated(null);
      return () => {
        mounted.current = false;
      };
    }

    load({ quiet: false });
    const timer = window.setInterval(() => load(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, load]);

  const send = useCallback(
    async (action) => {
      setBusy(true);
      try {
        const data = await action();
        if (data?.state) setState(data.state);
        else await load({ quiet: false });
        setError('');
        return data;
      } catch (err) {
        if (err?.status === 401) {
          unauthorized.current?.();
          return null;
        }
        setError(err.message || 'Échec de la commande');
        await load({ quiet: false });
        return null;
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [load],
  );

  return {
    state,
    error,
    loading,
    busy,
    lastUpdated,
    refresh: () => load({ quiet: false }),
    actions: {
      setDevice: (id, patch) => send(() => api.setDevice(id, patch)),
      setScenario: (mode) => send(() => api.setScenario(mode)),
      setOverride: (override) => send(() => api.setOverride(override)),
      updateSettings: (patch) => send(() => api.updateSettings(patch)),
      addEsp: (body) => send(() => api.addEsp(body)),
      updateEsp: (id, body) => send(() => api.updateEsp(id, body)),
      deleteEsp: (id) => send(() => api.deleteEsp(id)),
      simulate: () => send(() => api.simulate()),
      clearJournal: () => send(() => api.clearJournal()),
    },
  };
}
