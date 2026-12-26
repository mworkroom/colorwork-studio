import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assign,assignRange,bandNumbers,endOfRun,lengthPer100g,materials,promote,readYarn,resolveMixes,setRecord,snapshot,yarnRange,yarnRows} from '../src/yarn.ts';
import {initialGarment,trims,withTrim} from '../src/garment.ts';
import {newColorways,readColorways,moveBands,deleteBands,height,editRange} from '../src/colorways.ts';
import {encode,decode,localCopy,normalize} from '../src/cloudFormat.ts';
import {backupArchive,readBackup,planRestore} from '../src/backupFormat.ts';
import {db} from '../src/cloudLocal.ts';
import {projectKind} from '../src/storage.ts';

const yarn={format:'colorwork-yarn',version:1,id:'navy',name:'네이비',hex:'#122349',meters:1500,updatedAt:123};
const a=snapshot(yarn,4);
const b=snapshot({...yarn,id:'cream',hex:'#FEFACD',name:'Cream'},6);
const project=()=>newColorways('Test',['01','10'],{mc:'#CCCCCC',cc:'#000000'});
const base=()=>assign(project().ways[0],0,'mcBase',a);

test('picker defaults to one band on both sides and detects consecutive role colors and yarn boundaries',()=>{
  let w=editRange(base(),3,7,{mc:'#ABCDEF'});
  w=editRange(w,4,4,{mc:'#abcdef',cc:'#123456'});
  for(const slot of ['mcBase','ccBase','mcMohair','ccMohair']){
    assert.deepEqual(yarnRange(w,3,slot),[3,3]);
    assert.deepEqual(yarnRange(w,3,slot,'all'),[0,9]);
    assert.deepEqual(yarnRange(w,3,slot,'custom',1,7),[1,7]);
  }
  assert.deepEqual(yarnRange(w,3,'mcBase','color'),[3,7]);
  assert.deepEqual(yarnRange(w,3,'ccBase','color'),[3,3]);
  assert.deepEqual(yarnRange(w,3,'mcBase','run'),[3,9]);
  w=assign(w,6,'mcBase',b,false,true);
  assert.deepEqual(yarnRange(w,4,'mcBase','color'),[4,5]);
  assert.deepEqual(yarnRange(w,4,'mcMohair','color'),[4,7]);
  assert.deepEqual(yarnRange(w,9,'ccBase','color'),[9,9]);
});

test('custom yarn spans replace only the requested column, retaining inherited values outside the span',()=>{
  let w=assign(withExtra(),4,'mcBase',b);
  w=assign(w,2,'ccBase',a);
  w=assign(w,3,'mcMohair',b);
  const original=structuredClone(w);
  const next=assignRange(w,1,6,'mcBase',a);
  assert.deepEqual(w,original);
  assert.deepEqual(resolveMixes(next).map(m=>m.mcBase),[a,a,a,a,a,a,a,b,b,b]);
  assert.deepEqual(next.bands.map(x=>x.mc),[a,a,a,a,a,a,a,b,b,b].map(x=>x.hex));
  assert.equal(next.bands[3].yarn.memo,'Original');
  assert.deepEqual(next.bands[3].yarn.extras,w.bands[3].yarn.extras);
  assert.equal(endOfRun(next,1,'mcBase'),6);
  for(const slot of ['ccBase','mcMohair','ccMohair'])
    assert.deepEqual(resolveMixes(next).map(m=>m[slot]),resolveMixes(w).map(m=>m[slot]));
  const all=assignRange(next,0,9,'mcBase',b,true);
  assert.ok(resolveMixes(all).every(m=>m.mcBase===b));
  assert.deepEqual(all.bands.map(x=>x.mc),next.bands.map(x=>x.mc));
  for(const range of [[-1,2],[1,0],[0,10],[0,1.2]])assert.throws(()=>assignRange(w,...range,'ccBase',a));
});

