import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, zstdDecompressSync } from 'node:zlib';
import { inspect, encodeChanges } from '../src/slot.ts';
import { careerFields, writeCareer, validate } from '../src/career.ts';

import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { editorNotice } from '../src/editorMessages.ts';

for (const value of [0, 10, 15]) {
  const items = [{ label: 'Review Changes' }, { label: 'Season Counter   ·   ' + value }];
  assert.match(editorNotice({ page: 'fields', items, index: 1 }), /forces retirement.*15/);
  assert.equal(editorNotice({ page: 'fields', items, index: 0 }), '');
}

const bundle = await build({
  entryPoints: ['src/compress.ts'],
  bundle: true,
  loader: { '.wasm': 'binary' },
  format: 'esm',
  write: false,
});
const { packCareer } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const codec = (input, compress) =>
  compress ? packCareer(input) : new Uint8Array(zstdDecompressSync(input));

// A generated slot exercises normal discovery and writeback without a private save export.
{
  const body = Buffer.alloc(1024 * 1024);
  body.write('Unique Player', 87);
  body.fill(40, 1086, 1125);
  body.fill(73, 1091, 1120);
  body.writeUInt32LE(12345, 877);
  body.set([1, 4, 0, 0, 0], 1900);
  body.write('mpap', 1905);
  const block = 1950;
  body.set([255, 1], block);

  for (const pos of [block + 2, block + 18])
    [80, 160, 240, 400].forEach((v, i) => body.writeUInt32LE(v, pos + 4 * i));
  body.writeUInt16LE(325, block + 34);
  const packed = await codec(body, true);
  const headerSize = 1044,
    titleSize = 22,
    frameOffset = 2000;
  const sizes = [titleSize, headerSize, frameOffset + packed.length + 4096];
  const data = Buffer.alloc(sizes.reduce((a, b) => a + b)),
    index = Buffer.alloc(240);
  let base = 0;
  ['displayname', 'header', 'body'].forEach((section, i) => {
    index.write(section, 80 * i);
    [sizes[i], base, base + sizes[i]].forEach((v, j) =>
      index.writeBigUInt64LE(BigInt(v), 80 * i + 40 + 8 * j),
    );
    data.writeBigUInt64LE(BigInt(sizes[i] - 16), base);
    base += sizes[i];
  });

  base = titleSize + headerSize;
  data.write('Other', 16);
  data.write('BNRY', titleSize + 20);
  data.write('SaveType_Career', base + 16);
  const start = base + frameOffset;
  data.writeBigUInt64LE(BigInt(body.length), start - 16);
  data.writeBigUInt64LE(BigInt(packed.length), start - 8);
  data.set(packed, start);
  data.set([0, 1, 0, 241, 13, 57, 16, 2], start + packed.length);
  const name = 'CmPlr20250102030405';
  const slot = {
    data: new Uint8Array(data),
    index: new Uint8Array(index),
    model: inspect(index, data, name),
  };
  slot.career = await careerFields(slot, codec);
  assert.equal(slot.career.start, start);
  assert.equal(slot.career.fields.find((f) => f.key === 'selectionProgress').max, 400);
  assert.ok(!slot.career.fields.some((f) => f.key === 'first'));
  const changes = { selectionProgress: '375', skill0: '90', label: 'Different career' };
  const output = encodeChanges(slot.index, slot.data, name, changes);
  await writeCareer(output, slot, changes, codec);
  const reopened = await careerFields(
    { data: output.DATA, model: inspect(output.INDEX, output.DATA, name) },
    codec,
  );
  const expected = Buffer.from(body);
  expected.writeUInt16LE(375, block + 34);
  expected[1091] = 90;
  assert.deepEqual(Buffer.from(reopened.body), expected);
  console.log('Generated career passed independent field discovery and writeback.');
}

let tested = 0;

