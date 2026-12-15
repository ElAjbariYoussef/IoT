import { Card } from './ui';

const ACTIVE_LABELS = { auto: 'Auto', present: 'Présent', night: 'Nuit', absent: 'Absent' };

const scenarios = [
  { id: 'auto', name: 'Auto', hint: 'Présence + plage nocturne' },
  { id: 'present', name: 'Présent', hint: 'Éclairage confort' },
  { id: 'night', name: 'Nuit', hint: 'Lumière tamisée' },
  { id: 'absent', name: 'Absent', hint: 'Tout éteint' },
];

export function Scenario({ state, busy, onScenario }) {
  const scenario = state.scenario || {};
  return (
    <Card title="Scénario" subtitle="Choisissez le comportement de la maison.">
      <div className="scenario-grid">
        {scenarios.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`scenario-button ${scenario.mode === item.id ? 'is-active' : ''}`}
            disabled={busy}
            onClick={() => onScenario(item.id)}
          >
            <strong>{item.name}</strong>
            <span>{item.hint}</span>
          </button>
        ))}
      </div>
      <dl className="kv-list">
        <div>
          <dt>Actif</dt>
          <dd>{ACTIVE_LABELS[scenario.active] || scenario.active || '—'}</dd>
        </div>
        <div>
          <dt>Raison</dt>
          <dd>{scenario.reason || '—'}</dd>
        </div>
        <div>
          <dt>Plage nocturne</dt>
          <dd>
            {scenario.nightWindow?.start}–{scenario.nightWindow?.end}
            {scenario.nightWindow?.active ? ' · active' : ''}
          </dd>
        </div>
      </dl>
    </Card>
  );
}
