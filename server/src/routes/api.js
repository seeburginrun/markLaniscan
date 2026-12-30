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
import { cleanLabel, makeBackup, readBackup } from '../labels.js';
import { alertNewPorts } from '../alerts.js';
import { mqttStatus, publishSensors } from '../mqtt.js';

const CSV_COLUMNS = ['ip', 'mac', 'displayName', 'name', 'hostname', 'type', 'room', 'approved', 'vendor', 'model', 'status', 'firstSeen', 'lastSeen',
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

  // PUT /api/devices/:ip/label - what you set on a device (see labels.js). Only the fields
  // sent change. They follow the device's MAC address.
  router.put('/devices/:ip/label', (req, res) => {
    let changes;
    try {
      changes = cleanLabel(req.body);
    } catch (error) {
      return res.status(400).json({ status: 'error', message: error.message });
    }
    const device = deviceStore.setLabel(req.params.ip, changes);
    if (!device) return res.status(404).json({ status: 'error', message: 'No such device' });
    saveQuietly();
    io.emit('device:updated', device);
    res.json({ device });
    if (config.mqtt.url && (device.homeAssistant || deviceStore.mqttPublished.includes(device.mac || device.ip))) publishSensors();
  });

  // GET /api/backup - what you set on your devices, as one file. POST puts one back.
  router.get('/backup', (req, res) => {
    const day = new Date().toISOString().slice(0, 10);
    res.attachment(`marklaniscan-backup-${day}.json`).json(makeBackup(deviceStore.labels, config.version));
  });

  router.post('/backup', (req, res) => {
    let labels;
    try {
      labels = readBackup(req.body);
    } catch (error) {
      return res.status(400).json({ status: 'error', message: error.message });
    }
    deviceStore.restoreLabels(labels);
    saveQuietly();
    io.emit('device:snapshot', deviceStore.getAll());
    res.json({ restored: Object.keys(labels).length });
    publishSensors();
  });

  // POST /api/devices/approve-all - approves every device known now
  router.post('/devices/approve-all', (req, res) => {
    const approved = deviceStore.approveAll();
    saveQuietly();
    io.emit('device:snapshot', deviceStore.getAll());
    res.json({ approved });
  });

  // GET /api/devices/:ip/history - a week of scans and a month of days: uptime, reply times, first seen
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
      await wake(device.mac, broadcastAddress(config.scanRange, device.ip));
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
      const ports = await openPorts(ip);
      const opened = deviceStore.newPorts(ip, ports);
      const device = deviceStore.setPorts(ip, ports);
      saveQuietly();
      if (device) alertNewPorts(device, opened);
      io.emit('device:updated', device);
      res.json({ device });
    } finally {
      checking.delete(ip);
    }
  });

  // GET /api/settings, PUT /api/settings (changes only), DELETE /api/settings (back to the template)
  const shown = (settings) => ({ ...settings, mqtt: mqttStatus() });
  router.get('/settings', (req, res) => res.json(shown(publicSettings())));

  const applied = (settings) => {
    resetUnifi();
    scheduleScans(io);
    io.emit('settings:changed');
    return settings;
  };

  router.put('/settings', async (req, res) => {
    let settings;
    try {
      settings = applied(updateSettings(req.body));
    } catch (error) {
      res.status(error instanceof SettingsError ? 400 : 500).json({ status: 'error', message: error.message });
      return;
    }
    // New MQTT settings are tried now, so the page can say whether they work
    if (Object.keys(req.body).some((key) => key.startsWith('mqtt'))) await publishSensors();
    res.json(shown(settings));
  });

  router.delete('/settings', (req, res) => {
    res.json(shown(applied(resetSettings())));
  });

  // GET /api/stats - network statistics
  router.get('/stats', (req, res) => {
    res.json({
      ...deviceStore.getStats(),
      uptimeSeconds: Math.round(process.uptime()),
      scanRange: config.scanRange,
      scanning: isScanning(),
      unifi: getUnifiStatus(),
      mqtt: Boolean(config.mqtt.url),
      signIn: Boolean(config.adminPassword),
    });
  });

  // GET /api/integrations/unifi - UniFi Network Controller connection status
  router.get('/integrations/unifi', (req, res) => {
    res.json(getUnifiStatus());
  });

  return router;
}
