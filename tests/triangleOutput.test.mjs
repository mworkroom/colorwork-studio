import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif, CLEAR } from '../src/motif.ts';
import { changeYarn, compose, currentDesign, newLayer, newProject, readScarf, updateDesign } from '../src/scarf.ts';
import { shapeDesign, triangleRows } from '../src/triangle.ts';
import { doubleChart, pairs } from '../src/doubleKnitting.ts';
import { checkClipping } from '../src/clipCheck.ts';
import { designImage, imageSize } from '../src/designImage.ts';
import { chartPixels, pageSections, paintPage, pdfDocument } from '../src/scarfPdf.ts';
import { defaults } from '../src/pdfLayout.ts';

const project=newProject('triangle');
const original=currentDesign(project);
const mc='#14243C',cc='#FFEAC6',yarns={mc,cc};
const motif=createMotif({width:5,height:4,rows:['0....','0.00.','00..0','0...0'],palette:[cc]},'Branch');
const layer={...newLayer(motif,12,18),bandId:'body',repeat:{axis:'both',style:'diagonal',shift:-2,gapX:1,gapY:2},
  copyEdits:{'0,-1':{dx:1,dy:1,cells:{'1,0':cc,'0,1':CLEAR}}},
  protection:{kind:'area',cells:['0,0','1,0','4,2']}};
const shaped=shapeDesign(original,{...original.triangle,start:6,end:6,target:18,border:1,cord:2,
  bands:[{id:'tip',name:'시작',rows:8},...original.triangle.bands]},{stitches:32,rows:40});
const design={...shaped,doubleKnit:true,background:mc,yarns,layers:[layer],chartEdits:{'3,23':cc,'2,24':cc}};
const saved=d=>readScarf(JSON.parse(JSON.stringify(updateDesign(project,d))));
const face=(d,chart)=>chartPixels(saved(d),chart).pixels;

test('all rows pair physical cells across left and right slopes, no stitch, borders and turn',()=>{
  for (const fixed of ['left','right']) for (const every of [2,4]) {
    const d=shapeDesign(design,{...design.triangle,fixed,increase:{first:1,every,amount:1}},design.gauge);
    const {chart,backDesign,counts}=doubleChart(d);
    const a=compose(d),b=compose(backDesign);
    assert.notEqual(backDesign.triangle.fixed,fixed);
    assert.deepEqual(face(d,'front'),a);
    assert.deepEqual(face(d,'back'),b);
    assert.equal(counts[2]+counts[3],0);
    const rows=triangleRows(d.triangle,d.gauge);
    assert.equal(counts.reduce((x,y)=>x+y),rows.reduce((s,r)=>s+r.body,0));
    for(const r of rows) for(let x=0;x<d.width;x++) {
      const i=d.height-r.row, opposite=d.width-1-x;
      const code=chart.rows[i][x];
      if (x<r.left || x>=r.right) {
        assert.deepEqual([a[i][x],b[i][opposite],code],[CLEAR,CLEAR,CLEAR]);
      } else {
        const pair=pairs[+code];
        assert.equal(a[i][x],yarns[pair.front.toLowerCase()]);
        assert.equal(b[i][opposite],yarns[pair.back.toLowerCase()]);
      }
    }
  }
});

test('local edits, protections and signed repeat identities mirror once with their motif',()=>{
  const {backDesign:b}=doubleChart(design);
  const back=b.layers[0];
  assert.deepEqual(back.copyEdits['0,1'],{dx:-1,dy:1,cells:{'3,0':mc,'4,1':CLEAR}});
  assert.equal(back.repeat.shift,2);
  assert.deepEqual(back.protection.cells,['4,0','3,0','0,2']);
  assert.equal(b.chartEdits['3,23'],mc);
  const aCheck=checkClipping(design,layer.id),bCheck=checkClipping(b,layer.id);
  for(const key of ['edge','section','reserved','cut','checked','margin']) assert.equal(aCheck[key],bCheck[key]);
  const renamed=changeYarn(design,yarns,'cc','#00FF00',true);
  assert.equal(renamed.chartEdits['3,23'],'#00FF00');
  assert.equal(renamed.layers[0].copyEdits['0,-1'].cells['1,0'],'#00FF00');
  assert.deepEqual(doubleChart(renamed).chart.rows,doubleChart(design).chart.rows);
  assert.equal(design.chartEdits['3,23'],cc);
});

