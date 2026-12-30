import net from 'net';
import tls from 'tls';
import { config } from './config.js';
import { logger } from './logger.js';
import { deviceStore } from './deviceStore.js';

// Home Assistant sensors over MQTT, one for each device you tick. After each scan
// markLaniscan connects, publishes and leaves, so there's no connection to look after.
// Home Assistant finds the sensors by itself through MQTT discovery.

const text = (s) => {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]);
};

function packet(type, body) {
  const length = [];
  let n = body.length;
  do {
    length.push(n > 127 ? (n % 128) | 128 : n);
    n = Math.floor(n / 128);
  } while (n > 0);
  return Buffer.concat([Buffer.from([type, ...length]), body]);
}

const REFUSED = { 1: 'it wants another MQTT version', 2: 'it refused the client ID', 3: 'it is unavailable', 4: 'wrong user name or password', 5: 'not authorised' };

// Publishes retained [topic, payload] messages over MQTT 3.1.1, then disconnects.
// QoS 1, so a message the broker didn't take is an error here and not a silent loss.
export function publish({ url, username = '', password = '' }, messages, timeoutMs = 5000) {
  const { protocol, hostname, port } = new URL(url);
  const secure = protocol === 'mqtts:';
  const host = hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    const socket = (secure ? tls : net).connect({ host, port: Number(port) || (secure ? 8883 : 1883), ...(secure && !net.isIP(host) ? { servername: host } : {}) });
    let input = Buffer.alloc(0);
    let waiting = messages.length;
    const done = (error) => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on('error', () => {});
      if (error) socket.destroy(); else socket.end(Buffer.from([0xe0, 0])); // DISCONNECT
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => done(new Error('the broker took too long to answer')), timeoutMs);
    socket.once('error', done);
    socket.once('close', () => done(new Error('the broker closed the connection')));
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      const flags = 2 | (username ? 128 : 0) | (username && password ? 64 : 0); // a clean session
      socket.write(packet(0x10, Buffer.concat([
        text('MQTT'), Buffer.from([4, flags, 0, 30]), text(`marklaniscan-${Math.random().toString(16).slice(2, 10)}`),
        ...(username ? [text(username)] : []), ...(username && password ? [text(password)] : []),
      ])));
    });
    socket.on('data', (chunk) => {
      input = Buffer.concat([input, chunk]);
      while (input.length >= 4) { // CONNACK and PUBACK, all we can be sent, are 4 bytes each
        const [type, , a, b] = input;
        input = input.subarray(4);
        if (type === 0x20) {
          if (b) return done(new Error(`the broker said no: ${REFUSED[b] ?? `code ${b}`}`));
          if (!waiting) return done();
          messages.forEach(([topic, payload], i) => socket.write(packet(0x33, Buffer.concat([
            text(topic), Buffer.from([(i + 1) >> 8, (i + 1) & 255]), Buffer.from(payload, 'utf8'),
          ]))));
        } else if (type === 0x40) {
          waiting -= 1;
          if (!waiting) return done();
        } else {
          return done(new Error(`unexpected answer (${type}, ${a})`));
        }
      }
      return undefined;
    });
  });
}

// A device's part of a topic: only letters and digits, so nothing in it can be a wildcard
const slug = (id) => id.toLowerCase().replace(/[^a-z0-9]/g, id.includes('.') ? '_' : '');
const topics = (id) => ({
  config: `homeassistant/binary_sensor/marklaniscan_${slug(id)}/config`,
  state: `marklaniscan/${slug(id)}/state`,
  attributes: `marklaniscan/${slug(id)}/attributes`,
});

// The messages for the devices ticked now, and empty ones that remove the sensors in `published`
// that aren't any more. Offline means 2 missed scans, the same as for alerts.
export function sensorMessages(devices, published, { offlineAfter, intervalMinutes, version }) {
  const chosen = new Map();
  for (const d of devices.filter((x) => x.homeAssistant)) {
    const id = d.mac || d.ip;
    const other = chosen.get(id); // one MAC on two addresses: the one that's online wins
    if (!other || (other.status !== 'online' && d.status === 'online')) chosen.set(id, d);
  }
  const messages = [];
  for (const [id, d] of chosen) {
    const t = topics(id);
    const online = d.status === 'online' || (d.missedScans ?? 0) < offlineAfter;
    messages.push(
      [t.config, JSON.stringify({
        name: null,
        unique_id: `marklaniscan_${slug(id)}`,
        device_class: 'connectivity',
        state_topic: t.state,
        payload_on: 'online',
        payload_off: 'offline',
        json_attributes_topic: t.attributes,
        // Goes to "unavailable" if markLaniscan stops, and doesn't keep saying "online"
        ...(intervalMinutes > 0 ? { expire_after: Math.ceil(intervalMinutes * 60 * 3 + 600) } : {}),
        device: {
          identifiers: [`marklaniscan_${slug(id)}`],
          name: d.displayName || d.ip,
          ...(d.vendor ? { manufacturer: d.vendor } : {}),
          ...(d.model ? { model: d.model } : {}),
          ...(d.room ? { suggested_area: d.room } : {}),
        },
        origin: { name: 'markLaniscan', sw_version: version, support_url: 'https://github.com/seeburginrun/markLaniscan' },
      })],
      [t.attributes, JSON.stringify({ ip: d.ip, mac: d.mac, last_seen: d.lastSeen, reply_ms: d.rtt ?? null, type: d.type, room: d.room || null })],
      [t.state, online ? 'online' : 'offline'],
    );
  }
  for (const id of published) if (!chosen.has(id)) for (const topic of Object.values(topics(id))) messages.push([topic, '']);
  return { messages, ids: [...chosen.keys()] };
}

let status = { at: null, error: null };
export const mqttStatus = () => status;

let queue = Promise.resolve();
// One at a time, so an untick can't be overtaken by an older list
export function publishSensors(offlineAfter = 2) {
  queue = queue.then(async () => {
    if (!config.mqtt.url) {
      status = { at: null, error: null };
      return;
    }
    const { messages, ids } = sensorMessages(deviceStore.getAll(), deviceStore.mqttPublished, {
      offlineAfter, intervalMinutes: config.scanIntervalMinutes, version: config.version,
    });
    try {
      await publish(config.mqtt, messages);
      deviceStore.mqttPublished = ids;
      deviceStore.save();
      status = { at: new Date().toISOString(), error: null };
    } catch (error) {
      status = { at: status.at, error: error.message || error.code };
      logger.warn(`MQTT: ${status.error}`);
    }
  });
  return queue;
}
