import dgram from 'dgram';
import axios from 'axios';

// UPnP/SSDP: TVs, media players, consoles, routers and NAS boxes answer an M-SEARCH with a
// description address; the description has the friendly name, maker and model.
const SEARCH = [
  'M-SEARCH * HTTP/1.1', 'HOST: 239.255.255.250:1900', 'MAN: "ssdp:discover"', 'MX: 2', 'ST: ssdp:all', '', '',
].join('\r\n');

export function parseHeaders(text) {
  const headers = {};
  for (const line of text.split(/\r?\n/).slice(1)) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return headers;
}

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([^<]{1,200})</${name}>`, 'i'));
  return m ? m[1].trim().replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"') : null;
};

// { friendlyName, manufacturer, model, deviceType } from a device description
export function parseDescription(xml) {
  return {
    friendlyName: tag(xml, 'friendlyName'),
    manufacturer: tag(xml, 'manufacturer'),
    model: tag(xml, 'modelName'),
    deviceType: tag(xml, 'deviceType')?.replace(/^urn:[^:]+:device:/, '').replace(/:\d+$/, '') || null,
  };
}

// { ip: { friendlyName, manufacturer, model, deviceType, server } }
export function discoverSsdp(waitMs = 3000) {
  return new Promise((resolve) => {
    const found = {};
    const socket = dgram.createSocket('udp4');
    const finish = async () => {
      try { socket.close(); } catch { /* already closed */ }
      const out = {};
      await Promise.all(Object.entries(found).map(async ([ip, { location, server }]) => {
        out[ip] = { server: server || null };
        try {
          // Only a description on the device itself: an answer can't send us elsewhere
          if (new URL(location).hostname !== ip) return;
          const { data } = await axios.get(location, { timeout: 2000, maxContentLength: 200_000, responseType: 'text', maxRedirects: 0 });
          Object.assign(out[ip], parseDescription(String(data)));
        } catch { /* no description: the server header is all we have */ }
      }));
      resolve(out);
    };
    socket.on('error', () => finish());
    socket.on('message', (msg, rinfo) => {
      const h = parseHeaders(msg.toString('utf8'));
      // The root device's description has the name people gave it
      if (h.location && (!found[rinfo.address] || /rootdevice/i.test(h.st || ''))) {
        found[rinfo.address] = { location: h.location, server: h.server };
      }
    });
    socket.bind(0, () => {
      socket.send(SEARCH, 1900, '239.255.255.250');
      setTimeout(() => socket.send(SEARCH, 1900, '239.255.255.250'), 500); // UDP: ask twice
      setTimeout(finish, waitMs);
    });
  });
}
