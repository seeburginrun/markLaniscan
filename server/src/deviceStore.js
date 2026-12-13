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

  // Sets or (both empty) clears a device's name and notes. Returns the device, or null.
  setLabel(ip, { name = '', notes = '' }) {
    const device = this.devices.get(ip);
    if (!device) return null;
    const id = device.mac || device.ip;
    if (name || notes) this.labels[id] = { name, notes };
    else delete this.labels[id];
    return this.withLabel(device);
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
      lastSeen: partial.status === 'online' ? new Date().toISOString() : existing?.lastSeen ?? null,
    };
    this.devices.set(partial.ip, merged);
    return { device: this.withLabel(merged), isNew: !existing };
  }

  markOfflineExcept(onlineIps) {
    const changed = [];
    for (const [ip, device] of this.devices) {
      if (!onlineIps.has(ip) && device.status !== 'offline') {
        const updated = { ...device, status: 'offline' };
        this.devices.set(ip, updated);
        changed.push(this.withLabel(updated));
      }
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
