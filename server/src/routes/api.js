import { Router } from 'express';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { deviceStore } from '../deviceStore.js';
import { runScan, isScanning } from '../scanner/scan.js';
import { getUnifiStatus } from '../integrations/unifiSource.js';
import { broadcastAddress } from '../scanner/cidr.js';
import { openPorts } from '../scanner/ports.js';
import { wake } from '../wake.js';
import { publicSettings, updateSettings, resetSettings, SettingsError } from '../settings.js';
import { scheduleScans } from '../scanner/schedule.js';
import { resetUnifi } from '../integrations/unifiSource.js';
import { history } from '../history.js';
import { TYPES } from '../deviceType.js';

const CSV_COLUMNS = ['ip', 'mac', 'displayName', 'name', 'hostname', 'type', 'approved', 'vendor', 'model', 'status', 'firstSeen', 'lastSeen',
  'rtt', 'source', 'connectionType', 'network', 'ports', 'notes'];

// One CSV cell. A leading = + - @ is quoted away, so a spreadsheet can't run a hostname as a formula.
export function csvCell(value) {
  let text = Array.isArray(value) ? value.map((p) => p.port).join(' ') : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function saveQuietly() {
  try {
    deviceStore.save();
  } catch (error) {
    logger.error(`Couldn't save devices: ${error.message}`);
  }
}

export function createApiRouter(io) {
  const router = Router();

  // POST /api/scan - trigger a full network scan (async; progress/results
  // stream over WebSocket as scan:* and device:* events). POST, so a link or
  // image on another page can't start one.
  router.post('/scan', (req, res) => {
    if (isScanning()) {
      return res.status(409).json({ status: 'error', message: 'A scan is already in progress' });
    }
    runScan(io).catch((error) => logger.error('Unhandled scan error', error));
    res.status(202).json({ status: 'started', range: config.scanRange });
  });

  // GET /api/devices - list all discovered devices (cached, in-memory)
  router.get('/devices', (req, res) => {
    res.json({ devices: deviceStore.getAll() });
  });

  // GET /api/devices.csv - every device, for a spreadsheet
  router.get('/devices.csv', (req, res) => {
    const rows = deviceStore.getAll().map((d) => CSV_COLUMNS.map((c) => csvCell(d[c])).join(','));
    res.type('text/csv').attachment('marklaniscan-devices.csv').send([CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n');
  });

  // PUT /api/devices/:ip/label - what you set on a device: name, notes, watch,
  // approved and type. Only the fields sent change. They follow the device's MAC address.
  router.put('/devices/:ip/label', (req, res) => {
    const body = req.body ?? {};
    const changes = {};
    const bad = (message) => res.status(400).json({ status: 'error', message });
    for (const [key, max] of [['name', 60], ['notes', 500]]) {
      if (!(key in body)) continue;
      if (typeof body[key] !== 'string' || body[key].length > max) return bad(`${key === 'name' ? 'Name' : 'Notes'}: up to ${max} characters`);
      changes[key] = body[key].trim();
    }
    for (const key of ['watch', 'approved']) {
      if (!(key in body)) continue;
      if (typeof body[key] !== 'boolean') return bad(`${key}: true or false`);
      changes[key] = body[key];
    }
    if ('type' in body) {
      // '' goes back to the guessed type
      if (body.type !== '' && !TYPES[body.type]) return bad(`type: one of ${Object.keys(TYPES).join(', ')}, or empty`);
      changes.type = body.type;
    }
    const device = deviceStore.setLabel(req.params.ip, changes);
    if (!device) return res.status(404).json({ status: 'error', message: 'No such device' });
    saveQuietly();
    io.emit('device:updated', device);
    res.json({ device });
  });

  // POST /api/devices/approve-all - approves every device known now
  router.post('/devices/approve-all', (req, res) => {
    const approved = deviceStore.approveAll();
    saveQuietly();
    io.emit('device:snapshot', deviceStore.getAll());
    res.json({ approved });
  });

  // GET /api/devices/:ip/history - a week of scans: uptime, reply times, first seen
  router.get('/devices/:ip/history', (req, res) => {
    const device = deviceStore.get(req.params.ip);
    if (!device) return res.status(404).json({ status: 'error', message: 'No such device' });
    res.json({ firstSeen: device.firstSeen ?? null, ...history.summary(device.mac || device.ip) });
  });

  // POST /api/devices/:ip/wake - a Wake-on-LAN packet to the device's MAC
  router.post('/devices/:ip/wake', async (req, res) => {
    const device = deviceStore.get(req.params.ip);
    if (!device?.mac) return res.status(404).json({ status: 'error', message: 'No MAC address known for that device' });
    try {
      await wake(device.mac, broadcastAddress(config.scanRange));
      res.json({ status: 'sent' });
    } catch (error) {
      res.status(500).json({ status: 'error', message: `Couldn't send it: ${error.message}` });
    }
  });

  // POST /api/devices/:ip/ports - checks the device for common open ports
  const checking = new Set();
  router.post('/devices/:ip/ports', async (req, res) => {
    const { ip } = req.params;
    if (!deviceStore.get(ip)) return res.status(404).json({ status: 'error', message: 'No such device' });
    if (checking.has(ip)) return res.status(409).json({ status: 'error', message: 'Already checking that device' });
    checking.add(ip);
    try {
      const device = deviceStore.setPorts(ip, await openPorts(ip));
      saveQuietly();
      io.emit('device:updated', device);
      res.json({ device });
    } finally {
      checking.delete(ip);
    }
  });

  // GET /api/settings, PUT /api/settings (changes only), DELETE /api/settings (back to the template)
  router.get('/settings', (req, res) => res.json(publicSettings()));

  const applied = (settings) => {
    resetUnifi();
    scheduleScans(io);
    io.emit('settings:changed');
    return settings;
  };

  router.put('/settings', (req, res) => {
    try {
      res.json(applied(updateSettings(req.body)));
    } catch (error) {
      if (!(error instanceof SettingsError)) throw error;
      res.status(400).json({ status: 'error', message: error.message });
    }
  });

  router.delete('/settings', (req, res) => {
    res.json(applied(resetSettings()));
  });

  // GET /api/stats - network statistics
  router.get('/stats', (req, res) => {
    res.json({
      ...deviceStore.getStats(),
      uptimeSeconds: Math.round(process.uptime()),
      scanRange: config.scanRange,
      scanning: isScanning(),
      unifi: getUnifiStatus(),
    });
  });

  // GET /api/integrations/unifi - UniFi Network Controller connection status
  router.get('/integrations/unifi', (req, res) => {
    res.json(getUnifiStatus());
  });

  return router;
}