test('trim yarn snapshots round-trip with the project and a custom trim affects only its own link',async()=>{
  const p=project(),w=p.ways[0];
  const vest=withTrim(withTrim(initialGarment(w,'vest'),'neck',a.hex,a),'arms',b.hex,b);
  w.garment=vest;
  assert.deepEqual(trims(vest).map(t=>t.yarn),[a,b,undefined]);
  assert.deepEqual(trims({...vest,shape:'sweater'}).map(t=>t.yarn),[a,undefined,undefined]);
  const entry={kind:'colorways',id:p.id,value:p};
  assert.deepEqual(await readBackup(await backupArchive([entry])),[entry]);
  const custom=withTrim(vest,'arms','#FFFFFF');
  assert.deepEqual(custom.yarns,{neck:a});
  assert.equal(vest.yarns.arms,b);
  for(const yarns of [{neck:{...a,name:''}},{bad:a},{cuffs:null},[]])
    assert.throws(()=>readColorways({...p,ways:[{...w,garment:{...vest,yarns}}]}));
});

test('original strand length, optional fields and library validation',()=>{
  assert.equal(lengthPer100g(a),375);
  assert.equal(lengthPer100g(b),250);
  assert.equal(lengthPer100g(snapshot({...yarn,meters:750},4)),187.5);
  assert.equal(lengthPer100g(snapshot(yarn)),undefined);
  assert.equal(lengthPer100g(snapshot({...yarn,meters:undefined},4)),undefined);
  assert.equal(readYarn(yarn),yarn);
  for(const patch of [{meters:0},{meters:-1},{meters:'1500'},{hex:'fff'},{name:' '},{strands:4},{archived:1}])
    assert.throws(()=>readYarn({...yarn,...patch}));
  const edited={...yarn},pick=snapshot(edited,4);
  Object.assign(edited,{meters:1200,name:'New name',archived:true});
  assert.deepEqual(pick,a);
});

test('same-column boundaries, explicit unused and one-band restore including undecided',()=>{
  let w=assign(base(),6,'mcBase',a);
  w=assign(w,4,'ccBase',b);
  assert.equal(endOfRun(w,2,'mcBase'),5);
  const run=assign(w,2,'mcBase',b);
  assert.deepEqual(resolveMixes(run).map(m=>m.mcBase),[a,a,b,b,b,b,a,a,a,a]);
  assert.deepEqual(run.bands.map(x=>x.mc),[a,a,b,b,b,b,a,a,a,a].map(x=>x.hex));
  assert.deepEqual(resolveMixes(assign(run,2,'mcBase',undefined)),resolveMixes(w));
  const one=assign(w,2,'mcBase',b,true);
  assert.deepEqual(resolveMixes(one).map(m=>m.mcBase),[a,a,b,a,a,a,a,a,a,a]);
  assert.equal(one.bands[3].mc,a.hex);
  const next=assign(assign(one,0,'ccMohair','unused'),1,'ccMohair',a,true);
  assert.equal(resolveMixes(next)[2].ccMohair,'unused');
  assert.equal(assign(next,0,'mcMohair',b,true).bands[1].yarn.mix.mcMohair,'unset');
  assert.equal(one.bands[3].yarn.mix.mcMohair,undefined);
});

test('Mohair and changing strand count preserve a manually corrected preview',()=>{
  const w=editRange(base(),2,4,{mc:'#443366'});
  const linked=assign(w,2,'mcBase',b,false,true);
  assert.deepEqual(linked.bands.map(x=>x.mc),w.bands.map(x=>x.mc));
  assert.deepEqual(resolveMixes(linked)[4].mcBase,b);
  const next=assign(assign(w,2,'mcMohair',b),2,'mcBase',snapshot(a,6));
  assert.equal(next.bands[2].mc,'#443366');
  assert.equal(next.bands[2].cc,w.bands[2].cc);
  assert.equal(resolveMixes(next)[3].mcBase.strands,6);
});

