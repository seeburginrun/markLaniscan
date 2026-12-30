import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { logger } from './logger.js';

const nameOf = (d) => d.name || d.hostname || d.vendor || 'An unknown device';

const MAX_HELD = 500;
const MAX_LINES = 20;
let held = null; // alerts waiting for the quiet hours to end; null until read from disk
const file = () => (config.dataDir ? path.join(config.dataDir, 'alerts.json') : null);

export function isQuiet(now = new Date()) {
  if (!config.alertQuietHours) return false;
  const [from, to] = config.alertQuietHours.split('-');
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return from < to ? time >= from && time < to : time >= from || time < to;
}

// Kept on disk too, so a restart or an update overnight loses nothing
function loadHeld() {
  if (held) return;
  held = [];
  try {
    if (file() && fs.existsSync(file())) {
      const stored = JSON.parse(fs.readFileSync(file(), 'utf8'));
      if (Array.isArray(stored)) held = stored;
    }
  } catch (error) {
    logger.warn(`Couldn't read the waiting alerts: ${error.message}`);
  }
}

function saveHeld() {
  if (!file()) return;
  try {
    if (!held.length) return fs.rmSync(file(), { force: true });
    fs.writeFileSync(`${file()}.tmp`, JSON.stringify(held), { mode: 0o600 });
    fs.renameSync(`${file()}.tmp`, file());
  } catch (error) {
    logger.warn(`Couldn't save the waiting alerts: ${error.message}`);
  }
}

// Sends what waited as one message, so the morning brings one buzz
export async function sendHeld(now = new Date()) {
  loadHeld();
  if (!held.length || isQuiet(now)) return;
  const batch = held;
  held = [];
  const lines = batch.slice(0, MAX_LINES).map((a) => a.message);
  if (batch.length > MAX_LINES) lines.push(`And ${batch.length - MAX_LINES} more.`);
  const body = batch.length === 1 ? batch[0]
    : { event: 'quiet_hours', title: `${batch.length} alerts from the quiet hours`, message: lines.join('\n'), alerts: batch };
  if (config.alertWebhookUrl && !(await post(body))) held = [...batch, ...held].slice(-MAX_HELD); // try again in a minute
  saveHeld();
}

export function watchQuietHours() {
  setInterval(() => sendHeld().catch((error) => logger.error('Waiting alerts failed', error)), 60_000).unref();
}

async function send(event, title, message, device) {
  if (!config.alertWebhookUrl) return;
  const body = { event, title, message, device };
  if (!isQuiet()) {
    await post(body);
    return;
  }
  loadHeld();
  held = [...held, { ...body, at: new Date().toISOString() }].slice(-MAX_HELD);
  saveHeld();
}

// Posts one JSON message to ALERT_WEBHOOK_URL. Home Assistant webhooks and
// Gotify read it as it is; title and message are for people.
async function post(body) {
  try {
    const res = await fetch(config.alertWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) logger.warn(`Alert webhook answered HTTP ${res.status}`);
    return res.ok;
  } catch (error) {
    logger.warn(`Alert webhook failed: ${error.message}`);
    return false;
  }
}

export async function alertNewDevices(devices) {
  for (const d of devices) {
    await send('new_device', 'New device on your network', `${nameOf(d)} joined at ${d.ip}${d.mac ? ` (${d.mac})` : ''}.`, d);
  }
}

export async function alertOffline(devices) {
  for (const d of devices) await send('device_offline', 'Device offline', `${nameOf(d)} (${d.ip}) has stopped answering.`, d);
}

export async function alertConflicts(conflicts) {
  for (const c of conflicts) await send(c.kind, 'Network conflict', c.message, c);
}

export async function alertBackOnline(devices) {
  for (const d of devices) await send('device_online', 'Device back online', `${nameOf(d)} (${d.ip}) is back.`, d);
}
