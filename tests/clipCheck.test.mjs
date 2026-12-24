import test from 'node:test';
import assert from 'node:assert/strict';
import { adjust, checkClipping, initialAdjustment } from '../src/clipCheck.ts';
import { moveCopy, paintCells } from '../src/artworkEdits.ts';
import { currentDesign, duplicateDesign, newLayer, newProject, readScarf, updateDesign } from '../src/scarf.ts';
import { groupRepeat } from '../src/repeatEditing.ts';
import { shapeDesign, triangleRows, triangleSize } from '../src/triangle.ts';
import { createMotif, CLEAR } from '../src/motif.ts';
import { backupArchive, readBackup } from '../src/backupFormat.ts';
import { canonical, encode, decode } from '../src/cloudFormat.ts';

const project=newProject('triangle'), original=currentDesign(project);
const gauge={rows:40,stitches:32}, t={...original.triangle,size:'length',target:44};
const ivory='#FFEAC6', bg='#14243C';
const rows=['..00000..','.0000000.','000000000','000000000','0...0...0','0...0...0','0000.0000','.0000000.','..0.0.0..','..0.0.0..'];
const motif=createMotif({width:9,height:10,rows,palette:[ivory]},'Skull');
const skull={...newLayer(motif,37,77),repeat:{axis:'horizontal',style:'straight',gapX:3,gapY:4,shift:0}};
const d={...shapeDesign(original,t,gauge),background:bg,layers:[skull]};
const fourth={layerId:skull.id,row:0,col:-3};
const baseline=checkClipping(d,skull.id);
const change=(design,a)=>adjust(design,skull.id,{...initialAdjustment(design,design.layers[0]),...a});
const check=a=>checkClipping(change(d,a),skull.id,baseline);

test('fourth skull at rows 78–87 distinguishes edge loss from reserved stitches and identifies new losses on the first',()=>{
  assert.deepEqual(baseline.items.map(i=>i.id),[fourth]);
  assert.deepEqual([baseline.checked,baseline.cut,baseline.reserved,baseline.margin],[4,9,2,2]);
  for (const [a,cut,reserved,margin,fresh] of [
    [{start:5},4,3,2,0],[{start:6},0,1,2,0],[{dx:2},0,1,0,0],[{dx:3},5,0,-1,5],
    [{start:7},0,0,2,0],[{start:5,dx:2},0,0,0,0],
  ]) {
    const r=check(a);
    assert.deepEqual([r.checked,r.cut,r.reserved,r.margin,r.fresh],[4,cut,reserved,margin,fresh]);
    assert.equal(change(d,a).height,176);
    if (r.items.length) assert.equal(r.items[0].id.col,fresh?0:-3);
  }
  assert.deepEqual([d.width,skull.x,d.triangle.start],[48,37,4]);
  const lost=check({gapX:40});
  assert.deepEqual([lost.hidden,lost.cut,lost.fresh],[3,171,162]);
});

test('the protected eye still warns if completely cut and transparent pixels never count',()=>{
  const report=protection=>checkClipping({...d,layers:[{...skull,protection}]},skull.id);
  const area=report({kind:'area',cells:['2,0','0,0']});
  assert.deepEqual([area.checked,area.cut,area.hidden],[4,1,1]);
  assert.equal(report({kind:'color',color:ivory.toLowerCase()}).cut,9);
  assert.equal(report({kind:'ignore'}).checked,0);
  assert.equal(checkClipping({...d,background:ivory.toLowerCase()},skull.id).checked,0);
  const filled=paintCells(d,fourth,[{x:1,bottom:77}],bg,triangleRows(t,gauge),true);
  assert.equal(checkClipping(filled,skull.id).cut,9);
  const chosen={...filled.layers[0],protection:{kind:'color',color:bg}};
  assert.equal(checkClipping({...filled,layers:[chosen]},skull.id).cut,1);
});

