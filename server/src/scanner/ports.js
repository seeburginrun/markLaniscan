import net from 'net';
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

// The open ports from COMMON_PORTS, as [{ port, service }].
export async function openPorts(ip, timeoutMs = 800) {
  const ports = Object.keys(COMMON_PORTS).map(Number);
  const open = await asyncPool(10, ports, (port) => portOpen(ip, port, timeoutMs));
  return ports.filter((_, i) => open[i]).map((port) => ({ port, service: COMMON_PORTS[port] }));
}
