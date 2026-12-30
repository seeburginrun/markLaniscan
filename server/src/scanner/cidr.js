// Ranges larger than a /16 (65,534 hosts) are refused: a ping sweep of more
// would take hours and hold every address in memory.
export const SMALLEST_PREFIX = 16;
const MOST_HOSTS = 65534;

// SCAN_RANGE can hold several ranges, separated by commas
export const splitRanges = (ranges) => String(ranges).split(',').map((r) => r.trim()).filter(Boolean);

function toLong(address) {
  const parts = address.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) {
    throw new Error(`${address} isn't an IPv4 address`);
  }
  return parts.reduce((value, part) => value * 256 + Number(part), 0);
}

function fromLong(value) {
  return [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');
}

// Expands one or more CIDR blocks (e.g. "192.168.1.0/24, 192.168.20.0/24") into their usable
// host addresses, each once.
export function expandCidr(ranges) {
  const list = splitRanges(ranges);
  if (!list.length) throw new Error('SCAN_RANGE is empty: use a CIDR range such as 192.168.1.0/24');
  if (list.length === 1) return expandOne(list[0]);
  const all = new Set();
  for (const range of list) {
    for (const ip of expandOne(range)) all.add(ip);
    if (all.size > MOST_HOSTS) throw new Error(`SCAN_RANGE is too large: up to ${MOST_HOSTS} addresses in all`);
  }
  return [...all];
}

function expandOne(cidr) {
  const [address, bitsText, extra] = String(cidr).trim().split('/');
  const bits = Number(bitsText);
  if (extra !== undefined || !/^\d{1,2}$/.test(bitsText ?? '') || bits > 32) {
    throw new Error(`SCAN_RANGE ${cidr} isn't a CIDR range such as 192.168.1.0/24`);
  }
  if (bits < SMALLEST_PREFIX) {
    throw new Error(`SCAN_RANGE ${cidr} is too large: use a /${SMALLEST_PREFIX} or smaller`);
  }
  const size = 2 ** (32 - bits);
  const network = Math.floor(toLong(address) / size) * size;
  if (bits >= 31) {
    // /31 and /32 have no network or broadcast address to skip
    return Array.from({ length: size }, (_, i) => fromLong(network + i));
  }
  return Array.from({ length: size - 2 }, (_, i) => fromLong(network + 1 + i));
}

// The broadcast address of a CIDR range, such as 192.168.1.255 for 192.168.1.0/24. With several
// ranges, the one that holds `ip`, or the first.
export function broadcastAddress(ranges, ip) {
  const list = splitRanges(ranges);
  const cidr = list.length > 1 && list.find((r) => expandOne(r).includes(ip)) || list[0];
  const [address, bitsText] = cidr.split('/');
  const size = 2 ** (32 - Number(bitsText));
  return fromLong(Math.floor(toLong(address) / size) * size + size - 1);
}
