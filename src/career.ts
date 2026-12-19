import { updatePayloadCrc } from './slot.ts';
import type { Career, CareerField, EditableField, Slot } from './types.ts';
import { starRecord, recordsCrc } from './stars.ts';

type Codec = (bytes: Uint8Array, compress: boolean) => Uint8Array | Promise<Uint8Array>;

export const positions = new Map([
  ['0', 'GK'],
  ['2', 'RWB'],
  ['3', 'RB'],
  ['5', 'CB'],
  ['7', 'LB'],
  ['8', 'LWB'],
  ['10', 'CDM'],
  ['11', 'LDM'],
  ['12', 'RM'],
  ['14', 'CM'],
  ['16', 'LM'],
  ['18', 'CAM'],
  ['21', 'CF'],
  ['23', 'RW'],
  ['25', 'ST'],
  ['27', 'LW'],
]);

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const matches = (b: Uint8Array, p: number, s: number[] | Uint8Array) =>
  p >= 0 && p + s.length <= b.length && s.every((v, i) => b[p + i] === v);

function unique(b: Uint8Array, pattern: number[] | Uint8Array, start = 0, end = b.length) {
  let result = -1;

  for (
    let p = b.indexOf(pattern[0], start);
    p >= 0 && p + pattern.length <= end;
    p = b.indexOf(pattern[0], p + 1)
  ) {
    if (!matches(b, p, pattern)) continue;
    if (result >= 0) return -1;
    result = p;
  }

  return result;
}

// Ordem do bloco da carreira. Notas repetidas no print têm associação provisória.
const skills = [
  'Acceleration',
  'Sprint Speed',
  'Agility',
  'Balance',
  'Jumping',
  'Stamina',
  'Strength',
  'Reactions',
  'Aggression',
  'Composure',
  'Interceptions',
  'Attacking Position',
  'Vision',
  'Ball Control',
  'Crossing',
  'Dribbling',
  'Finishing',
  'Free Kick Accuracy',
  'Heading Accuracy',
  'Long Passing',
  'Long Shots',
  'Defensive Awareness',
  'Shot Power',
  'Short Passing',
  'Standing Tackle',
  'Sliding Tackle',
  'Volleys',
  'Curve',
  'Penalties',
];

const confirmedSkillIndices = new Set([4, 6, 7, 10, 11, 21, 22, 25, 27]);

