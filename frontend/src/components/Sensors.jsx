import { num } from '../format';

const items = [
  {
    key: 'temperature',
    label: 'Température',
    unit: '°C',
    value: (state) => state.sensors?.temperature,
    note: (state) => `Confort ${num(state.settings?.tempMin, 0)}–${num(state.settings?.tempMax, 0)} °C`,
  },
  {
    key: 'humidity',
    label: 'Humidité',
    unit: '%',
    value: (state) => state.sensors?.humidity,
    note: (state) => `Confort ${num(state.settings?.humMin, 0)}–${num(state.settings?.humMax, 0)} %`,
  },
  {
    key: 'light',
    label: 'Lumière',
    unit: '%',
    value: (state) => state.sensors?.lightPercent,
    note: (state) =>
      state.sensors?.dark === true
        ? 'Sous le seuil (sombre)'
        : state.sensors?.dark === false
          ? 'Au-dessus du seuil'
          : 'Aucune mesure LDR',
  },
  {
    key: 'comfort',
    label: 'Confort',
    unit: '',
    value: (state) => state.comfort?.score,
    note: (state) => state.comfort?.label || 'En attente de données',
  },
];

export function Sensors({ state }) {
  return (
    <div className="sensor-grid">
      {items.map((item) => {
        const value = item.value(state);
        return (
          <article className="sensor-card" key={item.key}>
            <span className="sensor-label">{item.label}</span>
            <span className="sensor-value">
              {value === null || value === undefined ? '—' : num(value, item.key === 'comfort' ? 0 : 1)}
              {value === null || value === undefined ? '' : <small>{item.unit}</small>}
            </span>
            <span className="sensor-note">{item.note(state)}</span>
          </article>
        );
      })}
    </div>
  );
}
