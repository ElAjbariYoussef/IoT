import { useEffect, useState } from 'react';
import { Admin } from './components/Admin';
import { Devices } from './components/Devices';
import { Environment } from './components/Environment';
import { History } from './components/History';
import { Journal } from './components/Journal';
import { Login } from './components/Login';
import { Presence } from './components/Presence';
import { Scenario } from './components/Scenario';
import { Sensors } from './components/Sensors';
import { Sidebar } from './components/Sidebar';
import { Badge, Button, Spinner } from './components/ui';
import { relative } from './format';
import { useAuth } from './useAuth';
import { useHome } from './useHome';

const PAGES = [
  {
    id: 'overview',
    label: "Vue d'ensemble",
    description: 'État de la maison en temps réel.',
  },
  {
    id: 'devices',
    label: 'Appareils',
    description: 'Pilotez les lampes et les appareils virtuels.',
  },
  {
    id: 'history',
    label: 'Historique',
    description: 'Mesures des dernières 24 heures.',
  },
  {
    id: 'journal',
    label: 'Journal',
    description: 'Commandes, scénarios et automatisations.',
  },
  {
    id: 'admin',
    label: 'Administration',
    description: 'Réglages et gestion des nœuds ESP32.',
    admin: true,
  },
];

const pageFromHash = () => window.location.hash.replace(/^#/, '') || 'overview';

export default function App() {
  const auth = useAuth();
  const { state, error, loading, busy, lastUpdated, refresh, actions } = useHome({
    enabled: Boolean(auth.user),
    onUnauthorized: auth.expire,
  });
  const [page, setPage] = useState(pageFromHash);

  useEffect(() => {
    const sync = () => setPage(pageFromHash());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  if (auth.checking) {
    return (
      <div className="center-page">
        <div className="login-card">
          <h1>Aura Home</h1>
          <Spinner label="Vérification de la session…" />
        </div>
      </div>
    );
  }

  if (!auth.user) {
    return <Login onLogin={auth.login} notice={auth.notice} />;
  }

  const isAdmin = auth.user.role === 'admin';
  const pages = PAGES.filter((item) => !item.admin || isAdmin);
  const activePage = pages.find((item) => item.id === page) || pages[0];

  const navigate = (id) => {
    window.location.hash = id;
    setPage(id);
  };

  const espOnline = state?.sensors?.esp?.onlineCount || 0;
  const espCount = state?.sensors?.esp?.count || 0;

  return (
    <div className="app-shell">
      <Sidebar
        page={activePage.id}
        pages={pages}
        onNavigate={navigate}
        user={auth.user}
        isAdmin={isAdmin}
        onLogout={auth.logout}
      />

      <div className="app-content">
        <header className="page-head">
          <div>
            <h1>{activePage.label}</h1>
            <p className="muted small">{activePage.description}</p>
          </div>
          <div className="page-actions">
            <Badge tone={espOnline > 0 ? 'ok' : 'neutral'}>
              {espOnline > 0
                ? `${espOnline}/${espCount} nœud${espCount > 1 ? 's' : ''} en ligne`
                : 'Nœuds hors ligne'}
            </Badge>
            <span className="muted small hide-small">Mis à jour {relative(lastUpdated)}</span>
            <Button size="sm" onClick={refresh}>
              Actualiser
            </Button>
          </div>
        </header>

        <main className="page-main">
          {error && (
            <div className="banner banner-error">
              <span>{error}</span>
              <Button size="sm" variant="ghost" onClick={refresh}>
                Réessayer
              </Button>
            </div>
          )}

          {!state ? (
            <div className="boot-card">
              <h1>{loading ? 'Connexion à la maison…' : 'Aucune donnée'}</h1>
              <p className="muted">
                Le tableau de bord attend <code>GET /api/state</code>. Vérifiez que l'API Express et
                MongoDB sont démarrés.
              </p>
              <Spinner label="Récupération de l'état" />
            </div>
          ) : (
            <>
              {activePage.id === 'overview' && (
                <>
                  <Sensors state={state} />
                  <div className="overview-grid">
                    <Scenario state={state} busy={busy} onScenario={actions.setScenario} />
                    <Presence
                      state={state}
                      isAdmin={isAdmin}
                      busy={busy}
                      onOverride={actions.setOverride}
                      onSimulate={actions.simulate}
                    />
                    <Environment state={state} />
                  </div>
                </>
              )}

              {activePage.id === 'devices' && (
                <Devices
                  state={state}
                  busy={busy}
                  onDevice={(id, patch) => actions.setDevice(id, patch)}
                />
              )}

              {activePage.id === 'history' && <History state={state} />}

              {activePage.id === 'journal' && (
                <Journal
                  state={state}
                  isAdmin={isAdmin}
                  busy={busy}
                  onClear={actions.clearJournal}
                />
              )}

              {activePage.id === 'admin' && isAdmin && (
                <Admin
                  state={state}
                  busy={busy}
                  onSaveSettings={actions.updateSettings}
                  onAddEsp={actions.addEsp}
                  onUpdateEsp={actions.updateEsp}
                  onDeleteEsp={actions.deleteEsp}
                />
              )}
            </>
          )}
        </main>

        <footer className="app-footer">
          <span>Aura Home · MQTT · Express · MongoDB · React</span>
          <a href="/api/health" target="_blank" rel="noreferrer">
            État de l'API
          </a>
        </footer>
      </div>
    </div>
  );
}
