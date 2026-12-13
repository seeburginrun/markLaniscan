import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'net';
import { magicPacket } from '../src/wake.js';
import { broadcastAddress } from '../src/scanner/cidr.js';
import { portOpen } from '../src/scanner/ports.js';
import { csvCell } from '../src/routes/api.js';
import { deviceStore } from '../src/deviceStore.js';

test('magic packet: 6 x FF then the MAC 16 times', () => {
  const packet = magicPacket('AA:BB:CC:00:11:22');
  assert.equal(packet.length, 102);
  assert.equal(packet.subarray(0, 6).toString('hex'), 'ffffffffffff');
  assert.equal(packet.subarray(96).toString('hex'), 'aabbcc001122');
  assert.throws(() => magicPacket('nope'));
});

test('broadcast address of a range', () => {
  assert.equal(broadcastAddress('192.168.1.0/24'), '192.168.1.255');
  assert.equal(broadcastAddress('10.0.4.9/22'), '10.0.7.255');
});

test('CSV cells are quoted, and formulas defused', () => {
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell([{ port: 22 }, { port: 80 }]), '"22 80"');
  assert.equal(csvCell(undefined), '""');
});

test('portOpen finds a listening port and not a closed one', async () => {
  const server = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  assert.equal(await portOpen('127.0.0.1', port, 500), true);
  server.close();
  await new Promise((r) => server.once('close', r));
  assert.equal(await portOpen('127.0.0.1', port, 500), false);
});

test('missed scans count up while offline and reset when back', () => {
  deviceStore.upsert({ ip: '10.9.0.1', mac: 'AA:BB:CC:09:00:01', status: 'online' });
  deviceStore.markOfflineExcept(new Set());
  deviceStore.markOfflineExcept(new Set());
  assert.equal(deviceStore.get('10.9.0.1').missedScans, 2);
  const { previous, device } = deviceStore.upsert({ ip: '10.9.0.1', mac: 'AA:BB:CC:09:00:01', status: 'online' });
  assert.equal(previous.missedScans, 2);
  assert.equal(device.missedScans, 0);
  assert.equal(deviceStore.setLabel('10.9.0.1', { watch: true }).watch, true);
});
