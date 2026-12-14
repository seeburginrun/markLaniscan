// Just enough DNS wire format for mDNS: build a query, read the records in an answer.
export const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33, ANY: 255 };

function encodeName(name) {
  const parts = name.replace(/\.$/, '').split('.');
  const bytes = [];
  for (const part of parts) {
    const label = Buffer.from(part, 'utf8');
    bytes.push(label.length, ...label);
  }
  bytes.push(0);
  return Buffer.from(bytes);
}

// A query with one question per [name, type]. unicastResponse asks for the answer straight back.
export function buildQuery(questions, { unicastResponse = true } = {}) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(questions.length, 4);
  const body = questions.map(([name, type]) => {
    const tail = Buffer.alloc(4);
    tail.writeUInt16BE(type, 0);
    tail.writeUInt16BE(unicastResponse ? 0x8001 : 1, 2);
    return Buffer.concat([encodeName(name), tail]);
  });
  return Buffer.concat([header, ...body]);
}

// Reads a name at offset, following compression pointers. Returns [name, offsetAfter].
function readName(buf, offset) {
  const labels = [];
  let pos = offset;
  let after = null;
  for (let jumps = 0; jumps < 20; jumps += 1) {
    if (pos >= buf.length) throw new Error('name runs past the packet');
    const len = buf[pos];
    if (len === 0) {
      return [labels.join('.'), after ?? pos + 1];
    }
    if ((len & 0xc0) === 0xc0) {
      if (after === null) after = pos + 2;
      pos = ((len & 0x3f) << 8) | buf[pos + 1];
      continue;
    }
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  throw new Error('too many name pointers');
}

// Every answer, authority and additional record: { name, type, data }.
// data: A -> '1.2.3.4', PTR -> name, SRV -> { target, port }, TXT -> { key: value }.
export function parseRecords(buf) {
  if (buf.length < 12) return [];
  const qd = buf.readUInt16BE(4);
  const rrCount = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
  let pos = 12;
  for (let i = 0; i < qd; i += 1) pos = readName(buf, pos)[1] + 4; // skip the questions
  const records = [];
  for (let i = 0; i < rrCount && pos < buf.length; i += 1) {
    let name;
    [name, pos] = readName(buf, pos);
    const type = buf.readUInt16BE(pos);
    const len = buf.readUInt16BE(pos + 8);
    const start = pos + 10;
    pos = start + len;
    if (pos > buf.length) break;
    let data = null;
    if (type === TYPE.A && len === 4) data = [...buf.subarray(start, start + 4)].join('.');
    else if (type === TYPE.PTR) [data] = readName(buf, start);
    else if (type === TYPE.SRV) data = { port: buf.readUInt16BE(start + 4), target: readName(buf, start + 6)[0] };
    else if (type === TYPE.TXT) {
      data = {};
      for (let p = start; p < start + len;) {
        const entry = buf.toString('utf8', p + 1, p + 1 + buf[p]);
        p += 1 + buf[p];
        const eq = entry.indexOf('=');
        if (eq > 0) data[entry.slice(0, eq).toLowerCase()] = entry.slice(eq + 1);
      }
    }
    if (data !== null) records.push({ name, type, data });
  }
  return records;
}
