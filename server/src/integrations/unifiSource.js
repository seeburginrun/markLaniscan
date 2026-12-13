import { config } from '../config.js';
import { logger } from '../logger.js';
import { fetchUnifiClients, resetUnifiClient } from './unifiClient.js';

let status = { connected: false, lastError: null, lastSyncAt: null };

export function getUnifiStatus() {
  return { enabled: config.unifi.enabled, ...status };
}

// The Integrations API's client object shape has grown a few aliases across
// UniFi OS releases; read defensively rather than assuming one exact key.
function normalizeClient(raw) {
  const ip = raw.ipAddress || raw.ip || raw.lastIp || null;
  const macRaw = raw.macAddress || raw.mac || null;
  if (!ip || !macRaw) return null;

  const wired = String(raw.type || raw.access || '').toLowerCase().includes('wired');

  return {
    ip,
    mac: macRaw.toUpperCase(),
    hostname: raw.name || raw.hostname || raw.displayName || null,
    status: 'online',
    source: 'unifi',
    connectionType: wired ? 'wired' : 'wireless',
    network: raw.network?.name || raw.networkName || raw.vlanName || null,
  };
}

// Fetches the UniFi gateway's live client list — devices it has actually
// DHCP-leased/associated, which is more authoritative than a ping sweep and
// picks up hosts that block ICMP or sit behind client isolation. No-ops
// (returns []) when the integration isn't configured.
export async function discoverUnifiDevices() {
  if (!config.unifi.enabled) return [];

  try {
    const clients = await fetchUnifiClients();
    status = { connected: true, lastError: null, lastSyncAt: new Date().toISOString() };
    return clients.map(normalizeClient).filter(Boolean);
  } catch (error) {
    const message = error.response
      ? `HTTP ${error.response.status} from UniFi controller`
      : error.message;
    status = { connected: false, lastError: message, lastSyncAt: status.lastSyncAt };
    logger.warn(`UniFi discovery failed: ${message}`);
    return [];
  }
}

// After a settings change: a fresh connection and status.
export function resetUnifi() {
  resetUnifiClient();
  status = { connected: false, lastError: null, lastSyncAt: null };
}
