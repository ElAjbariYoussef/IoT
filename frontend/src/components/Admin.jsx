import { useState } from 'react';
import { relative } from '../format';
import { Badge, Button, Card, Field } from './ui';

const SLOTS = ['l1', 'l2', 'l3'];

function SettingsForm({ settings, busy, onSave }) {
  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await onSave({
      ldrThreshold: Number(form.get('ldrThreshold')),
      autoLight: form.get('autoLight') === 'on',
      autoLightLevel: Number(form.get('autoLightLevel')),
      nightStart: String(form.get('nightStart')),
      nightEnd: String(form.get('nightEnd')),
      absentSimulation: form.get('absentSimulation') === 'on',
      presenceStaleSec: Number(form.get('presenceStaleSec')),
      espStaleSec: Number(form.get('espStaleSec')),
      tempMin: Number(form.get('tempMin')),
      tempMax: Number(form.get('tempMax')),
      humMin: Number(form.get('humMin')),
      humMax: Number(form.get('humMax')),
    });
  };

  return (
    <form className="settings-form" key={JSON.stringify(settings)} onSubmit={submit}>
      <div className="form-grid">
        <Field label="Seuil LDR (%)">
          <input name="ldrThreshold" type="number" min="0" max="100" defaultValue={settings.ldrThreshold} />
        </Field>
        <Field label="Niveau de l'éclairage auto (%)">
          <input
            name="autoLightLevel"
            type="number"
            min="5"
            max="100"
            defaultValue={settings.autoLightLevel}
          />
        </Field>
        <Field label="Début de la nuit">
          <input name="nightStart" type="time" defaultValue={settings.nightStart} />
        </Field>
        <Field label="Fin de la nuit">
          <input name="nightEnd" type="time" defaultValue={settings.nightEnd} />
        </Field>
        <Field label="Délai de présence (s)">
          <input
            name="presenceStaleSec"
            type="number"
            min="30"
            max="3600"
            defaultValue={settings.presenceStaleSec}
          />
        </Field>
        <Field label="Délai ESP32 (s)">
          <input name="espStaleSec" type="number" min="10" max="600" defaultValue={settings.espStaleSec} />
        </Field>
        <Field label="Température confort min (°C)">
          <input name="tempMin" type="number" min="-10" max="40" defaultValue={settings.tempMin} />
        </Field>
        <Field label="Température confort max (°C)">
          <input name="tempMax" type="number" min="-5" max="45" defaultValue={settings.tempMax} />
        </Field>
        <Field label="Humidité confort min (%)">
          <input name="humMin" type="number" min="0" max="100" defaultValue={settings.humMin} />
        </Field>
        <Field label="Humidité confort max (%)">
          <input name="humMax" type="number" min="0" max="100" defaultValue={settings.humMax} />
        </Field>
      </div>

      <div className="check-row">
        <label className="check">
          <input type="checkbox" name="autoLight" defaultChecked={settings.autoLight} />
          Éclairage automatique à l'obscurité
        </label>
        <label className="check">
          <input type="checkbox" name="absentSimulation" defaultChecked={settings.absentSimulation} />
          Simuler une présence en mode absent
        </label>
      </div>

      <Button type="submit" variant="primary" disabled={busy}>
        Enregistrer les réglages
      </Button>
    </form>
  );
}

