import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, parseRecords, TYPE } from '../src/scanner/dnsPacket.js';
import { summarise } from '../src/scanner/mdns.js';
import { buildStatusQuery, parseStatus } from '../src/scanner/netbios.js';
import { parseHeaders, parseDescription } from '../src/scanner/ssdp.js';
import { guessType } from '../src/deviceType.js';
import { History } from '../src/history.js';
import { findConflicts } from '../src/scanner/conflicts.js';
import { parseReplyTime } from '../src/scanner/ping.js';
import { pageTitle } from '../src/scanner/ports.js';
import { discoveredFields, lanAddresses } from '../src/scanner/scan.js';
import { parseDefaultGateway } from '../src/scanner/route.js';

// A DNS answer, built by hand: header, then records (name, type, class, ttl, data)
function name(n) {
  return Buffer.concat([...n.split('.').map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])), Buffer.from([0])]);
}
function rr(n, type, data) {
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(1, 2);
  head.writeUInt16BE(data.length, 8);
  return Buffer.concat([name(n), head, data]);
}
function answer(records) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(records.length, 6);
  return Buffer.concat([header, ...records]);
}
const txt = (pairs) => Buffer.concat(pairs.map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])));
const srv = (port, target) => { const b = Buffer.alloc(6); b.writeUInt16BE(port, 4); return Buffer.concat([b, name(target)]); };

test('a DNS query has its questions, with the unicast-response bit', () => {
  const q = buildQuery([['_ipp._tcp.local', TYPE.PTR]]);
  assert.equal(q.readUInt16BE(4), 1);
  assert.equal(q.readUInt16BE(q.length - 2), 0x8001);
});

test('mDNS answers give the name, model and services, placed by the SRV host', () => {
  const packet = answer([
    rr('_googlecast._tcp.local', TYPE.PTR, name('Chromecast-abc._googlecast._tcp.local')),
    rr('Chromecast-abc._googlecast._tcp.local', TYPE.TXT, txt(['fn=Lounge TV', 'md=Chromecast'])),
    rr('Chromecast-abc._googlecast._tcp.local', TYPE.SRV, srv(8009, 'abc.local')),
    rr('abc.local', TYPE.A, Buffer.from([10, 0, 0, 50])),
    rr('5.0.0.10.in-addr.arpa', TYPE.PTR, name('Bedroom.local')),
  ]);
  const records = parseRecords(packet);
  assert.equal(records.length, 5);
  // Sent on by the router (10.0.0.1), but it belongs to 10.0.0.50
  const out = summarise([{ from: '10.0.0.1', records }]);
  assert.deepEqual(out['10.0.0.50'], { host: 'abc', name: 'Lounge TV', model: 'Chromecast', services: ['_googlecast'] });
  assert.equal(out['10.0.0.5'].host, 'Bedroom');
  assert.equal(out['10.0.0.1'], undefined);
});

test('AirPlay names lose their MAC prefix, and its md is not a model', () => {
  const records = parseRecords(answer([
    rr('A1B2C3D4E5F6@Kitchen._raop._tcp.local', TYPE.TXT, txt(['md=0,1,2', 'am=AudioAccessory5,1'])),
  ]));
  const out = summarise([{ from: '10.0.0.7', records }]);
  assert.equal(out['10.0.0.7'].name, 'Kitchen');
  assert.equal(out['10.0.0.7'].model, null);
});

test('NetBIOS gives the computer name, not the workgroup', () => {
  assert.equal(buildStatusQuery().length, 50);
  const entries = [['WORKGROUP', 0x00, 0x80], ['DESKTOP-01', 0x00, 0x00], ['DESKTOP-01', 0x20, 0x00]];
  const head = Buffer.alloc(12 + 34 + 10);
  head[12] = 32;
  const body = Buffer.concat([Buffer.from([entries.length]), ...entries.map(([n, suffix, flags]) => {
    const e = Buffer.alloc(18, 0);
    e.write(n.padEnd(15, ' '), 0, 'latin1');
    e[15] = suffix;
    e[16] = flags;
    return e;
  })]);
  assert.equal(parseStatus(Buffer.concat([head, body])), 'DESKTOP-01');
  assert.equal(parseStatus(Buffer.alloc(20)), null);
});

test('SSDP headers and a device description', () => {
  assert.equal(parseHeaders('HTTP/1.1 200 OK\r\nLOCATION: http://10.0.0.9:8060/\r\nST: upnp:rootdevice\r\n').location, 'http://10.0.0.9:8060/');
  const d = parseDescription('<root><device><deviceType>urn:roku-com:device:player:1-0</deviceType><friendlyName>Stick &amp; Co</friendlyName><manufacturer>Roku</manufacturer><modelName>3900EU</modelName></device></root>');
  assert.deepEqual(d, { friendlyName: 'Stick & Co', manufacturer: 'Roku', model: '3900EU', deviceType: 'player:1-0' });
});

