import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif, blankGrid } from '../src/motif.ts';
import {
  compose, currentDesign, newLayer, newProject, panelCanvas, readScarf, turnPlacement, updateDesign,
} from '../src/scarf.ts';
import {
  defaultRepeat, editPlacement, extent, fitGroup, groupRepeat, members, movePlacement,
  setRepeat, ungroup, unitBox,
} from '../src/repeatEditing.ts';

const project = newProject('free');
const motif = (name,rows) => createMotif({...blankGrid(rows[0].length,rows.length),rows},name);
const skull = newLayer(motif('Skull',['111','101','.1.']),1,1);
const rose = newLayer(motif('Rose',['01','11']),6,2);
const star = {...newLayer(motif('Star',['1']),0,0),
  repeat:{...defaultRepeat,style:'diagonal',gapX:5,gapY:3,shift:-3}};
const base = [skull,star,rose];
const design = layers => ({...currentDesign(project),width:24,height:19,layers});
const roundTrip = layers => currentDesign(readScarf(JSON.parse(JSON.stringify(updateDesign(project,design(layers))))));
const grouped = groupRepeat(base,[skull,rose],skull);
const rule = {...grouped[0].repeat,style:'staggered',shift:4,gapX:2,gapY:1,
  group:{...grouped[0].repeat.group,width:9,height:6}};
const garden = setRepeat(grouped,members(grouped,grouped[0]),rule);

test('grouping preserves the stack, separate repeat and pinned artwork through a v4 round trip',()=>{
  assert.deepEqual(grouped.map(l=>l.id),base.map(l=>l.id));
  assert.deepEqual(unitBox(grouped,grouped[2]),{x:1,bottom:1,width:7,height:3});
  assert.deepEqual(unitBox(garden,garden[0]),{x:1,bottom:1,width:9,height:6});
  assert.equal(garden[1],star);
  assert.equal(garden[2].source,rose.source);
  assert.equal(skull.repeat,undefined);
  assert.deepEqual(compose(roundTrip(garden)),compose(design(garden)));
  const stopped = setRepeat(garden,members(garden,garden[2]));
  assert.deepEqual(compose(roundTrip(stopped)),compose(design(base)));
  assert.throws(()=>groupRepeat(grouped,grouped,star));
  assert.throws(()=>groupRepeat(base,[skull,{...rose,section:'right'}],skull));
});

test('group motion translates both members even when the selected one leaves the panel',()=>{
  const moved = movePlacement(design(garden),garden[2],-6,4);
  const next = editPlacement(garden,moved);
  assert.deepEqual(next.map(l=>[l.x,l.bottom]),[[-5,5],[0,0],[0,6]]);
  assert.equal(next[1],star);
  assert.deepEqual(next[0].repeat,rule);
  assert.deepEqual(extent(members(next,next[2])),{x:-5,bottom:5,width:7,height:3});
  assert.deepEqual(compose(roundTrip(next)),compose(design(next)));
  assert.deepEqual(ungroup(next,next[0]).map(l=>l.x),[-5,0,0]);
  const outside = movePlacement(design(next),next[0],100,0);
  assert.equal(outside.x,23);
  assert.equal(roundTrip(editPlacement(next,outside)).layers[2].x,28);
});

test('after ungrouping, off-board anchors move back by one stitch or row without jumping',()=>{
  const layers = ungroup(editPlacement(garden,movePlacement(design(garden),garden[0],-6,17)),garden[0]);
  const d = roundTrip(layers);
  const [left,,top] = d.layers;
  assert.equal(left.x,-5);
  assert.equal(movePlacement(d,left,1,0).x,-4);
  assert.equal(movePlacement(d,left,-1,0).x,-5);
  assert.equal(top.bottom,19);
  assert.equal(movePlacement(d,top,0,-1).bottom,18);
  assert.equal(movePlacement(d,top,0,1).bottom,19);
});

test('moving one member and resizing grow shared bounds; fit removes only unused margins',()=>{
  const moved = editPlacement(garden,{...garden[2],x:11},false);
  assert.equal(moved[0].x,1);
  assert.equal(moved[0].repeat.group.width,12);
  assert.equal(moved[2].repeat.group.height,6);
  const resized = editPlacement(moved,{...moved[0],width:8});
  assert.equal(resized[2].repeat.group.height,8);
  const fit = fitGroup(moved[2].repeat,members(moved,moved[2]),true);
  assert.equal(fit.group.height,3);
  assert.equal(fit.shift,4);
  assert.equal(fit.gapX,2);
  assert.equal(moved[1],star);
  assert.deepEqual(compose(roundTrip(resized)),compose(design(resized)));
});

test('ungrouping keeps repeated pixels identical including margins, rotated neck and partial copies',()=>{
  const neck = garden.map(l=>turnPlacement({...l,section:'neck'},24,true));
  const scarf = {...currentDesign(newProject('scarf')),width:24,height:23,layers:neck,
    layout:{type:'scarf',left:2,neck:19,right:2}};
  const upright = panelCanvas(scarf,'neck',true);
  assert.deepEqual(unitBox(neck,neck[0]),{x:1,bottom:14,width:6,height:9});
  assert.deepEqual(unitBox(upright.layers,upright.layers[0]),unitBox(garden,garden[0]));
  assert.deepEqual(compose(upright),compose(design(garden)));
  for (const d of [design(garden),scarf]) {
    const layers = ungroup(d.layers,d.layers[2]);
    assert.deepEqual(compose({...d,layers}),compose(d));
    assert.equal(layers[0].repeat.group,undefined);
    assert.equal(layers[1],d.layers[1]);
  }
});
