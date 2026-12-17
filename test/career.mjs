import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crc32,zstdDecompressSync} from 'node:zlib';
import {inspect,encodeChanges} from '../src/slot.ts';
import {careerFields,writeCareer,validate} from '../src/career.ts';

import {build} from 'esbuild';
import {existsSync} from 'node:fs';
const bundle=await build({entryPoints:['src/compress.ts'],bundle:true,loader:{'.wasm':'binary'},format:'esm',write:false});
const {packCareer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const codec=(input,compress)=>compress?packCareer(input):new Uint8Array(zstdDecompressSync(input));
let tested=0;
for (const version of ['antigo','novo','backup','edited','new','reserva']) {
  const dir=({backup:'43/1797292530608/95086eaf/',edited:'Andrezito/95086eaf/'})[version] ?? 'Andrezito_'+version+'/95086eaf/';
  if (!existsSync(dir)) continue;
  tested++;
  const index=new Uint8Array(readFileSync(dir+'INDEX'));
  const data=new Uint8Array(readFileSync(dir+'DATA'));
  const name=readFileSync(dir+'name','utf8');
  async function load(index,data) {
    const slot={index,data,model:inspect(index,data,name)};
    slot.career=await careerFields(slot,codec);
    return slot;
  }
  async function save(slot,changes) {
    const output=encodeChanges(slot.index,slot.data,name,changes);
    await writeCareer(output,slot,changes,codec);
    const result=await load(output.INDEX,output.DATA);
    const base=result.model.sections.body.start;
    assert.equal(new DataView(output.DATA.buffer).getUint32(base+32,true),
      crc32(output.DATA.subarray(base+64)));
    return result;
  }
  const slot=await load(index,data);
  if (version === 'new' || version === 'reserva') {
    const progress=slot.career.fields.find(f=>f.key==='selectionProgress');
    const status=slot.career.fields.find(f=>f.key==='selectionStatus');
    assert.equal(progress.value,version==='new'?'300':'55');
    assert.equal(status.value,version==='new'?'3':'0');
    const expected=slot.career.body.slice();
    const value=version==='new'?0:300;
    new DataView(expected.buffer).setUint16(progress.offsets[0],value,true);
    const first=await save(slot,{selectionProgress:String(value)});
    assert.deepEqual(first.career.body,expected);
    expected[status.offsets[0]]=version==='new'?0:3;
    const second=await save(first,{selectionStatus:String(expected[status.offsets[0]])});
    assert.deepEqual(second.career.body,expected);
    assert.throws(()=>validate(status,'1'));
    console.log(version+' — selection progress and status verified.');
    continue;
  }
  await save(slot,{short:'A. Test'});
  await save(slot,{tricks:'5',weakFoot:'5'});
  const values=s=>Object.fromEntries(s.career.fields.map(f=>[f.key,f.value]));
  const original=values(slot);
  if (version==='antigo'||version==='novo') assert.equal(original.money,version==='novo'?'65143635':'72813635');
  assert.equal(original.season,'10');
  assert.equal(original.tricks,'4');
  assert.equal(original.weakFoot,version==='edited'?'5':'3');
  const five=await save(slot,{tricks:'5'});
  const dribble=slot.career.body.slice();
  dribble[1789]=4;
  assert.deepEqual(five.career.body,dribble);
  assert.equal(values(five).tricks,'5');
  assert.equal(values(five).weakFoot,original.weakFoot);
  if (version==='backup' && existsSync('Teste-estrelas-1789/95086eaf/DATA')) {
    assert.deepEqual(five.data,new Uint8Array(readFileSync('Teste-estrelas-1789/95086eaf/DATA')));
  }
  {
    const key='weakFoot',other='tricks',newValue='1';
    const edited=await save(slot,{[key]:newValue});
    assert.equal(values(edited)[key],newValue);
    assert.equal(values(edited)[other],original[other]);
    const {offset,shift}=slot.career.fields.find(f=>f.key===key);
    const expected=slot.career.body.slice();
    expected[offset]=(expected[offset]&~(7<<shift))|((Number(newValue)-1)<<shift);
    const pos=slot.career.stars.checksum;
    expected.set(edited.career.body.subarray(pos,pos+4),pos);
    assert.deepEqual(edited.career.body,expected);
  }
  const skills=slot.career.fields.filter(f=>f.key.startsWith('skill'));
  assert.equal(skills.length,29);
  for (const [i,skill] of skills.entries()) assert.deepEqual(skill.offsets,[1091+i]);
  const one=await save(slot,{skill3:'76'});
  const expected=slot.career.body.slice();
  expected[1094]=76;
  assert.deepEqual(one.career.body,expected);
  const changes={tricks:'1',weakFoot:'5',birth:'29/02/2008',first:'Paulo',last:'Lima',season:'9'};
  if ('money' in original) changes.money='12345678';
  for (const [i,f] of skills.entries()) changes[f.key]=String(35+i);
  const changed=await save(slot,{...changes,label:'Teste de carreira',short:'P. Lima'});
  assert.deepEqual(values(changed),{...original,...changes});
  assert.equal(changed.model.label,'Teste de carreira');
  assert.equal(changed.model.fields[0].value,'P. Lima');
  const restored=await save(changed,{...original,label:slot.model.label,short:slot.model.fields[0].value});
  assert.deepEqual(restored.career.body,slot.career.body);
  assert.deepEqual(restored.index,index);
  const crcOffset=slot.model.sections.body.start+32;
  assert.deepEqual(restored.data.subarray(0,crcOffset),data.subarray(0,crcOffset));
  assert.deepEqual(restored.data.subarray(crcOffset+4,slot.career.start-8),data.subarray(crcOffset+4,slot.career.start-8));
  assert.throws(()=>validate({key:'birth'},'31/02/2010'));
  assert.throws(()=>validate(slot.career.fields.find(f=>f.key==='money'),'-1'));
  console.log(version+' — 29 qualidades, nomes, nascimento e contador verificados.');
}
assert.ok(tested > 0, 'No career samples found');

