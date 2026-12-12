import axios from 'axios';
import { config } from './config.js';
import { logger } from './logger.js';

// Curated MAC OUI (first 3 octets) -> vendor table covering common
// networking gear (including Ubiquiti, for UniFi setups), consumer
// electronics, IoT, and virtualization hardware. For anything not listed
// here, enable VENDOR_LOOKUP_ONLINE to fall back to api.macvendors.com, or
// swap this table for the full IEEE OUI database
// (https://standards-oui.ieee.org/oui/oui.txt) for complete offline coverage.
const OUI_PREFIXES = {
  // Apple
  '3C:22:FB': 'Apple, Inc.',
  'A4:83:E7': 'Apple, Inc.',
  '00:1B:63': 'Apple, Inc.',
  // Google
  'F4:F5:D8': 'Google, Inc.',
  '00:1A:11': 'Google, Inc.',
  // Amazon
  '68:37:E9': 'Amazon Technologies Inc.',
  'F0:27:2D': 'Amazon Technologies Inc.',
  '74:C2:46': 'Amazon Technologies Inc.',
  '44:65:0D': 'Amazon Technologies Inc.',
  // Raspberry Pi Foundation
  'DC:A6:32': 'Raspberry Pi Foundation',
  'B8:27:EB': 'Raspberry Pi Foundation',
  'E4:5F:01': 'Raspberry Pi Foundation',
  // Virtualization
  '00:50:56': 'VMware, Inc.',
  '00:0C:29': 'VMware, Inc.',
  '08:00:27': 'Oracle VirtualBox',
  '00:15:5D': 'Microsoft (Hyper-V)',
  '00:1D:D8': 'Microsoft Corporation',
  // Samsung
  '9C:B6:D0': 'Samsung Electronics',
  '5C:AA:FD': 'Samsung Electronics',
  // Networking - Ubiquiti (UniFi)
  'DC:9F:DB': 'Ubiquiti Networks',
  '04:18:D6': 'Ubiquiti Networks',
  '24:5A:4C': 'Ubiquiti Networks',
  '68:D7:9A': 'Ubiquiti Networks',
  '74:83:C2': 'Ubiquiti Networks',
  '78:8A:20': 'Ubiquiti Networks',
  '80:2A:A8': 'Ubiquiti Networks',
  'FC:EC:DA': 'Ubiquiti Networks',
  '00:15:6D': 'Ubiquiti Networks',
  // Networking - others
  '00:16:6C': 'TP-LINK Technologies',
  'C4:6E:1F': 'TP-LINK Technologies',
  '00:14:BF': 'Netgear',
  'A0:40:A0': 'Netgear',
  '00:1E:C2': 'Netgear',
  '00:1B:54': 'Cisco Systems',
  '00:1B:D4': 'Cisco Systems',
  '1C:7E:E5': 'D-Link Corporation',
  '00:1E:58': 'D-Link Corporation',
  '00:11:32': 'Synology Incorporated',
  // IoT / smart home
  '24:6F:28': 'Espressif Inc.',
  '30:AE:A4': 'Espressif Inc.',
  '84:CC:A8': 'Espressif Inc.',
  'A0:20:A6': 'Espressif Inc.',
  '00:17:88': 'Signify Netherlands B.V. (Philips Hue)',
  'B8:E9:37': 'Sonos, Inc.',
  // Compute
  '00:1C:0E': 'Intel Corporate',
  '3C:97:0E': 'Intel Corporate',
};

const onlineCache = new Map();

async function lookupOnline(prefix) {
  if (onlineCache.has(prefix)) return onlineCache.get(prefix);

  try {
    const { data } = await axios.get(`https://api.macvendors.com/${prefix}`, { timeout: 2000 });
    const vendor = typeof data === 'string' && data.trim() ? data.trim() : 'Unknown Vendor';
    onlineCache.set(prefix, vendor);
    return vendor;
  } catch (error) {
    // 404 = OUI not registered/found upstream; anything else is a network
    // hiccup or rate limit — either way, fall back quietly and cache it so
    // we don't retry every scan.
    logger.debug(`Vendor lookup failed for ${prefix}: ${error.message}`);
    onlineCache.set(prefix, 'Unknown Vendor');
    return 'Unknown Vendor';
  }
}

export async function lookupVendor(mac) {
  if (!mac) return 'Unknown';
  const prefix = mac.toUpperCase().slice(0, 8);

  if (OUI_PREFIXES[prefix]) return OUI_PREFIXES[prefix];
  if (!config.vendorLookup.online) return 'Unknown Vendor';

  return lookupOnline(prefix);
}
