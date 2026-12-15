import mongoose from 'mongoose';

const homeStateSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'home', unique: true, index: true },

    settings: {
      ldrThreshold: { type: Number, default: 30 },
      autoLight: { type: Boolean, default: true },
      autoLightLevel: { type: Number, default: 60 },
      nightStart: { type: String, default: '22:00' },
      nightEnd: { type: String, default: '07:00' },
      absentSimulation: { type: Boolean, default: true },
      presenceStaleSec: { type: Number, default: 120 },
      espStaleSec: { type: Number, default: 30 },
      tempMin: { type: Number, default: 20 },
      tempMax: { type: Number, default: 24 },
      humMin: { type: Number, default: 40 },
      humMax: { type: Number, default: 60 },
      primaryEspId: { type: String, default: 'esp32-01' },
    },

    scenario: {
      mode: { type: String, enum: ['auto', 'present', 'night', 'absent'], default: 'auto' },
      active: { type: String, default: 'present' },
      applied: { type: Boolean, default: false },
      reason: { type: String, default: 'startup' },
      changedAt: { type: Number, default: () => Date.now() },
    },

    presence: {
      detected: { type: Boolean, default: false },
      override: { type: Boolean, default: null },
      stale: { type: Boolean, default: true },
      updated: { type: Number, default: null },
      lastChange: { type: Number, default: null },
      people: {
        type: [
          new mongoose.Schema(
            {
              name: { type: String, default: 'Person' },
              ip: { type: String, default: '' },
              online: { type: Boolean, default: false },
              lastSeen: { type: Number, default: null },
              sources: { type: mongoose.Schema.Types.Mixed, default: {} },
            },
            { _id: false },
          ),
        ],
        default: [],
      },
    },

    automation: {
      autoLightActive: { type: Boolean, default: false },
      autoLightDevice: { type: String, default: 'living_light' },
    },

    sensors: { type: mongoose.Schema.Types.Mixed, default: null },
    comfort: { type: mongoose.Schema.Types.Mixed, default: null },

    stats: {
      commands: { type: Number, default: 0 },
      scenarios: { type: Number, default: 0 },
      startedAt: { type: Number, default: () => Date.now() },
    },

    meta: {
      createdAt: { type: Number, default: () => Date.now() },
      lastUpdate: { type: Number, default: () => Date.now() },
      unknownEsp: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
  },
  { versionKey: false },
);

export const HomeState = mongoose.model('HomeState', homeStateSchema);
