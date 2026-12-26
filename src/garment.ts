import { isHex, validPick, type Picked } from './yarn.ts';
import type { Way } from './colorways.ts';

export type Trim='neck'|'arms'|'hem'|'cuffs';
export const trimNames={neck:'Neck',arms:'Armholes',hem:'Hem',cuffs:'Cuffs'};
export type Garment = {
  shape:'rectangle'|'vest'|'sweater';
  neckline:'round'|'v'; firstBandOnly?:boolean;
  depth:number; shoulders:number; armhole:number; edging:number;
  hemRows:number; cuffRows:number; sleeveRows?:number;
  neck:string; arms:string; hem:string; cuffs:string;
  yarns?:Partial<Record<Trim,Picked>>;
};

export const ranges = {
  depth:[5,50], shoulders:[52,96], armhole:[20,55], edging:[0,6],
} as const;

export const limit=1024;

export function validGarment(g:Garment) {
  const within=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max;
  return !!g && ['rectangle','vest','sweater'].includes(g.shape) && ['round','v'].includes(g.neckline) &&
    (g.firstBandOnly===undefined || typeof g.firstBandOnly==='boolean') &&
    (g.yarns===undefined || (g.yarns && typeof g.yarns==='object' && !Array.isArray(g.yarns) &&
      Object.entries(g.yarns).every(([key,yarn])=>Object.hasOwn(trimNames,key) && validPick(yarn)))) &&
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

// Width is in stitches and vertical distances are in rows. The rib is drawn
// at constant physical width, so convert that width to rows before fitting it.
export function garmentSize(w:Way,total:number,ratio=1) {
  const g=w.garment;
  const shown=g && g.shape!=='rectangle';
  const sleeves=shown && g.shape==='sweater';
  const minSleeve=sleeves ? Math.floor(total*g.armhole/100)+1 : 1;
  const margin=sleeves?w.width*.36:0;
  const body=total+(shown?g.hemRows:0);
  const sleeve=sleeves ? Math.max(minSleeve,g.sleeveRows??Math.min(limit,body-g.cuffRows)) : 0;
  const depth=shown?total*g.depth/100:0;
  const edge=shown?Math.min(w.width*g.edging/100/ratio,total*.065,
    w.width*(g.shoulders/200-.17)*.44/ratio):0;
  // Lift the neckline above the repeat, including the front rib. Leave the
  // lower half of band 1 clear and keep the shoulder seam near its top.
  const first=w.bands[0].length??w.interval;
  const pin=shown&&g.firstBandOnly;
  const top=pin?Math.max(0,Math.ceil(depth+edge-first/2)):0;
  const slope=pin?Math.min(total*.055,top+first/4):total*.055;
  return {margin,width:w.width+2*margin,minSleeve,sleeve,body,top,depth,edge,slope,
    rows:top+Math.max(body,sleeve+(sleeves?g.cuffRows:0))};
}

export function withTrim(g:Garment,key:Trim,hex:string,yarn?:Picked):Garment {
  const yarns={...g.yarns};
  if(yarn)yarns[key]=yarn;
  else delete yarns[key];
  return {...g,[key]:hex,yarns};
}

export function trims(g?:Garment) {
  if(!g || g.shape==='rectangle')return [];
  const part=(key:Trim,size:number)=>({name:trimNames[key],hex:g[key],size,yarn:g.yarns?.[key]});
  return [part('neck',g.edging),g.shape==='vest'?part('arms',g.edging):part('cuffs',g.cuffRows),
    part('hem',g.hemRows)].filter(t=>t.size>0);
}
