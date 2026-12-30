import dotenv from 'dotenv';
import { createRequire } from 'module';
import { logger } from './logger.js';
import { expandCidr } from './scanner/cidr.js';

dotenv.config();
const { version } = createRequire(import.meta.url)('../package.json');

// Two different times: 22:00-07:00
export const QUIET_HOURS = /^(?!(.{5})-\1)([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

export const ALERT_FORMATS = ['json', 'ntfy', 'discord'];
export const MQTT_URL = /^mqtts?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

export const config = {
  version,
  port: Number(process.env.PORT) || 4000,
  // Optional: with a password set, the dashboard and API ask for it
  adminPassword: process.env.ADMIN_PASSWORD || '',
  scanRange: process.env.SCAN_RANGE || '192.168.1.0/24',
  pingTimeoutMs: Number(process.env.PING_TIMEOUT_MS) || 800,
  pingConcurrency: Number(process.env.PING_CONCURRENCY) || 32,
  dnsLookupEnabled: process.env.DNS_LOOKUP_ENABLED !== 'false',
  // After each scan, check a few devices for common open ports (types, web links)
  autoPortCheck: process.env.AUTO_PORT_CHECK !== 'false',
  // Minutes between automatic scans, starting just after startup. 0 turns them off.
  scanIntervalMinutes: Number(process.env.SCAN_INTERVAL_MINUTES ?? 15),
  // Where devices.json is kept. Empty: devices live in memory only.
  dataDir: process.env.DATA_DIR || '',
  // Gets a POST for each device never seen before. Empty: no alerts.
  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || '',
  // "22:00-07:00": alerts wait until this is over. Empty: none.
  alertQuietHours: process.env.ALERT_QUIET_HOURS || '',
  // Development only: the Vite dev server's address. Leave unset in production.
  corsOrigin: process.env.CORS_ORIGIN || '',
  // How alerts are written: json (Home Assistant, Gotify), ntfy or discord
  alertFormat: process.env.ALERT_FORMAT || 'json',

  // Home Assistant sensors for the devices you tick. Empty: no MQTT.
  mqtt: {
    url: process.env.MQTT_URL || '',
    username: process.env.MQTT_USERNAME || '',
    password: process.env.MQTT_PASSWORD || '',
  },

  vendorLookup: {
    // When true, MAC prefixes not found in the local OUI table are looked
    // up against the public api.macvendors.com service and cached. Off by
    // default since it sends (partial) MAC addresses to a third party.
    online: process.env.VENDOR_LOOKUP_ONLINE === 'true',
  },

  unifi: {
    enabled: process.env.UNIFI_ENABLED === 'true',
    host: process.env.UNIFI_HOST || '',
    port: Number(process.env.UNIFI_PORT) || 443,
    apiKey: process.env.UNIFI_API_KEY || '',
    // A specific site UUID, or 'default' to auto-resolve the first site
    // returned by the controller.
    siteId: process.env.UNIFI_SITE_ID || 'default',
    // UniFi OS consoles (UDM/UDM Pro/Cloud Gateway) serve the local
    // Integrations API over HTTPS with a self-signed certificate by default.
    verifySsl: process.env.UNIFI_VERIFY_SSL === 'true',
  },
};

try {
  expandCidr(config.scanRange);
} catch (error) {
  logger.error(error.message);
  process.exit(1);
}

// Over about 24.8 days setInterval overflows and fires every millisecond, so cap it at a week
if (!Number.isFinite(config.scanIntervalMinutes) || config.scanIntervalMinutes < 0 || config.scanIntervalMinutes > 10080) {
  logger.error('SCAN_INTERVAL_MINUTES must be 0 (off) or up to 10080 minutes (a week)');
  process.exit(1);
}

if (config.alertWebhookUrl && !/^https?:\/\//.test(config.alertWebhookUrl)) {
  logger.error('ALERT_WEBHOOK_URL must start with http:// or https://');
  process.exit(1);
}

if (config.alertQuietHours && !QUIET_HOURS.test(config.alertQuietHours)) {
  logger.error('ALERT_QUIET_HOURS must look like 22:00-07:00');
  process.exit(1);
}

if (!ALERT_FORMATS.includes(config.alertFormat)) {
  logger.error(`ALERT_FORMAT must be one of ${ALERT_FORMATS.join(', ')}`);
  process.exit(1);
}

if (config.mqtt.url && !MQTT_URL.test(config.mqtt.url)) {
  logger.error('MQTT_URL must look like mqtt://192.168.1.10:1883');
  process.exit(1);
}

if (config.unifi.enabled && (!config.unifi.host || !config.unifi.apiKey)) {
  logger.warn('UNIFI_ENABLED=true but UNIFI_HOST/UNIFI_API_KEY are not set — disabling UniFi integration.');
  config.unifi.enabled = false;
}
