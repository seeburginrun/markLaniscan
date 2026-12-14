import dgram from 'dgram';

// NetBIOS node status (UDP 137): Windows PCs and Samba servers give their computer name.
// The question is the wildcard name '*', encoded as 32 letters.
export function buildStatusQuery(id = 0x4c4e) {
  const name = Buffer.alloc(34);
  name[0] = 32;
  name.write('CKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 1, 'ascii');
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(1, 4);
  const tail = Buffer.from([0x00, 0x21, 0x00, 0x01]); // NBSTAT, IN
  return Buffer.concat([header, name, tail]);
}

// The computer name (a unique name with suffix 0x00) from a node status answer, or null.
export function parseStatus(buf) {
  let pos = 12;
  if (buf.length < 57) return null;
  pos += buf[pos] === 0xc0 ? 2 : 34; // the answer's name: a pointer or the 34-byte name again
  pos += 10; // type, class, TTL, length
  const count = buf[pos];
  pos += 1;
  for (let i = 0; i < count && pos + 18 <= buf.length; i += 1, pos += 18) {
    const name = buf.toString('latin1', pos, pos + 15).trim();
    const suffix = buf[pos + 15];
    const group = buf[pos + 16] & 0x80;
    if (suffix === 0 && !group && name) return name;
  }
  return null;
}

// { ip: name } for the ips that answer within waitMs
export function discoverNetbios(ips, waitMs = 1500) {
  return new Promise((resolve) => {
    const names = {};
    if (!ips.length) return resolve(names);
    const socket = dgram.createSocket('udp4');
    const finish = () => {
      try { socket.close(); } catch { /* already closed */ }
      resolve(names);
    };
    socket.on('error', finish);
    socket.on('message', (msg, rinfo) => {
      const name = parseStatus(msg);
      if (name) names[rinfo.address] = name;
    });
    socket.bind(0, () => {
      const query = buildStatusQuery();
      for (const ip of ips) socket.send(query, 137, ip);
      setTimeout(finish, waitMs);
    });
  });
}