function EspForm({ esp, busy, onSubmit, onCancel }) {
  const [targets, setTargets] = useState(
    (esp?.config?.presenceTargets || []).map((target) => `${target.name}=${target.ip}`).join('\n'),
  );

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const leds = SLOTS.map((slot) => ({
      slot,
      enabled: form.get(`led_${slot}`) === 'on',
      name: esp?.devices?.find((device) => device.slot === slot)?.name || '',
    }));
    await onSubmit({
      id: String(form.get('id') || '').trim(),
      name: String(form.get('name') || '').trim(),
      location: String(form.get('location') || '').trim(),
      ldrThreshold: Number(form.get('ldrThreshold')),
      presenceTargets: targets,
      leds,
    });
  };

  return (
    <form className="esp-form" onSubmit={submit}>
      <div className="form-grid">
        <Field
          label="Identifiant du nœud"
          hint="Lettres minuscules, chiffres, - ou _. Laisser vide pour générer automatiquement."
        >
          <input
            name="id"
            defaultValue={esp?.id || ''}
            placeholder="esp32-02"
            disabled={Boolean(esp)}
            required={Boolean(esp)}
          />
        </Field>
        <Field label="Nom">
          <input name="name" defaultValue={esp?.name || ''} placeholder="Nœud chambre" />
        </Field>
        <Field label="Emplacement">
          <input name="location" defaultValue={esp?.location || 'Maison'} />
        </Field>
        <Field label="Seuil LDR (%)">
          <input
            name="ldrThreshold"
            type="number"
            min="0"
            max="100"
            defaultValue={esp?.threshold ?? 30}
          />
        </Field>
      </div>

      <Field label="Cibles de présence" hint="Une par ligne, format Nom=IP. Jusqu'à 12.">
        <textarea rows="3" value={targets} onChange={(event) => setTargets(event.target.value)} />
      </Field>

      <fieldset className="led-checks">
        <legend>Sorties lumière</legend>
        {SLOTS.map((slot) => {
          const existing = esp?.devices?.find((device) => device.slot === slot);
          return (
            <label className="check" key={slot}>
              <input type="checkbox" name={`led_${slot}`} defaultChecked={Boolean(existing)} />
              {slot.toUpperCase()}
              <span className="muted small">{existing ? existing.name : "créer l'appareil"}</span>
            </label>
          );
        })}
      </fieldset>

      <div className="button-row">
        <Button type="submit" variant="primary" size="sm" disabled={busy}>
          {esp ? 'Enregistrer le nœud' : 'Ajouter le nœud'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

export function Admin({ state, busy, onSaveSettings, onAddEsp, onUpdateEsp, onDeleteEsp }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState('');
  const esps = state.esps || [];

  return (
    <div className="admin-grid">
      <Card title="Réglages administrateur" subtitle="Seuils d'automatisation et plages de confort.">
        <SettingsForm settings={state.settings} busy={busy} onSave={onSaveSettings} />
      </Card>

      <Card
        title="Nœuds ESP32"
        subtitle="Chaque nœud gère jusqu'à trois sorties lumière physiques."
        action={
          <Button size="sm" onClick={() => setAdding((value) => !value)}>
            {adding ? 'Fermer' : 'Ajouter un nœud'}
          </Button>
        }
      >
        {adding && (
          <EspForm
            busy={busy}
            onSubmit={async (body) => {
              const result = await onAddEsp(body);
              if (result) setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        )}

        <ul className="esp-list">
          {esps.map((esp) => (
            <li key={esp.id}>
              <div className="esp-head">
                <div>
                  <div className="esp-title">
                    <strong>{esp.name}</strong>
                    <code>{esp.id}</code>
                    {esp.primary && <Badge tone="info">principal</Badge>}
                    <Badge tone={esp.online ? 'ok' : 'neutral'}>
                      {esp.online ? 'en ligne' : 'hors ligne'}
                    </Badge>
                  </div>
                  <span className="muted small">
                    {esp.location} · {esp.devices.length} lumière{esp.devices.length === 1 ? '' : 's'} ·
                    vu {relative(esp.lastSeen)}
                  </span>
                </div>
                <div className="button-row">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditing((value) => (value === esp.id ? '' : esp.id))}
                  >
                    {editing === esp.id ? 'Fermer' : 'Modifier'}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Supprimer ${esp.name} (${esp.id}) ?`)) onDeleteEsp(esp.id);
                    }}
                  >
                    Supprimer
                  </Button>
                </div>
              </div>

              {editing === esp.id && (
                <EspForm
                  esp={esp}
                  busy={busy}
                  onSubmit={async (body) => {
                    const result = await onUpdateEsp(esp.id, body);
                    if (result) setEditing('');
                  }}
                  onCancel={() => setEditing('')}
                />
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
