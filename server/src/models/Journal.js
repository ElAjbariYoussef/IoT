import mongoose from 'mongoose';

const journalSchema = new mongoose.Schema(
  {
    ts: { type: Number, required: true, index: true },
    source: { type: String, default: 'system' },
    category: { type: String, default: 'system', index: true },
    message: { type: String, required: true },
    deviceId: { type: String, default: '' },
    detail: { type: String, default: '' },
  },
  { versionKey: false },
);

export const Journal = mongoose.model('Journal', journalSchema);
