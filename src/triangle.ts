import { validGauge, type Gauge } from './motif.ts';
import type { Design, Layer } from './scarf.ts';

export const MAX_WIDTH = 256;
export const MAX_ROWS = 4096;

export type Shaping = { first: number; every: number; amount: number };
export type Band = { id: string; name: string; rows: number };
export type Triangle = {
  fixed: 'left' | 'right';
  start: number; end: number;
  increase: Shaping; decrease?: Shaping;
  // Older projects started the return immediately, even after an odd row.
  alignTurn?: boolean;
  border: number; cord: number;
  size: 'width' | 'length' | 'repeats';
  target: number; unit: number; remainder: number;
  bands: Band[]; reference: string;
};
export type Mask = 'gray' | 'hide' | 'full';

export function newTriangle(): Triangle {
  return {
    fixed: 'right', start: 4, end: 4, increase: { first: 1, every: 2, amount: 1 }, alignTurn:true,
    border: 0, cord: 0, size: 'width', target: 28, unit: 48, remainder: 0,
    bands: [{ id: 'body', name: 'Body', rows: 1 }], reference: 'body',
  };
}

const whole = (n: number, low = 1, high = MAX_ROWS) => Number.isInteger(n) && n >= low && n <= high;
const validRule = (s: Shaping) => s && whole(s.first) && whole(s.every) && whole(s.amount, 1, MAX_WIDTH);

function validate(t: Triangle, gauge: Gauge) {
  if (!t || !validGauge(gauge) || !['left','right'].includes(t.fixed)
    || !['width','length','repeats'].includes(t.size) || !validRule(t.increase)
    || (t.decrease !== undefined && !validRule(t.decrease))
    || (t.alignTurn !== undefined && typeof t.alignTurn!=='boolean')
    || !whole(t.start,1,MAX_WIDTH) || !whole(t.end,1,MAX_WIDTH)
    || !whole(t.cord,0,MAX_WIDTH) || !whole(t.border,0,MAX_WIDTH)
    || (t.size === 'length' ? !Number.isFinite(t.target) || t.target < .01 || t.target > MAX_ROWS*10
      : t.size === 'width' ? !whole(t.target,1,MAX_WIDTH) : !whole(t.target,0) || (!t.target && !t.remainder))
    || !whole(t.unit) || !whole(t.remainder,0,t.unit-1))
    throw new Error('Check gauge, size, repeat and shaping values. Use whole counts and positive intervals.');
  if (t.start < t.border * 2 || t.end < t.border * 2 + (t.decrease?.amount ?? t.increase.amount))
    throw new Error('Leave room for both borders and the decrease stitches at the tip.');
  if (!Array.isArray(t.bands) || !t.bands.length || t.bands.length > MAX_ROWS ||
    !t.bands.every(b => b && typeof b.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(b.id)
      && typeof b.name === 'string' && b.name.trim() && whole(b.rows))
    || new Set(t.bands.map(b => b.id)).size !== t.bands.length || !t.bands.some(b => b.id === t.reference))
    throw new Error('Each section needs a name and a positive row count.');
}

export function bandRanges(t: Triangle, height: number) {
  const fixed = t.bands.reduce((n,b) => n + (b.id === t.reference ? 0 : b.rows), 0);
  let bottom = 0;
  return t.bands.map(b => {
    const rows = b.id === t.reference ? height - fixed : b.rows;
    const band = { ...b, rows, bottom, first: bottom + 1, last: bottom + rows };
    bottom += rows;
    return band;
  });
}

export function bandRange(t: Triangle, height: number, id?: string) {
  return id ? bandRanges(t,height).find(b => b.id === id) : undefined;
}

// A complete shaping cycle includes any plain rows following its change.
// A length or repeat lock may end on a partial cycle, without an extra change.
function span(rule: Shaping, count: number) {
  return rule.first - 1 + count * rule.every;
}
function countAt(rule: Shaping, rows: number) {
  return rows < rule.first ? 0 : 1 + Math.floor((rows - rule.first) / rule.every);
}

