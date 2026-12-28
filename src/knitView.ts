import type { RepeatBox } from './model.ts';

export const highlighters = {
  Lemon:'#ffdb34', Mint:'#41eaaa', Sky:'#56c8ff', Lilac:'#bd94ff', Rose:'#ff82ac', Orange:'#ff9b42',
};
export type MarkerInterval = 0 | 5 | 10;
export type DoubleGuide = 'Combined' | 'Auto' | 'Expanded';
export type ViewOptions = {
  fixed:boolean; pen:keyof typeof highlighters; markers:number[];
  lift:number; collapsed:boolean; zoom:number | 'auto' | 'fit'; repeats:number;
  markerInterval:MarkerInterval; doubleGuide:DoubleGuide;
};

export const clamp = (n:number,low:number,high:number) => Math.min(high,Math.max(low,n));
export const maxZoom = 80;

export function validRepeats(value:unknown):value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value>0 && Number.isSafeInteger(value*512);
}

export function viewOptions(raw:unknown,width:number):ViewOptions {
  const v = raw as (Partial<ViewOptions> & {markEveryTen?:boolean}) | null;
  const interval = v?.markerInterval ?? (v?.markEveryTen === true ? 10 : 0);
  const lines = v?.markers;
  const markers = Array.isArray(lines) && lines.length <= 2 && lines.every((n,i) =>
    Number.isInteger(n) && n >= 0 && n <= width && (!i || n > lines[i-1])) ? lines : [];
  return {
    fixed:v?.fixed === true, collapsed:v?.collapsed === true, markers,
    repeats:validRepeats(v?.repeats) ? v.repeats : 1,
    markerInterval:interval === 5 || interval === 10 ? interval : 0,
    doubleGuide:v?.doubleGuide === 'Combined' || v?.doubleGuide === 'Expanded' ? v.doubleGuide : 'Auto',
    pen:v?.pen && Object.hasOwn(highlighters,v.pen) ? v.pen : 'Lemon',
    lift:typeof v?.lift === 'number' && Number.isFinite(v.lift) ? clamp(v.lift,0,.48) : 0,
    zoom:v?.zoom === 'fit' ? 'fit' : typeof v?.zoom === 'number' && Number.isFinite(v.zoom) ? clamp(Math.round(v.zoom),1,maxZoom) : 'auto',
  };
}

// Markers are boundaries, numbered from the left edge of the rendered grid.
// The stored repeat's rightmost cell is inclusive.
export function markerDefaults(width:number,repeat:RepeatBox|null,count:number) {
  if (!count) return [];
  if (count === 1) return [repeat ? repeat.right+1 : Math.round(width/2)];
  if (repeat) return [repeat.left,repeat.right+1];
  const inset = Math.floor(width/4);
  return [inset,width-inset];
}

export function snapMarker(lines:number[],i:number,edge:number,width:number) {
  const next = [...lines];
  next[i] = clamp(Math.round(edge),i ? lines[i-1]+1 : 0,i+1 < lines.length ? lines[i+1]-1 : width);
  return next;
}

// Pad both chart ends in fixed mode so even the bottom and top row can sit at
// the same screen height. Normal mode only scrolls when the row leaves view.
export function rowLayout(height:number,covered:number,cell:number,rows:number,fixed:boolean) {
  const safe = Math.max(cell,height-covered);
  const anchor = Math.max(Math.min(36,safe-cell),Math.round(safe-cell-Math.min(3*cell,safe*.24)));
  const top = fixed ? Math.max(32,anchor) : Math.max(34,Math.floor((safe-rows*cell)/2));
  const bottom = fixed ? Math.max(32,height-anchor-cell) : covered+34;
  return {top,bottom,anchor,safe};
}

export function followRow(layout:ReturnType<typeof rowLayout>,y:number,cell:number,scroll:number,fixed:boolean) {
  const start = layout.top+y*cell;
  if (fixed || start < scroll+Math.min(36,layout.anchor) || start+cell > scroll+layout.safe)
    return Math.max(0,start-layout.anchor);
  return scroll;
}
