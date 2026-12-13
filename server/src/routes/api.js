import { Router } from 'express';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { deviceStore } from '../deviceStore.js';
import { runScan, isScanning } from '../scanner/scan.js';
import { getUnifiStatus } from '../integrations/unifiSource.js';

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

  // PUT /api/devices/:ip/label - your own name and notes for a device. Both
  // empty clears them. They follow the device's MAC address.
  router.put('/devices/:ip/label', (req, res) => {
    const { name = '', notes = '' } = req.body ?? {};
    if (typeof name !== 'string' || typeof notes !== 'string' || name.length > 60 || notes.length > 500) {
      return res.status(400).json({ status: 'error', message: 'Name up to 60 characters, notes up to 500' });
    }
    const device = deviceStore.setLabel(req.params.ip, { name: name.trim(), notes: notes.trim() });
    if (!device) return res.status(404).json({ status: 'error', message: 'No such device' });
    try {
      deviceStore.save();
    } catch (error) {
      logger.error(`Couldn't save devices: ${error.message}`);
    }
    io.emit('device:updated', device);
    res.json({ device });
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
