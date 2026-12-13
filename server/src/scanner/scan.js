import { config } from '../config.js';
import { logger } from '../logger.js';
import { deviceStore } from '../deviceStore.js';
import { lookupVendor } from '../vendorLookup.js';
import { discoverUnifiDevices, getUnifiStatus } from '../integrations/unifiSource.js';
import { expandCidr } from './cidr.js';
import { pingHost } from './ping.js';
import { getArpTable } from './arpTable.js';
import { reverseLookup } from './dns.js';
import { asyncPool } from './asyncPool.js';
import { alertNewDevices } from '../alerts.js';

let scanning = false;

export function isScanning() {
  return scanning;
}

// Orchestrates a full scan: ping sweep -> ARP correlation -> DNS/vendor
// enrichment -> device store update, emitting WebSocket events throughout.
export async function runScan(io) {
  if (scanning) {
    logger.warn('Scan already in progress, ignoring request');
    return;
  }

  scanning = true;
  const startedAt = new Date().toISOString();

  try {
    const addresses = expandCidr(config.scanRange);
    const total = addresses.length;
    logger.info(`Starting scan of ${config.scanRange} (${total} addresses)`);
    io.emit('scan:start', { range: config.scanRange, total, startedAt });

    const onlineIps = new Set();
    const unifiHandledIps = new Set();
    // The very first scan finds everything: learn it quietly, alert from then on
    const firstScan = deviceStore.known.size === 0;
    const newDevices = [];

    // UniFi is authoritative and fast: query it first so its richer client
    // data (name, wired/wireless, network/VLAN) wins, and so those hosts are
    // seeded into onlineIps before the ping sweep even starts.
    const unifiDevices = await discoverUnifiDevices();
    for (const unifiDevice of unifiDevices) {
      const vendor = await lookupVendor(unifiDevice.mac);
      const { device, isNew } = deviceStore.upsert({ ...unifiDevice, vendor });
      if (deviceStore.remember(device)) newDevices.push(device);
      onlineIps.add(unifiDevice.ip);
      unifiHandledIps.add(unifiDevice.ip);
      io.emit(isNew ? 'device:found' : 'device:updated', device);
    }
    if (config.unifi.enabled) {
      logger.info(`UniFi discovery found ${unifiDevices.length} connected clients`);
    }

    let completed = 0;

    await asyncPool(config.pingConcurrency, addresses, async (address) => {
      if (!onlineIps.has(address)) {
        const alive = await pingHost(address, config.pingTimeoutMs);
        if (alive) onlineIps.add(address);
      }
      completed += 1;

      io.emit('scan:progress', {
        completed,
        total,
        percent: Math.round((completed / total) * 100),
        currentIp: address,
      });
    });

    const arpTable = await getArpTable();

    await asyncPool(16, Array.from(onlineIps), async (address) => {
      if (unifiHandledIps.has(address)) return; // already upserted with UniFi data above

      const mac = arpTable.get(address) || null;
      const hostname = config.dnsLookupEnabled ? await reverseLookup(address) : null;
      const vendor = await lookupVendor(mac);

      const { device, isNew } = deviceStore.upsert({
        ip: address,
        mac,
        hostname,
        vendor,
        status: 'online',
        source: 'ping',
      });
      if (deviceStore.remember(device)) newDevices.push(device);

      io.emit(isNew ? 'device:found' : 'device:updated', device);
    });

    const wentOffline = deviceStore.markOfflineExcept(onlineIps);
    wentOffline.forEach((device) => io.emit('device:updated', device));

    deviceStore.setLastScanAt(new Date().toISOString());
    try {
      deviceStore.save();
    } catch (error) {
      logger.error(`Couldn't save devices: ${error.message}`);
    }
    if (!firstScan && newDevices.length) {
      logger.info(`${newDevices.length} new device(s): ${newDevices.map((d) => d.ip).join(', ')}`);
      alertNewDevices(newDevices); // not awaited: a slow webhook mustn't hold up the scan
    }
    const stats = deviceStore.getStats();
    io.emit('scan:complete', {
      ...stats,
      startedAt,
      finishedAt: new Date().toISOString(),
      unifi: getUnifiStatus(),
    });
    logger.info(`Scan complete: ${onlineIps.size}/${total} hosts online`);
  } catch (error) {
    logger.error('Scan failed', error);
    io.emit('scan:error', { message: error.message });
  } finally {
    scanning = false;
  }
}
