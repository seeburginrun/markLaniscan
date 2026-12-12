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
