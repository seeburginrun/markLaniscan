import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { config } from '../src/config.js';
import { alertOffline, isQuiet, sendHeld } from '../src/alerts.js';
import { updateSettings } from '../src/settings.js';

const at = (h, m = 0) => new Date(2027, 0, 5, h, m);
const range = (from, to) => [from, to].map((h) => `${String((h + 24) % 24).padStart(2, '0')}:00`).join('-');

test('quiet hours: over midnight, within a day, off, and only real times', () => {
  config.alertQuietHours = '22:00-07:00';
  assert.deepEqual([at(21, 59), at(22), at(0), at(6, 59), at(7)].map(isQuiet), [false, true, true, true, false]);
  config.alertQuietHours = '09:00-17:30';
  assert.deepEqual([at(8, 59), at(9), at(17, 29), at(17, 30)].map(isQuiet), [false, true, true, false]);
  config.alertQuietHours = '';
  assert.equal(isQuiet(at(3)), false);
  for (const bad of ['22:00', '25:00-07:00', '7:00-8:00', '07:00-07:00']) {
    assert.throws(() => updateSettings({ alertQuietHours: bad }), /Quiet hours/);
  }
  updateSettings({ alertQuietHours: '22:00-07:00' });
  updateSettings({ alertQuietHours: '' });
});

test('alerts wait on disk, then arrive as one message', async () => {
  const got = [];
  let status = 500;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => { got.push(JSON.parse(body)); res.writeHead(status).end(); });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  config.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mls-quiet-'));
  config.alertWebhookUrl = `http://127.0.0.1:${server.address().port}/hook`;
  const hour = new Date().getHours();
  config.alertQuietHours = range(hour - 1, hour + 2); // now
  const later = new Date();
  later.setHours(hour + 3);
  const file = path.join(config.dataDir, 'alerts.json');

  await alertOffline([{ ip: '10.0.0.1', name: 'NAS' }, { ip: '10.0.0.2', name: 'Printer' }]);
  await sendHeld();
  assert.equal(got.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 2);
  const restarted = await import('../src/alerts.js?restarted'); // a fresh copy, as after an update

  await restarted.sendHeld(later); // the webhook fails: keep them
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 2);
  status = 200;
  await restarted.sendHeld(later);
  assert.equal(got.length, 2);
  assert.equal(got[1].event, 'quiet_hours');
  assert.match(got[1].message, /NAS.*\n.*Printer/);
  assert.equal(got[1].alerts.length, 2);
  assert.equal(fs.existsSync(file), false);
  await restarted.sendHeld(later);
  assert.equal(got.length, 2); // once only

  config.alertQuietHours = '';
  await restarted.alertOffline([{ ip: '10.0.0.3', name: 'Lamp' }]);
  assert.equal(got[2].event, 'device_offline'); // no quiet hours: straight away
  server.close();
  Object.assign(config, { dataDir: '', alertWebhookUrl: '' });
});
