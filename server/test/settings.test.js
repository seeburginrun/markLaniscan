import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { config } from '../src/config.js';
import { loadSettings, publicSettings, updateSettings, resetSettings } from '../src/settings.js';

test('settings: validated, saved, secrets hidden, reset to the environment', () => {
  config.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mls-set-'));
  loadSettings();
  const before = config.scanRange;

  assert.throws(() => updateSettings({ scanRange: '10.0.0.0/8' }), /too large/);
  assert.throws(() => updateSettings({ scanIntervalMinutes: 99999 }), /Scan every/);
  assert.throws(() => updateSettings({ password: 'x' }), /isn't a setting/);
  assert.throws(() => updateSettings({ unifiEnabled: true, unifiHost: '' }), /needs an address/);

  const out = updateSettings({ scanRange: '10.1.2.0/24', alertWebhookUrl: 'https://example.test/hook?token=s3cret' });
  assert.equal(config.scanRange, '10.1.2.0/24');
  assert.equal(out.alertWebhookUrlSet, true);
  assert.equal(JSON.stringify(out).includes('s3cret'), false);

  const file = path.join(config.dataDir, 'settings.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).scanRange, '10.1.2.0/24');

  resetSettings();
  assert.equal(config.scanRange, before);
  assert.equal(config.alertWebhookUrl, '');
  assert.equal(fs.existsSync(file), false);
  assert.equal(publicSettings().saved, false);
  config.dataDir = '';
});
