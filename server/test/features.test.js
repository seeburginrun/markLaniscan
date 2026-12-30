// New ports, rooms and backups, alert formats, several ranges, a month of history, MQTT sensors
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'net';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { History } from '../src/history.js';
import { deviceStore } from '../src/deviceStore.js';
import { cleanLabel, makeBackup, readBackup } from '../src/labels.js';
import { alertRequest } from '../src/alerts.js';
import { broadcastAddress, expandCidr } from '../src/scanner/cidr.js';
import { publish, sensorMessages } from '../src/mqtt.js';
import { updateSettings } from '../src/settings.js';

const MAC = 'AA:BB:CC:00:00:10';
const ports = (...list) => list.map((port) => ({ port, service: 'x' }));

test('a new open port: the first check is the start, and it follows the MAC', () => {
  deviceStore.upsert({ ip: '10.1.0.1', mac: MAC, status: 'online' });
  const check = (ip, list) => { const opened = deviceStore.newPorts(ip, list); deviceStore.setPorts(ip, list); return opened.map((p) => p.port); };
  assert.deepEqual(check('10.1.0.1', ports(80)), []);
  assert.deepEqual(check('10.1.0.1', []), []);
  assert.deepEqual(check('10.1.0.1', ports(80)), []); // it had that one before
  assert.deepEqual(check('10.1.0.1', ports(23, 80)), [23]);
  deviceStore.upsert({ ip: '10.1.0.2', mac: MAC, status: 'online' });
  assert.deepEqual(check('10.1.0.2', ports(23, 22)), [22]);
  // checked by an older version, which kept no list
  deviceStore.setPorts('10.1.0.2', ports(22));
  delete deviceStore.portsSeen[MAC];
  assert.deepEqual(check('10.1.0.2', ports(22, 445)), [445]);
  // another device takes the address: the old one's ports aren't its
  deviceStore.upsert({ ip: '10.1.0.2', mac: 'AA:BB:CC:00:00:11', status: 'online' });
  assert.deepEqual(check('10.1.0.2', ports(8080)), []);
});

test('labels are checked, and a backup puts them back or changes nothing', () => {
  assert.deepEqual(cleanLabel({ room: ' Kitchen ', homeAssistant: true, other: 1 }), { room: 'Kitchen', homeAssistant: true });
  assert.throws(() => cleanLabel({ room: 'x'.repeat(41) }), /Room/);
  assert.throws(() => cleanLabel({ type: 'constructor' }), /type/);
  deviceStore.labels = { [MAC]: { name: 'Lamp', room: 'Hall' } };
  const file = JSON.parse(JSON.stringify(makeBackup(deviceStore.labels, '1')));
  deviceStore.labels = { [MAC]: { name: 'Changed' }, '10.0.0.9': { notes: 'mine' } };
  deviceStore.restoreLabels(readBackup(file));
  assert.deepEqual(deviceStore.labels, { [MAC]: { name: 'Lamp', room: 'Hall' }, '10.0.0.9': { notes: 'mine' } });
  for (const bad of [null, [], {}, { ...file, app: 'other' }, { ...file, labels: { nope: {} } }, { ...file, labels: { [MAC]: { name: 5 } } },
    JSON.parse(`{"app":"marklaniscan","backup":1,"labels":{"__proto__":{"name":"x"}}}`)]) {
    assert.throws(() => readBackup(bad));
  }
  deviceStore.labels = {};
});

test('alert formats', () => {
  const alert = { event: 'new_port', title: 'A device opened a new port', message: 'Caméra now answers', device: {} };
  assert.deepEqual(JSON.parse(alertRequest(alert, 'json').body), alert);
  assert.deepEqual(alertRequest(alert, 'ntfy'), { headers: { Title: alert.title, Tags: 'unlock' }, body: alert.message });
  const discord = JSON.parse(alertRequest(alert, 'discord').body);
  assert.equal(discord.embeds[0].description, alert.message);
  assert.deepEqual(discord.allowed_mentions, { parse: [] });
  assert.throws(() => updateSettings({ alertFormat: 'fax' }), /Alert format/);
});

test('several ranges: each address once, up to the limit, and the right broadcast', () => {
  assert.deepEqual(expandCidr('10.0.1.0/30, 10.0.2.0/30,10.0.1.0/30'), ['10.0.1.1', '10.0.1.2', '10.0.2.1', '10.0.2.2']);
  for (const bad of ['', ' , ', '10.0.0.0/16, 10.1.0.0/16', '10.0.1.0/30, nope']) assert.throws(() => expandCidr(bad), undefined, bad);
  assert.equal(broadcastAddress('10.0.1.0/24, 10.0.2.0/24', '10.0.2.9'), '10.0.2.255');
  assert.equal(broadcastAddress('10.0.1.0/24, 10.0.2.0/24', '10.9.9.9'), '10.0.1.255');
});

