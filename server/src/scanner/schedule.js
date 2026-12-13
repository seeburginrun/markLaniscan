import { config } from '../config.js';
import { logger } from '../logger.js';
import { runScan } from './scan.js';

let timer = null;

// (Re)starts the automatic scans at the current SCAN_INTERVAL_MINUTES.
export function scheduleScans(io) {
  clearInterval(timer);
  timer = null;
  if (config.scanIntervalMinutes > 0) {
    timer = setInterval(() => runScan(io).catch((error) => logger.error('Unhandled scan error', error)), config.scanIntervalMinutes * 60_000);
    logger.info(`Scanning every ${config.scanIntervalMinutes} minutes`);
  } else {
    logger.info('Automatic scans are off');
  }
}
