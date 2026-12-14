import fs from 'fs';
import path from 'path';
import { guessType, TYPES } from './deviceType.js';

// Device store, keyed by IP address. With a data folder it's saved to
// devices.json after each scan and loaded at startup.
// Device shape: { ip, mac, hostname, vendor, lastSeen, firstSeen, status, source,
// connectionType?, network?, uplinkId?, unifiId?, unifiRole?, discoveredName?, model?,
// services?, netbiosName?, ports?, rtt?, slow? } — source is 'unifi' or 'ping'.
// What you set yourself (name, notes, watch, approved, type) is in labels, by MAC (or IP).
export const LABEL_FIELDS = ['name', 'notes', 'watch', 'approved', 'type'];

class DeviceStore {
  constructor() {
    this.devices = new Map();
    this.lastScanAt = null;
    this.known = new Set(); // every MAC (or IP, with no MAC) ever seen
    this.labels = {}; // MAC (or IP) -> { name, notes, watch, approved, type }
    this.conflicts = []; // from the last scan: see scanner/conflicts.js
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
    this.conflicts = saved.conflicts ?? [];
    return true;
  }

  save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    const data = {
      lastScanAt: this.lastScanAt, devices: [...this.devices.values()], known: [...this.known], labels: this.labels, conflicts: this.conflicts,
    };
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, this.file); // a crash mid-write can't leave half a file
  }

  // The device as the dashboard shows it: your label, its best name and its type.
  // The label follows the device's MAC to a new IP.
  withLabel(device) {
    if (!device) return device;
    const label = this.labels[device.mac || device.ip] ?? {};
    const d = { ...device, ...label, approved: Boolean(label.approved), watch: Boolean(label.watch) };
    d.displayName = d.name || (d.source === 'unifi' && d.hostname) || d.discoveredName || d.hostname || d.netbiosName || d.mdnsHost || null;
    d.guessedType = guessType(d);
    d.type = TYPES[label.type] ? label.type : d.guessedType;
    return d;
  }

  // Changes the fields given (name, notes, watch, approved, type); the rest stay.
  // With nothing left set, the label goes. Returns the device, or null.
  setLabel(ip, changes) {
    const device = this.devices.get(ip);
    if (!device) return null;
    const id = device.mac || device.ip;
    const label = { ...this.labels[id] };
    for (const key of LABEL_FIELDS) if (key in changes) label[key] = changes[key];
    for (const key of Object.keys(label)) if (!label[key]) delete label[key];
    if (Object.keys(label).length) this.labels[id] = label;
    else delete this.labels[id];
    return this.withLabel(device);
  }

  // Approves every device known now. Returns how many changed.
  approveAll() {
    let changed = 0;
    for (const device of this.devices.values()) {
      const id = device.mac || device.ip;
      if (this.labels[id]?.approved) continue;
      this.labels[id] = { ...this.labels[id], approved: true };
      changed += 1;
    }
    return changed;
  }

  // Stores the result of a port check on the device. Returns the device, or null.
  setPorts(ip, ports) {
    const device = this.devices.get(ip);
    if (!device) return null;
    const updated = { ...device, ports, portsCheckedAt: new Date().toISOString() };
    this.devices.set(ip, updated);
    return this.withLabel(updated);
  }

  // Sets fields on a device without counting it as seen. Returns the device, or null.
  patch(ip, fields) {
    const device = this.devices.get(ip);
    if (!device) return null;
    const updated = { ...device, ...fields };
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

  // When ARP first gives the MAC of a device known only by IP, its label moves to the MAC
  adoptMac(ip, mac) {
    if (!mac || !this.labels[ip] || this.labels[mac]) return;
    this.labels[mac] = this.labels[ip];
    delete this.labels[ip];
  }

  upsert(partial) {
    const existing = this.devices.get(partial.ip);
    const now = new Date().toISOString();
    const merged = {
      ...existing,
      ...partial,
      mac: partial.mac ?? existing?.mac ?? null, // ARP misses a MAC now and then: keep the one we had
      missedScans: partial.status === 'online' ? 0 : existing?.missedScans ?? 0,
      lastSeen: partial.status === 'online' ? now : existing?.lastSeen ?? null,
      // A different MAC on this IP is a different device
      firstSeen: existing && (!partial.mac || !existing.mac || existing.mac === partial.mac) ? existing.firstSeen ?? now : now,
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
      notApproved: all.filter((d) => !d.approved).length,
      conflicts: this.conflicts,
      lastScanAt: this.lastScanAt,
    };
  }

  setLastScanAt(isoDate) {
    this.lastScanAt = isoDate;
  }
}

export const deviceStore = new DeviceStore();
