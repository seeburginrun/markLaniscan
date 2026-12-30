import { config } from '../config.js';
import { logger } from '../logger.js';
import { deviceStore } from '../deviceStore.js';
import { history } from '../history.js';
import { lookupVendor } from '../vendorLookup.js';
import { discoverUnifiDevices, getUnifiStatus } from '../integrations/unifiSource.js';
import { expandCidr, splitRanges } from './cidr.js';
import { pingTime } from './ping.js';
import { getArpTable } from './arpTable.js';
import { reverseLookup } from './dns.js';
import { asyncPool } from './asyncPool.js';
import { discoverMdns } from './mdns.js';
import { discoverSsdp } from './ssdp.js';
import { discoverNetbios } from './netbios.js';
import { findConflicts } from './conflicts.js';
import { defaultGateway } from './route.js';
import { openPorts } from './ports.js';
import { alertNewDevices, alertOffline, alertBackOnline, alertConflicts, alertNewPorts } from '../alerts.js';
import { publishSensors } from '../mqtt.js';

// Missed scans in a row before a watched device counts as offline
export const OFFLINE_AFTER = 2;
// Devices port-checked after each scan, a few at a time, so they all get done over a day
const PORT_CHECKS_PER_SCAN = 8;
const PORT_CHECK_AGE_MS = 7 * 24 * 3600 * 1000;

let scanning = false;
let portChecking = false;

export function isScanning() {
  return scanning;
}

// What mDNS, UPnP and NetBIOS said about each IP, as device fields. A device that
// didn't answer this time keeps what it said before.
export function discoveredFields(mdns = {}, ssdp = {}, netbios = {}) {
  const out = {};
  for (const ip of new Set([...Object.keys(mdns), ...Object.keys(ssdp), ...Object.keys(netbios)])) {
    const m = mdns[ip] ?? {};
    const s = ssdp[ip] ?? {};
    const fields = {
      discoveredName: m.name || s.friendlyName,
      mdnsHost: m.host,
      model: m.model || s.model,
      manufacturer: s.manufacturer,
      upnpType: s.deviceType,
      services: m.services?.length ? m.services : undefined,
      netbiosName: netbios[ip],
    };
    out[ip] = Object.fromEntries(Object.entries(fields).filter(([, v]) => v));
  }
  return out;
}

// UniFi gives the router its internet address: swap in its LAN address (this machine's
// default gateway), keeping the MAC already known there, or leave the router out.
export async function lanAddresses(unifiDevices, inRange, gateway = defaultGateway) {
  const out = [];
  for (const d of unifiDevices) {
    if (d.unifiRole !== 'gateway' || inRange.has(d.ip)) {
      out.push(d);
      continue;
    }
    const lanIp = await gateway();
    if (lanIp && inRange.has(lanIp)) out.push({ ...d, ip: lanIp, mac: deviceStore.devices.get(lanIp)?.mac ?? d.mac });
  }
  return out;
}

