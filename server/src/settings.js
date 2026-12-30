import fs from 'fs';
import path from 'path';
import { ALERT_FORMATS, config, MQTT_URL, QUIET_HOURS } from './config.js';
import { logger } from './logger.js';
import { expandCidr } from './scanner/cidr.js';

// The settings the settings page can change, saved to settings.json in the data
// folder. Saved values win over the environment (the Unraid template); the
// password, port and data folder stay environment-only.
export class SettingsError extends Error {}

const int = (min, max) => (v) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new SettingsError(`a whole number from ${min} to ${max}`);
  return v;
};
const number = (min, max) => (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new SettingsError(`a number from ${min} to ${max}`);
  return v;
};
const bool = (v) => {
  if (typeof v !== 'boolean') throw new SettingsError('true or false');
  return v;
};
const text = (max, pattern, what) => (v) => {
  if (typeof v !== 'string' || v.length > max || (v && !pattern.test(v))) throw new SettingsError(what);
  return v.trim();
};

const FIELDS = {
  scanRange: {
    get: () => config.scanRange,
    set: (v) => { config.scanRange = v; },
    check: (v) => {
      if (typeof v !== 'string') throw new SettingsError('a range such as 192.168.1.0/24');
      try { expandCidr(v); } catch (error) { throw new SettingsError(error.message); }
      return v.trim();
    },
  },
  scanIntervalMinutes: { get: () => config.scanIntervalMinutes, set: (v) => { config.scanIntervalMinutes = v; }, check: number(0, 10080) },
  pingTimeoutMs: { get: () => config.pingTimeoutMs, set: (v) => { config.pingTimeoutMs = v; }, check: int(100, 10000) },
  pingConcurrency: { get: () => config.pingConcurrency, set: (v) => { config.pingConcurrency = v; }, check: int(1, 256) },
  dnsLookupEnabled: { get: () => config.dnsLookupEnabled, set: (v) => { config.dnsLookupEnabled = v; }, check: bool },
  autoPortCheck: { get: () => config.autoPortCheck, set: (v) => { config.autoPortCheck = v; }, check: bool },
  vendorLookupOnline: { get: () => config.vendorLookup.online, set: (v) => { config.vendorLookup.online = v; }, check: bool },
  alertWebhookUrl: {
    secret: true,
    get: () => config.alertWebhookUrl,
    set: (v) => { config.alertWebhookUrl = v; },
    check: text(2000, /^https?:\/\/\S+$/, 'empty, or an address starting with http:// or https://'),
  },
  alertQuietHours: { get: () => config.alertQuietHours, set: (v) => { config.alertQuietHours = v; }, check: text(11, QUIET_HOURS, 'empty, or two times such as 22:00-07:00') },
  alertFormat: {
    get: () => config.alertFormat,
    set: (v) => { config.alertFormat = v; },
    check: (v) => {
      if (!ALERT_FORMATS.includes(v)) throw new SettingsError(`one of ${ALERT_FORMATS.join(', ')}`);
      return v;
    },
  },
  mqttUrl: { get: () => config.mqtt.url, set: (v) => { config.mqtt.url = v; }, check: text(255, MQTT_URL, 'empty, or an address such as mqtt://192.168.1.10:1883') },
  mqttUsername: { get: () => config.mqtt.username, set: (v) => { config.mqtt.username = v; }, check: text(200, /^[^\0]+$/, 'up to 200 characters') },
  mqttPassword: { secret: true, get: () => config.mqtt.password, set: (v) => { config.mqtt.password = v; }, check: text(200, /^[^\0]+$/, 'up to 200 characters') },
  unifiEnabled: { get: () => config.unifi.enabled, set: (v) => { config.unifi.enabled = v; }, check: bool },
  unifiHost: { get: () => config.unifi.host, set: (v) => { config.unifi.host = v; }, check: text(255, /^[A-Za-z0-9.:-]+$/, 'an address such as 192.168.1.1') },
  unifiPort: { get: () => config.unifi.port, set: (v) => { config.unifi.port = v; }, check: int(1, 65535) },
  unifiApiKey: { secret: true, get: () => config.unifi.apiKey, set: (v) => { config.unifi.apiKey = v; }, check: text(200, /^\S+$/, 'the API key, without spaces') },
  unifiSiteId: { get: () => config.unifi.siteId, set: (v) => { config.unifi.siteId = v || 'default'; }, check: text(100, /^[A-Za-z0-9-]+$/, 'default, or a site ID') },
  unifiVerifySsl: { get: () => config.unifi.verifySsl, set: (v) => { config.unifi.verifySsl = v; }, check: bool },
};

