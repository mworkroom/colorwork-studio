import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankYoke,newYoke,readYoke,topDownCopy,yokeRows,fromYoke} from '../src/yoke.ts';
import {sequence} from '../src/knitSequence.ts';
import {readKnit,startRow,NO_STITCH} from '../src/knit.ts';
import {readProjectFile,projectType} from '../src/projects.ts';
import {backupArchive,readBackup} from '../src/backupFormat.ts';
import {normalize,sourceKind,encode,decode,localCopy} from '../src/cloudFormat.ts';

function fixture(){
  // A one-column margin on both sides is deliberately outside the repeat.
  const src=blankYoke(10,8);
  src.chart.sourceImage='data:image/png;base64,AAAA';
  src.chart.repeat={top:1,bottom:6,left:1,right:8};
  for(let y=1;y<=6;y++){
    const row=src.chart.cells[y],end=y+2;
    for(let x=end+1;x<=8;x++)row[x].noStitch=true;
    if(y<6)row[end].symbol='K2tog';
    if(y>=2)row[4].groupId=src.palette[2].id;
  }
  return src;
}

test('Yoke preserves the Recolor source, excludes margins and counts a new stitch once in its own color',()=>{
  const src=fixture(),before=structuredClone(src);
  const p=newYoke('Study',src,36);
  p.castOn=80;
  assert.ok(!('sourceImage' in p.chart));
  const source=structuredClone(p);
  const down=topDownCopy(p);
  assert.notEqual(p.id,down.id);
  assert.equal(down.castOn,80);
  const {work,issues}=yokeRows(down);
  assert.deepEqual(issues,[]);
  assert.deepEqual(work.map(r=>r.total),[108,144,180,216,252,288]);
  assert.deepEqual(work.map(r=>r.source),[7,6,5,4,3,2]);
  assert.deepEqual(work.map(r=>r.number),[1,2,3,4,5,6]);
  assert.equal(down.chart.cells[1][3].symbol,null);
  assert.equal(down.chart.cells[2][4].symbol,'M1');
  assert.equal(down.chart.cells[2][4].groupId,p.palette[2].id);
  down.palette[2].color='#000000';
  assert.deepEqual(src,before);
  assert.deepEqual(p,source);
});

test('Knit keeps a separate round snapshot, color sequence, printed columns and fixed repeats',()=>{
  const p=newYoke('Study',fixture(),36);
  const up=readKnit(fromYoke(p));
  assert.equal(sequence(up,0).stitches,8);
  const down=topDownCopy(p);
  const copy=readKnit(JSON.parse(JSON.stringify(fromYoke(down))));
  assert.deepEqual(copy.columns,[9,8,7,6,5,4,3,2]);
  assert.equal(copy.grid.at(-1)[3],NO_STITCH);
  assert.deepEqual(copy.meta.yoke,{direction:'top-down',repeats:36});
  assert.equal(copy.meta.direction,'round');
  assert.equal(sequence(copy,0).stitches,3);
  assert.equal(sequence(copy,1).stitches,4);
  assert.deepEqual(sequence(copy,1).runs[0],{count:1,symbol:'M',color:down.palette[2].color});
  down.chart.cells[2][4].symbol=null;
  down.palette[2].color='#000000';
  down.repeats=5;
  assert.equal(sequence(copy,1).runs[0].symbol,'M');
  assert.equal(sequence(copy,1).runs[0].color,p.palette[2].color);
  assert.equal(copy.meta.yoke.repeats,36);
  assert.equal(startRow(copy.meta,{meta:copy.meta,revision:1,position:{row:4,chartRevision:1}}),4);
  assert.throws(()=>readKnit({...copy,repeat:null}));
  assert.throws(()=>readKnit({...copy,meta:{...copy.meta,direction:'right'}}));
});

test('Omissions are reversible and a missing increase or uncertain cell blocks sending',()=>{
  const p=topDownCopy(newYoke('Study',fixture(),36));
  const before=structuredClone(p.chart);
  p.omitted=[2];
  assert.equal(yokeRows(p).issues[0].y,3);
  assert.throws(()=>fromYoke(p));
  p.omitted=[];
  assert.deepEqual(before,p.chart);
  assert.equal(fromYoke(p).meta.height,6);
  p.chart.cells[1][8].uncertain=true;
  assert.throws(()=>fromYoke(p));
  const simple=newYoke('Plain',blankYoke(4,5),10);
  simple.omitted=[1,2];
  assert.equal(fromYoke(simple).meta.height,3);
  assert.deepEqual(yokeRows(simple).work.map(r=>r.source),[1,2,5]);
  simple.omitted=[0,1,2,3,4];
  assert.throws(()=>fromYoke(simple));
});

test('Ambiguous alignment and a changed result color require manual review',()=>{
  const p=newYoke('Study',fixture(),36);
  p.chart.cells[1][3].groupId=p.palette[1].id;
  p.chart.cells[2][4].symbol=null;
  const down=topDownCopy(p);
  assert.equal(down.chart.cells[2][4].uncertain,true);
  assert.equal(down.chart.cells[3][5].uncertain,true);
  assert.throws(()=>fromYoke(down));
  const shifted=newYoke('Shift',blankYoke(4,2),8);
  shifted.chart.cells[0][3].noStitch=true;
  shifted.chart.cells[1][0].noStitch=true;
  assert.throws(()=>fromYoke(topDownCopy(shifted)));
});

test('Unconfirmed repeats cannot convert or send. Neck below flips rows and bounds without mirroring columns',()=>{
  const src=fixture();
  src.chart.repeat=null;
  const missing=newYoke('No repeat',src,3);
  assert.throws(()=>topDownCopy(missing));
  assert.throws(()=>fromYoke(missing));
  src.chart.repeat={top:0,bottom:4,left:2,right:7};
  const p=newYoke('Top down',src,3,'top-down',true);
  assert.deepEqual(p.chart.cells[6],src.chart.cells[1]);
  assert.deepEqual(p.chart.repeat,{top:3,bottom:7,left:2,right:7});
  assert.deepEqual(yokeRows(p).work.map(r=>r.source),[4,5,6,7,8]);
});

test('Yoke project JSON, cloud, conflict copy, deletion and archive restore use the same validated format',async()=>{
  const p=newYoke('Study',fixture(),36);
  const key={kind:'colorways',id:p.id};
  const imported=readProjectFile(p,[]);
  assert.equal(projectType(imported),'yoke');
  assert.notEqual(imported.id,p.id);
  assert.equal(sourceKind(p),key.kind);
  assert.equal(localCopy(p).kind,key.kind);
  const {payload}=await encode(normalize(key,p));
  assert.deepEqual(await decode(key,payload),p);
  for(const entry of [{...key,value:p},{...key,value:null,trash:{savedAt:15,project:p}}]){
    assert.deepEqual(await readBackup(await backupArchive([entry])),[entry]);
  }
  for(const bad of [{omitted:[1,1]},{omitted:[8]},{repeats:0},{repeats:1.1},{chart:fixture().chart},
    {direction:'left'},{gauge:{stitches:0,rows:18}},{castOn:-1},{chart:{...p.chart,repeat:{...p.chart.repeat,right:10}}}]){
    assert.throws(()=>readYoke({...p,...bad}));
  }
});
