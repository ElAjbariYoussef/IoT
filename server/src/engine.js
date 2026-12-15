import { randomUUID } from 'node:crypto';
import { Device } from './models/Device.js';
import { Esp } from './models/Esp.js';
import { HomeState } from './models/HomeState.js';
import { Journal } from './models/Journal.js';
import { Reading } from './models/Reading.js';
import {
  PRIMARY_ESP_ID,
  SLOTS,
  SLOT_LEVELS,
  SLOT_NAMES,
  SLOT_PINS,
  defaultDevices,
  defaultEsp,
  defaultState,
} from './defaults.js';
import { HttpError } from './httpError.js';

const JOURNAL_LIMIT = 250;
const HISTORY_LIMIT = 120;

const clamp = (value, min, max) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
};
const num = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const round1 = (value) => Math.round(Number(value) * 10) / 10;
const text = (value, max) =>
  String(value === undefined || value === null ? '' : value).trim().slice(0, max);
const SCENARIO_LABELS = { auto: 'Auto', present: 'Présent', night: 'Nuit', absent: 'Absent' };
const validTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const minsOfDay = (value) => {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
};
const slug = (value) =>
  String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
const isSlug = (value) => /^[a-z0-9][a-z0-9_-]{1,31}$/.test(value);

const isNightWindow = (settings, date) => {
  const minutes = date.getHours() * 60 + date.getMinutes();
  const start = minsOfDay(settings.nightStart);
  const end = minsOfDay(settings.nightEnd);
  if (start === end) return false;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
};

const cleanDoc = (doc) => {
  const copy = { ...doc };
  delete copy._id;
  delete copy.__v;
  return copy;
};

