import mongoose from 'mongoose';

const deviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    room: { type: String, default: 'Home' },
    kind: { type: String, default: 'light' },
    type: { type: String, enum: ['physical', 'virtual'], default: 'virtual' },
    icon: { type: String, default: 'light' },
    pin: { type: Number, default: null },
    espId: { type: String, default: '' },
    slot: { type: String, default: '' },
    on: { type: Boolean, default: false },
    level: { type: Number, default: 0 },
    lastLevel: { type: Number, default: 50 },
    lastChanged: { type: Number, default: () => Date.now() },
  },
  { timestamps: true },
);

export const Device = mongoose.model('Device', deviceSchema);
