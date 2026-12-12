// Simple in-memory device store, keyed by IP address.
// Device shape: { ip, mac, hostname, vendor, lastSeen, status, source,
// connectionType?, network? } — source is 'unifi' or 'ping';
// connectionType/network are populated only for UniFi-discovered devices.
class DeviceStore {
  constructor() {
    this.devices = new Map();
    this.lastScanAt = null;
  }

  upsert(partial) {
    const existing = this.devices.get(partial.ip);
    const merged = {
      ...existing,
      ...partial,
      lastSeen: partial.status === 'online' ? new Date().toISOString() : existing?.lastSeen ?? null,
    };
    this.devices.set(partial.ip, merged);
    return { device: merged, isNew: !existing };
  }

  markOfflineExcept(onlineIps) {
    const changed = [];
    for (const [ip, device] of this.devices) {
      if (!onlineIps.has(ip) && device.status !== 'offline') {
        const updated = { ...device, status: 'offline' };
        this.devices.set(ip, updated);
        changed.push(updated);
      }
    }
    return changed;
  }

  getAll() {
    return Array.from(this.devices.values());
  }

  get(ip) {
    return this.devices.get(ip);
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
