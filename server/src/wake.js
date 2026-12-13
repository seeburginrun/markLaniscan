import dgram from 'dgram';

// A Wake-on-LAN magic packet: 6 bytes of FF, then the MAC address 16 times.
export function magicPacket(mac) {
  const hex = String(mac).replace(/[:-]/g, '');
  if (!/^[0-9a-f]{12}$/i.test(hex)) throw new Error(`${mac} isn't a MAC address`);
  const address = Buffer.from(hex, 'hex');
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(address)]);
}

// Broadcasts the packet to UDP port 9 of the scan range's broadcast address.
export function wake(mac, broadcast) {
  const packet = magicPacket(mac);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (error) => { socket.close(); reject(error); });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 9, broadcast, (error) => {
        socket.close();
        if (error) reject(error); else resolve();
      });
    });
  });
}
