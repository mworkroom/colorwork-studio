import assert from 'node:assert/strict';
import test from 'node:test';
import { fromComposer, fromMotif, knitCount, NO_STITCH } from '../src/knit.ts';
import { createMotif, blankGrid } from '../src/motif.ts';
import { newLayer, newProject } from '../src/scarf.ts';
import { sequence, readsFromRight, yarnInk } from '../src/knitSequence.ts';
import { validRepeats, viewOptions } from '../src/knitView.ts';

function chart(...rows) {
  return fromMotif({rows,name:'Yoke',id:'a',palette:['#ffffff','#000000','#017271','#FFFFFF']});
}

test('Yoke reads just one set from the right, without merging the two white ends', () => {
  const yoke = chart('220001111111100111000022');
  yoke.repeat = {left:2,right:21,top:0,bottom:0};
  const {inBox,runs,stitches} = sequence(yoke,0);
  assert.ok(inBox);
  assert.deepEqual(runs.map(r=>r.count),[4,3,2,8,3]);
  assert.deepEqual(runs.map(r=>r.color),['#FFFFFF','#000000','#FFFFFF','#000000','#FFFFFF']);
  assert.equal(stitches,20);
  assert.equal(stitches*12,240);
});

test('Flat work alternates by actual grid row, even with a step of two and non-default numbering', () => {
  const flat = chart('1200','1200','1200');
  Object.assign(flat.meta,{first:21,step:2,direction:'right'});
  const colors = n => sequence(flat,n).runs.map(r=>r.color);
  assert.deepEqual(colors(0),['#FFFFFF','#017271','#000000']);
  assert.deepEqual(colors(1),['#000000','#017271','#FFFFFF']);
  assert.deepEqual(colors(2),colors(0));
  flat.meta.direction = 'left';
  assert.equal(colors(0)[0],'#000000');
  assert.equal(colors(1)[0],'#FFFFFF');
  assert.ok(readsFromRight('round',1));
  assert.equal(readsFromRight('left',0),false);
});

test('Only rows inside the inclusive vertical repeat range use its boundaries', () => {
  const c = chart('11111','11111','11111','11111');
  c.repeat = {left:1,right:3,top:1,bottom:2};
  assert.deepEqual([0,1,2,3].map(n=>sequence(c,n).stitches),[5,3,3,5]);
  assert.equal(sequence(c,3).inBox,false);
});

test('Every symbol stands alone and produces one stitch, No Stitch and transparency produce none', () => {
  const c = chart('000000000003');
  c.grid[0][9] = NO_STITCH;
  const symbols = ['M1L','M1R','M1','YO','SSK','K2tog'];
  symbols.forEach((kind,i)=>{c.symbols[7-i]=kind});
  const {runs,stitches} = sequence(c,0);
  assert.deepEqual(runs.map(r=>r.symbol ?? r.count),[3,...symbols,2]);
  assert.equal(stitches,11);
  assert.equal(sequence(chart('.0.1.'),0).stitches,2);
  assert.deepEqual(sequence(chart('...'),0).runs,[]);
});

function combined(rows,customBack) {
  const project = newProject('canvas','Scarf');
  const grid = {...blankGrid(rows[0].length,rows.length),rows};
  const layer = newLayer(createMotif(grid,'Scarf'),0,0);
  if (customBack) Object.assign(layer,{backMode:'Custom',customBack});
  return fromComposer(project.id,project.name,{
    ...project.designs[0],width:grid.width,height:grid.height,layers:[layer],
    doubleKnit:true,yarns:{mc:'#000000',cc:'#FFFFFF'},
  });
}

test('Combined reads each chart row once and counts one pair per square', () => {
  const c = combined(['11001100','01100110']);
  const black = count => ({color:'#000000',count});
  const white = count => ({color:'#FFFFFF',count});
  const first = sequence(c,0), second = sequence(c,1);
  assert.deepEqual(first.runs,[black(1),white(2),black(2),white(2),black(1)]);
  assert.deepEqual(second.runs,[black(2),white(2),black(2),white(2)]);
  for (const row of [first,second]) assert.equal(knitCount(row.stitches,row.double,true),'8 pairs');
});

