import test from 'node:test';
import assert from 'node:assert/strict';
import { copyBox, moveCopy, paintCells, editStatus, pickCopy, resetCopy, edgeX } from '../src/artworkEdits.ts';
import { compose, currentDesign, duplicateDesign, hitLayer, newLayer, newProject, readScarf, repeatedGrid, transformLayer, updateDesign } from '../src/scarf.ts';
import { shapeDesign, triangleRows } from '../src/triangle.ts';
import { createMotif, CLEAR, CODES } from '../src/motif.ts';
import { defaultRepeat, groupRepeat, editPlacement, movePlacement, setRepeat, ungroup } from '../src/repeatEditing.ts';
import { placements, placementAt } from '../src/placementRepeat.ts';
import { backupArchive, planRestore, readBackup } from '../src/backupFormat.ts';
import { canonical, encode, decode } from '../src/cloudFormat.ts';

const project=newProject('triangle');
const base=currentDesign(project);
const t={...base.triangle,increase:{first:1,every:1,amount:1},size:'length',target:24};
const gauge={rows:40,stitches:32};
const bg='#14243C', ivory='#FFEAC6', gold='#FFB000', pink='#F86885';
const rows=['..00000..','.0000000.','000000000','000000000','0...0...0','0...0...0','0000.0000','.0000000.','..0.0.0..','..0.0.0..'];
const motif=createMotif({width:9,height:10,rows,palette:[ivory]},'Skull');
const skull={...newLayer(motif,41,43),repeat:{...defaultRepeat,gapX:3,gapY:4}};
const d={...shapeDesign(base,t,gauge),layers:[skull],background:bg};
const id={layerId:skull.id,row:0,col:-3};
const eye={x:7,bottom:48},star={x:15,bottom:48};
const limits=triangleRows(t,gauge);
const eyeOnly=paintCells(d,id,[eye],pink,limits);
const both=paintCells(eyeOnly,undefined,[star],gold,limits);
const pixel=(design,x,bottom=48)=>compose(design)[design.height-1-bottom][x];
const status=design=>editStatus(design,triangleRows(design.triangle,design.gauge));

test('only the fourth skull changes, then the eye follows its copy and layer while the fixed star stays put',()=>{
  assert.deepEqual(pickCopy(d,eye),id);
  assert.equal(pixel(d,7),bg);
  assert.equal(pixel(both,7),pink);
  assert.equal(pixel(both,19),bg);
  assert.deepEqual(skull.source.rows,rows);
  assert.equal(skull.copyEdits,undefined);
  const shifted=moveCopy(both,id,2,0);
  assert.equal(pixel(shifted,9),pink);
  assert.deepEqual(pickCopy(shifted,{x:9,bottom:48}),id);
  assert.equal(hitLayer(shifted,9,d.height-49)?.id,skull.id);
  const all={...shifted,layers:editPlacement(shifted.layers,movePlacement(shifted,shifted.layers[0],1,0))};
  assert.equal(pixel(all,10),pink);
  assert.equal(pixel(all,15),gold);
  const grid=repeatedGrid(all,all.layers[0],transformLayer(all.layers[0]));
  assert.equal(grid.palette[CODES.indexOf(grid.rows[d.height-49][10])],pink);
  assert.equal(pixel(resetCopy(all,id),15),gold);
  // Reset removes both the local shift and the painted eye. The bridge of
  // the nose is back at x=10, the unpainted eye is now at x=8.
  assert.equal(pixel(resetCopy(all,id),10),ivory);
  assert.equal(pixel(resetCopy(all,id),8),bg);
});

test('chart wins over copy, erase reveals the lower layer or background, restore removes only the edit',()=>{
  const under={...newLayer(createMotif({width:1,height:1,rows:['0'],palette:[gold]},'Under'),7,48)};
  const stacked={...eyeOnly,layers:[under,...eyeOnly.layers]};
  assert.equal(pixel(stacked,7),pink);
  const erased=paintCells(stacked,id,[eye],CLEAR,limits);
  assert.equal(pixel(erased,7),gold);
  assert.equal(hitLayer(erased,7,d.height-49)?.id,under.id);
  const chart=paintCells(stacked,undefined,[eye],CLEAR,limits);
  assert.equal(pixel(chart,7),bg);
  const restored=paintCells(chart,undefined,[eye],undefined,limits);
  assert.equal(pixel(restored,7),pink);
  assert.equal(pixel(paintCells(restored,id,[eye],undefined,limits),7),gold);
});

test('signed identity survives partial visibility, width changes, disabled axes and offscreen origins',()=>{
  const narrow=shapeDesign(both,{...t,increase:{...t.increase,every:2}},gauge);
  assert.equal(status(narrow).hidden,1);
  assert.equal(status(narrow).items[0].visible,false);
  assert.deepEqual(compose(shapeDesign(narrow,t,gauge)),compose(both));
  const off={...both,layers:setRepeat(both.layers,both.layers,{...skull.repeat,axis:'vertical'})};
  assert.equal(copyBox(off.layers[0],id),undefined);
  assert.equal(status(off).items[0].visible,false);
  const restored={...off,layers:setRepeat(off.layers,off.layers,skull.repeat)};
  assert.deepEqual(compose(restored),compose(both));
  const outside=moveCopy(narrow,id,24,0);
  assert.equal(pixel(outside,7),pink);
  assert.deepEqual(pickCopy(outside,eye),id);
  const wider=shapeDesign(both,{...t,start:6,end:6},gauge);
  assert.equal(pixel(wider,17),gold);
  assert.equal(pixel(wider,9),pink);
  const left=shapeDesign(d,{...t,fixed:'left'},gauge);
  assert.equal(edgeX(left,7),7);
  const pinned=paintCells(left,undefined,[eye],gold,limits);
  assert.equal(pixel(shapeDesign(pinned,{...left.triangle,start:5,end:5},gauge),7),gold);
});