test('device types from services, names, ports and UniFi', () => {
  assert.equal(guessType({ unifiRole: 'gateway' }), 'router');
  assert.equal(guessType({ unifiRole: 'ap', hostname: 'U6+' }), 'network');
  assert.equal(guessType({ services: ['_ipp'] }), 'printer');
  assert.equal(guessType({ discoveredName: 'Living Room', model: 'B620AP', services: ['_airplay', '_companion-link'] }), 'speaker');
  assert.equal(guessType({ services: ['_googlecast'] }), 'tv');
  assert.equal(guessType({ hostname: 'Sams-iPhone' }), 'phone');
  assert.equal(guessType({ hostname: 'Nintendo Switch' }), 'console');
  assert.equal(guessType({ services: ['_hap'], discoveredName: 'Heating Bridge' }), 'smart-home');
  assert.equal(guessType({ ports: [{ port: 32400 }] }), 'server');
  assert.equal(guessType({ netbiosName: 'DESKTOP-01' }), 'computer');
  assert.equal(guessType({ hostname: 'IoT HS110 Plug' }), 'smart-home');
  assert.equal(guessType({ hostname: 'G3 Micro', vendor: 'Ubiquiti Networks' }), 'camera');
  assert.equal(guessType({ hostname: 'Lounge Streamer' }), 'tv');
  assert.equal(guessType({}), 'other');
});

test('history: uptime, the middle reply time, slow, and a week kept', () => {
  const h = new History();
  const now = Date.parse('2026-12-14T12:00:00Z');
  const hour = 3600 * 1000;
  h.record('m', true, 200, now - 8 * 24 * hour); // older than a week: dropped
  for (let i = 47; i >= 0; i -= 1) h.record('m', i % 4 !== 0, 160 + i, now - i * hour);
  const s = h.summary('m', now);
  assert.equal(s.points.length, 48);
  assert.equal(s.uptime24h, 72); // 25 scans in the last 24 hours, 7 of them offline
  assert.equal(s.uptime7d, 75);
  assert.equal(s.slow, true);
  assert.ok(s.rtt > 150);
  h.record('ip', true, 2, now);
  h.rename('ip', 'mac');
  assert.equal(h.summary('mac', now).rtt, 2);
  assert.equal(h.points.ip, undefined);
  assert.deepEqual(new History().summary('none'), { uptime24h: null, uptime7d: null, uptime30d: null, rtt: null, slow: false, points: [], days: [] });
});

test('conflicts: two MACs for one IP, one MAC for two IPs, a changed MAC', () => {
  const arp = new Map([['10.0.0.5', 'AA:AA:AA:AA:AA:05'], ['10.0.0.6', 'BB:BB:BB:BB:BB:BB'], ['10.0.0.7', 'BB:BB:BB:BB:BB:BB'], ['172.17.0.2', 'BB:BB:BB:BB:BB:BB']]);
  const c = findConflicts({
    arp,
    unifiClients: [{ ip: '10.0.0.5', mac: 'CC:CC:CC:CC:CC:05' }, { ip: '10.0.0.6', mac: 'BB:BB:BB:BB:BB:BB' }],
    changedMacs: [{ ip: '10.0.0.9', from: 'DD:DD:DD:DD:DD:09', to: 'EE:EE:EE:EE:EE:09' }],
    scanRange: '10.0.0.0/24',
  });
  assert.deepEqual(c.map((x) => x.kind), ['ip_conflict', 'duplicate_mac', 'mac_changed']);
  assert.deepEqual(c[1].ips, ['10.0.0.6', '10.0.0.7']); // outside the range doesn't count
  assert.equal(findConflicts({ arp: new Map([['10.0.0.5', 'AA:AA:AA:AA:AA:05']]), scanRange: '10.0.0.0/24' }).length, 0);
});

test("the router's internet address is swapped for its LAN one, or it's left out", async () => {
  const inRange = new Set(['10.0.0.1', '10.0.0.5']);
  const kit = [{ ip: '203.0.113.1', mac: 'AA:00:00:00:00:01', unifiRole: 'gateway' }, { ip: '10.0.0.5', mac: 'AA:00:00:00:00:05', unifiRole: 'ap' }];
  const swapped = await lanAddresses(kit, inRange, async () => '10.0.0.1');
  assert.deepEqual(swapped.map((d) => d.ip), ['10.0.0.1', '10.0.0.5']);
  const dropped = await lanAddresses(kit, inRange, async () => null);
  assert.deepEqual(dropped.map((d) => d.ip), ['10.0.0.5']);
  assert.equal(parseDefaultGateway('default via 10.0.0.1 dev br0 metric 4\n'), '10.0.0.1');
  assert.equal(parseDefaultGateway('          0.0.0.0          0.0.0.0         10.0.0.1      10.0.0.10     25\n'), '10.0.0.1');
});

test('reply times from Linux and Windows ping', () => {
  assert.equal(parseReplyTime('64 bytes from 10.0.0.1: icmp_seq=1 ttl=64 time=1.84 ms'), 1.84);
  assert.equal(parseReplyTime('Reply from 10.0.0.1: bytes=32 time<1ms TTL=64'), 0.5);
  assert.equal(parseReplyTime('Reply from 10.0.0.1: bytes=32 time=12ms TTL=64'), 12);
  assert.equal(parseReplyTime('Request timed out.'), null);
});

test('page titles and discovered fields', () => {
  assert.equal(pageTitle('<html><head><title>\n  Home &amp; Assistant </title>'), 'Home & Assistant');
  assert.equal(pageTitle('<html>no title</html>'), null);
  const f = discoveredFields({ '10.0.0.5': { host: 'Bedroom', name: 'Bedroom', model: null, services: [] } }, {}, { '10.0.0.6': 'DESKTOP-01' });
  assert.deepEqual(f, { '10.0.0.5': { discoveredName: 'Bedroom', mdnsHost: 'Bedroom' }, '10.0.0.6': { netbiosName: 'DESKTOP-01' } });
});
