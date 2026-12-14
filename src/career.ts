import type { Career, CareerField, EditableField, Slot } from './types.ts';
type Codec = (bytes: Uint8Array, compress: boolean) => Uint8Array | Promise<Uint8Array>;
import { starRecord, recordsCrc } from './stars.ts';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const matches = (b: Uint8Array, p: number, s: number[] | Uint8Array) => p >= 0 && p + s.length <= b.length && s.every((v, i) => b[p + i] === v);
function unique(b: Uint8Array, pattern: number[] | Uint8Array, start = 0, end = b.length) {
  let result = -1;
  for (let p = b.indexOf(pattern[0], start); p >= 0 && p + pattern.length <= end; p = b.indexOf(pattern[0], p + 1)) {
    if (!matches(b, p, pattern)) continue;
    if (result >= 0) return -1;
    result = p;
  }
  return result;
}
// Ordem do bloco da carreira. Notas repetidas no print têm associação provisória.
const skills = [
  'Aceleração', 'Pique', 'Agilidade', 'Equilíbrio', 'Impulsão', 'Fôlego',
  'Força', 'Reação', 'Combatividade', 'Frieza', 'Interceptações',
  'Posicionamento de ataque', 'Visão', 'Controle de bola', 'Cruzamento',
  'Condução', 'Finalização', 'Cobrança de falta', 'Cabeceio', 'Lançamento',
  'Chutes de longe', 'Noção defensiva', 'Força do chute', 'Passe curto',
  'Dividida em pé', 'Carrinho', 'Voleio', 'Curva', 'Pênaltis'
];
const confirmedSkillIndices = new Set([4, 6, 7, 10, 11, 21, 22, 25, 27]);

