import { expandCidr } from './cidr.js';

// Signs that something on the network isn't what it says it is:
// - ip_conflict: UniFi and this server's ARP table give one IP two different MACs
// - duplicate_mac: one MAC answers for several IPs (how ARP spoofing looks)
// - mac_changed: an approved device's IP now answers with a MAC you haven't approved
// Each has a key, so an alert goes out once, when it starts.
export function findConflicts({ arp, unifiClients = [], changedMacs = [], scanRange }) {
  const inRange = new Set(expandCidr(scanRange));
  const conflicts = [];

  for (const client of unifiClients) {
    const seen = arp.get(client.ip);
    if (seen && client.mac && seen !== client.mac) {
      conflicts.push({ kind: 'ip_conflict', key: `ip_conflict:${client.ip}`, ip: client.ip, macs: [client.mac, seen].sort() });
    }
  }

  const byMac = new Map();
  for (const [ip, mac] of arp) if (inRange.has(ip)) byMac.set(mac, [...(byMac.get(mac) ?? []), ip]);
  for (const [mac, ips] of byMac) {
    if (ips.length > 1) conflicts.push({ kind: 'duplicate_mac', key: `duplicate_mac:${mac}`, mac, ips: ips.sort() });
  }

  for (const { ip, from, to } of changedMacs) {
    conflicts.push({ kind: 'mac_changed', key: `mac_changed:${ip}:${to}`, ip, macs: [from, to] });
  }
  return conflicts.map((c) => ({ ...c, message: CONFLICT_TEXT[c.kind](c) }));
}

export const CONFLICT_TEXT = {
  ip_conflict: (c) => `Two devices claim ${c.ip}: ${c.macs.join(' and ')}. A device with a fixed IP may clash with one from DHCP.`,
  duplicate_mac: (c) => `${c.mac} answers for ${c.ips.join(', ')}. One device answering for several addresses can mean ARP spoofing.`,
  mac_changed: (c) => `${c.ip} belonged to approved device ${c.macs[0]} and now answers as ${c.macs[1]}.`,
};
