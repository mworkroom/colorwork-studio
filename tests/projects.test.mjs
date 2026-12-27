import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newProject} from '../src/scarf.ts';
import {newColorways} from '../src/colorways.ts';
import {blankYoke,newYoke} from '../src/yoke.ts';
import {projectList,projectType,readProjectFile,types} from '../src/projects.ts';

const colorways=()=>newColorways('Study',['01','10'],{mc:'#010203',cc:'#213243'});

test('one project list orders existing document families by update time without changing their storage order',()=>{
  const designs=['free','scarf','triangle'].map((key,i)=>({...newProject(key),updatedAt:10+i}));
  const study={...colorways(),updatedAt:15,id:designs[0].id};
  const yoke={...newYoke('Sample',blankYoke(8,8),36),updatedAt:14};
  const items=projectList(designs,[study,yoke]);
  assert.deepEqual(items.map(x=>x.type),['colorways','yoke','triangle','scarf','free']);
  assert.deepEqual(designs.map(projectType),['free','scarf','triangle']);
  assert.equal(new Set(items.map(x=>x.key)).size,5);
  assert.deepEqual(new Set(items.map(x=>x.type)),new Set(types));
  assert.equal(items[0].item,study);
});

test('opening project JSON preserves distinct scarf versions, avoids overwrites and keeps Colorways yarn records',()=>{
  for(const kind of ['scarf','triangle','free']){
    const original=newProject(kind);
    const raw=JSON.parse(JSON.stringify(original));
    const restored=readProjectFile(raw,[]);
    assert.equal(restored.id,original.id);
    assert.equal(restored.version,original.version);
    assert.equal(projectType(restored),kind);
    const copy=readProjectFile(raw,[original]);
    assert.notEqual(copy.id,original.id);
    assert.equal(copy.name,original.name+' copy');
    assert.equal(projectType(copy),kind);
  }
  const cw=colorways();
  cw.ways[0].bands[0].yarn={memo:'Sleeves',mix:{mcMohair:'unused'}};
  const loaded=readProjectFile(structuredClone(cw),[]);
  assert.notEqual(loaded.id,cw.id);
  assert.deepEqual(loaded.ways,cw.ways);
  for(const invalid of [null,{}, {format:'colorwork-motif'}, {...cw,ways:[]}])
    assert.throws(()=>readProjectFile(invalid,[]));
});
