import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newColorways,readColorways,resizeRows,editRange,deleteBands,moveBands,spans,height,fabricColors,motifColors,chartColors} from '../src/colorways.ts';
import {encode,decode,localCopy,readTrash} from '../src/cloudFormat.ts';
import {backupArchive,readBackup,planRestore} from '../src/backupFormat.ts';

const mc='#101050',cc='#ABCDEF';
function sample() {
  const pattern=['111000','010000','001000','000000','001000','011000',
    '000111','000010','000001','000000','000001','000011'];
  const p=newColorways('Test',pattern,{mc,cc});
  p.ways[0].interval=6;
  p.ways[0]=resizeRows(p.ways[0],120);
  return p;
}

test('6-row bands follow a continuous 12-row motif through a custom 8-row band',()=>{
  const p=sample();
  const w=editRange(p.ways[0],2,2,{length:8,cc:'#AF9600'});
  assert.equal(w.bands.length,20);
  assert.deepEqual(spans(w).slice(2,4),[{start:12,end:20},{start:20,end:26}]);
  const {colorAt}=fabricColors(p,w);
  for(let y=0;y<122;y++)for(let x=0;x<w.width;x++){
    const contrast=y>=12 && y<20?'#AF9600':cc;
    assert.equal(colorAt(x,y),p.pattern[y%12][x%6]==='1'?contrast:mc);
  }
  assert.equal(height(editRange(w,2,2,{length:undefined})),120);
});

test('range only touches specified roles and copy keeps its own size and overrides',()=>{
  const p=sample();
  const copy=resizeRows(p.ways[0],138);
  const blue=editRange(editRange(copy,0,5,{mc:'#0000FF'}),2,2,{cc:'#FFFFFF'});
  assert.equal(blue.bands.length,23);
  assert.equal(blue.bands[5].mc,'#0000FF');
  assert.equal(blue.bands[6].mc,mc);
  assert.equal(blue.bands[2].cc,'#FFFFFF');
  assert.equal(blue.bands[1].cc,cc);
  assert.equal(copy.bands[2].cc,cc);
  assert.equal(p.ways[0].bands.length,20);
  const clipped=resizeRows(blue,62);
  assert.equal(height(clipped),62);
  assert.equal(clipped.bands.at(-1).length,2);
  assert.equal(height(resizeRows(clipped,67)),67);
});

test('deleting a range removes only its rows and preserves the remaining band records',()=>{
  const w=editRange(sample().ways[0],3,3,{length:8,mc:'#876543'});
  const result=deleteBands(w,2,4);
  assert.equal(height(result),height(w)-20);
  assert.equal(result.bands.length,17);
  assert.equal(result.bands[1],w.bands[1]);
  assert.equal(result.bands[2],w.bands[5]);
  assert.deepEqual(spans(result)[2],{start:12,end:18});
  assert.equal(w.bands[3].length,8);
  assert.equal(deleteBands(w,0,0).bands[0],w.bands[1]);
  assert.equal(deleteBands(w,19,19).bands.at(-1),w.bands[18]);
});

test('deleting bands keeps a valid nonempty colorway',()=>{
  const w=sample().ways[0];
  for(const args of [[0,19],[-1,0],[2,20],[3,2],[0,1.5]]) assert.equal(deleteBands(w,...args),w);
  const one=deleteBands(w,1,19);
  assert.equal(one.bands.length,1);
  assert.equal(deleteBands(one,0,0),one);
});

test('move an added band from 24 to 7 with both colors and custom length',()=>{
  const p=sample();
  const w=editRange(resizeRows(p.ways[0],144),23,23,{mc:'#123456',cc:'#FEDCBA',length:8});
  const moved=moveBands(w,23,23,6);
  assert.equal(moved.bands[6],w.bands[23]);
  assert.equal(moved.bands[7],w.bands[6]);
  assert.deepEqual(spans(moved).slice(6,8),[{start:36,end:44},{start:44,end:50}]);
  assert.equal(height(moved),height(w));
  assert.deepEqual(moveBands(moved,6,6,23),w);
  assert.equal(w.bands[6].length,undefined);
  assert.equal(height(p.ways[0]),120);
  const fabric=fabricColors(p,moved);
  assert.equal(fabric.colorAt(0,36),'#FEDCBA');
  assert.equal(fabric.colorAt(0,44),mc);
});

