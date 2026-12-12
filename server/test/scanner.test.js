import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandCidr } from '../src/scanner/cidr.js';
import { parseArpTable } from '../src/scanner/arpTable.js';

test('expandCidr lists the usable hosts', () => {
  const hosts = expandCidr('192.168.1.0/24');
  assert.equal(hosts.length, 254);
  assert.equal(hosts[0], '192.168.1.1');
  assert.equal(hosts.at(-1), '192.168.1.254');
  assert.deepEqual(expandCidr('10.0.5.77/30'), ['10.0.5.77', '10.0.5.78']);
  assert.deepEqual(expandCidr('10.0.5.9/32'), ['10.0.5.9']);
  assert.equal(expandCidr('172.16.0.0/16').length, 65534);
});

test('expandCidr refuses bad or huge ranges', () => {
  for (const bad of ['192.168.1.0', '192.168.1.0/33', '192.168.1/24', '300.1.1.1/24', '1.2.3.4/24/1', '10.0.0.0/8', '1.2.3.4/x']) {
    assert.throws(() => expandCidr(bad), undefined, bad);
  }
});

test('parseArpTable reads Windows, macOS and Linux output', () => {
  const windows = '  192.168.1.1           a4-91-b1-00-11-22     dynamic\n  192.168.1.255         ff-ff-ff-ff-ff-ff     static';
  const mac = '? (192.168.1.20) at 3c:22:fb:aa:bb:cc on en0 ifscope [ethernet]';
  const linux = '192.168.1.30 dev eth0 lladdr 00:11:32:de:ad:01 REACHABLE\n192.168.1.31 dev eth0  FAILED';
  const table = parseArpTable([windows, mac, linux].join('\n'));
  assert.deepEqual(Object.fromEntries(table), {
    '192.168.1.1': 'A4:91:B1:00:11:22',
    '192.168.1.20': '3C:22:FB:AA:BB:CC',
    '192.168.1.30': '00:11:32:DE:AD:01',
  });
});
