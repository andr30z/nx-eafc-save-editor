const signature = [68, 66, 0, 8, 0, 0, 0, 0];
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index << 24;

  for (let bit = 0; bit < 8; bit++) crc = crc < 0 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
  return crc;
});

export function recordsCrc(bytes: Uint8Array, start: number, end: number) {
  let crc = 0xffffffff;

  for (let i = start; i < end; i++) crc = (crc << 8) ^ crcTable[(crc >>> 24) ^ bytes[i]];
  return crc >>> 0;
}

// Os dois campos do CZUM ocupam três bits cada, dentro de um único byte.
export function starRecord(body: Uint8Array) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const uint = (p: number) => view.getUint32(p, true);
  const tag = (p: number) => String.fromCharCode(...body.subarray(p, p + 4));
  let result;

  for (let db = body.indexOf(68); db >= 0; db = body.indexOf(68, db + 1)) {
    if (db + 28 > body.length || !signature.every((v, i) => body[db + i] === v)) continue;
    const end = db + uint(db + 8),
      count = uint(db + 16),
      tables = db + 28 + 8 * count;
    if (end > body.length || tables > end || count > 4096) continue;

    for (let j = 0; j < count; j++) {
      const entry = db + 24 + 8 * j;
      if (tag(entry) !== 'CZUM') continue;
      const table = tables + uint(entry + 4);
      const next = j + 1 < count ? tables + uint(entry + 12) : end;
      if (table + 36 > next || next > end || uint(table + 4) !== 156) continue;
      const start = table + 36,
        checksum = next - 4;
      const rows = start + body[table + 24] * 16,
        written = view.getUint16(table + 18, true);
      if (rows + written * 156 > checksum) continue;
      const fields = new Map<string, string>();

      for (let f = start; f < rows; f += 16)
        if (uint(f) === 3) fields.set(tag(f + 8), [uint(f + 4), uint(f + 12)].join('/'));
      if (
        fields.get('ykFq') !== '1040/19' ||
        fields.get('BAPc') !== '813/3' ||
        fields.get('aOBn') !== '1011/3'
      )
        continue;
      const rawId = uint(877) + 1;

      for (let r = 0; r < written; r++) {
        const record = rows + 156 * r;
        if ((uint(record + 130) & 0x7ffff) !== rawId) continue;
        if (result || recordsCrc(body, start, checksum) !== uint(checksum)) return null;
        result = { record, start, checksum, hasPosition: fields.get('wZQU') === '579/5' };
      }
    }
  }

  return result;
}
