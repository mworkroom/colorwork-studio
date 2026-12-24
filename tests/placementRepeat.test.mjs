import test from 'node:test';
import assert from 'node:assert/strict';
import { placements } from '../src/placementRepeat.ts';
import { blankGrid, createMotif } from '../src/motif.ts';
import {
  compose, composePanel, currentDesign, duplicateDesign, hitLayer, layerBounds, newLayer, newProject,
  panelCanvas, readScarf, repeatedGrid, transformLayer, turnPlacement, turnRows, updateDesign,
} from '../src/scarf.ts';
import { doubleChart } from '../src/doubleKnitting.ts';
import { fromComposer } from '../src/knit.ts';
import { backupArchive, planRestore, readBackup } from '../src/backupFormat.ts';
import { canonical, decode, encode } from '../src/cloudFormat.ts';

const box = (x,bottom,width,height) => ({x,bottom,width,height});
const rule = {axis:'both',style:'diagonal',gapX:4,gapY:1,shift:3};
const source = createMotif({...blankGrid(3,2),rows:['1.0','011']},'Flag');
const layer = {...newLayer(source,-1,-1),repeat:{...rule,gapX:1,shift:1}};
const bits = rows => rows.map(row => row.map(hex => hex === '#FFFFFF' ? '1' : '0').join(''));
const reopen = p => readScarf(JSON.parse(JSON.stringify(p)));

test('band shifts use the placement height and gap, independent of pan, zoom and horizontal periods', () => {
  const tile = box(1,2,8,3);
  const view = box(0,2,40,15);
  for (const [style,offsets] of [['straight',[0,0,0,0]],['staggered',[0,3,0,3]],['diagonal',[0,3,6,9]]]) {
    const copies = [...placements(tile,{...rule,style},view)];
    assert.deepEqual(copies.filter(c=>c.col===0).map(c=>c.x-1),offsets);
    assert.deepEqual(copies.filter(c=>c.col===1).map(c=>c.bottom),[2,6,10,14]);
    const strip = [...placements(tile,{...rule,style},box(5,15,7,1))];
    assert.deepEqual(strip,copies.filter(c=>c.row===3 && c.x<12 && c.x+8>5));
  }
  const far = [...placements(tile,{...rule,shift:-15},box(0,402,8,1))];
  assert.deepEqual(far,[{row:100,col:125,x:1,bottom:402}]);
  assert.deepEqual([...placements(tile,rule,box(9,2,4,3))],[]);
});

test('signed indices, one-axis repeats, non-repeated placement and exact exclusive edges', () => {
  const tile = box(3,4,2,2);
  const view = box(0,0,8,8);
  const positions = r => [...placements(tile,r,view)].map(c=>[c.row,c.col,c.x,c.bottom]);
  assert.deepEqual(positions(undefined),[[0,0,3,4]]);
  assert.deepEqual(positions({...rule,axis:'horizontal',gapX:2}),[[0,-1,-1,4],[0,0,3,4],[0,1,7,4]]);
  assert.deepEqual(positions({...rule,axis:'vertical',style:'staggered',shift:-2}),
    [[-1,0,1,1],[0,0,3,4],[1,0,1,7]]);
  assert.deepEqual(positions({...rule,axis:'vertical'}),[[-1,0,0,1],[0,0,3,4],[1,0,6,7]]);
  assert.deepEqual([...placements(box(1,2,8,3),rule,box(0,0,4,1))],[{row:-1,col:0,x:-2,bottom:-2}]);
  assert.deepEqual([...placements(tile,undefined,box(5,4,1,1))],[]);
  assert.deepEqual([...placements(tile,rule,box(0,0,0,3))],[]);
});

test('partial tiles render and hit-test the same pixels as the board, Knit and layer stack', () => {
  const d = {...currentDesign(newProject('free')),width:6,height:5,layers:[layer]};
  const expected = ['......','1.0.1.','011.01','......','.0.1.0'];
  const grid = repeatedGrid(d,layer,transformLayer(layer));
  assert.deepEqual(grid.rows,expected);
  assert.deepEqual(bits(compose(d)),expected.map(s=>s.replaceAll('.','0')));
  const knit = fromComposer('id','Name',d);
  assert.deepEqual(knit.grid.map(row=>row.map(c=>knit.palette[c].hex)),compose(d));
  const ground = {...newLayer(createMotif({...blankGrid(1,1),rows:['1']},'Dot'),0,0),
    repeat:{...rule,gapX:0,gapY:0,style:'straight'}};
  const stack = {...d,layers:[ground,layer]};
  assert.deepEqual(bits(compose(stack)),expected.map(s=>s.replaceAll('.','1')));
  for (let y=0;y<5;y++) for (let x=0;x<6;x++)
    assert.equal(hitLayer(stack,x,y),expected[y][x]==='.' ? ground : layer);
  assert.deepEqual(bits(compose({...d,layers:[{...layer,visible:false}]})),Array(5).fill('000000'));
  assert.equal(layerBounds(d,layer).outside,false);
  assert.throws(()=>compose({...d,layers:[{...layer,repeat:undefined}]}),/Outside/);
  assert.throws(()=>compose({...d,layers:[{...layer,bottom:6,repeat:{...rule,axis:'horizontal'}}]}),/Outside/);
});

