import { relative } from '../format';
import { Badge, Button, Card } from './ui';

export function Presence({ state, isAdmin, busy, onOverride, onSimulate }) {
  const presence = state.presence || {};
  const people = presence.people || [];
  const anyone = Boolean(presence.anyone);

  return (
    <Card
      title="Présence"
      subtitle="Détection des téléphones par Wi-Fi, rapportée par les nœuds ESP32."
      action={
        <Badge tone={anyone ? 'ok' : 'neutral'}>
          {anyone ? 'Quelqu’un est là' : 'Personne à la maison'}
        </Badge>
      }
    >
      <div className="presence-status">
        <span className={`presence-dot ${anyone ? 'is-on' : ''}`} />
        <div>
          <strong>{anyone ? 'Présence détectée' : 'Aucune présence détectée'}</strong>
          <span className="muted small block">
            {presence.stale
              ? 'Données capteur obsolètes'
              : `Mis à jour ${relative(presence.updated)}`}
            {presence.override !== null && presence.override !== undefined
              ? ' · mode manuel'
              : ''}
          </span>
        </div>
      </div>

      <div className="button-row">
        <Button
          size="sm"
          variant={presence.override === null || presence.override === undefined ? 'primary' : 'default'}
          disabled={busy}
          onClick={() => onOverride(null)}
        >
          Capteurs
        </Button>
        <Button
          size="sm"
          variant={presence.override === true ? 'primary' : 'default'}
          disabled={busy}
          onClick={() => onOverride(true)}
        >
          Forcer présent
        </Button>
        <Button
          size="sm"
          variant={presence.override === false ? 'primary' : 'default'}
          disabled={busy}
          onClick={() => onOverride(false)}
        >
          Forcer absent
        </Button>
      </div>

      {people.length > 0 && (
        <ul className="people-list">
          {people.map((person) => (
            <li key={`${person.name}-${person.ip}`}>
              <span className={`presence-dot small ${person.online ? 'is-on' : ''}`} />
              <span>{person.name}</span>
              <span className="muted small">{person.ip || 'aucune IP'}</span>
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <Button
          size="sm"
          className="wide"
          disabled={busy || state.scenario?.active !== 'absent'}
          onClick={onSimulate}
        >
          Simuler une présence (mode Absent uniquement)
        </Button>
      )}
    </Card>
  );
}
