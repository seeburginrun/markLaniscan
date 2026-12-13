import { config } from './config.js';
import { logger } from './logger.js';

// Posts one JSON message per new device to ALERT_WEBHOOK_URL. Home Assistant
// webhooks and Gotify read it as it is; title and message are for people.
export async function alertNewDevices(devices) {
  if (!config.alertWebhookUrl) return;
  for (const device of devices) {
    const name = device.hostname || device.vendor || 'An unknown device';
    const body = {
      event: 'new_device',
      title: 'New device on your network',
      message: `${name} joined at ${device.ip}${device.mac ? ` (${device.mac})` : ''}.`,
      device,
    };
    try {
      const res = await fetch(config.alertWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) logger.warn(`Alert webhook answered HTTP ${res.status}`);
    } catch (error) {
      logger.warn(`Alert webhook failed: ${error.message}`);
    }
  }
}