test('scarf panels repeat before assembly, including upright neck and mirrored double knitting', () => {
  for (const style of ['straight','staggered','diagonal']) {
    const layers = ['left','neck','right'].map(section=>({...layer,id:section,section,
      repeat:{...rule,style,shift:-2},x:1,bottom:1}));
    const d = {...currentDesign(newProject('scarf')),layers,width:8,height:32,doubleKnit:true,
      layout:{type:'scarf',left:10,neck:11,right:11},yarns:{mc:'#000000',cc:'#FFFFFF'}};
    const neck = bits(composePanel(d,'neck'));
    const rotated = panelCanvas(d,'neck',true);
    assert.deepEqual(bits(compose(rotated)),turnRows(neck,false));
    assert.deepEqual(turnPlacement(rotated.layers[0],d.width,true).repeat,layers[1].repeat);
    assert.deepEqual(bits(compose(d)).slice(11,22),turnRows(neck,false));
    const {chart,counts} = doubleChart(d);
    assert.deepEqual(chart.rows,bits(compose(d)));
    assert.equal(counts[2]+counts[3],0);
  }
});

test('v1–3 remain single placements; v4 keeps one source and one edit across undo, redo and duplication', () => {
  for (const workspace of ['free','scarf']) {
    const p = newProject(workspace);
    const single = {...newLayer(source,0,0),section:workspace==='scarf'?'left':undefined};
    const d = {...currentDesign(p),layers:[single]};
    const saved = updateDesign(p,d);
    assert.equal(reopen(saved).version,workspace==='free'?1:2);
    const v3 = updateDesign(saved,{...d,doubleKnit:true});
    assert.equal(reopen(v3).version,3);
    assert.deepEqual(compose(currentDesign(reopen(v3))),compose(d));
    const repeated = {...d,layers:[{...single,edited:blankGrid(2,2),repeat:rule}]};
    const v4 = updateDesign(v3,repeated);
    assert.equal(v4.version,4);
    assert.equal(currentDesign(reopen(v4)).layers.length,1);
    assert.deepEqual(currentDesign(reopen(v4)).layers[0].source.rows,source.rows);
    assert.deepEqual(currentDesign(reopen(v4)).layers[0].edited.rows,['..','..']);
    const undo = updateDesign(v4,d);
    assert.equal(currentDesign(reopen(undo)).layers[0].repeat,undefined);
    const redo = updateDesign(undo,repeated);
    assert.equal(canonical(redo),canonical(v4));
    const copy = duplicateDesign(redo,'Copy');
    const changed = currentDesign(copy);
    changed.layers[0].repeat.shift=7;
    assert.equal(copy.designs[0].layers[0].repeat.shift,3);
    const after = reopen(updateDesign(copy,{...changed,doubleKnit:true,layers:[single]}));
    assert.equal(after.version,4);
    assert.deepEqual(after.designs[0].layers[0].repeat,rule);
  }
});

test('invalid repeat data and repeat fields in legacy versions cannot enter the renderer', () => {
  const p = newProject('free');
  const project = updateDesign(p,{...currentDesign(p),layers:[layer]});
  for (const version of [1,3,5]) assert.throws(()=>reopen({...project,version}));
  for (const invalid of [null,[],{},...[
    {axis:'x'},{style:'zigzag'},{gapX:-1},{gapY:1.25},{shift:'2'},{shift:4097},{turns:4},
    {group:null},{group:{id:'bad',width:0,height:1}},
  ].map(t=>({...rule,...t}))]) {
    const bad = structuredClone(project);
    currentDesign(bad).layers[0].repeat=invalid;
    assert.throws(()=>readScarf(bad),/repeat/);
  }
});

test('different sized group members keep their margins, layer identity and common period', () => {
  const repeat = {...rule,group:{id:'pair',width:6,height:3}};
  const dot = createMotif({...blankGrid(1,1),rows:['1']},'Dot');
  const p = newProject('free');
  const layers = [{...newLayer(source,0,0),repeat},{...newLayer(dot,4,1),repeat}];
  const saved = updateDesign(p,{...currentDesign(p),width:20,height:8,layers});
  const d = currentDesign(reopen(saved));
  const rows = bits(compose(d));
  assert.equal(rows[6],'10001000001000100000');
  assert.equal(rows[2],'00010001000001000100');
  const copy = currentDesign(reopen(duplicateDesign(saved,'Another')));
  assert.equal(copy.layers[0].repeat.group.id,copy.layers[1].repeat.group.id);
  assert.notEqual(copy.layers[0].repeat.group.id,repeat.group.id);
  assert.deepEqual(compose(copy),compose(d));
  const bad = reopen(saved);
  currentDesign(bad).layers[1].repeat.gapX++;
  assert.throws(()=>reopen(bad),/Inconsistent repeat group/);
  assert.throws(()=>compose({...d,layers:[{...layers[0],width:7}]}),/Larger than the repeat unit/);
});

test('cloud payload and ZIP keep compact rules and relink every conflicting group member',async()=>{
  const p = newProject('free');
  const repeat = {...rule,group:{id:'flags',width:6,height:2}};
  const value = updateDesign(p,{...currentDesign(p),width:10,height:10,
    layers:[{...layer,repeat},{...layer,id:'second',x:2,repeat}]});
  const doc = {kind:'composer',id:value.id,value};
  const motif = {kind:'motif',id:source.id,value:source};
  const {payload} = await encode(value);
  const restored = await decode(doc,JSON.parse(JSON.stringify(payload)),async()=>assert.fail());
  assert.equal(canonical(restored),canonical(value));
  const incoming = await readBackup(await backupArchive([motif,doc]));
  const plan = planRestore([{...motif,value:{...source,name:'different'}}],incoming);
  const [copy,scarf] = plan.additions;
  assert.notEqual(copy.id,source.id);
  assert.deepEqual(currentDesign(scarf.value).layers.map(l=>l.source.id),[copy.id,copy.id]);
  assert.deepEqual(compose(currentDesign(scarf.value)),compose(currentDesign(value)));
  assert.equal(canonical(incoming[1].value),canonical(value));
});