test('a month of days: hours, renamed, pruned, saved, and made from an old file', () => {
  const h = new History();
  const at = (day, hour) => new Date(2026, 5, day, hour, 5).getTime();
  h.record('m', true, 1, at(1, 9));
  h.record('m', false, null, at(1, 9) + 60000);
  h.record('m', true, 1, at(1, 10));
  h.record('ip', false, null, at(1, 10));
  h.rename('ip', 'm');
  const { days, uptime30d } = h.summary('m', at(1, 12));
  assert.deepEqual(days, [{ day: '2026-06-01', uptime: 50, hours: `${'.'.repeat(9)}~~${'.'.repeat(13)}` }]);
  assert.equal(uptime30d, 50);
  h.record('m', true, 1, at(30, 0));
  h.prune(at(30, 0));
  assert.equal(h.summary('m', at(30, 0)).days.length, 2); // 30 days with today
  h.prune(at(31, 0));
  assert.equal(h.summary('m', at(31, 0)).days.length, 1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mls-hist-'));
  const now = Math.round(Date.now() / 1000);
  fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify({ [MAC]: [[now, 1, 2]] }));
  const old = new History();
  old.load(dir);
  assert.equal(old.summary(MAC).days[0].uptime, 100);
  old.save();
  const again = new History();
  again.load(dir);
  assert.deepEqual(again.summary(MAC), old.summary(MAC));
});

const opts = { offlineAfter: 2, intervalMinutes: 15, version: 'test' };

test('sensors: chosen devices, two missed scans before offline, and unticked ones removed', () => {
  const d = { ip: '10.0.0.5', mac: MAC, homeAssistant: true, displayName: 'NAS', status: 'offline', missedScans: 1, room: 'Office' };
  const { messages, ids } = sensorMessages([d, { ip: '10.0.0.6', mac: 'AA:BB:CC:00:00:12' }], ['10.0.0.7'], opts);
  assert.deepEqual(ids, [MAC]);
  const [[topic, config], , state, ...gone] = messages;
  assert.equal(topic, 'homeassistant/binary_sensor/marklaniscan_aabbcc000010/config');
  assert.equal(JSON.parse(config).device.suggested_area, 'Office');
  assert.equal(JSON.parse(config).expire_after, 3300);
  assert.deepEqual(state, ['marklaniscan/aabbcc000010/state', 'online']);
  assert.equal(gone.length, 3);
  assert.ok(gone.every(([t, payload]) => t.includes('10_0_0_7') && payload === ''));
  assert.equal(sensorMessages([{ ...d, missedScans: 2 }], [], opts).messages[2][1], 'offline');
});

// A broker that says yes (or `code`) and remembers what it was sent
async function broker(code = 0) {
  const got = [];
  const server = net.createServer((socket) => {
    let input = Buffer.alloc(0);
    socket.on('error', () => {}).on('data', (chunk) => {
      input = Buffer.concat([input, chunk]);
      for (;;) {
        if (input.length < 2) return;
        let size = 0; let i = 1; let shift = 1;
        do { size += (input[i] & 127) * shift; shift *= 128; i += 1; } while (input[i - 1] & 128);
        if (input.length < i + size) return;
        const [type, body] = [input[0], input.subarray(i, i + size)];
        input = input.subarray(i + size);
        if (type === 0x10) { got.push(['connect', body.subarray(10).toString()]); socket.write(Buffer.from([0x20, 2, 0, code])); }
        if (type === 0x33) {
          const n = body.readUInt16BE(0);
          got.push([body.subarray(2, 2 + n).toString(), body.subarray(4 + n).toString()]);
          socket.write(Buffer.from([0x40, 2, body[2 + n], body[3 + n]]));
        }
      }
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return { got, url: `mqtt://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

test('publishes over MQTT, and says why when the broker refuses', async () => {
  const ok = await broker();
  const long = 'é'.repeat(9000);
  await publish({ url: ok.url, username: 'u', password: 'p' }, [['a/b', 'one'], ['c', ''], ['d', long]]);
  assert.ok(ok.got[0][1].endsWith('\u0000\u0001u\u0000\u0001p'));
  assert.deepEqual(ok.got.slice(1), [['a/b', 'one'], ['c', ''], ['d', long]]);
  await publish({ url: ok.url }, []);
  ok.close();
  const no = await broker(4);
  await assert.rejects(publish({ url: no.url }, [['a', 'b']]), /wrong user name or password/);
  no.close();
  await assert.rejects(publish({ url: no.url }, [['a', 'b']]), /ECONNREFUSED|closed/);
});
