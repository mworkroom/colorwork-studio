import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif, CLEAR } from '../src/motif.ts';
import { compose, currentDesign, duplicateDesign, hitLayer, newLayer, newProject, readScarf, repeatedGrid, transformLayer, updateDesign } from '../src/scarf.ts';
import { assignBand, defaultRepeat, groupRepeat } from '../src/repeatEditing.ts';
import { newTriangle, shapeDesign, triangleRows, triangleSize } from '../src/triangle.ts';
import { inferYarns } from '../src/doubleKnitting.ts';
import { backupArchive, readBackup } from '../src/backupFormat.ts';
import { canonical, decode, encode } from '../src/cloudFormat.ts';

const gauge = { stitches:20, rows:40 };
const base = newTriangle();
const project = newProject('triangle');
const blank = currentDesign(project);
const layer = (name,rows,x,bottom,bandId) => ({
  ...newLayer(createMotif({width:rows[0].length,height:rows.length,rows,palette:['#AA0000','#FFFFFF']},name),x,bottom),
  repeat:defaultRepeat,bandId,
});
const shape = (props={}) => shapeDesign(blank,{...base,...props},gauge);
const reopen = p => readScarf(JSON.parse(JSON.stringify(p)));

test('48 rows at two or four row intervals keep both tips and the turn distinct on both fixed edges',()=>{
  for (const every of [2,4]) for (const fixed of ['left','right']) {
    const t = {...base,fixed,increase:{...base.increase,every},size:'length',target:12};
    const s = triangleSize(t,gauge);
    const rows = triangleRows(t,gauge);
    assert.deepEqual([s.turn,s.height,s.width,s.firstDecrease],[24,48,every===2?16:10,25]);
    assert.equal(rows[0].before,4);
    assert.equal(rows[23].after,s.width);
    assert.equal(rows[24].delta,-1);
    assert.equal(rows.at(-1).after,4);
    for (const r of rows) {
      assert.equal(fixed==='left'?r.left:r.right,fixed==='left'?0:s.width);
      assert.equal(r.right-r.left,r.after);
      assert.equal(r.after,r.body+Math.abs(r.delta)+r.border);
    }
  }
});

test('width, length and repeat locks retain different quantities and show nearest values',()=>{
  const byWidth = shape({target:16});
  assert.deepEqual([byWidth.width,byWidth.height],[16,48]);
  assert.equal(shape({start:6,end:6,target:16}).height,40);
  assert.equal(shape({start:6,end:6,target:12,size:'length'}).width,18);
  const unknown = triangleSize({...base,increase:{...base.increase,amount:2},target:15},gauge);
  assert.equal(unknown.width,14);
  assert.equal(unknown.difference,-1);
  const rounded = triangleSize({...base,size:'length',target:12.25},gauge);
  assert.equal(rounded.difference,-.25);
  const t = {...base,size:'repeats',target:1,unit:48,remainder:3};
  const a = triangleSize(t,gauge), b = triangleSize({...t,target:2},gauge);
  assert.deepEqual([b.width-a.width,b.turn-a.turn,b.height-a.height,b.repeats,b.partial],[24,48,96,2,3]);
  const partial = triangleSize({...t,target:0,remainder:24},gauge);
  assert.deepEqual([partial.height,partial.repeats,partial.partial],[48,0,24]);
});

test('empty space outside the chart never becomes a yarn and v5 survives ZIP and cloud encoding',async()=>{
  const d = shape({size:'repeats',target:1,unit:48});
  const l = layer('24 by 48',Array(48).fill('1'.repeat(24)),4,0,'body');
  const p = updateDesign(project,{...d,layers:[l],doubleKnit:true});
  assert.deepEqual(inferYarns(currentDesign(p)),{mc:'#FFFFFF',cc:'#000000'});
  const doc = {kind:'composer',id:p.id,value:p};
  const {payload} = await encode(p);
  const restored = await decode(doc,JSON.parse(JSON.stringify(payload)),async()=>assert.fail());
  assert.equal(canonical(restored),canonical(p));
  const [record] = await readBackup(await backupArchive([doc]));
  assert.equal(canonical(record.value),canonical(p));
  const longer = shapeDesign(currentDesign(p),{...d.triangle,target:2},gauge);
  assert.equal(longer.width-d.width,24);
  assert.equal(longer.height-d.height,96);
});

