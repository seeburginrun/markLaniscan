import axios from 'axios';
import https from 'https';
import { config } from '../config.js';
import { logger } from '../logger.js';

// Talks to the local UniFi Network "Integrations" API, served by any UniFi
// OS console (UDM, UDM Pro/SE, Cloud Gateway Ultra/Max, CloudKey Gen2+) at
// https://<gateway>/proxy/network/integrations/v1, authenticated with an
// API key created under UniFi OS Settings > Control Plane > Integrations.
// See https://developer.ui.com/unifi-network-api for the full reference.
let client = null;

function getClient() {
  if (client) return client;
  client = axios.create({
    baseURL: `https://${config.unifi.host}:${config.unifi.port}/proxy/network/integrations/v1`,
    timeout: 8000,
    // UniFi OS consoles present a self-signed certificate on the LAN by
    // default; UNIFI_VERIFY_SSL=true can enable verification for setups
    // with a trusted cert installed.
    httpsAgent: new https.Agent({ rejectUnauthorized: config.unifi.verifySsl }),
    headers: { 'X-API-KEY': config.unifi.apiKey, Accept: 'application/json' },
  });
  return client;
}

let cachedSiteId = null;

async function resolveSiteId() {
  if (cachedSiteId) return cachedSiteId;

  if (config.unifi.siteId && config.unifi.siteId !== 'default') {
    cachedSiteId = config.unifi.siteId;
    return cachedSiteId;
  }

  const { data } = await getClient().get('/sites');
  const sites = data?.data ?? data ?? [];
  if (!Array.isArray(sites) || sites.length === 0) {
    throw new Error('UniFi controller returned no sites');
  }

  cachedSiteId = sites[0].id;
  logger.info(`Resolved UniFi site id: ${cachedSiteId} (${sites[0].name || 'unnamed site'})`);
  return cachedSiteId;
}

export async function fetchUnifiClients() {
  const siteId = await resolveSiteId();
  const { data } = await getClient().get(`/sites/${siteId}/clients`);
  return data?.data ?? data ?? [];
}

// Forgets the connection, so the next request uses changed settings.
export function resetUnifiClient() {
  client = null;
  cachedSiteId = null;
}
