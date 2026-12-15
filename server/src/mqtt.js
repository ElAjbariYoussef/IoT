import mqtt from 'mqtt';
import { config } from './config.js';

const SUBSCRIPTIONS = [
  'home/+/telemetry',
  'home/+/status',
  'home/+/presence',
  'home/+/leds/+/state',
  'home/leds/+/state',
  'home/presence',
];

export function createMqttClient() {
  const client = mqtt.connect(config.mqtt.url, {
    clientId: `${config.mqtt.clientId}-${Math.random().toString(16).slice(2, 8)}`,
    username: config.mqtt.username || undefined,
    password: config.mqtt.password || undefined,
    reconnectPeriod: 5000,
    connectTimeout: 10000,
    clean: true,
  });

  client.on('connect', () => {
    console.log(`[mqtt] connected to ${config.mqtt.url}`);
    client.subscribe(SUBSCRIPTIONS, { qos: 1 }, (error) => {
      if (error) console.error(`[mqtt] subscribe failed: ${error.message}`);
    });
  });

  client.on('reconnect', () => console.log('[mqtt] reconnecting…'));
  client.on('error', (error) => console.error(`[mqtt] ${error.message}`));
  client.on('offline', () => console.warn('[mqtt] offline'));

  return client;
}

function parsePayload(buffer) {
  const raw = buffer.toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function attachMqttHandlers(client, engine) {
  client.on('message', (topic, buffer) => {
    const parts = String(topic).split('/');
    if (parts[0] !== 'home') return;

    const payload = parsePayload(buffer);
    const safe = (promise) =>
      promise.catch((error) => console.error(`[engine] ${topic}: ${error.message}`));

    // Legacy topic: home/presence
    if (parts.length === 2 && parts[1] === 'presence') {
      safe(engine.onPresence(null, payload));
      return;
    }

    // Legacy topic: home/leds/<deviceId>/state
    if (parts.length === 4 && parts[1] === 'leds' && parts[3] === 'state') {
      safe(engine.onLedState(null, null, parts[2], payload));
      return;
    }

    const espId = parts[1];
    if (!espId || espId === 'server') return;

    // home/<id>/telemetry | status | presence
    if (parts.length === 3) {
      if (parts[2] === 'telemetry') safe(engine.onTelemetry(espId, payload));
      else if (parts[2] === 'status') safe(engine.onStatus(espId, payload));
      else if (parts[2] === 'presence') safe(engine.onPresence(espId, payload));
      return;
    }

    // home/<id>/leds/<slot>/state
    if (parts.length === 5 && parts[2] === 'leds' && parts[4] === 'state') {
      safe(engine.onLedState(espId, parts[3], null, payload));
    }
  });
}