test('a custom reverse retains its own drawing when a copy moves and preserves front-only paint',()=>{
  const customBack=['....1','..1..','11...','...11'];
  for (const backMode of ['Readable','Identical','Adaptive Outline','Custom']) {
    const d=currentDesign(saved({...design,layers:[{...layer,backMode,customBack}]}));
    const {backDesign,counts}=doubleChart(d);
    const l=backDesign.layers[0],e=l.copyEdits['0,1'];
    assert.equal(e.dx,-1);
    assert(counts[2]+counts[3]>0);
    if(backMode==='Custom') {
      assert.deepEqual(l.edited.rows,customBack);
      assert.deepEqual(e.cells,{});
      assert.notEqual(checkClipping(d,layer.id).cut,checkClipping(backDesign,layer.id).cut);
    } else assert.equal(e.cells['1,0'],backMode==='Readable'?mc:cc);
    assert.deepEqual(d.layers[0].copyEdits,layer.copyEdits);
    assert.deepEqual(face(d,'back'),compose(backDesign));
  }
});

test('knit-ratio PNG plan and all PDF faces use the same masked chart before and after the turn',()=>{
  const d={...design,layers:[{...layer,backMode:'Readable'}]};
  const {backDesign,chart}=doubleChart(d);
  const plan=designImage(d,backDesign,{view:'flat',face:'both',knit:true});
  assert.deepEqual(imageSize(plan,10),{width:450,height:384});
  assert.deepEqual(plan.pieces.map(p=>p.pixels),[face(d,'front'),face(d,'back')]);
  assert.deepEqual(face(d,'combined'),chart.rows.map(line=>Array.from(line,c=>c===CLEAR?CLEAR:chart.palette[+c])));
  assert.equal(plan.pieces[0].pixels[0][0],CLEAR);
  assert.equal(plan.pieces[1].pixels[0].at(-1),CLEAR);
  for (const n of [24,25]) {
    const i=d.height-n;
    assert.equal(plan.pieces[0].pixels[i][d.width-1-(n===24?3:2)],cc);
    assert.equal(plan.pieces[1].pixels[i][n===24?3:2],mc);
  }
});

test('PDF pagination marks both sides of the turn, section ranges, partial tiles, reading direction and mirrored shaping',()=>{
  for(const chart of ['combined','front','back']) {
    const value=saved(design);
    const doc=pdfDocument(value,{...defaults,chart,rows:24},chartPixels(value,chart));
    assert.equal(pageSections(doc,0),'시작 1-8   /   Body 9-48');
    assert.deepEqual(doc.layout.pages,[{first:1,last:24},{first:25,last:48}]);
    for(const page of [0,1]) {
      const lines=[],labels=[],rects=[];
      paintPage({title(){},line(...args){lines.push(args)},text(...args){labels.push(args)},rect(...args){rects.push(args)}},doc,page);
      const {bottom,rowHeight,cell,left}=doc.layout;
      const changes=rects.filter(r=>r[4]==='#F6C270' && r[1]<bottom);
      assert.equal(changes.length,12);
      assert.equal(lines.filter(l=>l[4]==='#422500').length,page===0?24:12);
      assert(lines.some(l=>l[4]==='#008DC4' && Math.abs(l[1]-(page?bottom:bottom-24*rowHeight))<.001));
      assert(lines.some(l=>l[4]==='#EA496C'));
      assert(lines.some(l=>l[4]==='#9965D7'));
      // Rows print top down. The marks nearest the turn are 23 and 25.
      const expected=chart==='back' ? (page?15:16) : (page?2:1);
      assert(Math.abs(changes.at(page?-1:0)[0]-(left+expected*cell))<.001);
      assert(labels.some(([text])=>text.startsWith(chart==='back'?'Odd rows L':'Odd rows R')));
      assert.equal(labels.some(([text])=>text==='DOUBLE KNITTING'),chart==='combined');
    }
  }
});
