import test from 'node:test';
import assert from 'node:assert/strict';
import { fromComposer, colorAt, readKnit, NO_STITCH, startRow, currentRow } from '../src/knit.ts';
import { sequence } from '../src/knitSequence.ts';
import { knitRow } from '../src/knitTriangle.ts';
import { deviceRow, reconcile, stageRow, validDevice } from '../src/knitOffline.ts';
import { backupArchive, readBackup } from '../src/backupFormat.ts';
import { moveCopy, paintCells } from '../src/artworkEdits.ts';
import { blankGrid, createMotif } from '../src/motif.ts';
import { newProject, currentDesign, newLayer, compose, updateDesign, projectForComposer } from '../src/scarf.ts';
import { shapeDesign, triangleRows } from '../src/triangle.ts';
import { groupRepeat, defaultRepeat } from '../src/repeatEditing.ts';
import { doubleChart } from '../src/doubleKnitting.ts';

const p=newProject('triangle','Test shawl');
const base=currentDesign(p);
const gauge={stitches:32,rows:40};
const yarns={mc:'#000000',cc:'#FFFFFF'};
function design(fixed='right',doubleKnit=true) {
  const triangle={...base.triangle,fixed,border:1,cord:3,size:'repeats',target:1,unit:137,
    bands:[{id:'tip',name:'시작',rows:4},{id:'body',name:'Main',rows:1},{id:'end',name:'끝',rows:4}]};
  const d=shapeDesign(base,triangle,gauge);
  const layer=x=>({...newLayer(createMotif({...blankGrid(16,2),rows:['0'.repeat(16),'0'.repeat(16)]},'Private source'),x,0),
    repeat:defaultRepeat,bandId:'body'});
  const x=fixed==='right'?42:1;
  const layers=[layer(x),layer(x+16)];
  return {...d,doubleKnit,yarns:{...yarns},layers:groupRepeat(layers,layers,layers[0])};
}
const send=d=>readKnit(JSON.parse(JSON.stringify(fromComposer(p.id,p.name,d))));

test('73 body pairs are read exactly once, split at real group boundaries in either direction',()=>{
  for(const fixed of ['left','right']) {
    const c=send(design(fixed));
    assert.equal(c.version,2);
    assert.equal(c.repeat,null);
    assert.deepEqual(c.triangle.sections.map(s=>s.first),[1,5,280]);
    assert.equal(c.triangle.rows[3].period,undefined);
    assert.equal(c.triangle.rows[279].period,undefined);
    assert.equal(c.triangle.turn,142);
    const guide=sequence(c,141);
    assert.equal(guide.stitches,73);
    assert.equal(guide.inBox,false);
    const {full,period,after,border,cord,leftPart,rightPart}=guide.row;
    assert.deepEqual([full,period.span,after,border,cord,leftPart+rightPart],[2,32,75,2,6,9]);
    assert.deepEqual(guide.runs.map(r=>r.count),fixed==='right'?[9,32,32]:[32,32,9]);
    assert.equal(guide.runs.filter(r=>r.boundary).length,2);
    const marked=sequence(c,141,10);
    assert.equal(marked.runs.filter(r=>r.marker).length,7);
    assert.equal(marked.runs.filter(r=>r.boundary).length,2);
    assert.equal(marked.stitches,73);
    const expanded=sequence(c,141,5,'Expanded');
    assert.equal(expanded.runs.length,73);
    assert.equal(expanded.runs.filter(r=>r.marker).length,14);
    assert.equal(expanded.runs.filter(r=>r.boundary).length,2);
    assert.equal(expanded.groups[0].left,guide.row.from);
    assert.equal(expanded.groups[0].right,guide.row.from+3);
    assert.equal(expanded.groups.at(-1).right,guide.row.to);
    c.meta.direction='left';
    assert.deepEqual(sequence(c,141).runs.map(r=>r.count),guide.runs.map(r=>r.count).reverse());
    assert.deepEqual([140,141,142].map(i=>sequence(c,i).row.delta),[1,0,-1]);
    assert.deepEqual([140,141,142].map(i=>sequence(c,i).stitches),[72,73,71]);
  }
});

test('single and double masks, bodies and both outside faces agree with Composer on every row',()=>{
  for(const fixed of ['right','left']) for(const double of [true,false]) {
    const d=design(fixed,double);
    const rows=triangleRows(d.triangle,d.gauge);
    const front=compose(d);
    const back=double && compose(doubleChart(d).backDesign);
    const c=send(d);
    assert(!JSON.stringify(c).includes('Private source'));
    for(const [i,r] of rows.entries()) {
      const y=d.height-1-i;
      const s=sequence(c,i);
      assert.equal(s.stitches,r.body);
      assert.equal(s.runs.reduce((n,run)=>n+run.count,0),r.body);
      assert.equal(s.row.after,r.after);
      for(let x=0;x<d.width;x++) {
        const outside=x<r.left || x>=r.right;
        assert.equal(c.grid[y][x]===NO_STITCH,outside);
        assert.equal(colorAt(c,y,x,'Side A'),outside?undefined:front[y][x]);
        if (double) assert.equal(colorAt(c,y,d.width-1-x,'Side B'),outside?undefined:back[y][d.width-1-x]);
      }
    }
  }
});