const average = (values) =>
  values.length ? round1(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

export class HomeEngine {
  constructor(mqttClient) {
    this.mqtt = mqttClient;
    this.chain = Promise.resolve();
    this.timers = [];
  }

  queue(task) {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => {});
    return run;
  }

  async load() {
    let state = await HomeState.findOne({ key: 'home' }).lean();
    if (!state) {
      await HomeState.create(defaultState());
      state = await HomeState.findOne({ key: 'home' }).lean();
    }
    const esps = await Esp.find().lean();
    const devices = await Device.find().lean();
    return {
      state,
      esps,
      devices,
      actions: [],
      readings: [],
      journal: [],
      deletedEspIds: [],
      deletedDeviceIds: [],
    };
  }

  async persist(ctx) {
    ctx.state.meta.lastUpdate = Date.now();
    await HomeState.replaceOne({ key: 'home' }, cleanDoc(ctx.state), { upsert: true });

    for (const esp of ctx.esps) {
      await Esp.replaceOne({ espId: esp.espId }, cleanDoc(esp), { upsert: true });
    }
    if (ctx.deletedEspIds.length) {
      await Esp.deleteMany({ espId: { $in: ctx.deletedEspIds } });
    }

    for (const device of ctx.devices) {
      await Device.replaceOne({ deviceId: device.deviceId }, cleanDoc(device), { upsert: true });
    }
    if (ctx.deletedDeviceIds.length) {
      await Device.deleteMany({ deviceId: { $in: ctx.deletedDeviceIds } });
    }

    if (ctx.readings.length) {
      await Reading.insertMany(ctx.readings);
    }

    if (ctx.journal.length) {
      await Journal.insertMany(ctx.journal);
      const total = await Journal.countDocuments();
      const excess = total - JOURNAL_LIMIT;
      if (excess > 0) {
        const oldest = await Journal.find().sort({ ts: 1 }).limit(excess).select('_id').lean();
        await Journal.deleteMany({ _id: { $in: oldest.map((entry) => entry._id) } });
      }
    }
  }

  publish(actions) {
    for (const action of actions) {
      try {
        this.mqtt.publish(
          action.topic,
          action.payload,
          { qos: action.qos ?? 1, retain: Boolean(action.retain) },
          (error) => {
            if (error) console.warn(`[mqtt] publish ${action.topic}: ${error.message}`);
          },
        );
      } catch (error) {
        console.warn(`[mqtt] publish ${action.topic}: ${error.message}`);
      }
    }
  }

  log(ctx, source, message, opts = {}) {
    ctx.journal.push({
      id: randomUUID(),
      ts: Date.now(),
      source: String(source || 'system').slice(0, 28),
      category: opts.category || 'system',
      message: String(message || '').slice(0, 300),
      deviceId: opts.deviceId || '',
      detail: String(opts.detail || '').slice(0, 500),
    });
  }

  findEsp(ctx, espId) {
    return ctx.esps.find((esp) => esp.espId === espId) || null;
  }

  primaryEspId(ctx) {
    return ctx.state.settings.primaryEspId || ctx.esps[0]?.espId || PRIMARY_ESP_ID;
  }

  resolveEspId(ctx, espId) {
    if (!espId || espId === 'esp' || espId === 'presence') return this.primaryEspId(ctx);
    return espId;
  }

  physicalDevices(ctx) {
    return ctx.devices.filter((device) => device.type === 'physical');
  }

  devicesOfEsp(ctx, espId) {
    return ctx.devices.filter((device) => device.type === 'physical' && device.espId === espId);
  }

  findDeviceBySlot(ctx, espId, slot) {
    return (
      ctx.devices.find(
        (device) => device.type === 'physical' && device.espId === espId && device.slot === slot,
      ) || null
    );
  }

  deviceTopic(device, suffix) {
    if (device.espId && device.slot) {
      return `home/${device.espId}/leds/${device.slot}/${suffix}`;
    }
    return `home/leds/${device.deviceId}/${suffix}`;
  }

  thresholdTopic(espId) {
    return `home/${espId}/ldr/threshold/set`;
  }

  cmdTopic(espId) {
    return `home/${espId}/cmd`;
  }

  valuesOf(ctx, key) {
    const values = [];
    for (const esp of ctx.esps) {
      const raw = esp.sensors ? esp.sensors[key] : null;
      if (raw === null || raw === undefined || raw === '') continue;
      const value = Number(raw);
      if (Number.isFinite(value)) values.push(value);
    }
    return values;
  }

  aggregateSensors(ctx, beforeDark) {
    const state = ctx.state;
    const previousDark = beforeDark !== undefined ? beforeDark : state.sensors?.dark ?? null;
    const temps = this.valuesOf(ctx, 'temperature');
    const hums = this.valuesOf(ctx, 'humidity');
    const lights = this.valuesOf(ctx, 'lightPercent');
    const raws = this.valuesOf(ctx, 'lightRaw');
    const thresholds = this.valuesOf(ctx, 'threshold');

    const sensors = {
      temperature: average(temps),
      humidity: average(hums),
      lightPercent: lights.length ? Math.round(average(lights)) : null,
      lightRaw: raws.length ? Math.round(average(raws)) : null,
      threshold: state.settings.ldrThreshold,
      deviceThreshold: average(thresholds),
      dark: null,
      thi: null,
      heatIndex: null,
      esp: {},
    };

    if (sensors.lightPercent === null) {
      sensors.dark = null;
    } else if (previousDark === null || previousDark === undefined) {
      sensors.dark = sensors.lightPercent < state.settings.ldrThreshold;
    } else if (previousDark && sensors.lightPercent >= state.settings.ldrThreshold + 3) {
      sensors.dark = false;
    } else if (!previousDark && sensors.lightPercent <= state.settings.ldrThreshold - 3) {
      sensors.dark = true;
    } else {
      sensors.dark = previousDark;
    }

    const online = ctx.esps.filter((esp) => esp.online);
    const primary =
      this.findEsp(ctx, state.settings.primaryEspId) || online[0] || ctx.esps[0] || null;
    const lastSeen = ctx.esps.reduce((max, esp) => Math.max(max, Number(esp.lastSeen) || 0), 0);

    sensors.esp = {
      online: online.length > 0,
      count: ctx.esps.length,
      onlineCount: online.length,
      primaryId: primary ? primary.espId : '',
      ip: primary ? primary.ip : '',
      rssi: primary ? primary.rssi : null,
      uptime: primary ? primary.uptime : null,
      firmware: primary ? primary.firmware : '',
      freeHeap: primary ? primary.freeHeap : null,
      lastSeen: lastSeen || null,
    };

    // Keep the previous value because comfort needs the freshly aggregated sensors.
    ctx.state.sensors = { ...(ctx.state.sensors || {}), ...sensors };
    this.comfortFor(ctx);
    return previousDark !== ctx.state.sensors.dark;
  }

  comfortFor(ctx) {
    const state = ctx.state;
    const sensors = state.sensors;
    const settings = state.settings;
    const temperature = sensors.temperature;
    const humidity = sensors.humidity;
    const light = sensors.lightPercent;

    if (temperature === null || humidity === null) {
      state.comfort = {
        score: null,
        label: 'Inconnu',
        tempScore: null,
        humScore: null,
        lightScore: null,
        thi: null,
        heatIndex: null,
        advice: "En attente des mesures de température et d'humidité du DHT22",
      };
      sensors.thi = null;
      sensors.heatIndex = null;
      return;
    }

    let tempScore;
    if (temperature < settings.tempMin) {
      tempScore = clamp(100 - (settings.tempMin - temperature) * 12, 0, 100);
    } else if (temperature > settings.tempMax) {
      tempScore = clamp(100 - (temperature - settings.tempMax) * 12, 0, 100);
    } else {
      tempScore = 100;
    }

    let humScore;
    if (humidity < settings.humMin) {
      humScore = clamp(100 - (settings.humMin - humidity) * 3, 0, 100);
    } else if (humidity > settings.humMax) {
      humScore = clamp(100 - (humidity - settings.humMax) * 3.5, 0, 100);
    } else {
      humScore = 100;
    }

    let lightScore = 70;
    if (light !== null) {
      if (light >= 30 && light <= 75) lightScore = 100;
      else if (light < 30) lightScore = clamp(70 + light, 40, 100);
      else lightScore = clamp(100 - (light - 75) * 1.2, 40, 100);
    }

    const score = Math.round(tempScore * 0.5 + humScore * 0.35 + lightScore * 0.15);
    const label =
      score >= 85 ? 'Excellent' : score >= 70 ? 'Bon' : score >= 55 ? 'Moyen' : 'Faible';
    const thi = temperature - 0.55 * (1 - humidity / 100) * (temperature - 14.5);

    let heatIndex = null;
    if (temperature >= 26) {
      const t = (temperature * 9) / 5 + 32;
      const r = humidity;
      const hiF =
        -42.379 +
        2.04901523 * t +
        10.14333127 * r -
        0.22475541 * t * r -
        0.00683783 * t * t -
        0.05481717 * r * r +
        0.00122874 * t * t * r +
        0.00085282 * t * r * r -
        0.00000199 * t * t * r * r;
      heatIndex = round1(((hiF - 32) * 5) / 9);
    }

    const advice = [];
    if (temperature < settings.tempMin) advice.push('Trop frais — augmentez le chauffage');
    if (temperature > settings.tempMax) advice.push('Trop chaud — aérez ou refroidissez la pièce');
    if (humidity < settings.humMin) advice.push("L'air est sec — envisagez un humidificateur");
    if (humidity > settings.humMax) advice.push("L'humidité est élevée — aérez la pièce");
    if (light !== null && light < 20) advice.push('La pièce est assez sombre');
    if (light !== null && light > 85) advice.push('La luminosité est très élevée');

    state.comfort = {
      score,
      label,
      tempScore: Math.round(tempScore),
      humScore: Math.round(humScore),
      lightScore: Math.round(lightScore),
      thi: round1(thi),
      heatIndex,
      advice: advice[0] || 'Conditions confortables',
    };
    sensors.thi = round1(thi);
    sensors.heatIndex = heatIndex;
  }

  recomputePresence(ctx) {
    const presence = ctx.state.presence;
    let detected = false;
    for (const person of presence.people) {
      if (!person.sources || typeof person.sources !== 'object') person.sources = {};
      person.online = Object.keys(person.sources).some((id) => Boolean(person.sources[id]));
      if (person.online) detected = true;
    }
    presence.detected = detected;
    if (presence.override == null) presence.anyone = detected;
    return detected;
  }

  clearEspPresenceSources(ctx, espId) {
    for (const person of ctx.state.presence.people) {
      if (person.sources && person.sources[espId] !== undefined) delete person.sources[espId];
    }
    this.recomputePresence(ctx);
  }

  ensureAutoLightDevice(ctx) {
    const state = ctx.state;
    const current = ctx.devices.find((device) => device.deviceId === state.automation.autoLightDevice);
    if (current && current.type === 'physical') return;
    const primary = this.findEsp(ctx, state.settings.primaryEspId);
    const primaryDevices = primary ? this.devicesOfEsp(ctx, primary.espId) : [];
    const chosen =
      primaryDevices.find((device) => device.slot === 'l1') ||
      primaryDevices[0] ||
      this.physicalDevices(ctx)[0];
    state.automation.autoLightDevice = chosen ? chosen.deviceId : null;
    if (!chosen) state.automation.autoLightActive = false;
  }

  applyDevice(ctx, deviceId, patch, source, opts = {}) {
    const device = ctx.devices.find((item) => item.deviceId === deviceId);
    if (!device) throw new HttpError(`Appareil inconnu : ${deviceId}`, 404);

    const before = { on: device.on, level: device.level };
    let on = patch.on !== undefined ? Boolean(patch.on) : device.on;
    let level =
      patch.level !== undefined ? clamp(Math.round(Number(patch.level)), 0, 100) : device.level;

    if (patch.level !== undefined && patch.on === undefined) on = level > 0;
    if (on) {
      if (level <= 0) level = device.lastLevel || 100;
      device.lastLevel = level;
    } else {
      if (level > 0) device.lastLevel = level;
      level = 0;
    }

    const changed = device.on !== on || device.level !== level;
    device.on = on;
    device.level = level;

    if (!changed && !opts.force) return { changed: false, device };

    device.lastChanged = Date.now();
    if (!opts.silent) ctx.state.stats.commands += 1;

    if (device.type === 'physical') {
      ctx.actions.push({
        topic: this.deviceTopic(device, 'set'),
        payload: JSON.stringify({ on, level }),
        qos: 1,
        retain: true,
      });
    }

    if (changed && !opts.silent) {
      this.log(ctx, source, `${device.name} → ${on ? `ALLUMÉ ${level} %` : 'ÉTEINT'}`, {
        category: 'command',
        deviceId,
      });
    }

    if (
      !opts.auto &&
      ctx.state.automation.autoLightActive &&
      deviceId === ctx.state.automation.autoLightDevice
    ) {
      ctx.state.automation.autoLightActive = false;
    }

    return { changed, device, before };
  }

  sceneActions(ctx, name) {
    const out = [];
    const esps = [...ctx.esps].sort((a, b) => {
      if (Boolean(a.primary) === Boolean(b.primary)) return a.espId.localeCompare(b.espId);
      return a.primary ? -1 : 1;
    });

    for (const esp of esps) {
      const devices = this.devicesOfEsp(ctx, esp.espId).sort((a, b) =>
        a.slot.localeCompare(b.slot),
      );
      for (const device of devices) {
        if (name === 'present') {
          if (esp.primary) {
            if (device.slot === 'l1') out.push([device.deviceId, { on: true, level: 80 }]);
            else if (device.slot === 'l2') out.push([device.deviceId, { on: false }]);
            else out.push([device.deviceId, { on: true, level: 30 }]);
          } else {
            out.push([device.deviceId, { on: true, level: 50 }]);
          }
        } else if (name === 'night') {
          if (esp.primary) {
            if (device.slot === 'l1') out.push([device.deviceId, { on: false }]);
            else if (device.slot === 'l2') out.push([device.deviceId, { on: true, level: 20 }]);
            else out.push([device.deviceId, { on: true, level: 10 }]);
          } else {
            out.push([device.deviceId, { on: true, level: 10 }]);
          }
        } else {
          out.push([device.deviceId, { on: false }]);
        }
      }
    }

    const temperature = ctx.state.sensors?.temperature ?? null;
    if (name === 'present') {
      out.push(['fan', { on: temperature !== null && temperature >= 25, level: 40 }]);
      out.push(['heater', { on: temperature !== null && temperature <= 19, level: 60 }]);
    } else if (name === 'night') {
      out.push(['fan', { on: temperature !== null && temperature >= 27, level: 25 }]);
      out.push(['heater', { on: temperature !== null && temperature <= 19, level: 40 }]);
    } else if (name === 'absent') {
      out.push(['fan', { on: false }]);
      out.push(['heater', { on: false }]);
    } else {
      return null;
    }
    return out;
  }

  applyScene(ctx, name, source, reason) {
    const scene = this.sceneActions(ctx, name);
    if (!scene) throw new HttpError(`Scénario inconnu : ${name}`, 400);

    const details = [];
    for (const [deviceId, patch] of scene) {
      const device = ctx.devices.find((item) => item.deviceId === deviceId);
      if (!device) continue;
      const before = { on: device.on, level: device.level };
      const result = this.applyDevice(ctx, deviceId, patch, source, { silent: true, auto: true });
      if (result.changed) {
        const beforeText = before.on ? `${before.level}%` : 'off';
        details.push(
          `${device.name} ${beforeText} → ${device.on ? `${device.level}%` : 'off'}`,
        );
      }
    }

    ctx.state.scenario.active = name;
    ctx.state.scenario.applied = true;
    ctx.state.scenario.reason = reason;
    ctx.state.scenario.changedAt = Date.now();
    ctx.state.automation.autoLightActive = false;
    ctx.state.stats.scenarios += 1;

    this.log(
      ctx,
      source,
      `Scénario → ${SCENARIO_LABELS[name] || name}${
        details.length
          ? ` (${details.length} appareil${details.length > 1 ? 's' : ''} modifié${
              details.length > 1 ? 's' : ''
            })`
          : ' (aucun changement)'
      }`,
      { category: 'scenario', detail: details.join(' · ') },
    );
  }

  evaluateAuto(ctx, reason) {
    const state = ctx.state;
    if (state.scenario.mode !== 'auto') return false;
    if (state.presence.updated == null && state.presence.override == null) {
      state.scenario.reason = 'en attente des données de présence';
      return false;
    }
    const anyone =
      state.presence.override != null ? state.presence.override : state.presence.detected;
    const night = isNightWindow(state.settings, new Date());
    const target = !anyone ? 'absent' : night ? 'night' : 'present';
    const why = !anyone ? 'absence de présence' : night ? 'plage nocturne' : 'présence détectée';

    if (target === state.scenario.active && state.scenario.applied) {
      state.scenario.reason = reason || why;
      return false;
    }
    this.applyScene(ctx, target, 'automation', reason || why);
    return true;
  }

  autoLightTransition(ctx, beforeDark) {
    const state = ctx.state;
    if (!state.settings.autoLight) return;
    if (state.scenario.active !== 'present') return;
    const sensors = state.sensors;
    const device = ctx.devices.find(
      (item) => item.deviceId === state.automation.autoLightDevice,
    );
    if (!device) return;

    if (sensors.dark === true && beforeDark !== true && !device.on) {
      const result = this.applyDevice(
        ctx,
        device.deviceId,
        { on: true, level: state.settings.autoLightLevel },
        'automation',
        { silent: true, auto: true },
      );
      if (result.changed) {
        state.automation.autoLightActive = true;
        this.log(
          ctx,
          'automation',
          `Éclairage automatique ALLUMÉ — obscurité sous le seuil (${
            sensors.lightPercent === null ? '?' : sensors.lightPercent
         } % < ${state.settings.ldrThreshold} %)`,
          { category: 'automation', deviceId: device.deviceId },
        );
      }
    } else if (sensors.dark !== true && state.automation.autoLightActive) {
      this.applyDevice(ctx, device.deviceId, { on: false }, 'automation', {
        silent: true,
        auto: true,
      });
      state.automation.autoLightActive = false;
      this.log(ctx, 'automation', 'Éclairage automatique ÉTEINT — lumière du jour détectée', {
        category: 'automation',
        deviceId: device.deviceId,
      });
    }
  }

  handleTelemetry(ctx, espId, payload) {
    if (!payload || typeof payload !== 'object') return false;
    const esp = this.findEsp(ctx, espId);
    if (!esp) {
      const meta = ctx.state.meta;
      if (!meta.unknownEsp) meta.unknownEsp = {};
      const last = Number(meta.unknownEsp[espId]) || 0;
      if (Date.now() - last > 60000) {
        meta.unknownEsp[espId] = Date.now();
        this.log(ctx, 'mqtt', `Télémétrie ignorée d'un ESP32 non enregistré « ${espId.slice(0, 32)} »`);
      }
      return false;
    }

    const wasOnline = esp.online;
    const beforeDark = ctx.state.sensors?.dark ?? null;
    let updated = false;

    if (payload.temperature !== undefined) {
      const value = num(payload.temperature, null);
      if (value !== null && value > -40 && value < 80) {
        esp.sensors.temperature = round1(value);
        updated = true;
      }
    }
    if (payload.humidity !== undefined) {
      const value = num(payload.humidity, null);
      if (value !== null && value >= 0 && value <= 100) {
        esp.sensors.humidity = round1(value);
        updated = true;
      }
    }
    if (payload.light !== undefined) {
      const value = num(payload.light, null);
      if (value !== null) {
        esp.sensors.lightPercent = clamp(Math.round(value), 0, 100);
        updated = true;
      }
    }
    if (payload.lightRaw !== undefined) {
      const value = num(payload.lightRaw, null);
      if (value !== null) esp.sensors.lightRaw = Math.round(value);
    }
    if (payload.threshold !== undefined) {
      const value = num(payload.threshold, null);
      if (value !== null) esp.sensors.threshold = clamp(round1(value), 0, 100);
    }
    if (esp.sensors.lightPercent !== null) {
      const nodeThreshold =
        esp.sensors.threshold !== null
          ? esp.sensors.threshold
          : ctx.state.settings.ldrThreshold;
      esp.sensors.dark = esp.sensors.lightPercent < nodeThreshold;
    } else if (payload.dark !== undefined && typeof payload.dark === 'boolean') {
      esp.sensors.dark = payload.dark;
    }

    esp.online = true;
    esp.lastSeen = Date.now();
    esp.sensors.updated = Date.now();
    if (payload.rssi !== undefined) esp.rssi = Math.round(num(payload.rssi, esp.rssi));
    if (payload.ip) esp.ip = String(payload.ip).slice(0, 40);
    if (payload.uptime !== undefined) esp.uptime = Math.max(0, Math.round(num(payload.uptime, 0)));
    if (payload.firmware) esp.firmware = String(payload.firmware).slice(0, 24);
    if (payload.heap !== undefined) esp.freeHeap = Math.round(num(payload.heap, 0));

    const darkChanged = this.aggregateSensors(ctx, beforeDark);
    if (updated) {
      const now = Date.now();
      const sensors = ctx.state.sensors;
      for (const [metric, value] of [
        ['temperature', sensors.temperature],
        ['humidity', sensors.humidity],
        ['light', sensors.lightPercent],
      ]) {
        if (value !== null && value !== undefined) {
          ctx.readings.push({ metric, value, ts: now });
        }
      }
      if (darkChanged) this.autoLightTransition(ctx, beforeDark);
    }

    if (!wasOnline) {
      this.log(ctx, 'esp32', `${esp.name} en ligne${esp.ip ? ` · ${esp.ip}` : ''}`);
    }
    return updated;
  }

  handlePresence(ctx, espId, payload) {
    if (!payload || typeof payload !== 'object') return false;
    const esp = this.findEsp(ctx, espId);
    if (!esp) return false;

    const list = Array.isArray(payload.people) ? payload.people : [];
    const reported = {};
    const beforeOnline = {};
    for (const person of ctx.state.presence.people) {
      beforeOnline[`${person.name}|${person.ip}`] = Boolean(person.online);
    }

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const name = text(item.name, 40) || 'Personne';
      const ip = text(item.ip, 40);
      let person =
        (ip && ctx.state.presence.people.find((entry) => entry.ip === ip)) ||
        ctx.state.presence.people.find((entry) => entry.name === name);
      if (!person) {
        person = { name, ip, online: false, lastSeen: null, sources: {} };
        ctx.state.presence.people.push(person);
      }
      person.name = name;
      person.ip = ip;
      if (!person.sources || typeof person.sources !== 'object') person.sources = {};
      person.sources[espId] = Boolean(item.online);
      if (item.online) person.lastSeen = Date.now();
      reported[ip || name] = true;
    }

    for (const person of ctx.state.presence.people) {
      const key = person.ip || person.name;
      if (!reported[key] && person.sources && person.sources[espId] !== undefined) {
        delete person.sources[espId];
      }
    }

    esp.online = true;
    esp.lastSeen = Date.now();
    esp.presence.anyone = Boolean(payload.anyone);
    esp.presence.updated = Date.now();
    esp.presence.people = list.map((item) => ({
      name: text(item.name, 40) || 'Personne',
      ip: text(item.ip, 40),
      online: Boolean(item.online),
    }));

    const previousDetected = ctx.state.presence.detected;
    ctx.state.presence.updated = Date.now();
    ctx.state.presence.stale = false;
    const detected = this.recomputePresence(ctx);

    let changed = false;
    for (const person of ctx.state.presence.people) {
      const key = `${person.name}|${person.ip}`;
      const prior = beforeOnline[key];
      if (prior !== undefined && prior !== person.online) {
        this.log(
          ctx,
          'esp32',
          person.online
            ? `${person.name} arrivé(e) (téléphone sur le Wi-Fi)`
            : `${person.name} parti(e) (téléphone injoignable)`,
          { category: 'presence' },
        );
        changed = true;
      }
    }
    if (previousDetected !== detected) {
      ctx.state.presence.lastChange = Date.now();
      this.log(
        ctx,
        'esp32',
        detected
          ? 'Présence détectée sur le réseau Wi-Fi'
          : 'Aucun téléphone connu détecté sur le réseau Wi-Fi',
        { category: 'presence' },
      );
      changed = true;
    }

    this.aggregateSensors(ctx);
    const before = ctx.state.scenario.active;
    if (this.evaluateAuto(ctx, 'mise à jour de présence')) changed = true;
    return changed || before !== ctx.state.scenario.active;
  }

  markEspOffline(ctx, espId, reason) {
    const esp = this.findEsp(ctx, espId);
    if (!esp || !esp.online) return false;
    esp.online = false;
    this.clearEspPresenceSources(ctx, espId);
    this.aggregateSensors(ctx);
    this.log(ctx, 'esp32', `${esp.name} hors ligne${reason ? ` (${reason})` : ''}`);
    this.evaluateAuto(ctx, 'ESP32 hors ligne');
    return true;
  }

  handleEspStatus(ctx, espId, payload) {
    if (!payload || typeof payload !== 'object') return false;
    const esp = this.findEsp(ctx, espId);
    if (!esp) return false;
    if (payload.online === false) {
      return this.markEspOffline(ctx, espId, 'dernier message MQTT');
    }
    const wasOnline = esp.online;
    esp.online = true;
    esp.lastSeen = Date.now();
    if (payload.ip) esp.ip = String(payload.ip).slice(0, 40);
    if (payload.rssi !== undefined) esp.rssi = Math.round(num(payload.rssi, esp.rssi));
    if (payload.uptime !== undefined) {
      esp.uptime = Math.max(0, Math.round(num(payload.uptime, 0)));
    }
    if (payload.firmware) esp.firmware = String(payload.firmware).slice(0, 24);
    if (payload.heap !== undefined) esp.freeHeap = Math.round(num(payload.heap, 0));
    if (!wasOnline) {
      this.log(ctx, 'esp32', `${esp.name} connecté à MQTT${esp.ip ? ` · ${esp.ip}` : ''}`);
    }
    this.aggregateSensors(ctx);
    return !wasOnline;
  }

  handleLedState(ctx, espId, slot, deviceId, payload) {
    if (!payload || typeof payload !== 'object') return false;
    let device = deviceId
      ? ctx.devices.find((item) => item.deviceId === deviceId)
      : null;
    if (!device && espId && slot) device = this.findDeviceBySlot(ctx, espId, slot);
    if (!device || device.type !== 'physical') return false;

    let on = Boolean(payload.on);
    let level = clamp(Math.round(num(payload.level, on ? 100 : 0)), 0, 100);
    if (!on) level = 0;
    else if (level === 0) level = 100;

    if (device.on === on && device.level === level) return false;
    device.on = on;
    device.level = level;
    if (on) device.lastLevel = level;
    device.lastChanged = Date.now();
    this.log(
      ctx,
      'esp32',
      `État matériel de ${device.name} synchronisé : ${on ? `ALLUMÉ ${level} %` : 'ÉTEINT'}`,
      { category: 'sync', deviceId: device.deviceId },
    );
    return true;
  }

  handleSettings(ctx, patch, source) {
    const settings = ctx.state.settings;
    const changes = [];
    const errors = [];

    if (patch.nightStart !== undefined && !validTime(patch.nightStart)) {
      errors.push('nightStart doit être au format HH:MM');
    }
    if (patch.nightEnd !== undefined && !validTime(patch.nightEnd)) {
      errors.push('nightEnd doit être au format HH:MM');
    }
    if (patch.tempMin !== undefined || patch.tempMax !== undefined) {
      if (num(patch.tempMin, settings.tempMin) >= num(patch.tempMax, settings.tempMax)) {
        errors.push('tempMin doit être inférieur à tempMax');
      }
    }
    if (patch.humMin !== undefined || patch.humMax !== undefined) {
      if (num(patch.humMin, settings.humMin) >= num(patch.humMax, settings.humMax)) {
        errors.push('humMin doit être inférieur à humMax');
      }
    }
    if (errors.length) throw new HttpError(errors.join('; '), 400);

    if (patch.ldrThreshold !== undefined) {
      const value = clamp(round1(num(patch.ldrThreshold, settings.ldrThreshold)), 0, 100);
      if (value !== settings.ldrThreshold) {
        settings.ldrThreshold = value;
        ctx.state.sensors.threshold = value;
        for (const esp of ctx.esps) {
          esp.threshold = value;
          if (esp.sensors.lightPercent !== null) {
            esp.sensors.dark = esp.sensors.lightPercent < value;
          }
          ctx.actions.push({
            topic: this.thresholdTopic(esp.espId),
            payload: String(value),
            qos: 1,
            retain: true,
          });
        }
        changes.push(`seuil LDR → ${value} %`);
        const beforeDark = ctx.state.sensors.dark;
        this.aggregateSensors(ctx);
        if (beforeDark !== ctx.state.sensors.dark) this.autoLightTransition(ctx, beforeDark);
      }
    }

    if (patch.autoLight !== undefined) {
      const value = Boolean(patch.autoLight);
      if (value !== settings.autoLight) {
        settings.autoLight = value;
        changes.push(`éclairage auto ${value ? 'activé' : 'désactivé'}`);
        if (!value && ctx.state.automation.autoLightActive) {
          this.applyDevice(ctx, ctx.state.automation.autoLightDevice, { on: false }, 'automation', {
            silent: true,
            auto: true,
          });
          ctx.state.automation.autoLightActive = false;
        } else if (
          value &&
          ctx.state.sensors.dark === true &&
          ctx.state.scenario.active === 'present'
        ) {
          this.autoLightTransition(ctx, false);
        }
      }
    }

    if (patch.autoLightLevel !== undefined) {
      settings.autoLightLevel = clamp(Math.round(num(patch.autoLightLevel, settings.autoLightLevel)), 5, 100);
      changes.push(`niveau éclairage auto → ${settings.autoLightLevel} %`);
      if (ctx.state.automation.autoLightActive) {
        this.applyDevice(
          ctx,
          ctx.state.automation.autoLightDevice,
          { on: true, level: settings.autoLightLevel },
          'automation',
          { silent: true, auto: true },
        );
      }
    }

    if (patch.nightStart !== undefined && patch.nightStart !== settings.nightStart) {
      settings.nightStart = patch.nightStart;
      changes.push(`début de nuit → ${patch.nightStart}`);
    }
    if (patch.nightEnd !== undefined && patch.nightEnd !== settings.nightEnd) {
      settings.nightEnd = patch.nightEnd;
      changes.push(`fin de nuit → ${patch.nightEnd}`);
    }
    if (patch.absentSimulation !== undefined) {
      const value = Boolean(patch.absentSimulation);
      if (value !== settings.absentSimulation) {
        settings.absentSimulation = value;
        changes.push(`simulation d'absence ${value ? 'activée' : 'désactivée'}`);
      }
    }
    if (patch.presenceStaleSec !== undefined) {
      const value = clamp(Math.round(num(patch.presenceStaleSec, settings.presenceStaleSec)), 30, 3600);
      if (value !== settings.presenceStaleSec) {
        settings.presenceStaleSec = value;
        changes.push(`délai de présence → ${value} s`);
      }
    }
    if (patch.espStaleSec !== undefined) {
      const value = clamp(Math.round(num(patch.espStaleSec, settings.espStaleSec)), 10, 600);
      if (value !== settings.espStaleSec) {
        settings.espStaleSec = value;
        changes.push(`délai ESP32 → ${value} s`);
      }
    }

    if (
      patch.tempMin !== undefined ||
      patch.tempMax !== undefined ||
      patch.humMin !== undefined ||
      patch.humMax !== undefined
    ) {
      const nextTempMin = clamp(num(patch.tempMin, settings.tempMin), -10, 40);
      const nextTempMax = clamp(num(patch.tempMax, settings.tempMax), -5, 45);
      const nextHumMin = clamp(num(patch.humMin, settings.humMin), 0, 100);
      const nextHumMax = clamp(num(patch.humMax, settings.humMax), 0, 100);
      if (nextTempMin < nextTempMax && nextHumMin < nextHumMax) {
        if (nextTempMin !== settings.tempMin) {
          settings.tempMin = nextTempMin;
          changes.push(`température confort min → ${nextTempMin} °C`);
        }
        if (nextTempMax !== settings.tempMax) {
          settings.tempMax = nextTempMax;
          changes.push(`température confort max → ${nextTempMax} °C`);
        }
        if (nextHumMin !== settings.humMin) {
          settings.humMin = nextHumMin;
          changes.push(`humidité confort min → ${nextHumMin} %`);
        }
        if (nextHumMax !== settings.humMax) {
          settings.humMax = nextHumMax;
          changes.push(`humidité confort max → ${nextHumMax} %`);
        }
        this.comfortFor(ctx);
      }
    }

    if (changes.length) {
      this.log(ctx, source, `Réglages mis à jour : ${changes.join(', ')}`, { category: 'settings' });
    }
    this.evaluateAuto(ctx, 'plage horaire modifiée');
    return changes;
  }

  handleScenario(ctx, mode, source) {
    const allowed = ['auto', 'present', 'absent', 'night'];
    if (!allowed.includes(mode)) {
      throw new HttpError('mode doit valoir : auto, present, absent ou night', 400);
    }
    if (mode === 'auto') {
      ctx.state.scenario.mode = 'auto';
      ctx.state.scenario.changedAt = Date.now();
      this.log(ctx, source, 'Mode scénario → Auto (présence + plage nocturne)', {
        category: 'scenario',
      });
      this.evaluateAuto(ctx, 'mode auto activé');
    } else {
      ctx.state.scenario.mode = mode;
      this.applyScene(ctx, mode, source, 'sélection manuelle');
    }
  }

  handleOverride(ctx, value, source) {
    const override = value === null || value === 'auto' || value === undefined ? null : Boolean(value);
    ctx.state.presence.override = override;
    ctx.state.presence.anyone = override === null ? ctx.state.presence.detected : override;
    this.log(
      ctx,
      source,
      override === null
        ? 'Forçage de présence annulé (capteurs Wi-Fi utilisés)'
        : override
          ? 'Présence forcée : PRÉSENT'
          : 'Présence forcée : ABSENT',
      { category: 'presence' },
    );
    this.evaluateAuto(ctx, 'forçage de présence');
  }

  applySimulation(ctx, source) {
    if (ctx.state.scenario.active !== 'absent') {
      throw new HttpError('La simulation de présence est disponible uniquement en scénario Absent', 409);
    }
    const devices = this.physicalDevices(ctx);
    if (!devices.length) throw new HttpError('Aucune lampe disponible', 400);
    const onLights = devices.filter((device) => device.on);
    const offLights = devices.filter((device) => !device.on);

    let device;
    if (offLights.length && (onLights.length === 0 || Math.random() < 0.7)) {
      device = offLights[Math.floor(Math.random() * offLights.length)];
      const level = 25 + Math.floor(Math.random() * 55);
      this.applyDevice(ctx, device.deviceId, { on: true, level }, source, { silent: true });
      this.log(ctx, source, `Simulation de présence — ${device.name} ALLUMÉE ${level} %`, {
        category: 'simulation',
        deviceId: device.deviceId,
      });
    } else if (onLights.length) {
      device = onLights[Math.floor(Math.random() * onLights.length)];
      this.applyDevice(ctx, device.deviceId, { on: false }, source, { silent: true });
      this.log(ctx, source, `Simulation de présence — ${device.name} ÉTEINTE`, {
        category: 'simulation',
        deviceId: device.deviceId,
      });
    }
    return device?.deviceId || null;
  }

  tick(ctx) {
    let changed = false;
    const now = Date.now();
    for (const esp of ctx.esps) {
      if (
        esp.online &&
        esp.lastSeen &&
        now - esp.lastSeen > ctx.state.settings.espStaleSec * 1000
      ) {
        if (
          this.markEspOffline(
            ctx,
            esp.espId,
            `aucune télémétrie depuis ${ctx.state.settings.espStaleSec} s`,
          )
        ) {
          changed = true;
        }
      }
    }

    const presence = ctx.state.presence;
    if (
      !presence.stale &&
      presence.updated &&
      now - presence.updated > ctx.state.settings.presenceStaleSec * 1000
    ) {
      presence.stale = true;
      this.log(
        ctx,
        'system',
        `Données de présence obsolètes (dernière mise à jour il y a ${ctx.state.settings.presenceStaleSec} s)`,
        { category: 'presence' },
      );
      changed = true;
    }

    this.aggregateSensors(ctx);
    if (this.evaluateAuto(ctx, null)) changed = true;
    return changed;
  }

  sanitizeTargets(input) {
    const out = [];
    const seen = {};
    const push = (name, ip) => {
      const cleanIp = text(ip, 45);
      if (!cleanIp || !/^[0-9a-fA-F:.]+$/.test(cleanIp) || cleanIp.indexOf(':') === 0) return;
      if (seen[cleanIp]) return;
      seen[cleanIp] = true;
      out.push({ name: text(name, 40) || cleanIp, ip: cleanIp });
    };

    let items = input;
    if (typeof input === 'string') {
      items = input.split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean);
    }
    if (!Array.isArray(items)) return out;
    for (const item of items) {
      if (out.length >= 12) break;
      if (typeof item === 'string') {
        const eq = item.indexOf('=');
        if (eq > 0) push(item.slice(0, eq).trim(), item.slice(eq + 1).trim());
        else push(item, item);
      } else if (item && typeof item === 'object') {
        push(item.name, item.ip || item.address);
      }
    }
    return out;
  }

  normaliseLeds(body, location) {
    const supplied = Array.isArray(body?.leds) ? body.leds : [];
    const bySlot = {};
    for (const item of supplied) {
      if (item && SLOTS.includes(item.slot)) bySlot[item.slot] = item;
    }
    return SLOTS.map((slot) => {
      const item = bySlot[slot] || {};
      const enabled =
        item.enabled !== undefined ? Boolean(item.enabled) : bySlot[slot] ? true : supplied.length === 0;
      return {
        slot,
        name: text(item.name, 44) || (location ? `${location} ${SLOT_NAMES[slot]}` : SLOT_NAMES[slot]),
        enabled,
      };
    });
  }

  createDeviceForSlot(ctx, esp, slot, name) {
    const deviceId = `${esp.espId}_${slot}`;
    if (ctx.devices.some((device) => device.deviceId === deviceId)) return null;
    const device = {
      deviceId,
      name: name || SLOT_NAMES[slot],
      room: esp.location,
      kind: 'light',
      type: 'physical',
      icon: 'light',
      pin: SLOT_PINS[slot],
      espId: esp.espId,
      slot,
      on: false,
      level: 0,
      lastLevel: SLOT_LEVELS[slot],
      lastChanged: Date.now(),
    };
    ctx.devices.push(device);
    return device;
  }

  publishEspSync(ctx, esp) {
    ctx.actions.push({
      topic: this.thresholdTopic(esp.espId),
      payload: String(esp.threshold),
      qos: 1,
      retain: true,
    });
    if (esp.config?.presenceTargets?.length) {
      ctx.actions.push({
        topic: this.cmdTopic(esp.espId),
        payload: JSON.stringify({ cmd: 'config', presenceTargets: esp.config.presenceTargets }),
        qos: 1,
        retain: false,
      });
    }
    for (const device of this.devicesOfEsp(ctx, esp.espId)) {
      ctx.actions.push({
        topic: this.deviceTopic(device, 'set'),
        payload: JSON.stringify({ on: device.on, level: device.level }),
        qos: 1,
        retain: true,
      });
    }
    ctx.actions.push({
      topic: this.cmdTopic(esp.espId),
      payload: JSON.stringify({ cmd: 'report' }),
      qos: 1,
      retain: false,
    });
  }

  handleEspAdd(ctx, body, source) {
    body = body && typeof body === 'object' ? body : {};
    let id = slug(body.id || body.espId);
    if (!id) {
      let n = 1;
      do {
        n += 1;
        id = `esp32-${String(n).padStart(2, '0')}`;
      } while (this.findEsp(ctx, id) && n < 100);
    }
    if (!isSlug(id) || id === 'esp') {
      throw new HttpError("L'identifiant ESP doit contenir 2 à 32 lettres minuscules, chiffres, - ou _", 400);
    }
    if (this.findEsp(ctx, id)) {
      throw new HttpError(`Un ESP32 avec l'identifiant « ${id} » existe déjà`, 409);
    }

    const name = text(body.name, 48) || `ESP32 ${id}`;
    const location = text(body.location, 48) || 'Maison';
    const threshold = clamp(round1(num(body.ldrThreshold, ctx.state.settings.ldrThreshold)), 0, 100);
    const leds = this.normaliseLeds(body, location);

    for (const led of leds) {
      if (led.enabled && ctx.devices.some((device) => device.deviceId === `${id}_${led.slot}`)) {
        throw new HttpError(`Collision d'identifiant pour ${id}_${led.slot}`, 409);
      }
    }

    const esp = defaultEsp({
      espId: id,
      name,
      location,
      primary: ctx.esps.length === 0,
      threshold,
    });
    esp.online = false;
    esp.config.presenceTargets = this.sanitizeTargets(body.presenceTargets);
    ctx.esps.push(esp);

    for (const led of leds) {
      if (led.enabled) this.createDeviceForSlot(ctx, esp, led.slot, led.name);
    }
    if (!ctx.state.settings.primaryEspId || !this.findEsp(ctx, ctx.state.settings.primaryEspId)) {
      ctx.state.settings.primaryEspId = id;
      esp.primary = true;
    }
    this.ensureAutoLightDevice(ctx);
    this.publishEspSync(ctx, esp);
    this.log(ctx, source, `Nœud ESP32 ajouté : ${name} (${id})`, {
      category: 'settings',
      detail: leds.filter((led) => led.enabled).map((led) => `${led.slot} ${led.name}`).join(' · '),
    });
    this.aggregateSensors(ctx);
    return id;
  }

  handleEspUpdate(ctx, espId, body, source) {
    const esp = this.findEsp(ctx, espId);
    if (!esp) throw new HttpError(`Nœud ESP32 inconnu : ${espId}`, 404);
    body = body && typeof body === 'object' ? body : {};

    if (body.name !== undefined) esp.name = text(body.name, 48) || esp.name;
    if (body.location !== undefined) esp.location = text(body.location, 48) || esp.location;
    if (body.ldrThreshold !== undefined) {
      esp.threshold = clamp(round1(num(body.ldrThreshold, esp.threshold)), 0, 100);
      if (esp.sensors.lightPercent !== null) {
        esp.sensors.dark = esp.sensors.lightPercent < esp.threshold;
      }
      ctx.actions.push({
        topic: this.thresholdTopic(esp.espId),
        payload: String(esp.threshold),
        qos: 1,
        retain: true,
      });
    }
    if (body.presenceTargets !== undefined) {
      esp.config.presenceTargets = this.sanitizeTargets(body.presenceTargets);
      ctx.actions.push({
        topic: this.cmdTopic(esp.espId),
        payload: JSON.stringify({ cmd: 'config', presenceTargets: esp.config.presenceTargets }),
        qos: 1,
        retain: false,
      });
    }

    if (body.leds !== undefined) {
      const leds = this.normaliseLeds(body, esp.location);
      for (const led of leds) {
        if (
          led.enabled &&
          !this.findDeviceBySlot(ctx, esp.espId, led.slot) &&
          ctx.devices.some((device) => device.deviceId === `${esp.espId}_${led.slot}`)
        ) {
          throw new HttpError(`Collision d'identifiant pour ${esp.espId}_${led.slot}`, 409);
        }
      }
      for (const led of leds) {
        const device = this.findDeviceBySlot(ctx, esp.espId, led.slot);
        if (led.enabled) {
          if (device) {
            device.name = led.name;
            device.room = esp.location;
          } else if (!this.createDeviceForSlot(ctx, esp, led.slot, led.name)) {
            throw new HttpError(`Collision d'identifiant pour ${esp.espId}_${led.slot}`, 409);
          }
        } else if (device) {
          this.applyDevice(ctx, device.deviceId, { on: false }, source, { silent: true });
          ctx.actions.push({
            topic: this.deviceTopic(device, 'set'),
            payload: JSON.stringify({ on: false, level: 0 }),
            qos: 1,
            retain: true,
          });
          ctx.deletedDeviceIds.push(device.deviceId);
          ctx.devices = ctx.devices.filter((item) => item.deviceId !== device.deviceId);
        }
      }
    } else {
      for (const device of this.devicesOfEsp(ctx, esp.espId)) device.room = esp.location;
    }

    this.ensureAutoLightDevice(ctx);
    ctx.actions.push({
      topic: this.cmdTopic(esp.espId),
      payload: JSON.stringify({ cmd: 'report' }),
      qos: 1,
      retain: false,
    });
    this.log(ctx, source, `Nœud ESP32 mis à jour : ${esp.name} (${esp.espId})`, {
      category: 'settings',
    });
    this.aggregateSensors(ctx);
    return esp.espId;
  }

  handleEspDelete(ctx, espId, source) {
    const esp = this.findEsp(ctx, espId);
    if (!esp) throw new HttpError(`Nœud ESP32 inconnu : ${espId}`, 404);

    for (const device of this.devicesOfEsp(ctx, esp.espId)) {
      ctx.actions.push({
        topic: this.deviceTopic(device, 'set'),
        payload: JSON.stringify({ on: false, level: 0 }),
        qos: 1,
        retain: true,
      });
      ctx.deletedDeviceIds.push(device.deviceId);
    }
    ctx.devices = ctx.devices.filter((device) => !(device.type === 'physical' && device.espId === espId));
    this.clearEspPresenceSources(ctx, espId);
    ctx.esps = ctx.esps.filter((item) => item.espId !== espId);
    ctx.deletedEspIds.push(espId);

    if (ctx.state.settings.primaryEspId === espId) {
      const next = ctx.esps[0];
      ctx.state.settings.primaryEspId = next ? next.espId : '';
      for (const item of ctx.esps) item.primary = Boolean(next && item.espId === next.espId);
    }
    this.ensureAutoLightDevice(ctx);
    this.aggregateSensors(ctx);
    this.log(ctx, source, `Nœud ESP32 supprimé : ${esp.name} (${esp.espId})`, {
      category: 'settings',
    });
  }

  snapshotEsp(ctx, esp) {
    const devices = this.devicesOfEsp(ctx, esp.espId).sort((a, b) => a.slot.localeCompare(b.slot));
    return {
      id: esp.espId,
      name: esp.name,
      location: esp.location,
      primary: Boolean(esp.primary),
      online: Boolean(esp.online),
      ip: esp.ip,
      rssi: esp.rssi,
      uptime: esp.uptime,
      firmware: esp.firmware,
      freeHeap: esp.freeHeap,
      lastSeen: esp.lastSeen,
      threshold: esp.threshold,
      sensors: esp.sensors,
      presence: {
        anyone: Boolean(esp.presence.anyone),
        updated: esp.presence.updated,
        people: esp.presence.people.length,
      },
      config: { presenceTargets: esp.config.presenceTargets || [] },
      devices: devices.map((device) => ({
        id: device.deviceId,
        slot: device.slot,
        name: device.name,
        room: device.room,
        pin: device.pin,
        on: device.on,
        level: device.level,
        lastLevel: device.lastLevel,
      })),
      deviceIds: devices.map((device) => device.deviceId),
    };
  }

  async buildSnapshot(ctx, journalLimit = 60) {
    const state = ctx.state;
    const now = Date.now();
    const anyone =
      state.presence.override != null ? state.presence.override : state.presence.detected;

    const devices = ctx.devices.map((device) => {
      const { _id, __v, createdAt, updatedAt, ...clean } = device;
      if (clean.type !== 'physical') return { ...clean, id: clean.deviceId, espOnline: true };
      const esp = this.findEsp(ctx, clean.espId);
      return { ...clean, id: clean.deviceId, espOnline: Boolean(esp && esp.online) };
    });

    const [journal, journalTotal, temperature, humidity, light] = await Promise.all([
      Journal.find().sort({ ts: -1 }).limit(journalLimit).lean(),
      Journal.countDocuments(),
      Reading.find({ metric: 'temperature' }).sort({ ts: -1 }).limit(HISTORY_LIMIT).lean(),
      Reading.find({ metric: 'humidity' }).sort({ ts: -1 }).limit(HISTORY_LIMIT).lean(),
      Reading.find({ metric: 'light' }).sort({ ts: -1 }).limit(HISTORY_LIMIT).lean(),
    ]);

    const historyEntry = (points) => points.reverse().map((point) => ({ t: point.ts, v: point.value }));

    return {
      ok: true,
      serverTime: now,
      version: 3,
      scenario: {
        mode: state.scenario.mode,
        active: state.scenario.active,
        applied: Boolean(state.scenario.applied),
        reason: state.scenario.reason,
        auto: state.scenario.mode === 'auto',
        changedAt: state.scenario.changedAt,
        nightWindow: {
          start: state.settings.nightStart,
          end: state.settings.nightEnd,
          active: isNightWindow(state.settings, new Date(now)),
        },
      },
      presence: {
        anyone,
        detected: state.presence.detected,
        override: state.presence.override,
        stale: state.presence.stale,
        updated: state.presence.updated,
        lastChange: state.presence.lastChange,
        people: state.presence.people,
      },
      sensors: {
        temperature: state.sensors?.temperature ?? null,
        humidity: state.sensors?.humidity ?? null,
        lightPercent: state.sensors?.lightPercent ?? null,
        lightRaw: state.sensors?.lightRaw ?? null,
        dark: state.sensors?.dark ?? null,
        threshold: state.settings.ldrThreshold,
        deviceThreshold: state.sensors?.deviceThreshold ?? null,
        thi: state.sensors?.thi ?? null,
        heatIndex: state.sensors?.heatIndex ?? null,
        esp: state.sensors?.esp ?? {},
      },
      comfort: state.comfort || {},
      esps: [...ctx.esps]
        .sort(
          (a, b) =>
            Number(Boolean(b.primary)) - Number(Boolean(a.primary)) ||
            a.espId.localeCompare(b.espId),
        )
        .map((esp) => this.snapshotEsp(ctx, esp)),
      devices,
      settings: state.settings,
      automation: state.automation,
      journal: journal.map(({ _id, ...entry }) => ({ ...entry, id: _id })),
      journalTotal,
      history: {
        temperature: historyEntry(temperature),
        humidity: historyEntry(humidity),
        light: historyEntry(light),
      },
      stats: state.stats,
    };
  }

  // ---- Public, serialized operations -------------------------------------

  getState() {
    return this.queue(async () => {
      const ctx = await this.load();
      return this.buildSnapshot(ctx, 80);
    });
  }

  async start() {
    return this.queue(async () => {
      const ctx = await this.load();
      ctx.state.meta.startedAt = Date.now();
      ctx.state.stats.startedAt = ctx.state.stats.startedAt || Date.now();
      this.log(
        ctx,
        'system',
        `Backend Aura Home démarré · ${ctx.esps.length} nœud(s) ESP32 enregistré(s)`,
      );
      for (const esp of ctx.esps) this.publishEspSync(ctx, esp);
      this.aggregateSensors(ctx);
      await this.persist(ctx);
      this.publish(ctx.actions);
    });
  }

  async onTelemetry(espId, payload) {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handleTelemetry(ctx, this.resolveEspId(ctx, espId), payload);
      await this.persist(ctx);
      this.publish(ctx.actions);
    });
  }

  async onPresence(espId, payload) {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handlePresence(ctx, this.resolveEspId(ctx, espId), payload);
      await this.persist(ctx);
      this.publish(ctx.actions);
    });
  }

  async onStatus(espId, payload) {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handleEspStatus(ctx, this.resolveEspId(ctx, espId), payload);
      await this.persist(ctx);
      this.publish(ctx.actions);
    });
  }

  async onLedState(espId, slot, deviceId, payload) {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handleLedState(ctx, espId, slot, deviceId, payload);
      await this.persist(ctx);
      this.publish(ctx.actions);
    });
  }

  async setDevice(deviceId, patch, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      if (patch.on === undefined && patch.level === undefined) {
        throw new HttpError('Fournir au moins un champ : on, level', 400);
      }
      const result = this.applyDevice(ctx, deviceId, patch, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return {
        message: `${result.device.name} → ${
          result.device.on ? `ALLUMÉ ${result.device.level} %` : 'ÉTEINT'
        }`,
        state: await this.buildSnapshot(ctx),
      };
    });
  }

  async setScenario(mode, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handleScenario(ctx, mode, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return { message: `Scénario défini sur ${SCENARIO_LABELS[mode] || mode}`, state: await this.buildSnapshot(ctx) };
    });
  }

  async setOverride(value, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handleOverride(ctx, value, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return {
        message:
          ctx.state.presence.override == null
            ? 'Forçage de présence annulé'
            : 'Forçage de présence appliqué',
        state: await this.buildSnapshot(ctx),
      };
    });
  }

  async updateSettings(patch, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      const changes = this.handleSettings(ctx, patch, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return {
        message: changes.length ? 'Réglages mis à jour' : 'Aucun réglage modifié',
        changes,
        state: await this.buildSnapshot(ctx),
      };
    });
  }

  async simulate(source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      const deviceId = this.applySimulation(ctx, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return { message: 'Présence simulée', deviceId, state: await this.buildSnapshot(ctx) };
    });
  }

  async addEsp(body, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      const espId = this.handleEspAdd(ctx, body, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return { message: 'Nœud ESP32 ajouté', espId, state: await this.buildSnapshot(ctx) };
    });
  }

  async updateEsp(espId, body, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      const updatedId = this.handleEspUpdate(ctx, espId, body, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return { message: 'Nœud ESP32 mis à jour', espId: updatedId, state: await this.buildSnapshot(ctx) };
    });
  }

  async deleteEsp(espId, source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      this.handleEspDelete(ctx, espId, source);
      await this.persist(ctx);
      this.publish(ctx.actions);
      return { message: 'Nœud ESP32 supprimé', state: await this.buildSnapshot(ctx) };
    });
  }

  async clearJournal(source = 'api') {
    return this.queue(async () => {
      const ctx = await this.load();
      await Journal.deleteMany({});
      this.log(ctx, source, 'Journal des commandes effacé');
      await this.persist(ctx);
      return { message: 'Journal effacé', state: await this.buildSnapshot(ctx) };
    });
  }

  async getJournal(limit = 50, category, sourceFilter) {
    return this.queue(async () => {
      const query = {};
      if (category) query.category = category;
      if (sourceFilter) query.source = sourceFilter;
      const [entries, total] = await Promise.all([
        Journal.find(query).sort({ ts: -1 }).limit(limit).lean(),
        Journal.countDocuments(query),
      ]);
      return {
        entries: entries.map(({ _id, ...entry }) => ({ ...entry, id: _id })),
        total,
      };
    });
  }

  async getHistory(metric = 'temperature', limit = 120) {
    return this.queue(async () => {
      const allowed = ['temperature', 'humidity', 'light'];
      const chosen = allowed.includes(metric) ? metric : 'temperature';
      const points = await Reading.find({ metric: chosen }).sort({ ts: -1 }).limit(limit).lean();
      return { metric: chosen, points: points.reverse().map((point) => ({ t: point.ts, v: point.value })) };
    });
  }

  async startTimers() {
    const tick = () =>
      this.queue(async () => {
        const ctx = await this.load();
        const changed = this.tick(ctx);
        if (changed || ctx.journal.length || ctx.actions.length) {
          await this.persist(ctx);
          this.publish(ctx.actions);
        }
      }).catch((error) => console.error(`[engine] tick: ${error.message}`));

    const simulation = () =>
      this.queue(async () => {
        const ctx = await this.load();
        if (
          ctx.state.scenario.active === 'absent' &&
          ctx.state.settings.absentSimulation &&
          Math.random() < 0.6
        ) {
          this.applySimulation(ctx, 'automation');
          await this.persist(ctx);
          this.publish(ctx.actions);
        }
      }).catch((error) => console.error(`[engine] simulation: ${error.message}`));

    this.timers.push(setInterval(tick, configTickMs()));
    this.timers.push(setInterval(simulation, configSimulationMs()));
  }

  stopTimers() {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
  }
}

// Small indirection so tests can override the intervals without importing config.
function configTickMs() {
  return Number(process.env.ENGINE_TICK_MS) || 5000;
}
function configSimulationMs() {
  return Number(process.env.SIMULATION_TICK_MS) || 30000;
}
