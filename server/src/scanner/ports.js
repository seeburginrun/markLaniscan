import net from 'net';
import https from 'https';
import axios from 'axios';
import { asyncPool } from './asyncPool.js';

// Common services on a home network. A TCP connect only: nothing is sent.
export const COMMON_PORTS = {
  21: 'FTP', 22: 'SSH', 23: 'Telnet', 53: 'DNS', 80: 'HTTP', 139: 'NetBIOS', 443: 'HTTPS',
  445: 'SMB', 554: 'RTSP camera', 631: 'Printer (IPP)', 1883: 'MQTT', 3389: 'Remote Desktop',
  5000: 'UPnP or Synology', 5900: 'VNC', 8080: 'HTTP (alt)', 8123: 'Home Assistant',
  8443: 'HTTPS (alt)', 9100: 'Printer (raw)', 32400: 'Plex',
};

export function portOpen(ip, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port });
    const done = (open) => { socket.destroy(); resolve(open); };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

// Ports that usually serve a web page, and how to ask for it
export const WEB_PORTS = { 80: 'http', 443: 'https', 5000: 'http', 8080: 'http', 8123: 'http', 8443: 'https', 32400: 'http' };
// LAN devices nearly all have self-signed certificates: we only read a title, nothing is sent
const insecure = new https.Agent({ rejectUnauthorized: false });

export function pageTitle(html) {
  const m = String(html).match(/<title[^>]*>([^<]{1,300})<\/title>/i);
  if (!m) return null;
  const title = m[1].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
  return title.slice(0, 80) || null;
}

// { url, title } for a web port: the title is null when the page has none or doesn't answer
export async function webPage(ip, port) {
  const base = `${WEB_PORTS[port]}://${ip}${[80, 443].includes(port) ? '' : `:${port}`}/`;
  const url = port === 32400 ? `${base}web/` : base;
  try {
    const { data } = await axios.get(url, {
      timeout: 5000, httpsAgent: insecure, responseType: 'text', maxContentLength: 300_000, maxRedirects: 3,
      // A redirect can't take us off the device
      beforeRedirect: (options) => { if (options.hostname !== ip) throw new Error('redirected elsewhere'); },
      validateStatus: () => true,
    });
    return { url, title: pageTitle(data) };
  } catch {
    return { url, title: null };
  }
}

// The open ports from COMMON_PORTS, as [{ port, service, url?, title? }].
export async function openPorts(ip, timeoutMs = 800) {
  const ports = Object.keys(COMMON_PORTS).map(Number);
  const open = await asyncPool(10, ports, (port) => portOpen(ip, port, timeoutMs));
  const found = ports.filter((_, i) => open[i]);
  return Promise.all(found.map(async (port) => ({
    port,
    service: COMMON_PORTS[port],
    ...(WEB_PORTS[port] ? await webPage(ip, port) : {}),
  })));
}
