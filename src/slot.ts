import type { SlotModel, Section } from './types.ts';

const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

function fail(): never {
  throw Error('Unsupported save structure.');
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function fixed(bytes: Uint8Array, offset: number, size: number) {
  const field = bytes.subarray(offset, offset + size);
  const end = field.indexOf(0);
  if (field.length !== size || end < 0 || field.subarray(end).some(Boolean)) return null;

  return decoder.decode(field.subarray(0, end));
}

export function inspect(index: Uint8Array, data: Uint8Array, slotName: string): SlotModel {
  if (index.length !== 240) fail();
  const table = view(index),
    sections: Record<string, Section> = {};

  for (let row = 0; row < 240; row += 80) {
    const name = fixed(index, row, 32);
    if (!name || !['displayname', 'body', 'header'].includes(name) || sections[name]) fail();
    const [size, start, end] = [40, 48, 56].map((pos) => Number(table.getBigUint64(row + pos, true)));
    if (
      size < 17 ||
      start + size !== end ||
      end > data.length ||
      view(data).getBigUint64(start, true) !== BigInt(size - 16)
    )
      fail();
    sections[name] = { start, end, size, row };
  }

  const { displayname: d, header: h, body: b } = sections;
  if (d.start !== 0 || d.end !== h.start || h.end !== b.start || b.end !== data.length) fail();
  const label = fixed(data, 16, d.size - 16);
  if (!label) fail();
  const result: SlotModel = { sections, label, fields: [], kind: 'Save' };
  if (/^Settings\d{14}$/.test(slotName)) result.kind = 'Personal Settings';
  if (!/^CmPlr\d{14}$/.test(slotName)) return result;
  result.kind = 'Player Career';
  const stringAt = (pos: number, n: number) => decoder.decode(data.subarray(pos, pos + n));
  if (
    h.size !== 1044 ||
    b.size < 1300 ||
    stringAt(h.start + 20, 4) !== 'BNRY' ||
    stringAt(b.start + 16, 15) !== 'SaveType_Career'
  )
    return result;
  // Campos de largura fixa observados no resumo e no bloco inicial da carreira.
  const locations = [h.start + 80, h.start + 168, b.start + 1190];
  const club = fixed(data, h.start + 136, 32);
  const short = fixed(data, locations[0], 32);
  if (club && club === fixed(data, b.start + 1158, 32)) result.club = club;
  if (short && locations.every((pos) => fixed(data, pos, 32) === short)) {
    result.fields.push({ key: 'short', label: 'Short Name', value: short, locations });
  }

  return result;
}

export function encodeChanges(
  index: Uint8Array,
  data: Uint8Array,
  slotName: string,
  changes: Record<string, string>,
) {
  const model = inspect(index, data, slotName);
  const label = changes.label ?? model.label;
  const encoded = encoder.encode(label);
  if (!label.trim() || label.includes('\0') || encoded.length > 120)
    throw Error('Enter a title between 1 and 120 bytes.');
  const delta = encoded.length + 17 - model.sections.displayname.size;
  const output = new Uint8Array(data.length + delta);
  output.set(data.subarray(0, 16));
  view(output).setBigUint64(0, BigInt(encoded.length + 1), true);
  output.set(encoded, 16);
  output.set(data.subarray(model.sections.header.start), 17 + encoded.length);
  const nextIndex = index.slice();

  for (const [name, s] of Object.entries(model.sections)) {
    const values = [
      s.size + (name === 'displayname' ? delta : 0),
      s.start + (name === 'displayname' ? 0 : delta),
      s.end + delta,
    ];
    values.forEach((v, i) => view(nextIndex).setBigUint64(s.row + 40 + i * 8, BigInt(v), true));
  }

  for (const field of model.fields) {
    if (!(field.key in changes)) continue;
    const value = changes[field.key],
      bytes = encoder.encode(value);
    if (!value.trim() || value.includes('\0') || bytes.length > 31)
      throw Error('The short name must be between 1 and 31 bytes.');

    for (const offset of field.locations) {
      output.fill(0, offset + delta, offset + delta + 32);
      output.set(bytes, offset + delta);
    }
  }

  if (model.fields.some((field) => field.key in changes))
    updatePayloadCrc(output, model.sections.body.start + delta);
  inspect(nextIndex, output, slotName);

  return { DATA: output, INDEX: nextIndex };
}

// Standard reflected CRC-32 over the serialized payload, including slot padding.
// The embedded players table uses a different, non-reflected CRC.
const payloadTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;

  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

export function updatePayloadCrc(data: Uint8Array, bodyStart: number) {
  let crc = 0xffffffff;

  for (let i = bodyStart + 64; i < data.length; i++)
    crc = (crc >>> 8) ^ payloadTable[(crc ^ data[i]) & 255];
  view(data).setUint32(bodyStart + 32, ~crc >>> 0, true);
}
