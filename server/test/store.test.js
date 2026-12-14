import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';

process.env.ALERT_WEBHOOK_URL = 'http://127.0.0.1:47811/hook';
const { deviceStore } = await import('../src/deviceStore.js');
const { alertNewDevices } = await import('../src/alerts.js');

test('devices and known MACs survive a save and a load', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mls-'));
  assert.equal(deviceStore.load(dir), false);
  const { device } = deviceStore.upsert({ ip: '10.0.0.5', mac: 'AA:BB:CC:00:00:01', status: 'online' });
  assert.equal(deviceStore.remember(device), true);
  assert.equal(deviceStore.remember(device), false);
  assert.equal(deviceStore.remember({ ip: '10.0.0.6', mac: null }), true);
  deviceStore.setLastScanAt('2026-12-13T19:00:00.000Z');
  deviceStore.save();

  deviceStore.devices.clear();
  deviceStore.known.clear();
  assert.equal(deviceStore.load(dir), true);
  assert.equal(deviceStore.get('10.0.0.5').mac, 'AA:BB:CC:00:00:01');
  assert.equal(deviceStore.lastScanAt, '2026-12-13T19:00:00.000Z');
  assert.equal(deviceStore.remember({ ip: '10.0.0.99', mac: 'AA:BB:CC:00:00:01' }), false); // same MAC, new IP
  assert.equal(deviceStore.remember({ ip: '10.0.0.6' }), false);
  assert.equal(fs.existsSync(path.join(dir, 'devices.json.tmp')), false);
});

test('a new device posts its alert to the webhook', async () => {
  const got = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { got.push(JSON.parse(body)); res.end('ok'); });
  });
  await new Promise((r) => server.listen(47811, '127.0.0.1', r));
  await alertNewDevices([{ ip: '10.0.0.7', mac: 'AA:BB:CC:00:00:07', hostname: 'kitchen-pi' }]);
  server.close();
  assert.equal(got.length, 1);
  assert.equal(got[0].event, 'new_device');
  assert.equal(got[0].message, 'kitchen-pi joined at 10.0.0.7 (AA:BB:CC:00:00:07).');
});

test('a name and notes follow the device to a new IP, and clear when empty', () => {
  deviceStore.upsert({ ip: '10.0.0.20', mac: 'AA:BB:CC:00:00:20', status: 'online' });
  assert.equal(deviceStore.setLabel('10.0.0.250', { name: 'x' }), null);
  assert.equal(deviceStore.setLabel('10.0.0.20', { name: 'Kitchen Pi', notes: 'shelf' }).name, 'Kitchen Pi');
  const { device } = deviceStore.upsert({ ip: '10.0.0.21', mac: 'AA:BB:CC:00:00:20', status: 'online' });
  assert.equal(device.name, 'Kitchen Pi');
  assert.equal(deviceStore.getAll().find((d) => d.ip === '10.0.0.21').notes, 'shelf');
  deviceStore.setLabel('10.0.0.20', { watch: true }); // only what's sent changes
  assert.equal(deviceStore.get('10.0.0.21').name, 'Kitchen Pi');
  deviceStore.setLabel('10.0.0.20', { name: '', notes: '', watch: false });
  assert.equal(deviceStore.get('10.0.0.21').name, undefined);
  assert.equal(deviceStore.labels['AA:BB:CC:00:00:20'], undefined);
});

test('approve all, a type set by hand, and the best name', () => {
  deviceStore.upsert({ ip: '10.0.0.40', mac: 'AA:BB:CC:00:00:40', status: 'online', hostname: 'printer.lan', services: ['_ipp'] });
  assert.equal(deviceStore.get('10.0.0.40').type, 'printer');
  assert.equal(deviceStore.get('10.0.0.40').approved, false);
  assert.ok(deviceStore.approveAll() >= 1);
  assert.equal(deviceStore.get('10.0.0.40').approved, true);
  deviceStore.setLabel('10.0.0.40', { type: 'camera' });
  assert.equal(deviceStore.get('10.0.0.40').type, 'camera');
  assert.equal(deviceStore.get('10.0.0.40').guessedType, 'printer');
  deviceStore.patch('10.0.0.40', { discoveredName: 'Office printer' });
  assert.equal(deviceStore.get('10.0.0.40').displayName, 'Office printer');
});

test('a missed MAC neither drops the known one nor alerts twice', () => {
  deviceStore.upsert({ ip: '10.0.0.30', mac: 'AA:BB:CC:00:00:30', status: 'online' });
  const { device } = deviceStore.upsert({ ip: '10.0.0.30', mac: null, status: 'online' });
  assert.equal(device.mac, 'AA:BB:CC:00:00:30');

  assert.equal(deviceStore.remember({ ip: '10.0.0.31', mac: null }), true); // first seen without a MAC
  assert.equal(deviceStore.remember({ ip: '10.0.0.31', mac: 'AA:BB:CC:00:00:31' }), false); // its MAC turns up
  assert.equal(deviceStore.remember({ ip: '10.0.0.32', mac: 'AA:BB:CC:00:00:32' }), true);
});
