import { Button } from './ui';

export function Sidebar({ page, pages, onNavigate, user, isAdmin, onLogout }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <strong>Aura Home</strong>
        <span className="muted small">Domotique</span>
      </div>

      <nav className="sidebar-nav" aria-label="Navigation principale">
        {pages.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item ${page === item.id ? 'is-active' : ''}`}
            onClick={() => onNavigate(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-user">
          <span className="user-name">{user.username}</span>
          <span className="muted small">{isAdmin ? 'administrateur' : 'utilisateur'}</span>
        </div>
        <Button size="sm" variant="ghost" className="wide" onClick={onLogout}>
          Déconnexion
        </Button>
      </div>
    </aside>
  );
}
