import { CLEAR, CODES, defaultGauge, validGauge, validSize, type Grid, type Gauge } from './motif.ts';
import type { Chart, PaletteEntry } from './model.ts';
import type { FabricDirection } from './fabric.ts';
import { isHex, reorder, validRecord, type YarnRecord } from './yarn.ts';
import { validGarment, type Garment } from './garment.ts';
export { isHex };

export type Band = { mc:string; cc:string; length?:number; yarn?:YarnRecord };
export type Way = { name:string; width:number; interval:number; bands:Band[]; garment?:Garment };
export type Colorways = {
  format:'colorwork-colorways'; version:1; id:string; updatedAt:number; name:string;
  pattern:string[]; gauge:Gauge; direction:FabricDirection;
  startX:number; startY:number; stagger:number;
  ways:Way[]; active:number;
};
export const limit = 1024;
const integer = (n:number, min=1, max=limit) => Number.isInteger(n) && n >= min && n <= max;
export const height = (w:Way) => w.bands.reduce((h,b) => h + (b.length ?? w.interval),0);

export function readColorways(raw:unknown) {
  const p = raw as Colorways;
  if (p?.format !== 'colorwork-colorways' || p.version !== 1 || typeof p.id !== 'string' || !p.id || p.id.length > 256 ||
    'charts' in p || 'motif' in p || 'rows' in p || 'designs' in p ||
    typeof p.name !== 'string' || !Number.isSafeInteger(p.updatedAt) || !validGauge(p.gauge) ||
    !['top-down','bottom-up'].includes(p.direction) || !Array.isArray(p.pattern) ||
    !validSize(p.pattern[0]?.length,p.pattern.length) ||
    !p.pattern.every(row => typeof row === 'string' && row.length === p.pattern[0].length && /^[01]+$/.test(row)) ||
    ![p.startX,p.startY,p.stagger].every(n => integer(n,-limit)) ||
    !Array.isArray(p.ways) || !integer(p.active,0,p.ways.length-1) ||
    !p.ways.every(w => typeof w?.name === 'string' && integer(w.width) && integer(w.interval) &&
      (w.garment===undefined || validGarment(w.garment,limit)) &&
      Array.isArray(w.bands) && integer(w.bands.length) &&
      w.bands.every(b => isHex(b?.mc) && isHex(b.cc) && (b.length === undefined || integer(b.length)) &&
        (b.yarn===undefined || validRecord(b.yarn))) &&
      height(w) <= limit)) throw new Error('Invalid Colorways project.');
  return p;
}

export function newColorways(name:string,pattern:string[],colors:Band, gauge=defaultGauge):Colorways {
  const width = Math.min(12,Math.max(1,Math.floor(96/pattern[0].length))) * pattern[0].length;
  const count = Math.min(10,Math.max(1,Math.floor(96/pattern.length)));
  const way = {name:'Colorway 1',width,interval:pattern.length,bands:Array.from({length:count},()=>({...colors}))};
  return {format:'colorwork-colorways',version:1,id:crypto.randomUUID(),updatedAt:Date.now(),name,
    pattern,gauge,direction:'top-down',startX:0,startY:0,stagger:0,ways:[way],active:0};
}

export function spans(w:Way) {
  let end = 0;
  return w.bands.map(b => {
    const start = end;
    end += b.length ?? w.interval;
    return {start,end};
  });
}

// Only the last band needs clipping when switching to an exact row count.
export function resizeRows(w:Way, rows:number):Way {
  if (!integer(rows)) throw new Error('Invalid row count.');
  const bands:Band[] = [];
  while (rows > 0) {
    const previous = bands.at(-1);
    const band = w.bands[bands.length] ?? {mc:previous!.mc,cc:previous!.cc};
    const length = band.length ?? w.interval;
    bands.push(rows < length ? {...band,length:rows} : band);
    rows -= length;
  }
  return {...w,bands};
}

export function editRange(w:Way, first:number, last:number, patch:Partial<Band>):Way {
  return {...w,bands:w.bands.map((b,i) => i >= first && i <= last ? {...b,...patch} : b)};
}

export function deleteBands(w:Way, first:number, last:number):Way {
  const count = w.bands.length;
  if (!integer(first,0,count-1) || !integer(last,first,count-1) || last-first+1===count) return w;
  return reorder(w,[...w.bands.slice(0,first),...w.bands.slice(last+1)]);
}

// Destination is the first index of the block in the finished order.
export function moveBands(w:Way, first:number, last:number, destination:number):Way {
  const size = last-first+1;
  if (!integer(first,0,w.bands.length-1) || !integer(last,first,w.bands.length-1) ||
      !integer(destination,0,w.bands.length-size) || destination===first) return w;
  const bands = w.bands.slice();
  const block = bands.splice(first,size);
  bands.splice(destination,0,...block);
  return reorder(w,bands);
}

// The vertical position in the finished piece determines the repeat, even
// when color boundaries land partway through it. Only one horizontal tile is needed.
export function fabricColors(p:Colorways, w:Way, sleeveRows=0) {
  const {pattern,startX,startY,stagger} = p;
  const period = pattern[0].length;
  const rows = w.bands.flatMap(b => Array<Band>(b.length ?? w.interval).fill(b));
  // A longer sleeve continues the motif in the last band's yarns.
  while(rows.length<sleeveRows)rows.push(rows[rows.length-1]);
  const mod = (n:number,size:number) => ((n % size) + size) % size;
  function colorAt(x:number,y:number) {
    const pos = y + startY;
    const offset = Math.floor(pos/pattern.length) * stagger;
    const cc = pattern[mod(pos,pattern.length)][mod(x+startX-offset,period)] === '1';
    return cc ? rows[y].cc : rows[y].mc;
  }
  return {width:Math.min(period,w.width),height:rows.length,colorAt};
}

export function motifColors(m:Grid) {
  return m.rows.map(row => Array.from(row,c => c === CLEAR ? '' : m.palette[CODES.indexOf(c)]));
}
export function chartColors(chart:Chart,palette:PaletteEntry[]) {
  const colors = new Map(palette.map(entry => [entry.id,entry.color]));
  const {left,top,right,bottom} = chart.repeat ?? {left:0,top:0,right:chart.cols-1,bottom:chart.rows-1};
  if (!integer(left,0,chart.cols-1) || !integer(right,left,chart.cols-1) ||
    !integer(top,0,chart.rows-1) || !integer(bottom,top,chart.rows-1)) return [];
  return chart.cells.slice(top,bottom+1).map(row => row.slice(left,right+1).map(cell =>
    cell.noStitch ? '' : colors.get(cell.groupId ?? '') ?? cell.sourceColor));
}
