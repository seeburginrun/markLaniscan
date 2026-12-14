// A device's type, from what it announces, its ports, maker and name. The first rule that
// matches wins, so the specific ones come first (a Nintendo Switch isn't a network switch). You can set a type by hand on the device.
export const TYPES = {
  router: 'Router',
  network: 'Switch or access point',
  computer: 'Computer',
  phone: 'Phone or tablet',
  tv: 'TV or streamer',
  speaker: 'Speaker',
  printer: 'Printer',
  camera: 'Camera',
  console: 'Games console',
  'smart-home': 'Smart home',
  server: 'Server or NAS',
  other: 'Other',
};

const has = (d, ...svcs) => svcs.some((s) => d.services?.includes(s));
const port = (d, ...ports) => ports.some((p) => d.ports?.some((x) => x.port === p));

const RULES = [
  ['router', (d, t) => d.unifiRole === 'gateway' || /\b(router|gateway|udm|udr|fritz!?box|hub ?[0-9]|livebox)\b/.test(t)],
  ['console', (d, t) => has(d, '_xbox', '_nvstream') || /playstation|\bps[3-5]\b|xbox|nintendo/.test(t)],
  ['network', (d, t) => d.unifiRole === 'switch' || d.unifiRole === 'ap' || /\b(switch|access point|usw|uap|u6|u7|mesh|extender|devolo|powerline|deco)\b/.test(t)],
  ['printer', (d, t) => has(d, '_ipp', '_ipps', '_printer', '_pdl-datastream') || port(d, 631, 9100) || /printer|officejet|laserjet|deskjet|envy|pixma|ecotank|brother/.test(t)],
  ['camera', (d, t) => has(d, '_axis-video') || /camera|\bcam\b|doorbell|\bg[3-6][ -]?(micro|flex|bullet|dome|pro|instant|turret)\b|reolink|hikvision|dahua|wyze|arlo|eufy|tapo c|annke|amcrest/.test(t)],
  ['speaker', (d, t) => has(d, '_sonos') || /homepod|b[56]20ap|audioaccessory|sonos|\becho\b|alexa|nest (mini|audio)|google home|bose|speaker|soundbar|squeezebox|\bradio\b|\bamp\b/.test(t)],
  ['tv', (d, t) => has(d, '_googlecast', '_androidtvremote2', '_amzn-wplay') || /\btv\b|bravia|roku|fire ?tv|fire ?stick|shield|chromecast|apple ?tv|appletv|webos|tizen|mediarenderer|player|streamer/.test(t)],
  ['phone', (d, t) => /iphone|ipad|android|pixel|galaxy|oneplus|\bphone\b|redmi|xiaomi|huawei|oppo|motorola|kobo|kindle/.test(t)],
  ['smart-home', (d, t) => has(d, '_hap', '_homekit', '_hue', '_esphomelib', '_matter') || port(d, 1883) || /\bhue\b|\biot\b|shelly|tasmota|esphome|espressif|tuya|sonoff|meross|nest|ecobee|tado|hive|govee|wiz|kasa|\bhs1[01]\d\b|hi-flying|plug|socket|bulb|chime|sensor|thermostat|petkit|feeder|dyson|roborock|vacuum|myenergi|octo-|zigbee|tesla wall|office hub|smart hub/.test(t)],
  ['server', (d, t) => port(d, 5000, 32400, 8123) || /synology|qnap|\bnas\b|unraid|truenas|proxmox|server|raspberry|\bpi[0-9]*\b|home ?assistant/.test(t)],
  ['computer', (d, t) => has(d, '_workstation', '_companion-link', '_afpovertcp', '_rdlink') || port(d, 3389) || Boolean(d.netbiosName) || /macbook|imac|mac ?mini|mac ?studio|desktop|laptop|windows|\bpc\b|thinkpad|surface|dell|lenovo|asus|acer|msi|intel/.test(t)],
];

// The words the rules look in: names, maker, model and the UPnP type, lower case
function words(d) {
  return [d.name, d.discoveredName, d.hostname, d.netbiosName, d.vendor, d.model, d.manufacturer, d.upnpType]
    .filter(Boolean).join(' ').toLowerCase();
}

export function guessType(device) {
  const t = words(device);
  return RULES.find(([, test]) => test(device, t))?.[0] ?? 'other';
}
