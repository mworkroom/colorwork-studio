import type { KnitChart, Direction } from './knit.ts';
import type { SymbolKind } from './model.ts';
import type { DoubleGuide, MarkerInterval } from './knitView.ts';
import { pairs } from './doubleKnitting.ts';
import { knitRow } from './knitTriangle.ts';

export function readsFromRight(direction:Direction,offset:number) {
  return direction === 'round' || (direction === 'right') === (offset%2 === 0);
}

// Pick the higher-contrast foreground for each actual yarn, including midtones.
export function yarnInk(hex:string) {
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(hex.slice(i,i+2),16)/255;
    return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
  });
  const luminance = .2126*r+.7152*g+.0722*b;
  return (luminance+.05)**2 > .0525 ? '#000000' : '#ffffff';
}

export type Run = {
  color:string;
  purl?:string; // Expanded guide: one knit/purl pair occupies a single slot.
  count:number;
  symbol?:SymbolKind|'M';
  boundary?:boolean;
  marker?:boolean;
};

// Half-open ranges in the guide (reading order) and chart (left to right).
export type GuideGroup = {number:number; start:number; end:number; left:number; right:number};

// The physical markers stay in place when the work turns. Count from the
// right edge of the worked stitches, after skipping blanks and No Stitch.
function markGroups(runs:Run[],columns:number[],fromRight:boolean,interval:MarkerInterval) {
  const groups:GuideGroup[] = [];
  if (!interval) return {runs,groups};
  const marked:Run[] = [];
  let remaining = fromRight ? interval : columns.length%interval || interval;
  let worked = 0;
  for (const run of runs) {
    let left = run.count;
    while (left > 0) {
      const marker = remaining === 0;
      if (marker) remaining = interval;
      if (!worked || marker) {
        const first = columns[worked];
        const last = columns[Math.min(worked+remaining,columns.length)-1];
        groups.push({number:groups.length+1,start:marked.length,end:marked.length,
          left:Math.min(first,last),right:Math.max(first,last)+1});
      }
      const count = Math.min(remaining,left);
      const part:Run = {...run,count};
      if (marker) part.marker = true;
      if (left !== run.count) delete part.boundary;
      marked.push(part);
      groups[groups.length-1].end = marked.length;
      worked += count;
      remaining -= count;
      left -= count;
    }
  }
  return {runs:marked,groups};
}

export function sequence(chart:KnitChart,offset:number,interval:MarkerInterval=0,mode:DoubleGuide='Combined') {
  const {meta,repeat} = chart;
  const y = meta.height-1-offset;
  const fromRight = readsFromRight(meta.direction,offset);
  const back = meta.double && meta.direction !== 'round' && offset%2 === 1;
  const inBox = !!repeat && y >= repeat.top && y <= repeat.bottom;
  const row=chart.triangle && knitRow(chart.triangle,meta.width,offset);
  const left = inBox ? repeat.left : row?.from ?? 0;
  const end = inBox ? repeat.right+1 : row?.to ?? meta.width;
  // Decide once for the worked span, including pairs beyond the first marker.
  const yarns = meta.double && (mode === 'Expanded' || (mode === 'Auto' &&
    chart.grid[y].slice(left,end).some(code => code === 2 || code === 3))) ? chart.yarns : undefined;
  const edges=new Set(row?.edges);
  const runs:Run[] = [];
  const columns:number[] = [];
  // The two boundaries describe one set. Never join its last run to the next set.
  for (let i=0;i<end-left;i++) {
    const x = fromRight ? end-1-i : left+i;
    const code = chart.grid[y][x];
    const boundary=edges.has(fromRight ? x+1 : x);
    if (yarns) {
      const pair = pairs[code];
      if (!pair) continue;
      const knit = back ? pair.back : pair.front;
      const purl = back ? pair.front : pair.back;
      const run:Run = {color:knit === 'MC' ? yarns.mc : yarns.cc,purl:purl === 'MC' ? yarns.mc : yarns.cc,count:1};
      if (boundary) run.boundary = true;
      runs.push(run);
      columns.push(x);
      continue;
    }
    // Combined swaps the two mixed pairs on return rows.
    const hex = chart.palette[back && (code === 0 || code === 1) ? 1-code : code]?.hex;
    if (!hex) continue;
    const color = hex.toUpperCase();
    const symbol = chart.symbols[y*meta.width+x];
    const last = runs.at(-1);
    if (symbol) runs.push({color,symbol:meta.yoke&&symbol==='M1'?'M':symbol,count:1});
    else if (boundary) runs.push({color,count:1,boundary:true});
    else if (last && !last.symbol && last.color === color) last.count++;
    else runs.push({color,count:1});
    // Each supported symbol produces one stitch, including SSK and K2tog.
    columns.push(x);
  }
  return {inBox,...markGroups(runs,columns,fromRight,interval),stitches:columns.length,double:meta.double,row,
    expanded:!!yarns,interval};
}

export type Sequence = ReturnType<typeof sequence>;
