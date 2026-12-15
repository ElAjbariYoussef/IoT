export const SLOTS = ['l1', 'l2', 'l3'];
export const SLOT_PINS = { l1: 25, l2: 26, l3: 27 };
export const SLOT_LEVELS = { l1: 80, l2: 40, l3: 30 };
export const SLOT_NAMES = { l1: 'Lumière 1', l2: 'Lumière 2', l3: 'Lumière 3' };
export const PRIMARY_ESP_ID = 'esp32-01';

export function defaultSettings() {
  return {
    ldrThreshold: 30,
    autoLight: true,
    autoLightLevel: 60,
    nightStart: '22:00',
    nightEnd: '07:00',
    absentSimulation: true,
    presenceStaleSec: 120,
    espStaleSec: 30,
    tempMin: 20,
    tempMax: 24,
    humMin: 40,
    humMax: 60,
    primaryEspId: PRIMARY_ESP_ID,
  };
}

export function defaultState() {
  const now = Date.now();
  return {
    key: 'home',
    settings: defaultSettings(),
    scenario: {
      mode: 'auto',
      active: 'present',
      applied: false,
      reason: 'démarrage',
      changedAt: now,
    },
    presence: {
      detected: false,
      override: null,
      stale: true,
      updated: null,
      lastChange: null,
      people: [],
    },
    automation: {
      autoLightActive: false,
      autoLightDevice: 'living_light',
    },
    stats: {
      commands: 0,
      scenarios: 0,
      startedAt: now,
    },
    meta: {
      createdAt: now,
      lastUpdate: now,
      unknownEsp: {},
    },
  };
}

export function defaultEsp(overrides = {}) {
  return {
    espId: PRIMARY_ESP_ID,
    name: 'Nœud du salon',
    location: 'Salon',
    primary: true,
    online: false,
    ip: '',
    rssi: null,
    uptime: null,
    firmware: '',
    freeHeap: null,
    lastSeen: null,
    threshold: 30,
    sensors: {
      temperature: null,
      humidity: null,
      lightPercent: null,
      lightRaw: null,
      dark: null,
      threshold: null,
      updated: null,
    },
    presence: {
      anyone: false,
      updated: null,
      people: [],
    },
    config: {
      presenceTargets: [
        { name: 'Propriétaire', ip: '192.168.1.101' },
        { name: 'Invité', ip: '192.168.1.102' },
      ],
    },
    ...overrides,
  };
}

export function defaultDevices() {
  return [
    {
      deviceId: 'living_light',
      name: 'Lampe du salon',
      room: 'Salon',
      kind: 'light',
      type: 'physical',
      icon: 'sofa',
      pin: 25,
      espId: PRIMARY_ESP_ID,
      slot: 'l1',
      on: false,
      level: 0,
      lastLevel: 80,
      lastChanged: Date.now(),
    },
    {
      deviceId: 'bedroom_light',
      name: 'Lampe de la chambre',
      room: 'Chambre',
      kind: 'light',
      type: 'physical',
      icon: 'bed',
      pin: 26,
      espId: PRIMARY_ESP_ID,
      slot: 'l2',
      on: false,
      level: 0,
      lastLevel: 40,
      lastChanged: Date.now(),
    },
    {
      deviceId: 'hall_light',
      name: 'Lampe du couloir',
      room: 'Couloir',
      kind: 'light',
      type: 'physical',
      icon: 'door',
      pin: 27,
      espId: PRIMARY_ESP_ID,
      slot: 'l3',
      on: false,
      level: 0,
      lastLevel: 30,
      lastChanged: Date.now(),
    },
    {
      deviceId: 'fan',
      name: 'Ventilateur de plafond',
      room: 'Chambre',
      kind: 'fan',
      type: 'virtual',
      icon: 'fan',
      pin: null,
      espId: '',
      slot: '',
      on: false,
      level: 0,
      lastLevel: 50,
      lastChanged: Date.now(),
    },
    {
      deviceId: 'heater',
      name: 'Radiateur connecté',
      room: 'Salon',
      kind: 'heater',
      type: 'virtual',
      icon: 'flame',
      pin: null,
      espId: '',
      slot: '',
      on: false,
      level: 0,
      lastLevel: 60,
      lastChanged: Date.now(),
    },
  ];
}
