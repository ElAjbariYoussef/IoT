import bcrypt from 'bcrypt';
import { config } from './config.js';
import { Device } from './models/Device.js';
import { Esp } from './models/Esp.js';
import { HomeState } from './models/HomeState.js';
import { User } from './models/User.js';
import { defaultDevices, defaultEsp, defaultState } from './defaults.js';

async function ensureUser({ username, password }, role) {
  const normalized = username.toLowerCase().trim();
  const existing = await User.findOne({ username: normalized });
  if (existing) return existing;
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ username: normalized, passwordHash, role });
  console.log(`[seed] created ${role} account "${normalized}"`);
  return user;
}

export async function seedDatabase() {
  await ensureUser(config.accounts.admin, 'admin');
  await ensureUser(config.accounts.user, 'user');

  const state = await HomeState.findOne({ key: 'home' });
  if (!state) {
    await HomeState.create(defaultState());
    console.log('[seed] created default home state');
  }

  if ((await Esp.countDocuments()) === 0) {
    await Esp.create(defaultEsp());
    console.log('[seed] registered default ESP32 node esp32-01');
  }

  if ((await Device.countDocuments()) === 0) {
    await Device.insertMany(defaultDevices());
    console.log('[seed] created default devices');
  }
}
