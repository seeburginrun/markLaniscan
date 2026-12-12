import { exec } from 'child_process';
import { logger } from '../logger.js';

const IP_REGEX = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/;
const MAC_REGEX = /([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}/;

function run(command) {
  return new Promise((resolve) => {
    exec(command, { timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : stdout);
    });
  });
}

// Reads the OS ARP/neighbor table (populated as a side effect of the ICMP
// ping sweep on the local subnet) and returns a Map of ip -> MAC address.
// This avoids needing raw ARP packet crafting (and its libpcap/Npcap/root
// requirements) for basic discovery; swap in a native ARP-scan library here
// for true active ARP scanning if that's available on the deployment target.
export async function getArpTable() {
  let output = await run('arp -a');
  if (!output && process.platform !== 'win32') {
    output = await run('ip neigh show');
  }

  if (!output) {
    logger.warn('Unable to read ARP table; MAC addresses will be unavailable');
    return new Map();
  }

  return parseArpTable(output);
}

// One neighbour a line, from `arp -a` (Windows, macOS) or `ip neigh show`
// (Linux): the first IPv4 address and the first MAC address on each line.
export function parseArpTable(output) {
  const table = new Map();
  for (const line of output.split('\n')) {
    const ipMatch = line.match(IP_REGEX);
    const macMatch = line.match(MAC_REGEX);
    if (ipMatch && macMatch) {
      const mac = macMatch[0].replace(/-/g, ':').toUpperCase();
      if (mac !== '00:00:00:00:00:00' && mac !== 'FF:FF:FF:FF:FF:FF') table.set(ipMatch[1], mac);
    }
  }
  return table;
}