test('local edits, moved offscreen copies, fixed paint and hidden layers respect the original mask',()=>{
  const plain=paintCells(d,fourth,[{x:3,bottom:77}],CLEAR,triangleRows(t,gauge),true);
  assert.equal(checkClipping(plain,skull.id).cut,8);
  assert.equal(checkClipping(moveCopy(d,fourth,1,0),skull.id).cut,4);
  const extra=moveCopy(d,{...fourth,col:-4},12,0);
  assert.equal(checkClipping(extra,skull.id).cut,18);
  const fixed=checkClipping({...d,chartEdits:{'44,77':ivory}},skull.id);
  assert.deepEqual([fixed.fixed,fixed.cut],[1,8]);
  const hidden={...skull,id:'other',visible:false};
  assert.equal(checkClipping({...d,layers:[skull,hidden]},skull.id).checked,4);
});

test('section and edge losses are disjoint and the detail preview highlights the same cells',()=>{
  const split=shapeDesign(d,{...t,bands:[{id:'start',name:'Start',rows:78},...t.bands]},gauge);
  split.layers=[{...skull,bandId:'body'}];
  const r=checkClipping(split,skull.id);
  assert.equal(r.section,12);
  assert.equal(r.edge,8);
  const counts={edge:0,section:0,reserved:0};
  for (const item of r.items) checkClipping(split,skull.id,undefined,{item,mark:(x,y,c,risk)=>{if(risk)counts[risk]++;}});
  assert.deepEqual(counts,{edge:r.edge,section:r.section,reserved:r.reserved});
  assert.equal(checkClipping(change(split,{dy:1}),skull.id,r).section,0);
});

test('size locks, slower slopes, opposite anchor, groups and invalid suggestions',()=>{
  const width=shapeDesign(d,{...t,size:'width',target:48,fixed:'left',increase:{...t.increase,every:4}},gauge);
  const a=change(width,{start:5});
  assert.deepEqual([a.width,a.height,a.layers[0].x],[48,width.height-8,37]);
  const repeat=shapeDesign(d,{...t,size:'repeats',unit:40,target:2,remainder:8},gauge);
  assert.equal(triangleSize(change(repeat,{start:6}).triangle,gauge).rising,88);
  const even=shapeDesign(width,{...width.triangle,increase:{...t.increase,amount:2}},gauge);
  assert.throws(()=>change(even,{start:5}),/locked/);
  for (const bad of [{start:0},{dx:-200},{dy:1.5},{gapX:-1}]) assert.throws(()=>change(d,bad));
  const pair=[skull,newLayer(motif,27,77)];
  const grouped={...d,layers:groupRepeat(pair,pair,skull)};
  const result=change(grouped,{dx:1,dy:2,gapX:5});
  assert.deepEqual(result.layers.map(l=>[l.x,l.bottom,l.repeat.gapX]),[[38,79,5],[28,79,5]]);
  assert.equal(checkClipping(result,skull.id).checked,4);
});

test('only saving protection requires v7 and it survives duplication, JSON, cloud encoding and ZIP',async()=>{
  const layer={...skull,protection:{kind:'area',cells:['2,0']}};
  const value=updateDesign(project,{...d,layers:[layer]});
  assert.equal(value.version,7);
  assert.equal(updateDesign(project,change(d,{dx:1})).version,5);
  assert.throws(()=>readScarf({...value,version:6}));
  const copy=duplicateDesign(readScarf(JSON.parse(JSON.stringify(value))),'Copy');
  currentDesign(copy).layers[0].protection.cells.push('3,0');
  assert.deepEqual(copy.designs[0].layers[0].protection.cells,['2,0']);
  for (const p of [{kind:'area',cells:['0,512']},{kind:'area',cells:['2,0','2,0']},{kind:'color',color:'red'},{kind:'bad'}]) {
    const invalid=structuredClone(value);
    currentDesign(invalid).layers[0].protection=p;
    assert.throws(()=>readScarf(invalid),/protection/);
  }
  const doc={kind:'composer',id:value.id,value};
  const {payload}=await encode(value);
  assert.equal(canonical(await decode(doc,JSON.parse(JSON.stringify(payload)),async()=>assert.fail())),canonical(value));
  const archive=await readBackup(await backupArchive([doc]));
  assert.equal(canonical(archive[0].value),canonical(value));
});
