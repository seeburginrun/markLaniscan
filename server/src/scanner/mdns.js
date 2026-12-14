import dgram from 'dgram';
import { buildQuery, parseRecords, TYPE } from './dnsPacket.js';

// Bonjour/mDNS names: Apple devices, Chromecasts, printers, Sonos, smart-home kit and most
// Linux boxes announce themselves here. Queries go from a random port (a one-shot query,
// RFC 6762 6.7), so devices answer straight back and port 5353 can stay with avahi.
export const SERVICES = [
  '_googlecast._tcp', '_airplay._tcp', '_raop._tcp', '_companion-link._tcp', '_device-info._tcp',
  '_ipp._tcp', '_ipps._tcp', '_printer._tcp', '_pdl-datastream._tcp', '_sonos._tcp', '_spotify-connect._tcp',
  '_hap._tcp', '_homekit._tcp', '_hue._tcp', '_esphomelib._tcp', '_matter._tcp', '_home-assistant._tcp',
  '_smb._tcp', '_afpovertcp._tcp', '_workstation._tcp', '_ssh._tcp', '_http._tcp', '_amzn-wplay._tcp',
  '_androidtvremote2._tcp', '_rdlink._tcp', '_axis-video._tcp', '_nvstream._tcp', '_xbox._tcp',
];

// Service instance names to use as the device's name, best first
const NAME_FROM = ['_airplay', '_raop', '_companion-link', '_sonos', '_ipp', '_ipps', '_printer', '_hap',
  '_homekit', '_spotify-connect', '_device-info', '_smb', '_afpovertcp', '_workstation', '_http', '_amzn-wplay'];

const reverseName = (ip) => `${ip.split('.').reverse().join('.')}.in-addr.arpa`;

// Where each service lives: its SRV record's host, then that host's A record. Routers that
// relay mDNS between networks pass on other devices' answers, so the sender alone can mislead.
const INSTANCE = /^(.*)\.(_[a-z0-9-]+)\._(tcp|udp)\.local$/i;
const local = (name) => name.replace(/\.local$/i, '');

// The model, read the way each service writes it (AirPlay's md means something else)
function modelOf(txt) {
  return txt._googlecast?.md || txt['_device-info']?.model || txt._airplay?.model || txt._ipp?.ty
    || txt._printer?.ty || txt._hap?.md || txt._sonos?.mdl || null;
}

// Builds { ip: { host, name, model, services } } from mDNS answers.
export function summarise(responses) {
  const hostIp = {}; // name.local -> ip
  const srvHost = {}; // instance full name -> host
  for (const { records } of responses) {
    for (const r of records) {
      if (r.type === TYPE.A) hostIp[r.name.toLowerCase()] = r.data;
      if (r.type === TYPE.SRV) srvHost[r.name.toLowerCase()] = r.data.target.toLowerCase();
    }
  }
  const byIp = {};
  const entry = (ip) => (byIp[ip] ??= { host: null, instances: {}, txt: {}, services: new Set() });
  const ipOf = (instance, from) => hostIp[srvHost[instance.toLowerCase()]] || from;
  const addInstance = (full, from, txt) => {
    const m = full.match(INSTANCE);
    if (!m) return;
    const svc = m[2].toLowerCase();
    const e = entry(ipOf(full, from));
    e.services.add(svc);
    e.instances[svc] ??= m[1];
    if (txt) e.txt[svc] = { ...e.txt[svc], ...txt };
  };
  for (const { from, records } of responses) {
    for (const r of records) {
      if (r.type === TYPE.A && /\.local$/i.test(r.name)) entry(r.data).host ??= local(r.name);
      else if (r.type === TYPE.PTR && r.name.endsWith('in-addr.arpa')) {
        entry(r.name.replace('.in-addr.arpa', '').split('.').reverse().join('.')).host ??= local(r.data);
      } else if (r.type === TYPE.PTR && r.name.startsWith('_')) addInstance(r.data, from);
      else if (r.type === TYPE.TXT || r.type === TYPE.SRV) addInstance(r.name, from, r.type === TYPE.TXT ? r.data : null);
    }
  }
  const out = {};
  for (const [ip, e] of Object.entries(byIp)) {
    const fromService = NAME_FROM.map((s) => e.instances[s]).find(Boolean);
    out[ip] = {
      host: e.host,
      // Strip AirPlay's "MAC@" prefix and Linux's " [mac]" suffix
      name: e.txt._googlecast?.fn || fromService?.replace(/^[0-9A-F]{12}@/i, '').replace(/ \[[0-9a-f:]+\]$/i, '') || null,
      model: modelOf(e.txt),
      services: [...e.services].sort(),
    };
  }
  return out;
}

// Asks the whole network for SERVICES, and each of ips for its own name. Resolves after waitMs.
export function discoverMdns(ips = [], waitMs = 2500) {
  return new Promise((resolve) => {
    const responses = [];
    const socket = dgram.createSocket('udp4');
    const finish = () => {
      try { socket.close(); } catch { /* already closed */ }
      resolve(summarise(responses));
    };
    socket.on('error', finish);
    socket.on('message', (msg, rinfo) => {
      try {
        responses.push({ from: rinfo.address, records: parseRecords(msg) });
      } catch { /* a damaged packet: ignore it */ }
    });
    socket.bind(0, () => {
      const browse = SERVICES.map((s) => [`${s}.local`, TYPE.PTR]);
      // A few questions a packet keeps each one well under 512 bytes
      for (let i = 0; i < browse.length; i += 6) socket.send(buildQuery(browse.slice(i, i + 6)), 5353, '224.0.0.251');
      for (const ip of ips) socket.send(buildQuery([[reverseName(ip), TYPE.PTR]]), 5353, ip);
      setTimeout(finish, waitMs);
    });
  });
}