export function triangleSize(t: Triangle, gauge: Gauge) {
  validate(t,gauge);
  const inc = t.increase, dec = t.decrease ?? inc;
  if (!t.decrease && t.start !== t.end) throw new Error('Match the two tips or choose a custom decrease.');
  const prefix = t.bands.slice(0,t.bands.findIndex(b => b.id === t.reference)).reduce((n,b) => n+b.rows,0);
  const fixedRows = t.bands.reduce((n,b) => n + (b.id === t.reference ? 0 : b.rows), 0);
  const wanted = t.size === 'length' ? t.target * gauge.rows / 10
    : t.size === 'repeats' ? prefix + t.target * t.unit + t.remainder : t.target;
  type Choice = { width: number; height: number; turn: number; plainAtTurn: number; distance: number };
  let best: Choice | undefined;
  let nearEnd: number | undefined;
  let endError = Infinity;
  for (let rise = inc.first; rise < MAX_ROWS; rise++) {
    const n = countAt(inc,rise);
    const width = t.start + n * inc.amount;
    if (width > MAX_WIDTH) break;
    if (t.size === 'width' && rise !== span(inc,n)) continue;
    const down = (width - t.end) / dec.amount;
    const nearest = width - Math.max(1, Math.round(down)) * dec.amount;
    if (nearest >= 2*t.border + dec.amount && Math.abs(t.end-nearest) < endError) {
      nearEnd = nearest;
      endError = Math.abs(t.end-nearest);
    }
    if (!whole(down)) continue;
    // Finish the RS/WS pair before starting a matching return. The plain
    // row is worked once and is not part of the requested repeat count.
    const plainAtTurn=t.alignTurn && !t.decrease && inc.every%2===0 ? rise%2 : 0;
    const turn=rise+plainAtTurn;
    const height = turn + (t.decrease ? span(dec,down) : rise);
    if (height > MAX_ROWS || height <= fixedRows) continue;
    if (t.size === 'repeats' && (rise <= prefix || turn > height-fixedRows+prefix)) continue;
    const actual = t.size === 'width' ? width : t.size === 'length' ? height : rise;
    const distance = Math.abs(wanted - actual);
    if (!best || distance < best.distance) best = { width, height, turn, plainAtTurn, distance };
    if (!distance) break;
  }
  if (!best) {
    if (nearEnd !== undefined && endError) throw new Error('No matching end count. Try ' + nearEnd + ' (' + (nearEnd-t.end) + ' from target).');
    throw new Error('No size fits. Check the sections, tips and shaping within 256 columns and 4,096 rows.');
  }
  const { width, height, turn, plainAtTurn } = best;
  const rise=turn-plainAtTurn;
  const bands = bandRanges(t,height);
  const ref = bands.find(b => b.id === t.reference)!;
  const rising = Math.max(0,Math.min(rise,ref.last)-ref.bottom);
  const length = height * 10 / gauge.rows;
  const difference = t.size === 'width' ? width - wanted : t.size === 'length' ? length - t.target : rising - (wanted-prefix);
  return { width, height, turn, plainAtTurn, bands, length, difference, rising,
    peakCm: width * 10 / gauge.stitches, repeats: Math.floor(rising / t.unit), partial: rising % t.unit,
    lastIncrease: inc.first + (countAt(inc,rise)-1)*inc.every, firstDecrease: turn + dec.first };
}

// Composer and frozen Knit rows share the same half-open body interval.
export function rowGeometry(t: Pick<Triangle,'fixed'|'border'|'cord'>, width:number, after:number, delta:number) {
  const left = t.fixed === 'left' ? 0 : width-after;
  const right = left+after;
  const symbols = Math.abs(delta);
  const change = t.fixed === 'left' ? right-t.border-symbols : left+t.border;
  const from = left+t.border+(t.fixed === 'left' ? 0 : symbols);
  const to = right-t.border-(t.fixed === 'left' ? symbols : 0);
  return { before:after-delta, delta, after, left, right, change, from, to,
    body:to-from, border:2*t.border, cord:2*t.cord };
}

export function triangleRows(t: Triangle, gauge: Gauge) {
  const { width, height, turn, plainAtTurn } = triangleSize(t,gauge);
  let count = t.start;
  return Array.from({length:height},(_,i) => {
    const row = i+1, rising = row <= turn;
    const rule = rising ? t.increase : t.decrease ?? t.increase;
    const offset = (rising ? row : row-turn) - rule.first;
    const plain=plainAtTurn && row===turn;
    const delta = !plain && offset >= 0 && offset % rule.every === 0 ? (rising ? 1 : -1)*rule.amount : 0;
    count += delta;
    return { row, ...rowGeometry(t,width,count,delta) };
  });
}

export function validTriangle(d: Design) {
  if (d.triangle === undefined) return true;
  try {
    const size = triangleSize(d.triangle,d.gauge);
    return !d.layout && size.width === d.width && size.height === d.height;
  } catch { return false; }
}

// Keep the distance from the fixed edge and from each section's first row.
// Starting at the decrease is never itself a reason to restart a motif.
export function shapeDesign(d: Design, t: Triangle, gauge: Gauge): Design {
  const {width,height,bands} = triangleSize(t,gauge);
  const old = d.triangle ? bandRanges(d.triangle,d.height) : [];
  const dx = t.fixed === 'right' ? width-d.width : 0;
  const layers = d.layers.map(l => {
    const band = bands.find(b => b.id === l.bandId);
    const prev = old.find(b => b.id === l.bandId);
    if (l.bandId && !band) throw new Error('Move layers out of the section before removing it.');
    return { ...l, x:l.x+dx, bottom:l.bottom+(band?.bottom ?? 0)-(prev?.bottom ?? 0) };
  });
  return { ...d, width, height, layers, gauge, triangle:t, layout:undefined };
}

export function inBand(d: Pick<Design,'height'|'triangle'>, l: Layer, bottom: number) {
  if (!d.triangle || !l.bandId) return true;
  const band = bandRange(d.triangle,d.height,l.bandId);
  return !!band && bottom >= band.bottom && bottom < band.last;
}