// Orchestrates a full scan: UniFi -> ping sweep -> ARP, mDNS, UPnP and NetBIOS ->
// DNS/vendor enrichment -> history, conflicts and alerts, emitting WebSocket events throughout.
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
    const replyTimes = new Map();
    // The very first scan of a range finds everything there: learn it quietly, alert from then on.
    // Before 1.5.0 the scanned ranges weren't kept: then the ones set now count as scanned.
    const ranges = splitRanges(config.scanRange);
    const scanned = deviceStore.scannedRanges ?? (deviceStore.known.size ? ranges : []);
    const unscanned = ranges.filter((r) => !scanned.includes(r));
    const learning = new Set(unscanned.length ? expandCidr(unscanned.join(',')) : []);
    if (scanned.length) for (const ip of expandCidr(scanned.join(','))) learning.delete(ip);
    const newDevices = [];
    const backOnline = [];
    const changedMacs = [];
    const track = ({ device, previous }) => {
      if (previous && !previous.mac && device.mac) {
        deviceStore.adoptMac(device.ip, device.mac);
        history.rename(device.ip, device.mac);
      }
      if (previous?.mac && device.mac && previous.mac !== device.mac
        && deviceStore.labels[previous.mac]?.approved && !deviceStore.labels[device.mac]?.approved) {
        changedMacs.push({ ip: device.ip, from: previous.mac, to: device.mac });
      }
      if (deviceStore.remember(device) && !learning.has(device.ip)) newDevices.push(device);
      if (device.watch && previous?.missedScans >= OFFLINE_AFTER) backOnline.push(device);
    };

    // UniFi is authoritative and fast: query it first so its richer client
    // data (name, wired/wireless, network/VLAN, what it's connected through) wins,
    // and so those hosts are counted online even if they ignore pings.
    const inRange = new Set(addresses);
    const unifiDevices = await lanAddresses(await discoverUnifiDevices(), inRange);
    for (const unifiDevice of unifiDevices) {
      const vendor = await lookupVendor(unifiDevice.mac);
      const result = deviceStore.upsert({ ...unifiDevice, vendor });
      track(result);
      if (unifiDevice.status === 'online') onlineIps.add(unifiDevice.ip);
      unifiHandledIps.add(unifiDevice.ip);
      io.emit(result.isNew ? 'device:found' : 'device:updated', result.device);
    }
    if (config.unifi.enabled) {
      logger.info(`UniFi discovery found ${unifiDevices.length} devices and clients`);
    }

    let completed = 0;

    // Every address is pinged, UniFi's too, for its reply time
    await asyncPool(config.pingConcurrency, addresses, async (address) => {
      const rtt = await pingTime(address, config.pingTimeoutMs);
      if (rtt !== null) {
        onlineIps.add(address);
        replyTimes.set(address, rtt);
      }
      completed += 1;

      io.emit('scan:progress', {
        completed,
        total,
        percent: Math.round((completed / total) * 100),
        currentIp: address,
      });
    });

    const online = [...onlineIps].filter((ip) => inRange.has(ip));
    const [arpTable, mdns, ssdp, netbios] = await Promise.all([
      getArpTable(),
      discoverMdns(online).catch(() => ({})),
      discoverSsdp().catch(() => ({})),
      discoverNetbios(online).catch(() => ({})),
    ]);

    await asyncPool(16, Array.from(onlineIps), async (address) => {
      if (unifiHandledIps.has(address)) return; // already upserted with UniFi data above

      const mac = arpTable.get(address) || null;
      const hostname = config.dnsLookupEnabled ? await reverseLookup(address) : null;
      const vendor = await lookupVendor(mac);

      const result = deviceStore.upsert({
        ip: address,
        mac,
        hostname,
        vendor,
        status: 'online',
        source: 'ping',
      });
      track(result);
      io.emit(result.isNew ? 'device:found' : 'device:updated', result.device);
    });

    const wentOffline = deviceStore.markOfflineExcept(onlineIps);
    wentOffline.forEach((device) => io.emit('device:updated', device));

    // What devices said about themselves, then a week of history and the latest reply time
    const found = discoveredFields(mdns, ssdp, netbios);
    for (const device of deviceStore.devices.values()) {
      const id = device.mac || device.ip;
      const isOnline = onlineIps.has(device.ip);
      history.record(id, isOnline, replyTimes.get(device.ip));
      const { rtt, slow } = history.summary(id);
      const updated = deviceStore.patch(device.ip, { ...found[device.ip], rtt, slow });
      if (found[device.ip] || isOnline) io.emit('device:updated', updated);
    }
    history.prune();

    const previousKeys = new Set(deviceStore.conflicts.map((c) => c.key));
    const unifiClients = unifiDevices.filter((d) => !d.unifiRole);
    deviceStore.conflicts = findConflicts({ arp: arpTable, unifiClients, changedMacs, scanRange: config.scanRange });
    const newConflicts = deviceStore.conflicts.filter((c) => !previousKeys.has(c.key));

    deviceStore.setLastScanAt(new Date().toISOString());
    deviceStore.scannedRanges = [...new Set([...scanned, ...ranges])];
    try {
      deviceStore.save();
      history.save();
    } catch (error) {
      logger.error(`Couldn't save devices: ${error.message}`);
    }
    if (newDevices.length) {
      logger.info(`${newDevices.length} new device(s): ${newDevices.map((d) => d.ip).join(', ')}`);
      alertNewDevices(newDevices); // not awaited: a slow webhook mustn't hold up the scan
    }
    const wentDown = deviceStore.getAll().filter((d) => d.watch && d.missedScans === OFFLINE_AFTER);
    if (wentDown.length) logger.info(`Watched device(s) offline: ${wentDown.map((d) => d.ip).join(', ')}`);
    alertOffline(wentDown);
    alertBackOnline(backOnline);
    if (newConflicts.length) {
      logger.warn(`Network conflict(s): ${newConflicts.map((c) => c.key).join(', ')}`);
      alertConflicts(newConflicts);
    }
    publishSensors(OFFLINE_AFTER); // not awaited either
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
  if (config.autoPortCheck) checkSomePorts(io).catch((error) => logger.error('Port checks failed', error));
}

// Port-checks a few online devices that haven't had one this week. The ports help
// guess what a device is, and give its web page links.
export async function checkSomePorts(io, check = openPorts) {
  if (portChecking) return 0;
  portChecking = true;
  try {
    const due = deviceStore.getAll()
      .filter((d) => d.status === 'online' && (!d.portsCheckedAt || Date.now() - Date.parse(d.portsCheckedAt) > PORT_CHECK_AGE_MS))
      .slice(0, PORT_CHECKS_PER_SCAN);
    for (const d of due) {
      const ports = await check(d.ip);
      const opened = deviceStore.newPorts(d.ip, ports);
      const device = deviceStore.setPorts(d.ip, ports);
      if (!device) continue;
      io.emit('device:updated', device);
      alertNewPorts(device, opened);
    }
    if (due.length) deviceStore.save();
    return due.length;
  } finally {
    portChecking = false;
  }
}
