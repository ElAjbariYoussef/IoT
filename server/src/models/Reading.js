import mongoose from 'mongoose';
import { config } from '../config.js';

const readingSchema = new mongoose.Schema(
  {
    metric: {
      type: String,
      enum: ['temperature', 'humidity', 'light'],
      required: true,
      index: true,
    },
    value: { type: Number, required: true },
    ts: { type: Number, required: true },
  },
  { versionKey: false },
);

readingSchema.index({ ts: 1 }, { expireAfterSeconds: config.historyTtlSeconds });
readingSchema.index({ metric: 1, ts: -1 });

export const Reading = mongoose.model('Reading', readingSchema);