test('custom shaping, borders and I-cord keep result cells separate from colorwork',()=>{
  const t = {...base,start:6,end:5,target:14,cord:3,border:1,
    increase:{first:2,every:3,amount:2},decrease:{first:3,every:4,amount:3}};
  const s = triangleSize(t,gauge), rows = triangleRows(t,gauge);
  assert.deepEqual([s.lastIncrease,s.turn,s.firstDecrease,s.height],[11,13,16,27]);
  assert.equal(rows[0].delta,0);assert.equal(rows[1].delta,2);
  assert.equal(rows[15].before,14);assert.equal(rows[15].after,11);
  assert.equal(rows[15].body,6);assert.equal(rows[15].cord,6);
  assert.equal(rows.at(-1).after,5);
  assert.throws(()=>triangleSize({...t,decrease:{...t.decrease,amount:2}},gauge),/Try/);
});

test('scoped repeats continue across row 26 to 27 and never paint beyond the chosen section',()=>{
  const bands = [{id:'a',name:'Start',rows:4},...base.bands,{id:'z',name:'End',rows:4}];
  const d = shape({bands,target:19});
  const body = layer('Body',['1','0','0'],d.width-1,4,'body');
  const end = layer('End',['0'],d.width-1,56,'z');
  d.layers=[body,end];
  const rows = compose(d).reverse();
  assert.equal(rows[3].at(-1),d.background);
  assert.equal(rows[4].at(-1),'#AA0000');
  assert.equal(rows[29].at(-1),'#AA0000');
  assert.equal(rows[30].at(-1),'#FFFFFF');
  assert.equal(rows[56].at(-1),'#AA0000');
  const longer = shapeDesign(d,{...d.triangle,target:21},gauge);
  assert.equal(longer.layers[0].bottom,4);assert.equal(longer.layers[1].bottom,64);
  assert.equal(longer.layers[1].x,longer.width-1);
  const grid = repeatedGrid(d,body,transformLayer(body));
  assert.equal(grid.rows[3].at(-1),CLEAR);
  assert.equal(grid.rows.at(-5).at(-1),'0');
  assert.equal(hitLayer(d,d.width-1,3)?.id,end.id);
  assert.throws(()=>groupRepeat(d.layers,d.layers,body));
});

test('No Stitch, background, transparent holes and shaping cells remain distinct after a resize',()=>{
  for (const fixed of ['left','right']) {
    const d = shape({target:16,fixed,border:1});
    const x = fixed==='left'?1:14;
    const under = layer('Low',['0'],x,0), over = layer('High',['.1'],x,0);
    d.layers=[under,over];
    const cells = compose(d).at(-1);
    const r = triangleRows(d.triangle,gauge)[0];
    assert.equal(cells.filter(c=>c===CLEAR).length,11);
    assert.equal(cells[r.left],d.background);
    assert.equal(cells[r.change],d.background);
    assert.equal(cells[x],'#AA0000');
    assert.equal(hitLayer(d,x,d.height-1)?.id,under.id);
    assert.equal(hitLayer(d,r.change,d.height-1),undefined);
    assert.ok(hitLayer(d,r.change,d.height-1,true));
    const wide = shapeDesign(d,{...d.triangle,target:18},gauge);
    assert.equal(wide.layers[0].x,fixed==='left'?x:x+2);
    assert.deepEqual(compose(shapeDesign(wide,d.triangle,gauge)),compose(d));
  }
});

test('triangle groups stay together across section assignment, v5 backups, copies and validation',()=>{
  const d = shape({bands:[{id:'a',name:'Start',rows:6},...base.bands]});
  const pair = [layer('A',['1'],0,1),layer('B',['0'],3,3)];
  d.layers=groupRepeat(pair,pair,pair[0]);
  d.layers=assignBand(d,d.layers[0],'body');
  assert.deepEqual(d.layers.map(l=>[l.bottom,l.bandId]),[[6,'body'],[8,'body']]);
  const p = updateDesign(project,{...d,doubleKnit:true});
  assert.equal(p.version,5);
  const copy = currentDesign(reopen(duplicateDesign(p,'B')));
  assert.deepEqual(compose(copy),compose(d));
  assert.equal(copy.doubleKnit,true);
  assert.notEqual(copy.layers[0].repeat.group.id,d.layers[0].repeat.group.id);
  assert.throws(()=>reopen({...p,version:4}));
  for(const damage of [v=>v.width++,v=>v.triangle.increase.every=0,v=>v.triangle.bands[1].id='a',
    v=>v.layers[0].bandId='a',v=>v.layers[0].bandId='missing',v=>v.triangle.target=NaN]){
    const broken=structuredClone(p);
    damage(currentDesign(broken));
    assert.throws(()=>reopen(broken));
  }
});