function withExtra(status='candidate') {
  const w=base();
  return setRecord(w,3,{memo:'Original',extras:[{status,memo:'Change',mix:{...resolveMixes(w)[3],mcBase:b}}]});
}
test('4A and 4B keep band length, preview and independent notes until promoted',()=>{
  for(const status of ['candidate','used']){
    const w=withExtra(status);
    assert.equal(height(w),height(base()));
    assert.equal(w.bands[3].mc,a.hex);
    assert.deepEqual(yarnRows(w).slice(3,6).map(r=>[r.number,r.memo]),[['4A','Original'],['4B','Change'],['5','']]);
    const next=promote(w,3,0);
    assert.equal(next.bands[3].mc,b.hex);
    assert.equal(next.bands[4].mc,a.hex);
    assert.deepEqual(yarnRows(next).slice(3,5).map(r=>[r.status,r.memo]),[['main','Change'],['candidate','Original']]);
    assert.deepEqual(resolveMixes(next)[4].mcBase,a);
  }
});

test('moving or deleting a source keeps inherited yarn, notes and alternatives with each band',()=>{
  const w=assign(withExtra(),5,'mcBase',b);
  const moved=moveBands(w,2,3,6);
  assert.deepEqual(resolveMixes(moved).map(m=>m.mcBase),[a,a,a,b,b,b,a,a,b,b]);
  assert.equal(moved.bands[7].yarn.memo,'Original');
  assert.equal(moved.bands[7].yarn.extras[0].memo,'Change');
  const cut=deleteBands(moved,0,3);
  assert.deepEqual(resolveMixes(cut).map(m=>m.mcBase),[b,b,a,a,b,b]);
});

test('materials separate yarn identities, unassigned colors, candidate records and actual changes',()=>{
  const w=assign(withExtra(),5,'mcBase',{...a,id:'another'});
  const list=materials(w,yarnRows(w));
  assert.equal(list.length,4);
  assert.equal(list.find(x=>!x.yarn).hex,'#000000');
  assert.equal(list.find(x=>x.candidate).yarn.id,b.id);
  const used=withExtra('used');
  const rows=materials(used,yarnRows(used));
  assert.ok(rows.every(m=>!m.candidate));
  assert.equal(bandNumbers(rows[0].locations.get('MC Base')),'1–3, 4A, 5–10');
  assert.equal(bandNumbers(['4B','5','7','8']),'4B, 5, 7–8');
});

test('legacy projects load, malformed mixes, counts and incomplete alternatives are rejected',()=>{
  const p=project();
  assert.equal(readColorways(p),p);
  for(const patch of [{mix:{bad:a}},{memo:5},{mix:{mcBase:null}},{mix:{mcBase:{...a,strands:1.5}}},
    {mix:{ccMohair:{...a,strands:0}}},{extras:[{status:'used',memo:'',mix:{mcBase:a}}]}])
    assert.throws(()=>readColorways({...p,ways:[setRecord(p.ways[0],0,patch)]}));
});

test('account scoped library, backup archive, wire and conflict copy preserve original snapshots',async()=>{
  const key={id:yarn.id,kind:'yarn'};
  assert.notEqual(db(key,'A'),db(key,'B'));
  assert.equal(projectKind(db(key,'A')),'yarn');
  const value={...yarn,archived:true};
  assert.throws(()=>normalize({...key,id:'other'},value));
  const {payload}=await encode(value);
  assert.deepEqual(await decode(key,payload,()=>assert.fail()),value);
  assert.equal(localCopy(value).kind,'yarn');
  const p={...project(),ways:[withExtra('used')]};
  const entries=[{...key,value},{kind:'colorways',id:p.id,value:p}];
  const archive=await readBackup(await backupArchive(entries));
  assert.deepEqual(archive,entries);
  const plan=planRestore([{...key,value:yarn}],archive);
  assert.equal(plan.additions[0].kind,'yarn');
  assert.notEqual(plan.additions[0].id,yarn.id);
  assert.deepEqual(plan.additions[1].value,p);
});
