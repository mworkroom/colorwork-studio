import test from 'node:test';
import assert from 'node:assert/strict';
import { triangleSize, triangleRows, shapeDesign } from '../src/triangle.ts';
import { currentDesign, newProject, newLayer, projectForComposer, readScarf, repeatedGrid, transformLayer, turnPlacement, updateDesign } from '../src/scarf.ts';
import { blankGrid, createMotif } from '../src/motif.ts';
import { defaultRepeat, editPlacement, groupRepeat, minRowGap, ungroup } from '../src/repeatEditing.ts';
import { placements, placementAt } from '../src/placementRepeat.ts';
import { pickCopy } from '../src/artworkEdits.ts';
import { adjust, initialAdjustment } from '../src/clipCheck.ts';

const gauge={stitches:32,rows:40};
const project=newProject('triangle');
const base=currentDesign(project);
const shape={...base.triangle,size:'repeats',target:1,unit:25};
const reopen=d=>currentDesign(readScarf(JSON.parse(JSON.stringify(updateDesign(project,d)))));

test('a partial rise finishes its row pair without changing the repeat count, peak width or tips',()=>{
  for (const every of [2,4]) for (const fixed of ['left','right']) {
    const t={...shape,fixed,increase:{...shape.increase,every}};
    const size=triangleSize(t,gauge);
    const rows=triangleRows(t,gauge);
    assert.deepEqual([size.lastIncrease,size.turn,size.firstDecrease,size.height],[25,26,27,51]);
    assert.deepEqual([size.rising,size.repeats,size.partial,size.difference],[25,1,0,0]);
    assert.deepEqual(rows.slice(24,27).map(r=>r.delta),[1,0,-1]);
    assert.equal(rows[25].after,every===2?17:11);
    assert.equal(rows.at(-1).after,t.start);
    assert(rows.every(r=>!r.delta || r.row%2===1));
    const full=triangleSize({...t,unit:24},gauge);
    assert.deepEqual([full.plainAtTurn,full.height,full.firstDecrease],[0,48,25]);
  }
});

test('length nearest fit, section offset, WS starts and custom decreases use the requested side',()=>{
  const length=triangleSize({...shape,size:'length',target:12.5},gauge);
  assert.deepEqual([length.height,length.difference],[51,.25]);
  const prefix={...shape,unit:22,bands:[{id:'start',name:'Start',rows:3},...shape.bands]};
  const size=triangleSize(prefix,gauge);
  assert.deepEqual([size.turn,size.rising,size.partial,size.firstDecrease],[26,22,0,27]);
  const ws={...shape,increase:{...shape.increase,first:2}};
  assert(triangleRows(ws,gauge).every(r=>!r.delta || r.row%2===0));
  assert.equal(triangleSize({...shape,decrease:{...shape.increase}},gauge).firstDecrease,26);
  assert.equal(triangleSize({...shape,alignTurn:false},gauge).firstDecrease,26);
  assert.equal(triangleSize({...shape,increase:{...shape.increase,every:3}},gauge).plainAtTurn,0);
});

test('stored documents remain unchanged when Composer aligns the working copy',()=>{
  const old=reopen(shapeDesign(base,{...shape,alignTurn:undefined},gauge));
  assert.equal(old.height,50);
  assert.equal(triangleRows(old.triangle,gauge)[25].delta,-1);
  const stored=updateDesign(project,old);
  const aligned=reopen(currentDesign(projectForComposer(stored)));
  assert.equal(currentDesign(stored).height,50);
  assert.equal(old.triangle.alignTurn,undefined);
  assert.deepEqual([aligned.width,aligned.height],[old.width,51]);
  assert.equal(triangleRows(aligned.triangle,gauge)[25].delta,0);
  assert.throws(()=>reopen({...old,triangle:{...old.triangle,alignTurn:'false'}}),/Invalid design/);
});

