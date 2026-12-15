import { num, relative, uptime } from '../format';
import { Card } from './ui';

export function Environment({ state }) {
  const sensors = state.sensors || {};
  const comfort = state.comfort || {};
  const esp = sensors.esp || {};

  return (
    <Card
      title="Environnement"
      subtitle={comfort.advice || 'Les conseils de confort apparaissent avec les mesures.'}
    >
      <dl className="kv-list">
        <div>
          <dt>Indice de chaleur</dt>
          <dd>{num(sensors.heatIndex)} °C</dd>
        </div>
        <div>
          <dt>THI</dt>
          <dd>{num(sensors.thi)}</dd>
        </div>
        <div>
          <dt>Seuil LDR</dt>
          <dd>{num(sensors.threshold, 0)}%</dd>
        </div>
        <div>
          <dt>Nœuds ESP32</dt>
          <dd>
            {esp.onlineCount || 0}/{esp.count || 0}
          </dd>
        </div>
      </dl>

      <div className="esp-summary">
        <span className="field-label">Nœud principal</span>
        <p className="muted small">
          {esp.primaryId || '—'} · {esp.ip || 'aucune IP'} · {relative(esp.lastSeen)}
        </p>
        <p className="muted small">
          RSSI {esp.rssi ?? '—'} dBm · activité {uptime(esp.uptime)} · firmware{' '}
          {esp.firmware || '—'}
        </p>
      </div>
    </Card>
  );
}