for (const version of [
  'antigo',
  'novo',
  'backup',
  'edited',
  'andrade',
  'keeper',
  'forward',
  'beforePoints',
  'new',
  'reserva',
]) {
  const dir =
    {
      beforePoints: 'Andrezito_old/f955425a/',
      keeper: 'Andrezito/dfdd0bd8/',
      forward: 'Andrezito/f955425a/',
      andrade: 'Andrezito/c46e10e7/',
      backup: '43/1797292530608/95086eaf/',
      edited: 'Andrezito/95086eaf/',
    }[version] ?? 'Andrezito_' + version + '/95086eaf/';
  if (!existsSync(dir)) continue;
  tested++;
  const index = new Uint8Array(readFileSync(dir + 'INDEX'));
  const data = new Uint8Array(readFileSync(dir + 'DATA'));
  const name = readFileSync(dir + 'name', 'utf8');

  async function load(index, data) {
    const slot = { index, data, model: inspect(index, data, name) };
    slot.career = await careerFields(slot, codec);
    return slot;
  }

  async function save(slot, changes) {
    const output = encodeChanges(slot.index, slot.data, name, changes);
    await writeCareer(output, slot, changes, codec);
    const result = await load(output.INDEX, output.DATA);
    const base = result.model.sections.body.start;
    assert.equal(
      new DataView(output.DATA.buffer).getUint32(base + 32, true),
      crc32(output.DATA.subarray(base + 64)),
    );

    return result;
  }

  const slot = await load(index, data);

  if (version === 'beforePoints' || version === 'forward') {
    const points = slot.career.fields.find((f) => f.key === 'points');
    const original = version === 'forward' ? 1 : 36;
    assert.equal(points.value, String(original));
    assert.equal(points.offsets.length, 2);
    const changed = await save(slot, { points: '100' });
    const expected = slot.career.body.slice();
    const view = new DataView(expected.buffer);

    for (const offset of points.offsets) view.setUint32(offset, 100, true);
    view.setUint32(points.pointsTotal, 136 - original, true);
    assert.deepEqual(changed.career.body, expected);
    assert.equal(changed.career.fields.find((f) => f.key === 'points').value, '100');
    assert.deepEqual((await save(changed, { points: String(original) })).career.body, slot.career.body);
    if (version === 'beforePoints') continue;
  }

  const position = { edited: '23', andrade: '11', keeper: '0', forward: '25' }[version];

  if (position) {
    const readPosition = (current) => current.career.fields.find((f) => f.key === 'position')?.value;
    assert.equal(readPosition(slot), position);
    assert.equal(slot.career.fields.filter((f) => f.key.startsWith('skill')).length, 29);
    const foot = slot.career.fields.find((f) => f.key === 'weakFoot');
    assert.equal(foot.careerOffset, 1587);
    const upgraded = await save(slot, { weakFoot: '5' });
    assert.equal(upgraded.career.body[1587], 5);
    assert.equal(upgraded.career.fields.find((f) => f.key === 'weakFoot').value, '5');
    assert.deepEqual((await save(upgraded, { weakFoot: foot.value })).career.body, slot.career.body);
    const changed = await save(slot, { position: '14' });
    assert.equal(readPosition(changed), '14');
    assert.deepEqual((await save(changed, { position })).career.body, slot.career.body);
    if (version === 'keeper' || version === 'forward') continue;
  }

  if (version === 'andrade') {
    const fields = Object.fromEntries(slot.career.fields.map((f) => [f.key, f.value]));
    assert.equal(fields.money, '2000');
    assert.equal(fields.selectionProgress, '120');
    assert.equal(fields.selectionStatus, '1');
    assert.equal(fields.position, '11');
    const changes = {
      first: 'Marcelo',
      last: 'Almeida',
      money: '4321',
      selectionProgress: '200',
      skill0: '81',
    };
    const changed = await save(slot, changes);
    assert.deepEqual(Object.fromEntries(changed.career.fields.map((f) => [f.key, f.value])), {
      ...fields,
      ...changes,
    });
    assert.deepEqual((await save(changed, fields)).career.body, slot.career.body);
    continue;
  }

  if (version === 'new' || version === 'reserva') {
    const progress = slot.career.fields.find((f) => f.key === 'selectionProgress');
    const status = slot.career.fields.find((f) => f.key === 'selectionStatus');
    assert.equal(progress.value, version === 'new' ? '300' : '55');
    assert.equal(status.value, version === 'new' ? '3' : '0');
    const expected = slot.career.body.slice();
    const value = version === 'new' ? 0 : 300;
    new DataView(expected.buffer).setUint16(progress.offsets[0], value, true);
    const first = await save(slot, { selectionProgress: String(value) });
    assert.deepEqual(first.career.body, expected);
    expected[status.offsets[0]] = version === 'new' ? 0 : 3;
    const second = await save(first, { selectionStatus: String(expected[status.offsets[0]]) });
    assert.deepEqual(second.career.body, expected);
    assert.throws(() => validate(status, '1'));
    console.log(version + ' — selection progress and status verified.');
    continue;
  }

  await save(slot, { short: 'A. Test' });
  await save(slot, { tricks: '5', weakFoot: '5' });
  const values = (s) => Object.fromEntries(s.career.fields.map((f) => [f.key, f.value]));
  const original = values(slot);
  if (version === 'antigo' || version === 'novo')
    assert.equal(original.money, version === 'novo' ? '65143635' : '72813635');
  assert.equal(original.season, '10');
  assert.ok(Number(original.tricks) >= 1 && Number(original.tricks) <= 5);
  assert.ok(Number(original.weakFoot) >= 1 && Number(original.weakFoot) <= 5);
  const five = await save(slot, { tricks: '5' });
  const dribble = slot.career.body.slice();
  dribble[1789] = 4;
  assert.deepEqual(five.career.body, dribble);
  assert.equal(values(five).tricks, '5');
  assert.equal(values(five).weakFoot, original.weakFoot);

  if (version === 'backup' && existsSync('Teste-estrelas-1789/95086eaf/DATA')) {
    assert.deepEqual(five.data, new Uint8Array(readFileSync('Teste-estrelas-1789/95086eaf/DATA')));
  }

  {
    const key = 'weakFoot',
      other = 'tricks',
      newValue = '1';
    const edited = await save(slot, { [key]: newValue });
    assert.equal(values(edited)[key], newValue);
    assert.equal(values(edited)[other], original[other]);
    const { offset, shift } = slot.career.fields.find((f) => f.key === key);
    const expected = slot.career.body.slice();
    expected[1587] = Number(newValue);
    expected[offset] = (expected[offset] & ~(7 << shift)) | ((Number(newValue) - 1) << shift);
    const pos = slot.career.stars.checksum;
    expected.set(edited.career.body.subarray(pos, pos + 4), pos);
    assert.deepEqual(edited.career.body, expected);
  }

  const skills = slot.career.fields.filter((f) => f.key.startsWith('skill'));
  assert.equal(skills.length, 29);

  for (const [i, skill] of skills.entries()) assert.deepEqual(skill.offsets, [1091 + i]);
  const one = await save(slot, { skill3: '76' });
  const expected = slot.career.body.slice();
  expected[1094] = 76;
  assert.deepEqual(one.career.body, expected);
  const changes = {
    tricks: '1',
    weakFoot: '5',
    birth: '29/02/2008',
    first: 'Paulo',
    last: 'Lima',
    season: '9',
  };
  if ('money' in original) changes.money = '12345678';

  for (const [i, f] of skills.entries()) changes[f.key] = String(35 + i);
  const changed = await save(slot, { ...changes, label: 'Teste de carreira', short: 'P. Lima' });
  assert.deepEqual(values(changed), { ...original, ...changes });
  assert.equal(changed.model.label, 'Teste de carreira');
  assert.equal(changed.model.fields[0].value, 'P. Lima');
  const restored = await save(changed, {
    ...original,
    label: slot.model.label,
    short: slot.model.fields[0].value,
  });
  assert.deepEqual(restored.career.body, slot.career.body);
  assert.deepEqual(restored.index, index);
  const crcOffset = slot.model.sections.body.start + 32;
  assert.deepEqual(restored.data.subarray(0, crcOffset), data.subarray(0, crcOffset));
  assert.deepEqual(
    restored.data.subarray(crcOffset + 4, slot.career.start - 8),
    data.subarray(crcOffset + 4, slot.career.start - 8),
  );
  assert.throws(() => validate({ key: 'birth' }, '31/02/2010'));
  assert.throws(() =>
    validate(
      slot.career.fields.find((f) => f.key === 'money'),
      '-1',
    ),
  );
  console.log(version + ' — 29 qualidades, nomes, nascimento e contador verificados.');
}

console.log(tested + ' local career exports tested.');