test('existing 145-row rise opens with a plain 146 and first decrease at 147, exactly once',()=>{
  for (const lock of [{size:'repeats',unit:145,target:1},{size:'length',target:72.5}]) {
    const t={...shape,...lock,alignTurn:undefined};
    const original=shapeDesign(base,t,gauge);
    assert.deepEqual(triangleRows(t,gauge).slice(144,147).map(r=>r.delta),[1,-1,0]);
    const saved=updateDesign(project,original);
    const opened=projectForComposer(readScarf(JSON.parse(JSON.stringify(saved))));
    const d=currentDesign(opened);
    assert.deepEqual([d.height,d.width],[291,original.width]);
    const rows=triangleRows(d.triangle,d.gauge);
    assert.deepEqual(rows.slice(142,149).map(r=>r.delta),[1,0,1,0,-1,0,-1]);
    assert.equal(rows[145].after,rows[144].after);
    assert.equal(rows.at(-1).after,t.start);
    assert.equal(triangleSize(d.triangle,d.gauge).turn,146);
    const reloaded=readScarf(JSON.parse(JSON.stringify(opened)));
    assert.equal(projectForComposer(reloaded),reloaded);
  }
});

test('opening a design respects separate rules and explicit opt-outs, without adding a second plain row',()=>{
  for (const fields of [{alignTurn:false},{alignTurn:undefined,decrease:{...shape.increase}}]) {
    const stored=updateDesign(project,shapeDesign(base,{...shape,...fields},gauge));
    assert.equal(projectForComposer(stored),stored);
  }
  const even=shapeDesign(base,{...shape,unit:146,alignTurn:undefined},gauge);
  const d=currentDesign(projectForComposer(updateDesign(project,even)));
  assert.equal(d.height,292);
  assert.equal(triangleSize(d.triangle,gauge).firstDecrease,147);
});

const unit={x:0,bottom:0,width:9,height:10};
test('half-height overlaps retain signed row identities and offsets in every pattern',()=>{
  for (const [style,xs] of [['straight',[0,0,0]],['staggered',[6,0,6]],['diagonal',[-6,0,6]]]) {
    const rule={...defaultRepeat,style,gapY:-5,shift:6};
    const view={x:-12,bottom:0,width:36,height:10};
    const copies=[...placements(unit,rule,view)].filter(c=>c.col===0);
    assert.deepEqual(copies.map(c=>c.x),xs);
    assert.deepEqual(copies.map(c=>c.bottom),[-5,0,5]);
    for(const c of copies) assert.deepEqual(placementAt(unit,rule,c.row,c.col),c);
  }
  const invalid={...defaultRepeat,gapY:-10};
  assert.deepEqual([...placements(unit,invalid,unit)],[]);
  assert.equal(placementAt(unit,invalid,0,0),undefined);
});

const motif=createMotif({...blankGrid(1,4),rows:['0','0','.','1']},'Stripe');
const layer={...newLayer(motif,0,0),repeat:{...defaultRepeat,axis:'vertical',gapY:-2}};
test('overlapping opaque cells win, transparent cells reveal the copy below and picking agrees',()=>{
  const d={...base,triangle:undefined,width:1,height:4,layers:[layer]};
  assert.deepEqual(repeatedGrid(d,layer,transformLayer(layer)).rows,['0','1','0','1']);
  assert.deepEqual([0,1,2,3].map(bottom=>pickCopy(d,{x:0,bottom}).row),[0,-1,1,0]);
});

test('group detach preserves pitch, rotation uses the original repeat axis and resizing keeps a positive step',()=>{
  const dot=newLayer(createMotif(blankGrid(1,1),'Dot'),1,0);
  const pair=[layer,dot];
  const grouped=groupRepeat(pair,pair,layer);
  assert.equal(minRowGap(grouped[1]),-3);
  const detached=ungroup(grouped,grouped[0]);
  assert.deepEqual(detached.map(l=>l.repeat.gapY),[-2,1]);
  assert.equal(minRowGap(turnPlacement(layer,10,true)),-3);
  const wide={...layer,width:2,repeat:{...layer.repeat,gapY:-7}};
  assert.equal(editPlacement([wide],{...wide,width:1})[0].repeat.gapY,-3);
});

test('clipping candidates and saved charts accept one-row steps and reject zero or fractional steps',()=>{
  const d={...shapeDesign(base,shape,gauge),layers:[layer]};
  const a=initialAdjustment(d,layer);
  const candidate=gapY=>adjust(d,layer.id,{...a,gapY});
  assert.equal(reopen(candidate(-3)).layers[0].repeat.gapY,-3);
  for (const gapY of [-4,-2.5]) {
    assert.throws(()=>candidate(gapY));
    assert.throws(()=>reopen({...d,layers:[{...layer,repeat:{...layer.repeat,gapY}}]}));
  }
});
