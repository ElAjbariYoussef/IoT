import { useState } from 'react';
import { clock, num } from '../format';
import { Card, Empty } from './ui';

const METRICS = [
  { id: 'temperature', label: 'Température', unit: '°C' },
  { id: 'humidity', label: 'Humidité', unit: '%' },
  { id: 'light', label: 'Lumière', unit: '%' },
];

function Sparkline({ points }) {
  const width = 320;
  const height = 84;
  const pad = 6;
  if (points.length < 2) return <Empty>En attente de l'historique…</Empty>;

  const values = points.map((point) => Number(point.v));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x = pad + (index / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((Number(point.v) - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Graphique d'historique"
      preserveAspectRatio="none"
    >
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} className="spark-base" />
      <polyline points={coords.join(' ')} className="spark-line" />
    </svg>
  );
}

export function History({ state }) {
  const [metric, setMetric] = useState('temperature');
  const active = METRICS.find((item) => item.id === metric);
  const points = state.history?.[metric] || [];
  const values = points.map((point) => Number(point.v));
  const current = values.length ? values[values.length - 1] : null;
  const min = values.length ? Math.min(...values) : null;
  const max = values.length ? Math.max(...values) : null;

  return (
    <Card
      title="Historique"
      subtitle="120 dernières mesures stockées dans MongoDB."
      action={
        <div className="tabs">
          {METRICS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`tab ${item.id === metric ? 'is-active' : ''}`}
              onClick={() => setMetric(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="history-stats">
        <div>
          <span className="muted small">Actuel</span>
          <strong>
            {num(current)} {active.unit}
          </strong>
        </div>
        <div>
          <span className="muted small">Minimum</span>
          <strong>
            {num(min)} {active.unit}
          </strong>
        </div>
        <div>
          <span className="muted small">Maximum</span>
          <strong>
            {num(max)} {active.unit}
          </strong>
        </div>
      </div>
      <Sparkline points={points} />
      <div className="history-axis muted small">
        <span>{points.length ? clock(points[0].t) : '—'}</span>
        <span>{points.length ? clock(points[points.length - 1].t) : '—'}</span>
      </div>
    </Card>
  );
}
