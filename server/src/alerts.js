import { config } from './config.js';
import { logger } from './logger.js';

const nameOf = (d) => d.name || d.hostname || d.vendor || 'An unknown device';

// Posts one JSON message per alert to ALERT_WEBHOOK_URL. Home Assistant
// webhooks and Gotify read it as it is; title and message are for people.
async function send(event, title, message, device) {
  if (!config.alertWebhookUrl) return;
  try {
    const res = await fetch(config.alertWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, title, message, device }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) logger.warn(`Alert webhook answered HTTP ${res.status}`);
  } catch (error) {
    logger.warn(`Alert webhook failed: ${error.message}`);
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