export async function transformZstd(bytes: Uint8Array, compress: boolean) {
  if (compress) return (await import('./compress.ts')).packCareer(bytes);
  const transform = new DecompressionStream('zstd');
  const stream = new Blob([bytes]).stream().pipeThrough(transform);

  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function textAt(bytes: Uint8Array, pos: number, width: number) {
  const end = bytes.indexOf(0, pos);
  return end > pos && end < pos + width ? decoder.decode(bytes.subarray(pos, end)) : '';
}

function serialized(text: string) {
  const bytes = encoder.encode(text),
    out = new Uint8Array(5 + bytes.length);
  out[0] = 1;
  dv(out).setUint32(1, bytes.length, true);
  out.set(bytes, 5);

  return out;
}

function careerFrame(data: Uint8Array, from: number) {
  const magic = [40, 181, 47, 253],
    trailer = [0, 1, 0, 241, 13, 57, 16, 2];
  let frame;

  for (let p = data.indexOf(magic[0], from + 16); p >= 0; p = data.indexOf(magic[0], p + 1)) {
    if (!matches(data, p, magic)) continue;
    const rawSize = Number(dv(data).getBigUint64(p - 16, true));
    const packed = Number(dv(data).getBigUint64(p - 8, true));
    if (rawSize < 1125 || rawSize > 48 * 1024 * 1024 || packed < 8 || packed > data.length - p - 8)
      continue;
    const tail = p + packed;
    if (!matches(data, tail, trailer) || data.subarray(tail + 8).some(Boolean)) continue;
    if (frame) return null;
    frame = { start: p, packed, rawSize };
  }

  return frame;
}

export async function careerFields(slot: Slot, codec: Codec = transformZstd): Promise<Career | null> {
  const { data, model } = slot;
  if (model.kind !== 'Player Career') return null;
  const base = model.sections.body.start;
  if (!matches(data, base + 16, encoder.encode('SaveType_Career'))) return null;
  const frame = careerFrame(data, base + 64);
  if (!frame) return null;
  const { start, packed, rawSize } = frame;
  const tail = start + packed;
  const body = await codec(data.subarray(start, tail), false);
  if (body.length !== rawSize) throw Error('Invalid career data size.');
  const fields: CareerField[] = [];

  function number(key: string, label: string, offsets: number[], width: number, max: number, min = 0) {
    const read = (p: number) =>
      width === 4 ? dv(body).getUint32(p, true) : width === 2 ? dv(body).getUint16(p, true) : body[p];
    const values = offsets.map(read);
    if (values.some((v) => v < min || v > max)) return;
    fields.push({
      key,
      label,
      value: values.every((v) => v === values[0]) ? String(values[0]) : values.join('/'),
      offsets,
      width,
      min,
      max,
    });
  }

  const first = textAt(data, base + 1223, 32),
    last = textAt(data, base + 1255, 32);
  const display = textAt(data, base + 1597, 64),
    full = textAt(body, 87, 64);
  const namedLayout = Boolean(full && (display === full || full === first + ' ' + last));
  const archetype = unique(body, serialized('hcra')) + 5;

  if (
    archetype >= 5 &&
    matches(body, archetype + 35, serialized('mveu')) &&
    matches(body, archetype + 4, [1, 1]) &&
    body[archetype + 8] === 255
  ) {
    const available = dv(body).getUint32(archetype + 22, true);
    const total = dv(body).getUint32(archetype + 26, true);

    if (available <= total && total <= 0x7fffffff) {
      const offsets = [archetype + 22];
      const tasks = unique(body, serialized('mkst'));
      const end = unique(body, serialized('msvl'));

      if (tasks >= 0 && end > tasks) {
        const task = unique(body, [1, 30, 1, 1, 0, 0, 0, 1, 30, 0, 1], tasks, end);
        if (task >= 0 && task + 36 <= end && dv(body).getUint32(task + 32, true) === available)
          offsets.push(task + 32);
      }

      fields.push({
        key: 'points',
        label: 'Available Skill Points',
        value: String(available),
        offsets,
        pointsTotal: archetype + 26,
        width: 4,
        min: 0,
        max: 0x7fffffff - (total - available),
      });
    }
  }

  const tag = unique(body, serialized('mpap'));
  const mpap = tag + 5;
  // Each selection record has four increasing cutoffs followed by a duplicate
  // set or four unset values. The final cutoff is the progress limit.
  let block = -1;

  for (let p = mpap + 4; tag >= 0 && p + 74 <= body.length && p < mpap + 256; p++) {
    if (!matches(body, p, [255, 1])) continue;
    const cutoffs = [2, 6, 10, 14].map((n) => dv(body).getUint32(p + n, true));
    if (!cutoffs.every((v, i) => v > (cutoffs[i - 1] ?? 0) && v <= 65535)) continue;
    if (
      !matches(body, p + 18, body.subarray(p + 2, p + 18)) &&
      !body.subarray(p + 18, p + 34).every((v) => v === 255)
    )
      continue;
    if (block >= 0) {
      block = -1;
      break;
    }

    block = p;
  }

  if (block >= 0) {
    number(
      'selectionProgress',
      'Squad Selection Progress',
      [block + 34],
      2,
      dv(body).getUint32(block + 14, true),
    );
    number('selectionStatus', 'Squad Selection Status', [block + 39], 1, 255);
    if (
      matches(body, block + 50, [3, 0, 1]) &&
      matches(body, block + 61, [0, 1, 2, 0, 0, 0, 0, 1, 0]) &&
      block + 74 <= body.length &&
      dv(body).getUint32(block + 70, true) === dv(body).getUint32(877, true)
    )
      number('money', 'Available Funds', [block + 57], 4, 2147483647);
  }

  const year = dv(body).getUint16(855, true),
    month = body[857],
    day = body[858];
  const date = [String(day).padStart(2, '0'), String(month).padStart(2, '0'), year].join('/');
  if (namedLayout && validDate(date))
    fields.push({ key: 'birth', label: 'Date of Birth (DD/MM/YYYY)', value: date });
  if (
    body.subarray(1086, 1091).every((v) => v >= 1 && v <= 99) &&
    matches(body, 1120, body.subarray(1086, 1091)) &&
    body.subarray(1091, 1120).every((v) => v >= 1 && v <= 99)
  ) {
    skills.forEach((name, i) => {
      const label = confirmedSkillIndices.has(i) ? name : name + ' (provisional)';
      number('skill' + i, label, [1091 + i], 1, 99, 1);
    });
  }

  // Player Career stores skill moves as stars minus one outside the CZUM table.
  const playerId = dv(body).getUint32(877, true);
  const playerMatches =
    body.length >= 1829 &&
    playerId > 0 &&
    playerId < 0x7ffff &&
    dv(body).getUint32(1821, true) === playerId &&
    dv(body).getUint32(1825, true) === playerId;

  if (playerMatches && body[1789] <= 4) {
    fields.push({
      key: 'tricks',
      label: 'Skill Moves (stars)',
      value: String(body[1789] + 1),
      width: 1,
      min: 1,
      max: 5,
      starOffset: 1789,
    });
  }

  const stars = starRecord(body);

  if (stars) {
    const position = dv(body).getUint32(913, true);
    if (
      stars.hasPosition &&
      positions.has(String(position)) &&
      body[stars.record + 72] >>> 3 === position
    )
      number('position', 'Player Position', [913], 4, 27);
    const offset = stars.record + (1011 >> 3),
      shift = 1011 % 8;
    const value = 1 + ((body[offset] >> shift) & 7);
    // The career record uses literal stars, unlike the packed CZUM field.
    const careerOffset = playerMatches && body[1587] === value ? 1587 : undefined;
    if (value <= 5)
      fields.push({
        key: 'weakFoot',
        label: careerOffset ? 'Weak Foot' : 'Weak Foot (player table only)',
        value: String(value),
        width: 1,
        min: 1,
        max: 5,
        offset,
        shift,
        careerOffset,
      });
  }

  const a = serialized(first),
    b = serialized(last);
  const pair = Uint8Array.from([...a, ...b]);
  const moduleStart = unique(body, encoder.encode('mrsu')),
    end = unique(body, encoder.encode('mhca'));
  const player = unique(body, pair, moduleStart, end);

  if (first && last && moduleStart >= 0 && player >= moduleStart + 15 && end > player) {
    number('season', 'Season Counter', [player - 15], 4, 15);
    const extra = unique(body, Uint8Array.from([...pair, ...serialized(display)]), end);

    if (
      first &&
      last &&
      extra >= 0 &&
      full === first + ' ' + last &&
      textAt(data, model.sections.header.start + 112, 24) === first
    ) {
      fields.push(
        {
          key: 'first',
          label: 'First Name',
          value: first,
          bodyPos: [player + 5, extra + 5],
          dataPos: [model.sections.header.start + 112, base + 1223],
        },
        {
          key: 'last',
          label: 'Last Name',
          value: last,
          bodyPos: [player + a.length + 5, extra + a.length + 5],
          dataPos: [base + 1255],
        },
      );
      return {
        body,
        start,
        packed,
        stars,
        fields,
        fullPos: display === full ? [87, extra + pair.length + 5] : [87],
        fullData: display === full ? base + 1597 : undefined,
      };
    }
  }

  return { body, start, packed, stars, fields };
}

function validDate(value: string) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return false;
  const [d, m, y] = value.split('/').map(Number),
    date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2099 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function validate(field: EditableField, value: string) {
  if (field.key === 'position' && !positions.has(value)) throw Error('Choose a supported position.');
  if (field.key === 'selectionStatus' && value !== field.value && value !== '0' && value !== '3')
    throw Error('Choose a confirmed squad selection status.');
  if (
    'width' in field &&
    (!/^\d+$/.test(value) || Number(value) < field.min || Number(value) > field.max)
  )
    throw Error('Enter a whole number from ' + field.min + ' to ' + field.max + '.');
  if (field.key === 'birth' && !validDate(value))
    throw Error('Enter a valid date in DD/MM/YYYY format (1900 to 2099).');
  if ('bodyPos' in field && encoder.encode(value).length !== encoder.encode(field.value).length)
    throw Error('This name must be exactly ' + encoder.encode(field.value).length + ' bytes long.');
}

export async function writeCareer(
  output: { DATA: Uint8Array; INDEX: Uint8Array },
  slot: Slot,
  changes: Record<string, string>,
  codec: Codec = transformZstd,
) {
  const c = slot.career;
  if (!c || !c.fields.some((f) => f.key in changes)) return output;
  const delta = output.DATA.length - slot.data.length;
  const body = c.body.slice(),
    data = output.DATA;

  for (const field of c.fields) {
    if (!(field.key in changes)) continue;
    const v = changes[field.key];
    validate(field, v);

    if ('starOffset' in field) {
      body[field.starOffset] = Number(v) - 1;
    } else if ('shift' in field) {
      if (field.careerOffset !== undefined) body[field.careerOffset] = Number(v);
      body[field.offset] = (body[field.offset] & ~(7 << field.shift)) | ((Number(v) - 1) << field.shift);
    } else if ('offsets' in field) {
      if (field.pointsTotal !== undefined) {
        // Keep the cost of already purchased upgrades constant.
        const spent = dv(body).getUint32(field.pointsTotal, true) - Number(field.value);
        dv(body).setUint32(field.pointsTotal, spent + Number(v), true);
      }

      for (const p of field.offsets) {
        if (field.width === 4) dv(body).setUint32(p, Number(v), true);
        else if (field.width === 2) dv(body).setUint16(p, Number(v), true);
        else body[p] = Number(v);
      }
    } else if (field.key === 'birth') {
      const [d, m, y] = v.split('/').map(Number);
      dv(body).setUint16(855, y, true);
      body[857] = m;
      body[858] = d;
    } else {
      const name = encoder.encode(v);

      for (const p of field.bodyPos) body.set(name, p);

      for (const p of field.dataPos) data.set(name, p + delta);
    }
  }

  if ('first' in changes || 'last' in changes) {
    const full = ['first', 'last']
      .map((key) => changes[key] ?? c.fields.find((f) => f.key === key)!.value)
      .join(' ');
    const bytes = encoder.encode(full);
    c.fullPos!.forEach((p) => body.set(bytes, p));
    if (c.fullData !== undefined) data.set(bytes, c.fullData + delta);
  }

  if ('position' in changes && c.fields.some((f) => f.key === 'position')) {
    const pos = c.stars!.record + 72;
    body[pos] = (body[pos] & 7) | (Number(changes.position) << 3);
  }

  if ('weakFoot' in changes || ('position' in changes && c.stars?.hasPosition)) {
    const { start, checksum } = c.stars!;
    dv(body).setUint32(checksum, recordsCrc(body, start, checksum), true);
  }

  const packed = await codec(body, true),
    start = c.start + delta;
  if (start + packed.length + 8 > data.length)
    throw Error('Compressed data exceeds the save slot capacity.');
  if (!matches(packed, 0, [40, 181, 47, 253, 128, 72]) || dv(packed).getUint32(6, true) !== body.length)
    throw Error('Unexpected Zstandard header. Save cancelled.');
  const check = await codec(packed, false);
  if (check.length !== body.length || !check.every((v, i) => v === body[i]))
    throw Error('Compression verification failed.');
  const tail = data.slice(start + c.packed, start + c.packed + 8);
  data.fill(0, start, start + Math.max(c.packed, packed.length) + 8);
  data.set(packed, start);
  data.set(tail, start + packed.length);
  dv(data).setBigUint64(start - 8, BigInt(packed.length), true);
  updatePayloadCrc(data, slot.model.sections.body.start + delta);

  return output;
}
