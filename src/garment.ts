import { isHex } from './yarn.ts';
import type { Way } from './colorways.ts';

export type Garment = {
  shape:'rectangle'|'vest'|'sweater';
  neckline:'round'|'v';
  depth:number; shoulders:number; armhole:number; edging:number;
  hemRows:number; cuffRows:number; sleeveRows?:number;
  neck:string; arms:string; hem:string; cuffs:string;
};

export const ranges = {
  depth:[5,50], shoulders:[52,96], armhole:[20,55], edging:[0,6],
} as const;

export function validGarment(g:Garment,limit:number) {
  const within=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max;
  return !!g && ['rectangle','vest','sweater'].includes(g.shape) && ['round','v'].includes(g.neckline) &&
    (Object.keys(ranges) as (keyof typeof ranges)[]).every(key=>within(g[key],ranges[key][0],ranges[key][1])) &&
    within(g.hemRows,0,limit) && within(g.cuffRows,0,limit) &&
    (g.sleeveRows===undefined || within(g.sleeveRows,1,limit)) &&
    [g.neck,g.arms,g.hem,g.cuffs].every(isHex);
}

export function initialGarment(w:Way,shape:Garment['shape']):Garment {
  const color=w.bands[0].mc;
  return {shape,neckline:shape==='vest'?'v':'round',depth:shape==='vest'?28:13,
    shoulders:80,armhole:38,edging:3,hemRows:10,cuffRows:10,
    neck:color,arms:color,hem:color,cuffs:color};
}

// Width is in stitches and vertical distances are in rows. The gauge is
// applied once, at display time. No shape operation writes to the band list.
export function garmentSize(w:Way,total:number) {
  const g=w.garment;
  const shown=g && g.shape!=='rectangle';
  const sleeves=shown && g.shape==='sweater';
  const minSleeve=sleeves ? Math.floor(total*g.armhole/100)+1 : 1;
  const sleeve=sleeves ? Math.max(minSleeve,g.sleeveRows??Math.round(total*.9)) : 0;
  const margin=sleeves?w.width*.36:0;
  const body=total+(shown?g.hemRows:0);
  return {margin,width:w.width+2*margin,minSleeve,sleeve,body,
    rows:Math.max(body,sleeve+(sleeves?g.cuffRows:0))};
}

export function trims(g?:Garment) {
  if(!g || g.shape==='rectangle')return [];
  return [
    {name:'Neck',hex:g.neck,size:g.edging},
    g.shape==='vest'?{name:'Armholes',hex:g.arms,size:g.edging}:{name:'Cuffs',hex:g.cuffs,size:g.cuffRows},
    {name:'Hem',hex:g.hem,size:g.hemRows}
  ].filter(t=>t.size>0);
}
