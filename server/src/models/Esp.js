import mongoose from 'mongoose';

const sensorSchema = new mongoose.Schema(
  {
    temperature: { type: Number, default: null },
    humidity: { type: Number, default: null },
    lightPercent: { type: Number, default: null },
    lightRaw: { type: Number, default: null },
    dark: { type: Boolean, default: null },
    threshold: { type: Number, default: null },
    updated: { type: Number, default: null },
  },
  { _id: false },
);

const presencePersonSchema = new mongoose.Schema(
  {
    name: { type: String, default: 'Person' },
    ip: { type: String, default: '' },
    online: { type: Boolean, default: false },
    lastSeen: { type: Number, default: null },
  },
  { _id: false },
);

const espSchema = new mongoose.Schema(
  {
    espId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    location: { type: String, default: 'Home' },
    primary: { type: Boolean, default: false },
    online: { type: Boolean, default: false },
    ip: { type: String, default: '' },
    rssi: { type: Number, default: null },
    uptime: { type: Number, default: null },
    firmware: { type: String, default: '' },
    freeHeap: { type: Number, default: null },
    lastSeen: { type: Number, default: null },
    threshold: { type: Number, default: 30 },
    sensors: { type: sensorSchema, default: () => ({}) },
    presence: {
      anyone: { type: Boolean, default: false },
      updated: { type: Number, default: null },
      people: { type: [presencePersonSchema], default: [] },
    },
    config: {
      presenceTargets: {
        type: [{ name: String, ip: String }],
        default: [],
      },
    },
  },
  { timestamps: true },
);

export const Esp = mongoose.model('Esp', espSchema);
