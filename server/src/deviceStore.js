import fs from 'fs';
import path from 'path';

// Device store, keyed by IP address. With a data folder it's saved to
// devices.json after each scan and loaded at startup.
// Device shape: { ip, mac, hostname, vendor, lastSeen, status, source,
// connectionType?, network? } — source is 'unifi' or 'ping';
// connectionType/network are populated only for UniFi-discovered devices.
class DeviceStore {
  constructor() {
    this.devices = new Map();
    this.lastScanAt = null;
    this.known = new Set(); // every MAC (or IP, with no MAC) ever seen
    this.labels = {}; // MAC (or IP) -> { name, notes } that you gave the device
    this.file = null;
  }

  // Loads devices.json from the data folder, if it's there.
  load(dataDir) {
    this.file = path.join(dataDir, 'devices.json');
    if (!fs.existsSync(this.file)) return false;
    const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    this.devices = new Map((saved.devices ?? []).map((d) => [d.ip, d]));
    this.lastScanAt = saved.lastScanAt ?? null;
    this.known = new Set(saved.known ?? []);
    this.labels = saved.labels ?? {};
    return true;
  }

  save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    const data = { lastScanAt: this.lastScanAt, devices: [...this.devices.values()], known: [...this.known], labels: this.labels };
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, this.file); // a crash mid-write can't leave half a file
  }

  // The device with the name and notes you gave it, which follow its MAC to a new IP.
  withLabel(device) {
    const label = device && this.labels[device.mac || device.ip];
    return label ? { ...device, ...label } : device;
  }

  // Sets or (all empty) clears a device's name, notes and offline watch. Returns the device, or null.
  setLabel(ip, { name = '', notes = '', watch = false }) {
    const device = this.devices.get(ip);
    if (!device) return null;
    const id = device.mac || device.ip;
    if (name || notes || watch) this.labels[id] = { name, notes, watch };
    else delete this.labels[id];
    return this.withLabel(device);
  }

  // Stores the result of a port check on the device. Returns the device, or null.
  setPorts(ip, ports) {
    const device = this.devices.get(ip);
    if (!device) return null;
    const updated = { ...device, ports, portsCheckedAt: new Date().toISOString() };
    this.devices.set(ip, updated);
    return this.withLabel(updated);
  }

  // Records a device as seen; true the first time its MAC (or IP) turns up.
  remember(device) {
    const id = device.mac || device.ip;
    if (this.known.has(id)) return false;
    this.known.add(id);
    // First seen by IP alone (ARP missed its MAC): not new when the MAC turns up
    return !(device.mac && this.known.has(device.ip));
  }

  upsert(partial) {
    const existing = this.devices.get(partial.ip);
    const merged = {
      ...existing,
      ...partial,
      mac: partial.mac ?? existing?.mac ?? null, // ARP misses a MAC now and then: keep the one we had
      missedScans: partial.status === 'online' ? 0 : existing?.missedScans ?? 0,
      lastSeen: partial.status === 'online' ? new Date().toISOString() : existing?.lastSeen ?? null,
    };
    this.devices.set(partial.ip, merged);
    return { device: this.withLabel(merged), isNew: !existing, previous: existing };
  }

  markOfflineExcept(onlineIps) {
    const changed = [];
    for (const [ip, device] of this.devices) {
      if (onlineIps.has(ip)) continue;
      // Counted, so one dropped ping doesn't set off an offline alert
      const updated = { ...device, status: 'offline', missedScans: (device.missedScans ?? 0) + 1 };
      this.devices.set(ip, updated);
      if (device.status !== 'offline') changed.push(this.withLabel(updated));
    }
    return changed;
  }

  getAll() {
    return Array.from(this.devices.values(), (d) => this.withLabel(d));
  }

  get(ip) {
    return this.withLabel(this.devices.get(ip));
  }

  getStats() {
    const all = this.getAll();
    return {
      totalDevices: all.length,
      online: all.filter((d) => d.status === 'online').length,
      offline: all.filter((d) => d.status === 'offline').length,
      lastScanAt: this.lastScanAt,
    };
  }

  setLastScanAt(isoDate) {
    this.lastScanAt = isoDate;
  }
}

export const deviceStore = new DeviceStore();
