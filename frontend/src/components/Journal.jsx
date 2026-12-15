import { clockSeconds } from '../format';
import { Button, Card, Empty } from './ui';

const TONES = {
  command: 'neutral',
  scenario: 'info',
  presence: 'ok',
  automation: 'info',
  simulation: 'warn',
  settings: 'neutral',
  system: 'neutral',
  sync: 'neutral',
  esp32: 'info',
  mqtt: 'neutral',
};

const LABELS = {
  command: 'Commande',
  scenario: 'Scénario',
  presence: 'Présence',
  automation: 'Automatisation',
  simulation: 'Simulation',
  settings: 'Réglages',
  system: 'Système',
  sync: 'Synchro',
  esp32: 'ESP32',
  mqtt: 'MQTT',
};

export function Journal({ state, isAdmin, busy, onClear }) {
  const entries = state.journal || [];

  return (
    <Card
      title="Journal"
      subtitle={`${state.journalTotal || entries.length} événements enregistrés, du plus récent au plus ancien.`}
      action={
        isAdmin ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || entries.length === 0}
            onClick={() => {
              if (window.confirm('Effacer le journal des commandes ?')) onClear();
            }}
          >
            Effacer
          </Button>
        ) : null
      }
    >
      {entries.length === 0 ? (
        <Empty>Aucun événement pour le moment.</Empty>
      ) : (
        <ul className="journal-list">
          {entries.slice(0, 30).map((entry) => (
            <li key={entry.id}>
              <span className="journal-time">{clockSeconds(entry.ts)}</span>
              <span className={`journal-tag tag-${TONES[entry.category] || 'neutral'}`}>
                {LABELS[entry.category] || entry.category}
              </span>
              <span className="journal-message">{entry.message}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