test('Flat Combined swaps mixed pairs on WS without reversing the row twice or changing the chart', () => {
  const c = combined(['0110','0110'],['1010','1010']);
  const colors = ['#000000','#FFFFFF','#ED999F','#708336'];
  const back = [colors[1],colors[0],colors[2],colors[3]];
  const order = i => sequence(c,i).runs.map(r=>r.color);
  assert.deepEqual(order(0),[...colors].reverse());
  assert.deepEqual(order(1),back);
  c.meta.direction = 'left';
  assert.deepEqual(order(0),colors);
  assert.deepEqual(order(1),[...back].reverse());
  c.meta.direction = 'round';
  assert.deepEqual(order(1),[...colors].reverse());
  assert.deepEqual(c.grid,[[0,1,2,3],[0,1,2,3]]);
});

function groups(guide) {
  const counts = [0];
  for (const run of guide.runs) {
    if (run.marker) counts.push(0);
    counts[counts.length-1] += run.count;
  }
  return counts;
}

test('Row 12 of 48 pairs starts with eight from the left, splitting pink across the first marker',()=>{
  const c = combined(Array(12).fill('0'.repeat(48)));
  c.grid[0].splice(0,12,0,0,1,0,0,0,1,2,2,2,3,3);
  const plain = sequence(c,11);
  assert.deepEqual(plain.runs.slice(0,6).map(r=>[r.color,r.count]),[
    ['#FFFFFF',2],['#000000',1],['#FFFFFF',3],['#000000',1],['#ED999F',3],['#708336',2],
  ]);
  assert.deepEqual(groups(plain),[48]);
  const marked = sequence(c,11,10);
  assert.deepEqual(groups(marked),[8,10,10,10,10]);
  assert.deepEqual(marked.runs.slice(4,6),[
    {color:'#ED999F',count:1},{color:'#ED999F',count:2,marker:true},
  ]);
  assert.deepEqual(groups(sequence(c,10,10)),[10,10,10,10,8]);
  assert.equal(marked.stitches,48);
  c.palette[0].hex='#163e46';
  c.palette[1].hex='#eff0d4';
  assert.deepEqual(sequence(c,11).runs.slice(0,2).map(r=>r.color),['#EFF0D4','#163E46']);
});

test('Markers count actual worked stitches inside one repeat and preserve symbol boundaries',()=>{
  const c = chart('1'+'.'+'0'.repeat(21)+'1');
  c.repeat={left:1,right:22,top:0,bottom:0};
  c.grid[0][17]=NO_STITCH;
  c.symbols[11]='SSK';
  const guide=sequence(c,0,10);
  assert.equal(guide.stitches,20);
  assert.deepEqual(groups(guide),[10,10]);
  assert.deepEqual(guide.runs.map(r=>r.symbol ?? r.count),[10,'SSK',9]);
  assert.equal(guide.runs[1].marker,true);
  assert.deepEqual(sequence(chart('00'),0,10).runs,sequence(chart('00'),0).runs);
  assert.deepEqual(sequence(chart('...'),0,10).runs,[]);
  const byFive=sequence(c,0,5,'Expanded');
  assert.equal(byFive.expanded,false);
  assert.deepEqual(groups(byFive),[5,5,5,5]);
  assert.equal(byFive.runs[2].symbol,'SSK');
  assert.equal(byFive.runs[2].marker,true);
});

test('Auto expands the entire worked span for even a single same-yarn pair, never by palette size',()=>{
  const c=combined(['0'.repeat(12),'0'.repeat(12)]);
  const normal=sequence(c,0,5,'Auto');
  assert.equal(normal.expanded,false);
  assert.deepEqual(groups(normal),[5,5,2]);
  assert.equal(sequence(c,0,0,'Expanded').runs.length,12);
  for (const code of [2,3]) {
    c.grid[1][0]=code;
    const expanded=sequence(c,0,5,'Auto');
    assert.equal(expanded.expanded,true);
    assert.ok(expanded.runs.every(r=>r.purl && r.count===1));
    assert.deepEqual(groups(expanded),[5,5,2]);
    assert.equal(expanded.stitches,12);
    assert.equal(sequence(c,0,5,'Combined').expanded,false);
  }
  c.repeat={left:1,right:11,top:1,bottom:1};
  assert.equal(sequence(c,0,5,'Auto').expanded,false);
  c.grid[1][2]=NO_STITCH;
  c.grid[1][3]=2;
  assert.deepEqual(groups(sequence(c,0,5,'Auto')),[5,5]);
  assert.equal(sequence(c,1,5,'Auto').expanded,false);
});

