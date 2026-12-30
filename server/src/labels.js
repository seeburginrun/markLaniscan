import { TYPES } from './deviceType.js';

// What you set on a device, checked: used by the label form and by a restored backup.
const TEXT = { name: ['Name', 60], notes: ['Notes', 500], room: ['Room', 40] };
const FLAGS = ['watch', 'approved', 'homeAssistant'];
export const LABEL_FIELDS = [...Object.keys(TEXT), ...FLAGS, 'type'];

// The fields in `body` that are labels; throws with a message for people
export function cleanLabel(body) {
  if (!body || typeof body !== 'object') throw new Error('A label is an object');
  const out = {};
  for (const [key, [label, max]] of Object.entries(TEXT)) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'string' || body[key].length > max) throw new Error(`${label}: up to ${max} characters`);
    out[key] = body[key].trim();
  }
  for (const key of FLAGS) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'boolean') throw new Error(`${key}: true or false`);
    out[key] = body[key];
  }
  if ('type' in body) {
    // '' goes back to the guessed type
    if (body.type !== '' && !Object.hasOwn(TYPES, body.type)) throw new Error(`type: one of ${Object.keys(TYPES).join(', ')}, or empty`);
    out.type = body.type;
  }
  return out;
}

// A device's key: its MAC, or its IP if markLaniscan never saw a MAC
const ID = /^([0-9A-F]{2}(:[0-9A-F]{2}){5}|\d{1,3}(\.\d{1,3}){3})$/;

export function makeBackup(labels, version) {
  return { app: 'marklaniscan', backup: 1, version, savedAt: new Date().toISOString(), labels };
}

// The labels in a backup file, every one checked, so a bad file changes nothing
export function readBackup(file) {
  if (file?.app !== 'marklaniscan' || file.backup !== 1 || !file.labels || typeof file.labels !== 'object') {
    throw new Error("That isn't a markLaniscan backup");
  }
  const out = {};
  for (const [id, label] of Object.entries(file.labels)) {
    if (!ID.test(id)) throw new Error(`${id.slice(0, 40)} isn't a MAC or IP address`);
    try {
      out[id] = Object.fromEntries(Object.entries(cleanLabel(label)).filter(([, v]) => v));
    } catch (error) {
      throw new Error(`${id}: ${error.message}`);
    }
  }
  return out;
}
