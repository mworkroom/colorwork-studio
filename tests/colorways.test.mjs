import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newColorways,readColorways,resizeRows,editRange,deleteBands,moveBands,spans,height,fabricColors,motifColors,chartColors} from '../src/colorways.ts';
import {encode,decode,localCopy,readTrash} from '../src/cloudFormat.ts';
import {backupArchive,readBackup,planRestore} from '../src/backupFormat.ts';
import {garmentSize,initialGarment,trims} from '../src/garment.ts';
import {yarnRows} from '../src/yarn.ts';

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
  p.ways[1].garment={...initialGarment(p.ways[1],'sweater'),cuffs:'#FDCABB',sleeveRows:115};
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

test('legacy rectangles, vest trim colors and hiding the mask preserve the same repeat and band data',()=>{
  const p=sample(),w=p.ways[0];
  const saved=structuredClone(p);
  const original=garmentSize(w,height(w));
  assert.equal(readColorways(p).ways[0].garment,undefined);
  const garment={...initialGarment(w,'vest'),neck:'#000011',arms:'#ABCDEF',hemRows:0};
  const vest={...w,garment};
  assert.equal(garment.neckline,'v');
  assert.deepEqual(trims(garment).map(t=>[t.name,t.hex]),[['Neck','#000011'],['Armholes','#ABCDEF']]);
  assert.equal(garmentSize(vest,120).sleeve,0);
  const off={...vest,garment:{...garment,shape:'rectangle'}};
  assert.deepEqual(garmentSize(off,120),original);
  assert.deepEqual(trims(off.garment),[]);
  assert.deepEqual(p,saved);
  assert.deepEqual(moveBands(vest,2,3,1).garment,garment);
  assert.deepEqual(readColorways({...p,ways:[off]}).ways[0].garment.arms,'#ABCDEF');
});

test('sleeve length follows the body or stays fixed, with a lower bound below the armhole',()=>{
  const w=sample().ways[0];
  const garment=initialGarment(w,'sweater');
  assert.equal(garmentSize({...w,garment},120).sleeve,120);
  const fixed={...w,garment:{...garment,sleeveRows:106}};
  assert.equal(garmentSize(fixed,138).sleeve,106);
  assert.equal(garmentSize(fixed,138).body,148);
  const tiny={...fixed,garment:{...garment,sleeveRows:5}};
  assert.equal(garmentSize(tiny,120).sleeve,46);
  assert.equal(garmentSize(tiny,1).sleeve,5);
  assert.equal(garmentSize(tiny,1).rows,15);
});

test('first band only raises the neckline and shoulder without moving the repeat in a Spot chart',()=>{
  const w={...resizeRows(sample().ways[0],138),width:102};
  const ratio=22/26;
  const g={...initialGarment(w,'sweater'),depth:5};
  assert.equal(garmentSize({...w,garment:g},138,ratio).top,0);
  for(const first of [1,6,9,15])for(const depth of [5,13,28,50])for(const edging of [0,3,6]){
    const way=editRange(w,0,0,{length:first});
    const saved=structuredClone(way);
    const garment={...g,depth,edging,firstBandOnly:true};
    const size=garmentSize({...way,garment},height(way),ratio);
    assert.ok(size.depth+size.edge-size.top<=first/2+1e-6);
    assert.ok(size.slope-size.top<=first/4+1e-6);
    assert.equal(size.rows,size.top+height(way)+g.hemRows);
    assert.deepEqual(way,saved);
    assert.equal(garmentSize({...way,garment:{...garment,shape:'rectangle'}},height(way),ratio).top,0);
  }
});

test('auto arm length matches the finished hem including cuffs and honors fixed rows',()=>{
  const w=sample().ways[0];
  const g={...initialGarment(w,'sweater'),hemRows:16,cuffRows:8,firstBandOnly:true};
  for(const total of [120,138,146]){
    const auto=garmentSize({...w,garment:g},total);
    assert.equal(auto.sleeve+g.cuffRows,auto.body);
    const longer=garmentSize({...w,garment:{...g,sleeveRows:165}},total);
    assert.equal(longer.sleeve,165);
    assert.equal(longer.rows,173+longer.top);
  }
  assert.equal(garmentSize({...w,garment:g},1024).sleeve,1024);
});

test('longer sleeves continue the motif with the final mix without adding bands or overwriting yarn notes',()=>{
  const p=sample();
  const w=editRange(p.ways[0],19,19,{mc:'#EFEFEF',cc:'#304050',length:9,
    yarn:{mix:{mcBase:{name:'Wool',id:'w',hex:'#EFEFEF',strands:4}},memo:'use again'}});
  const before=structuredClone(w), original=yarnRows(w);
  const shaped={...w,garment:{...initialGarment(w,'sweater'),sleeveRows:150}};
  const size=garmentSize(shaped,height(shaped));
  assert.equal(size.rows,160);
  const fabric=fabricColors(p,shaped,size.sleeve);
  assert.equal(fabric.height,150);
  assert.equal(fabric.colorAt(0,120),'#304050');
  assert.equal(fabric.colorAt(0,132),'#304050');
  assert.equal(fabric.colorAt(0,133),'#EFEFEF');
  assert.equal(fabricColors(p,shaped,80).height,123);
  assert.deepEqual(yarnRows(shaped),original);
  assert.deepEqual(w,before);
});

test('invalid garment settings are rejected on project read',()=>{
  const p=sample(),w=p.ways[0],g=initialGarment(w,'vest');
  for(const patch of [{shape:'other'},{neckline:'x'},{firstBandOnly:'true'},{depth:51},{armhole:-1},{shoulders:101},
    {edging:NaN},{sleeveRows:0},{sleeveRows:1025},{hemRows:1.5},{cuffRows:-1},{neck:'#XYZ'},{arms:'red'}]){
    assert.throws(()=>readColorways({...p,ways:[{...w,garment:{...g,...patch}}]}));
  }
});