test('range moves preserve order in both directions and stop at the edges',()=>{
  const w=resizeRows(sample().ways[0],30);
  const [a,b,c,d,e]=w.bands;
  const down=moveBands(w,1,3,2);
  assert.deepEqual(down.bands.map(band=>w.bands.indexOf(band)),[0,4,1,2,3]);
  const up=moveBands(down,2,4,0);
  [b,c,d,a,e].forEach((band,i)=>assert.equal(up.bands[i],band));
  for(const args of [[0,1,-1],[2,4,3],[0,4,1],[3,2,0],[2,3,2],[1,2,1.5]])
    assert.equal(moveBands(w,...args),w);
});

test('stagger, offsets, negative wrapping and gauge are independent of the band index',()=>{
  const p=sample();
  p.startX=-1;p.startY=1;p.stagger=3;
  const {colorAt}=fabricColors(p,p.ways[0]);
  assert.equal(colorAt(2,0),cc);
  assert.equal(colorAt(1,11),mc);
  assert.equal(colorAt(4,11),cc);
  assert.equal(colorAt(4,23),mc);
  const changed=fabricColors({...p,direction:'bottom-up',gauge:{stitches:40,rows:50}},p.ways[0]);
  assert.equal(changed.colorAt(4,11),cc);
});
test('motif transparency and inclusive Recolor repeat use current palette without touching source',()=>{
  assert.deepEqual(motifColors({rows:['.10'],palette:[mc,cc]}),[['',cc,mc]]);
  const cell={sourceColor:mc,groupId:'x'};
  const chart={rows:2,cols:3,repeat:{left:1,right:2,top:1,bottom:1},cells:[[cell,cell,cell],[cell,cell,{...cell,noStitch:true}]]};
  assert.deepEqual(chartColors(chart,[{id:'x',color:cc}]),[[cc,'']]);
  assert.deepEqual(chartColors({...chart,repeat:{...chart.repeat,right:3}},[]),[]);
  assert.equal(cell.sourceColor,mc);
});

test('malformed colorways cannot enter storage or cloud',()=>{
  const p=sample();
  for(const bad of [{pattern:['.']},{pattern:['01','1']},{active:1},{ways:[]},{startX:1.2},
    {ways:[{...p.ways[0],interval:1024}]},{ways:[editRange(p.ways[0],1,1,{mc:'blue'})]}])
    assert.throws(()=>readColorways({...p,...bad}));
});

test('wire, conflict copies, trash and whole ZIP preserve all colorways',async()=>{
  const p=sample();
  p.ways.push({...resizeRows(p.ways[0],138),name:'Blue'});
  p.active=1;
  const key={kind:'colorways',id:p.id};
  const {payload}=await encode(p);
  const clone=await decode(key,JSON.parse(JSON.stringify(payload)),()=>assert.fail());
  assert.deepEqual(clone,p);
  assert.equal(localCopy(p).kind,'colorways');
  const entry={...key,value:p};
  const archive=await readBackup(await backupArchive([entry]));
  assert.deepEqual(archive,[entry]);
  const conflict=planRestore([{...key,value:{...p,name:'different'}}],archive);
  assert.equal(conflict.additions[0].kind,'colorways');
  assert.notEqual(conflict.additions[0].id,p.id);
  const deleted={...key,value:null,trash:readTrash(key,{project:p,savedAt:Date.now()})};
  assert.deepEqual(await readBackup(await backupArchive([deleted])),[deleted]);
});
