import { Badge, Card, Empty, Toggle } from './ui';

export function Devices({ state, busy, onDevice }) {
  const devices = state.devices || [];
  const active = devices.filter((device) => device.on).length;

  return (
    <Card
      title="Appareils"
      subtitle="Les lampes sont pilotées via l'ESP32 ; le ventilateur et le chauffage sont virtuels."
      action={
        <Badge tone={active ? 'ok' : 'neutral'}>
          {active} allumé{active > 1 ? 's' : ''}
        </Badge>
      }
    >
      {devices.length === 0 ? (
        <Empty>Aucun appareil enregistré.</Empty>
      ) : (
        <ul className="device-list">
          {devices.map((device) => {
            const offline = device.type === 'physical' && !device.espOnline;
            return (
              <li className={`device-row ${device.on ? 'is-on' : ''}`} key={device.id}>
                <div className="device-info">
                  <div className="device-title">
                    <strong>{device.name}</strong>
                    {device.type === 'physical' && (
                      <span className="tag">{device.slot?.toUpperCase()}</span>
                    )}
                    {offline && <Badge tone="warn">nœud hors ligne</Badge>}
                  </div>
                  <span className="muted small">
                    {device.room}
                    {device.type === 'physical' ? ` · GPIO ${device.pin}` : ' · virtuel'}
                  </span>
                </div>

                <div className="device-controls">
                  <span className="device-level">{device.on ? `${device.level}%` : 'Éteint'}</span>
                  <Toggle
                    checked={device.on}
                    disabled={busy}
                    label={`Activer ${device.name}`}
                    onChange={(on) => onDevice(device.id, { on })}
                  />
                </div>

                {device.on && (
                  <input
                    className="level-slider"
                    type="range"
                    min="1"
                    max="100"
                    value={device.level}
                    disabled={busy}
                    aria-label={`Luminosité de ${device.name}`}
                    onChange={(event) => onDevice(device.id, { level: Number(event.target.value) })}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
