import { useState } from 'react';
import { Button } from './ui';

export function Login({ onLogin, notice }) {
  const [username, setUsername] = useState('user');
  const [password, setPassword] = useState('user');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onLogin(username, password);
    } catch (err) {
      setError(err.message || 'Connexion impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <h1>Aura Home</h1>
        <p className="muted">Connectez-vous pour contrôler la maison.</p>

        {notice && <div className="notice">{notice}</div>}
        {error && <div className="notice notice-error">{error}</div>}

        <label className="field">
          <span className="field-label">Nom d'utilisateur</span>
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
        </label>
        <label className="field">
          <span className="field-label">Mot de passe</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <Button type="submit" variant="primary" disabled={busy} className="wide">
          {busy ? 'Connexion…' : 'Se connecter'}
        </Button>

        <p className="login-hint">
          Comptes de démonstration : <code>user / user</code> et <code>admin / admin</code>
        </p>
      </form>
    </div>
  );
}