test('turning Repeat off reveals the unedited anchor and re-enabling restores its correction',()=>{
  const edited=moveCopy(d,{...id,col:0},-2,0);
  const single={...edited,layers:setRepeat(edited.layers,edited.layers)};
  assert.equal(status(single).items[0].visible,false);
  assert.deepEqual(compose(single),compose({...d,layers:[{...skull,repeat:undefined}]}));
  const saved=currentDesign(readScarf(JSON.parse(JSON.stringify(updateDesign(project,single)))));
  const restored={...saved,layers:setRepeat(saved.layers,saved.layers,skull.repeat)};
  assert.deepEqual(compose(restored),compose(edited));
});

test('mask, reserved symbols and section boundaries clip strokes without destroying hidden edits',()=>{
  const rule={...t,border:1,bands:[{id:'start',name:'Start',rows:48},...t.bands]};
  const design=shapeDesign(d,rule,gauge);
  const l={...skull,bandId:'body'};
  design.layers=[l];
  const bounds=triangleRows(rule,gauge);
  const reserved=[{x:0,bottom:48},{x:bounds[48].change,bottom:48},{x:51,bottom:48}];
  assert.equal(paintCells(design,undefined,reserved,gold,bounds,true),design);
  assert.equal(paintCells(design,id,[{...eye,bottom:47}],pink,bounds),design);
  const patched=paintCells(design,id,[eye],pink,bounds);
  assert.equal(pixel(patched,7),pink);
  const moved=moveCopy(patched,id,0,-1);
  assert.equal(status(moved).items[0].clipped,1);
  assert.notEqual(pixel(moved,7,47),pink);
  assert.equal(pixel(moveCopy(moved,id,0,1),7),pink);
});

test('group movement targets the same repeat indices and ungroup keeps edits on their original member',()=>{
  const rose={...newLayer(createMotif({width:1,height:1,rows:['0'],palette:[gold]},'Rose'),51,48)};
  const pair=[skull,rose];
  const grouped={...d,layers:groupRepeat(pair,pair,skull)};
  const a=moveCopy(grouped,id,1,0);
  assert.equal(a.layers[1].copyEdits,undefined);
  const b=moveCopy(a,id,0,2,true);
  assert.equal(b.layers[0].copyEdits['0,-3'].dx,1);
  assert.equal(b.layers[1].copyEdits['0,-3'].dx,0);
  assert.equal(b.layers[1].copyEdits['0,-3'].dy,2);
  assert.deepEqual(compose({...b,layers:ungroup(b.layers,b.layers[0])}),compose(b));
});

test('direct copy lookup matches the placement iterator across rotations and signed shifts',()=>{
  const box={x:6,bottom:8,width:3,height:4};
  for (const turns of [0,1,2,3]) for (const style of ['straight','staggered','diagonal']) {
    const rule={...defaultRepeat,turns,style,shift:-7,gapX:2,gapY:1};
    for(const p of placements(box,rule,{x:-30,bottom:-20,width:80,height:70}))
      assert.deepEqual(placementAt(box,rule,p.row,p.col),p);
  }
});

test('v6 copies, JSON, cloud and ZIP conflict restoration keep both edits and isolate the original',async()=>{
  const value=updateDesign(project,both);
  assert.equal(value.version,6);
  const copy=readScarf(JSON.parse(JSON.stringify(duplicateDesign(value,'Copy'))));
  assert.deepEqual(compose(currentDesign(copy)),compose(both));
  assert.notEqual(currentDesign(copy).layers[0].id,skull.id);
  currentDesign(copy).layers[0].copyEdits['0,-3'].dx=9;
  assert.equal(copy.designs[0].layers[0].copyEdits['0,-3'].dx,0);
  const {payload}=await encode(value);
  const doc={kind:'composer',id:value.id,value};
  const restored=await decode(doc,JSON.parse(JSON.stringify(payload)),async()=>assert.fail());
  assert.equal(canonical(restored),canonical(value));
  const source={kind:'motif',id:motif.id,value:motif};
  const incoming=await readBackup(await backupArchive([source,doc]));
  const plan=planRestore([{...source,value:{...motif,name:'Conflict'}}],incoming);
  const scarf=plan.additions.find(item=>item.kind==='composer').value;
  assert.notEqual(currentDesign(scarf).layers[0].source.id,motif.id);
  assert.deepEqual(compose(currentDesign(scarf)),compose(both));
  assert.throws(()=>readScarf({...value,version:5}));
  for (const change of [v=>v.chartEdits={'-1,0':pink},v=>v.chartEdits={'1,0':'invalid'},
    v=>v.layers[0].copyEdits['0,-3'].dx=.5,v=>v.layers[0].copyEdits['0,-3'].cells={'0,512':pink},
    v=>v.layers[0].copyEdits={'1,2,3':{dx:0,dy:0,cells:{}}}]){
    const invalid=structuredClone(value);
    change(currentDesign(invalid));
    assert.throws(()=>readScarf(invalid));
  }
});
