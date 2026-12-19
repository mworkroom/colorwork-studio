import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif } from '../src/motif.ts';
import { compose, currentDesign, newLayer, newProject, readScarf, splitPages } from '../src/scarf.ts';
import { doubleChart } from '../src/doubleKnitting.ts';
import { defaults, papers, pdfLayout, pdfOptions, validPageRows } from '../src/pdfLayout.ts';
import { chartPixels, pageSections, paintPage, pdfDocument } from '../src/scarfPdf.ts';

test('the default export and custom page breaks cover the complete chart in knitting order', () => {
  const project = newProject('scarf');
  const d = currentDesign(project);
  const doc = pdfDocument(project, defaults, chartPixels(project, 'combined'));
  assert.equal(doc.layout.pages.length, 9);
  assert.deepEqual(doc.layout.pages.at(-1), { first: 769, last: 836 });
  assert.equal(pageSections(doc, 3), 'Left / Neck');
  assert.equal(pageSections(doc, 5), 'Neck / Right');
  for (const rows of [1, 48, 64, 96, 100, 836, 4096]) {
    const pages = splitPages(d.height, rows);
    assert.equal(pages.length, Math.ceil(d.height / rows));
    assert.deepEqual(pages.flatMap(({first,last}) => Array.from({length:last-first+1}, (_, i) => first+i)),
      Array.from({length:836}, (_, i) => i+1));
  }
  for (const n of [0, -42, 1.5, Infinity, NaN]) {
    assert(!validPageRows(n));
    assert.throws(() => splitPages(836, n));
  }
});

test('the continuous chart has the exact gauge aspect ratio, including at the PDF size limit', () => {
  const d = currentDesign(newProject('free'));
  for (const height of [1, 836, 4096]) {
    const layout = pdfLayout({...d, height}, {...defaults, format:'continuous'});
    assert.deepEqual(layout.pages, [{first:1,last:height}]);
    assert.equal(layout.rowHeight / layout.cell, d.gauge.stitches / d.gauge.rows);
    assert(layout.height * layout.scale < 14400);
    if (height === 4096) assert(layout.scale < 1);
  }
});

test('paper and orientation bound every chart and keep its last page at the same scale', () => {
  for (const paper of Object.keys(papers)) for (const landscape of [true,false]) {
    for (const width of [12, 50, 256]) for (const ratio of ['knit','square']) {
      const d = { ...currentDesign(newProject('scarf')), width, doubleKnit: true };
      const plan = pdfLayout(d, {...defaults, rows:80, paper, landscape, ratio});
      assert.equal(plan.width > plan.height, landscape);
      assert(plan.left >= 47.99);
      for (const page of plan.pages) assert(plan.bottom - (page.last - page.first + 1) * plan.rowHeight > 36);
    }
  }
});

test('single faces honor section swaps, without changing design pixels or the saved project', () => {
  const project = newProject('scarf');
  const d = currentDesign(project);
  d.doubleKnit = true;
  d.layout.swapFaces = {left:true};
  const m = createMotif({width:3,height:2,rows:['011','101'],palette:['#000000','#FFFFFF']}, 'Asymmetric');
  d.layers.push({...newLayer(m,5,2), section:'left', backMode:'Readable'});
  const saved = JSON.stringify(project);
  const a = compose(d), b = compose(doubleChart(d).backDesign);
  const boundary = d.height - d.layout.left;
  assert.deepEqual(chartPixels(project,'front').pixels,[...a.slice(0,boundary),...b.slice(boundary)]);
  assert.deepEqual(chartPixels(project,'back').pixels,[...b.slice(0,boundary),...a.slice(boundary)]);
  assert.equal(JSON.stringify(project),saved);
});

test('page renderer respects key visibility, absolute emphasis intervals and number placement', () => {
  const project = newProject('scarf');
  currentDesign(project).doubleKnit = true;
  const options = {...defaults, rows:64, interval:20, numbers:'rows', legend:'first'};
  const doc = pdfDocument(project, options, chartPixels(project, options.chart));
  const text = [], lines = [];
  const recorder = {title(){}, rect(){}, line(...args){ lines.push(args); }, text(...args){ text.push(args); }};
  paintPage(recorder,doc,0);
  assert(text.some(([v]) => v === 'DOUBLE KNITTING'));
  text.length = lines.length = 0;
  paintPage(recorder,doc,1);
  assert(!text.some(([v]) => v === 'DOUBLE KNITTING'));
  assert.equal(text.filter(([v]) => /^\d+$/.test(v)).length,128);
  assert.deepEqual(text.filter(t => t[5]).map(t=>t[0]),['120','120','100','100','80','80']);
  assert.equal(lines.filter(l => l[4] === '#D16A33').length,5);
});

test('settings survive JSON export and invalid preferences fall back to safe defaults', () => {
  const p = newProject('scarf');
  assert.deepEqual(pdfOptions(readScarf(p).pdfOptions),defaults);
  p.pdfOptions = {...defaults, paper:'Letter',rows:72,interval:0,legend:'none'};
  assert.deepEqual(pdfOptions(readScarf(JSON.parse(JSON.stringify(p))).pdfOptions),p.pdfOptions);
  assert.deepEqual(pdfOptions({rows:0,paper:'invalid',interval:-5}),defaults);
});
