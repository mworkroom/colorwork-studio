import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif, blankGrid } from '../src/motif.ts';
import { compose, newLayer, newProject } from '../src/scarf.ts';
import { doubleChart } from '../src/doubleKnitting.ts';
import { colorAt, currentRow, fromComposer, fromMotif, fromRecolor, NO_STITCH, readKnit, startRow, TRANSPARENT } from '../src/knit.ts';

function yoke() {
  const color = {id:'w',color:'#123456',label:'Wool'};
  const cell = {sourceColor:'#fefefe',groupId:'w'};
  const chart = {
    id:'a',name:'요크',rows:2,cols:2,rowStart:23,rowStep:-2,colStart:1,colStep:1,
    cells:[[{...cell,symbol:'YO'},{...cell,noStitch:true}],[cell,{...cell,groupId:null}]],
    repeat:{left:1,right:1,top:0,bottom:1},sourceImage:'data:image/png;base64,AQID',
  };
  return {chart,color};
}

test('Recolor sends an independent grid with printed axes, stitches and repeat boundaries', () => {
  const {chart,color} = yoke();
  const copy = readKnit(fromRecolor('p',chart,[color]));
  color.color = '#eeeeee';
  chart.cells[0][0].symbol = 'M1';
  chart.repeat.left = 0;
  assert.equal(copy.palette[0].hex,'#123456');
  assert.deepEqual(copy.grid,[[0,NO_STITCH],[0,1]]);
  assert.equal(colorAt(copy,1,1,'Combined'),'#fefefe');
  assert.deepEqual(copy.symbols,{0:'YO'});
  assert.equal(copy.repeat.left,1);
  assert.equal(copy.meta.first,21);
  assert.equal(copy.meta.step,2);
  assert.deepEqual(copy.columns,[2,1]);
  assert.doesNotMatch(JSON.stringify(copy),/sourceImage|base64|crop/);
  chart.name = 'Other name';
  chart.rowStart = 21;
  chart.rowStep = 2;
  const next = fromRecolor('p',chart,[color]);
  assert.equal(next.meta.first,21);
  assert.equal(next.meta.sourceKey,copy.meta.sourceKey);
  assert.notEqual(fromRecolor('p2',chart,[color]).meta.sourceKey,copy.meta.sourceKey);
});

test('Replacement follows the printed row across changed numbering and ignores superseded positions', () => {
  const {chart,color} = yoke();
  const {meta} = fromRecolor('p',chart,[color]);
  const item = {meta,revision:2,position:{chartRevision:2,row:23}};
  assert.equal(startRow({...meta,first:3,height:11},item),23);
  assert.equal(startRow({...meta,first:2,height:30},item),2);
  assert.equal(startRow({...meta,height:1},item),21);
  assert.equal(startRow(meta),21);
  assert.equal(currentRow({...item,revision:3}),21);
  assert.equal(currentRow(item),23);
});

test('Motif transparency and palette survive without PNG or editing data', () => {
  const motif = createMotif(blankGrid(2,1),'Snow');
  motif.sourceImage = 'data:image/png;base64,AQID';
  motif.rows = ['.1'];
  const copy = fromMotif(motif);
  motif.rows[0] = '00';
  motif.palette[1] = '#FFAABB';
  const json = JSON.stringify(copy);
  assert.doesNotMatch(json,/sourceImage|base64|sourceGauge/);
  assert.deepEqual(readKnit(JSON.parse(json)).grid,[[TRANSPARENT,1]]);
  assert.equal(copy.palette[1].hex,'#FFFFFF');
});

test('Composer flattens layers and reconstructs both double-knit faces in outside view', () => {
  const p = newProject('canvas','Shawl');
  const d = p.designs[0];
  const motif = createMotif({...blankGrid(3,1),rows:['101']},'Flower');
  Object.assign(d,{width:6,height:3,layers:[newLayer(motif,1,0)]});
  const plain = readKnit(fromComposer(p.id,p.name,d));
  const pixels = (c,face) => c.grid.map((row,y) => row.map((_,x) => colorAt(c,y,x,face)));
  assert.deepEqual(pixels(plain,'Combined'),compose(d));
  d.doubleKnit = true;
  d.yarns = {mc:'#000000',cc:'#FFFFFF'};
  const both = readKnit(fromComposer(p.id,p.name,d));
  const {backDesign} = doubleChart(d);
  assert.deepEqual(pixels(both,'Side A'),compose(d));
  assert.deepEqual(pixels(both,'Side B'),compose(backDesign));
  assert.doesNotMatch(JSON.stringify(both),/layers|sourceImage|Flower/);
  d.yarns.mc = '#123456';
  assert.equal(both.yarns.mc,'#000000');
});

test('Invalid chart references and row ranges fail before opening or sending', () => {
  const {chart,color} = yoke();
  for (const damage of [
    c => c.grid.pop(), c => c.grid[0][0]=99, c => c.meta.initialRow=22, c => c.meta.step=0,
    c => c.symbols[0]='unknown', c => c.repeat.bottom=2, c => c.meta.preview[0].pop(),
  ]) {
    const c = fromRecolor('p',chart,[color]);
    damage(c);
    assert.throws(()=>readKnit(c));
  }
});