const LABELS = {
  scanRange: 'Scan range', scanIntervalMinutes: 'Scan every', pingTimeoutMs: 'Ping timeout', pingConcurrency: 'Pings at once',
  dnsLookupEnabled: 'Hostname lookups', autoPortCheck: 'Automatic port checks', vendorLookupOnline: 'Online maker lookup', alertWebhookUrl: 'Alert URL', alertQuietHours: 'Quiet hours', alertFormat: 'Alert format',
  mqttUrl: 'MQTT address', mqttUsername: 'MQTT user name', mqttPassword: 'MQTT password',
  unifiEnabled: 'UniFi', unifiHost: 'UniFi address', unifiPort: 'UniFi port', unifiApiKey: 'UniFi API key',
  unifiSiteId: 'UniFi site', unifiVerifySsl: 'UniFi certificate check',
};

let fromEnvironment = null; // the values before settings.json, for Reset
let saved = {};
const file = () => (config.dataDir ? path.join(config.dataDir, 'settings.json') : null);

// What the settings page shows. Secrets come back only as "set or not".
export function publicSettings() {
  const out = { saved: Object.keys(saved).length > 0, persistent: Boolean(config.dataDir) };
  for (const [key, field] of Object.entries(FIELDS)) {
    if (field.secret) out[`${key}Set`] = Boolean(field.get());
    else out[key] = field.get();
  }
  return out;
}

function validate(changes, { unifiCheck = true } = {}) {
  const clean = {};
  for (const [key, value] of Object.entries(changes ?? {})) {
    const field = FIELDS[key];
    if (!field) throw new SettingsError(`${key} isn't a setting`);
    try {
      clean[key] = field.check(value);
    } catch (error) {
      throw new SettingsError(`${LABELS[key]}: ${error.message}`);
    }
  }
  if (!unifiCheck) return clean;
  const enabled = clean.unifiEnabled ?? config.unifi.enabled;
  if (enabled && !(clean.unifiHost ?? config.unifi.host)) throw new SettingsError('UniFi needs an address');
  if (enabled && !(clean.unifiApiKey ?? config.unifi.apiKey)) throw new SettingsError('UniFi needs an API key');
  return clean;
}

function snapshot() {
  if (!fromEnvironment) fromEnvironment = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f.get()]));
}

function write() {
  if (!file()) return;
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(saved, null, 1), { mode: 0o600 }); // it can hold the API key
  fs.renameSync(tmp, file());
}

// Applies settings.json at startup. A bad value is skipped, not fatal.
export function loadSettings() {
  snapshot();
  if (!file() || !fs.existsSync(file())) return;
  let stored;
  try {
    stored = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch (error) {
    logger.error(`Couldn't read settings.json (${error.message}): using the template's settings`);
    return;
  }
  for (const [key, value] of Object.entries(stored)) {
    try {
      const clean = validate({ [key]: value }, { unifiCheck: false });
      FIELDS[key].set(clean[key]);
      saved[key] = clean[key];
    } catch (error) {
      logger.warn(`Skipped a saved setting: ${error.message}`);
    }
  }
  if (config.unifi.enabled && (!config.unifi.host || !config.unifi.apiKey)) {
    logger.warn('Saved settings turn UniFi on without an address or API key: UniFi stays off');
    config.unifi.enabled = false;
  }
  logger.info(`Loaded ${Object.keys(saved).length} saved setting(s)`);
}

// Validates and applies changes from the settings page, then saves them.
export function updateSettings(changes) {
  snapshot();
  const clean = validate(changes);
  for (const [key, value] of Object.entries(clean)) {
    FIELDS[key].set(value);
    saved[key] = value;
  }
  write();
  return publicSettings();
}

// Back to the environment's values: removes settings.json.
export function resetSettings() {
  snapshot();
  for (const [key, value] of Object.entries(fromEnvironment)) FIELDS[key].set(value);
  saved = {};
  if (file() && fs.existsSync(file())) fs.unlinkSync(file());
  return publicSettings();
}
