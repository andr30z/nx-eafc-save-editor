import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {zstdCompressSync,zstdDecompressSync} from 'node:zlib';
import {inspect,encodeChanges} from '../src/slot.ts';
import {careerFields,writeCareer,validate} from '../src/career.ts';

const codec=(input,compress)=>new Uint8Array((compress?zstdCompressSync:zstdDecompressSync)(input));
for (const version of ['antigo','novo']) {
  const dir='Andrezito_'+version+'/95086eaf/';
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
    return load(output.INDEX,output.DATA);
  }
  const slot=await load(index,data);
  const values=s=>Object.fromEntries(s.career.fields.map(f=>[f.key,f.value]));
  const original=values(slot);
  assert.equal(original.money,version==='novo'?'65143635':'72813635');
  assert.equal(original.season,'10');
  assert.equal(original.tricks,'4');
  assert.equal(original.weakFoot,'3');
  for (const [key,other,newValue] of [['tricks','weakFoot','5'],['weakFoot','tricks','1']]) {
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
  const changes={tricks:'1',weakFoot:'5',birth:'29/02/2008',first:'Paulo',last:'Lima',money:'12345678',season:'9'};
  for (const [i,f] of skills.entries()) changes[f.key]=String(35+i);
  const changed=await save(slot,{...changes,label:'Teste de carreira',short:'P. Lima'});
  assert.deepEqual(values(changed),changes);
  assert.equal(changed.model.label,'Teste de carreira');
  assert.equal(changed.model.fields[0].value,'P. Lima');
  const restored=await save(changed,{...original,label:slot.model.label,short:slot.model.fields[0].value});
  assert.deepEqual(restored.career.body,slot.career.body);
  assert.deepEqual(restored.index,index);
  assert.deepEqual(restored.data.subarray(0,slot.career.start-8),data.subarray(0,slot.career.start-8));
  assert.throws(()=>validate({key:'birth'},'31/02/2010'));
  assert.throws(()=>validate(slot.career.fields.find(f=>f.key==='money'),'-1'));
  console.log(version+' — 29 qualidades, saldo, nomes, nascimento e contador verificados.');
}