export async function transformZstd(bytes: Uint8Array, compress: boolean) {
  const transform = compress ? new CompressionStream('zstd') : new DecompressionStream('zstd');
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function textAt(bytes: Uint8Array, pos: number, width: number) {
  const end = bytes.indexOf(0, pos);
  return end > pos && end < pos + width ? decoder.decode(bytes.subarray(pos, end)) : '';
}
function serialized(text: string) {
  const bytes = encoder.encode(text), out = new Uint8Array(5 + bytes.length);
  out[0] = 1;
  dv(out).setUint32(1, bytes.length, true);
  out.set(bytes, 5);
  return out;
}

export async function careerFields(slot: Slot, codec: Codec = transformZstd): Promise<Career | null> {
  const { data, model } = slot;
  if (!model.fields.some(f => f.key === 'short')) return null;
  const base = model.sections.body.start, start = base + 1680;
  if (!matches(data, start, [40, 181, 47, 253])) return null;
  const rawSize = Number(dv(data).getBigUint64(start - 16, true));
  const packed = Number(dv(data).getBigUint64(start - 8, true));
  if (rawSize < 1125 || rawSize > 48 * 1024 * 1024 || packed < 8 || start + packed + 8 > data.length) return null;
  const tail = start + packed;
  if (!matches(data, tail, [0, 1, 0, 241, 13, 57, 16, 2]) || data.subarray(tail + 8).some(Boolean)) return null;
  const body = await codec(data.subarray(start, tail), false);
  if (body.length !== rawSize) throw Error('Tamanho inválido no corpo da carreira.');
  const fields: CareerField[] = [];
  function number(key: string, label: string, offsets: number[], width: number, max: number, min = 0) {
    const read = (p: number) => width === 4 ? dv(body).getUint32(p, true) : body[p];
    const values = offsets.map(read);
    if (values.some(v => v < min || v > max)) return;
    fields.push({ key, label, value: values.every(v => v === values[0]) ? String(values[0]) : values.join('/'), offsets, width, min, max });
  }
  const full = textAt(data, base + 1597, 64);
  if (!full || textAt(body, 87, 64) !== full) return null;
  const year = dv(body).getUint16(855, true), month = body[857], day = body[858];
  const date = [String(day).padStart(2, '0'), String(month).padStart(2, '0'), year].join('/');
  if (validDate(date)) fields.push({ key: 'birth', label: 'Nascimento (DD/MM/AAAA)', value: date });
  const money = unique(body, [255, 1, 3, 0, 3, 0, 1, 224, 147, 4, 0]);
  if (money >= 0 && matches(body, money + 15, [0, 1, 2, 0, 0, 0, 0, 1, 0, 167, 122]))
    number('money', 'Dinheiro disponível', [money + 11], 4, 2147483647);
  if (matches(body, 1086, [40, 40, 40, 40, 40]) && matches(body, 1120, [40, 40, 40, 40, 40]) &&
    body.subarray(1091, 1120).every(v => v >= 1 && v <= 99)) {
    skills.forEach((name, i) => {
      const label = confirmedSkillIndices.has(i) ? name : name + ' (provisório)';
      number('skill' + i, label, [1091 + i], 1, 99, 1);
    });
  }
  const stars = starRecord(body);
  if (stars) {
    for (const [key, label, bit] of [['tricks', 'Finta', 813], ['weakFoot', 'Perna ruim', 1011]] as const) {
      const offset = stars.record + (bit >> 3), shift = bit % 8;
      const value = 1 + ((body[offset] >> shift) & 7);
      if (value <= 5) fields.push({ key, label: label + ' (estrelas)', value: String(value), width: 1, min: 1, max: 5, offset, shift });
    }
  }
  const first = textAt(data, base + 1223, 32), last = textAt(data, base + 1255, 32);
  const a = serialized(first), b = serialized(last);
  const pair = Uint8Array.from([...a, ...b]);
  const moduleStart = unique(body, encoder.encode('mrsu')), end = unique(body, encoder.encode('mhca'));
  const player = unique(body, pair, moduleStart, end);
  if (moduleStart >= 0 && player >= moduleStart + 15 && end > player) {
    number('season', 'Temporada (contador experimental)', [player - 15], 4, 15);
    const extra = unique(body, Uint8Array.from([...pair, ...serialized(full)]), end);
    if (extra >= 0 && full === first + ' ' + last && textAt(data, model.sections.header.start + 112, 24) === first) {
      fields.push({ key: 'first', label: 'Primeiro nome', value: first, bodyPos: [player + 5, extra + 5], dataPos: [model.sections.header.start + 112, base + 1223] },
        { key: 'last', label: 'Sobrenome', value: last, bodyPos: [player + a.length + 5, extra + a.length + 5], dataPos: [base + 1255] });
      return { body, start, packed, stars, fields, fullPos: [87, extra + pair.length + 5], fullData: base + 1597 };
    }
  }
  return { body, start, packed, stars, fields };
}
function validDate(value: string) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return false;
  const [d, m, y] = value.split('/').map(Number), date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2099 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
export function validate(field: EditableField, value: string) {
  if ("width" in field && (!/^\d+$/.test(value) || Number(value) < field.min || Number(value) > field.max))
    throw Error('Digite um inteiro de ' + field.min + ' a ' + field.max + '.');
  if (field.key === 'birth' && !validDate(value)) throw Error('Use uma data válida em DD/MM/AAAA (1900 a 2099).');
  if ("bodyPos" in field && encoder.encode(value).length !== encoder.encode(field.value).length)
    throw Error('Este nome precisa manter ' + encoder.encode(field.value).length + ' bytes no save.');
}
export async function writeCareer(output: { DATA: Uint8Array; INDEX: Uint8Array }, slot: Slot, changes: Record<string,string>, codec: Codec = transformZstd) {
  const c = slot.career;
  if (!c || !c.fields.some(f => f.key in changes)) return output;
  const delta = output.DATA.length - slot.data.length;
  const body = c.body.slice(), data = output.DATA;
  for (const field of c.fields) {
    if (!(field.key in changes)) continue;
    const v = changes[field.key];
    validate(field, v);
    if ("shift" in field) {
      body[field.offset] = (body[field.offset] & ~(7 << field.shift)) | ((Number(v) - 1) << field.shift);
    } else if ("offsets" in field) {
      for (const p of field.offsets) {
        if (field.width === 4) dv(body).setUint32(p, Number(v), true);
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
    const full = ['first', 'last'].map(key => changes[key] ?? c.fields.find(f => f.key === key)!.value).join(' ');
    const bytes = encoder.encode(full);
    c.fullPos!.forEach(p => body.set(bytes, p));
    data.set(bytes, c.fullData! + delta);
  }
  if ('tricks' in changes || 'weakFoot' in changes) {
    const { start, checksum } = c.stars!;
    dv(body).setUint32(checksum, recordsCrc(body, start, checksum), true);
  }
  const packed = await codec(body, true), start = c.start + delta;
  if (start + packed.length + 8 > data.length) throw Error('O corpo comprimido excede o espaço do slot.');
  const check = await codec(packed, false);
  if (check.length !== body.length || !check.every((v, i) => v === body[i])) throw Error('Falha ao verificar a compressão.');
  const tail = data.slice(start + c.packed, start + c.packed + 8);
  data.fill(0, start, start + Math.max(c.packed, packed.length) + 8);
  data.set(packed, start);
  data.set(tail, start + packed.length);
  dv(data).setBigUint64(start - 8, BigInt(packed.length), true);
  return output;
}