test('Expanded pairs follow the actual yarns and working side without a second reversal',()=>{
  const c=combined(['0110','0110'],['1010','1010']);
  c.yarns={mc:'#123456',cc:'#F3E2D1'};
  const order=i=>sequence(c,i,5,'Auto').runs.map(r=>[r.color,r.purl]);
  const {mc,cc}=c.yarns;
  assert.deepEqual(order(0),[[mc,mc],[cc,cc],[cc,mc],[mc,cc]]);
  assert.deepEqual(order(1),[[cc,mc],[mc,cc],[cc,cc],[mc,mc]]);
  c.meta.direction='left';
  assert.deepEqual(order(1),[[mc,mc],[cc,cc],[mc,cc],[cc,mc]]);
  c.meta.direction='round';
  assert.deepEqual(order(1),order(0));
});

test('48-pair return row starts with three pairs and preserves the five-pair example',()=>{
  const c=combined(['0'.repeat(48),'0'.repeat(48)]);
  c.grid[0].splice(3,5,1,1,3,2,0);
  const guide=sequence(c,1,5,'Auto');
  assert.deepEqual(groups(guide),[3,5,5,5,5,5,5,5,5,5]);
  assert.deepEqual(guide.runs.slice(3,8).flatMap(r=>[r.color,r.purl]),
    [...'0101001110'].map(n=>n==='0'?'#000000':'#FFFFFF'));
  assert.deepEqual(groups(sequence(c,0,5,'Expanded')),[5,5,5,5,5,5,5,5,5,3]);
});

test('Row 22 groups have distinct guide spans and chart edges in working order',()=>{
  const c=combined(Array(22).fill('0'.repeat(48)));
  const line='001'+'0'.repeat(19)+'1111'+'0'.repeat(19)+'100';
  c.grid[0]=Array.from(line,Number);
  const row=sequence(c,21,10,'Auto');
  assert.deepEqual(row.runs.map(r=>r.count),[2,1,5,10,4,4,2,10,7,1,2]);
  assert.deepEqual(row.groups,[
    {number:1,start:0,end:3,left:0,right:8},
    {number:2,start:3,end:4,left:8,right:18},
    {number:3,start:4,end:7,left:18,right:28},
    {number:4,start:7,end:8,left:28,right:38},
    {number:5,start:8,end:11,left:38,right:48},
  ]);
  const reverse=sequence(c,20,10,'Expanded').groups;
  assert.deepEqual(reverse[0],{number:1,start:0,end:10,left:38,right:48});
  assert.deepEqual(reverse.at(-1),{number:5,start:40,end:48,left:0,right:8});
  assert.deepEqual(sequence(c,21,0).groups,[]);
});

test('Group lines use worked chart columns inside a repeat and skip empty edges',()=>{
  const c=chart('1.00.000000.1');
  c.repeat={left:1,right:11,top:0,bottom:0};
  c.grid[0][7]=NO_STITCH;
  const guide=sequence(c,0,5);
  assert.deepEqual(guide.groups,[
    {number:1,start:0,end:1,left:5,right:11},
    {number:2,start:1,end:2,left:2,right:4},
  ]);
  assert.deepEqual(sequence(chart('...'),0,5).groups,[]);
});

test('Color contrast works for light and dark yarns', () => {
  assert.equal(yarnInk('#FFFFFF'),'#000000');
  assert.equal(yarnInk('#000000'),'#ffffff');
  assert.equal(yarnInk('#00FF00'),'#000000');
  assert.equal(yarnInk('#0000ff'),'#ffffff');
});

test('Repeat count safely defaults on older settings and rejects invalid multipliers', () => {
  for (const repeats of [undefined,0,-1,2.5,Infinity,Number.MAX_SAFE_INTEGER,'12']) {
    assert.equal(validRepeats(repeats),false);
    assert.equal(viewOptions({repeats},24).repeats,1);
  }
  assert.equal(viewOptions({repeats:12},24).repeats,12);
});