test('overlapping bands use their actual phases, conflicting or moved copies never invent a marker',()=>{
  const d=design();
  const layer={...d.layers[0],repeat:{...defaultRepeat,gapY:-1,style:'staggered',shift:8}};
  const ambiguous=send({...d,layers:[layer]});
  assert.equal(sequence(ambiguous,141).row.period,undefined);
  assert.equal(sequence(ambiguous,141).stitches,73);
  const regular=send({...d,layers:[{...layer,repeat:{...layer.repeat,gapY:0}}]});
  assert.deepEqual([140,142].map(i=>sequence(regular,i).row.period.phase),[10,2]);
  const moved=send(moveCopy(d,{layerId:d.layers[0].id,row:70,col:0},1,1));
  assert.equal(sequence(moved,141).row.period,undefined);
  assert.equal(sequence(moved,143).row.period.span,32);
  const shifted=send({...d,layers:d.layers.map(l=>({...l,x:l.x+5}))});
  const r=knitRow(shifted.triangle,d.width,141);
  assert.deepEqual([r.leftPart,r.full,r.rightPart],[14,1,27]);
});

test('ZIP restore, copy and chart paint, explicit replacement and offline position reconciliation',async()=>{
  const d=design();
  const original=send(d);
  const rows=triangleRows(d.triangle,gauge);
  const id={layerId:d.layers[0].id,row:70,col:0};
  const changed=paintCells(paintCells(d,id,[{x:43,bottom:141}],yarns.cc,rows),
    undefined,[{x:44,bottom:141}],yarns.cc,rows);
  const doc={kind:'composer',id:p.id,value:updateDesign(p,changed)};
  const [restored]=await readBackup(await backupArchive([doc]));
  const next=send(currentDesign(projectForComposer(restored.value)));
  assert.equal(next.meta.sourceKey,original.meta.sourceKey);
  assert.equal(colorAt(original,141,43,'Side A'),yarns.mc);
  assert.equal(colorAt(next,141,43,'Side A'),yarns.cc);
  assert.equal(colorAt(next,141,44,'Side A'),yarns.cc);
  assert.equal(sequence(next,141).stitches,73);
  assert.equal(sequence(next,141).runs.find(r=>r.color===yarns.mc).count,2);
  const item={id:'copy',meta:original.meta,revision:1,positionRevision:3,position:{row:142,chartRevision:1,openedAt:1}};
  next.meta.initialRow=startRow(next.meta,item);
  const replaced={...item,revision:2,meta:next.meta};
  assert.equal(currentRow(replaced),142);
  assert.equal(startRow({...next.meta,height:100},item),1);
  const offline=stageRow(replaced,143,100,'ticket');
  assert(validDevice(offline));
  assert.equal(deviceRow(reconcile(offline,replaced)),143);
  assert.equal(reconcile(offline,{...replaced,revision:3}),'conflict');
  const synced=reconcile(offline,{...replaced,positionRevision:4,position:offline.pending});
  assert.equal(synced.pending,undefined);
  assert.equal(deviceRow(synced),143);
});

test('opening a legacy scarf before sending keeps row 146 plain on both shaping cadences',()=>{
  for (const every of [2,4]) {
    const old=shapeDesign(base,{...base.triangle,size:'repeats',unit:145,target:1,
      increase:{first:1,every,amount:1},alignTurn:undefined},gauge);
    const c=send(currentDesign(projectForComposer(updateDesign(p,old))));
    assert.equal(c.triangle.turn,146);
    assert.deepEqual([144,145,146].map(i=>sequence(c,i).row.delta),[1,0,-1]);
    assert.equal(c.meta.height,291);
  }
});

test('malformed triangle snapshots and negative legacy double cells are rejected',()=>{
  const c=send(design());
  for(const damage of [
    c=>c.version=1,c=>delete c.triangle,c=>c.triangle.rows.pop(),c=>c.triangle.rows[2].delta=-1,
    c=>c.triangle.rows[141].period.span=0,c=>c.triangle.sections[1].first=1,
    c=>c.grid.at(-1)[0]=0,c=>c.grid[141][5]=NO_STITCH,c=>c.grid[12][0]=-2,c=>c.meta.direction='round',
    c=>c.repeat={left:0,right:1,top:0,bottom:1}
  ]) {
    const broken=structuredClone(c);
    damage(broken);
    assert.throws(()=>readKnit(broken));
  }
  const rect=send({...currentDesign(newProject('free')),doubleKnit:true,yarns});
  assert.equal(rect.version,1);
  rect.grid[0][0]=NO_STITCH;
  assert.throws(()=>readKnit(rect));
});
