import type { Band, Way } from './colorways.ts';

export type Yarn = {
  format:'colorwork-yarn'; version:1; id:string; updatedAt:number;
  name:string; hex:string; meters?:number; archived?:boolean;
};
export const slots = ['mcBase','mcMohair','ccBase','ccMohair'] as const;
export type Slot = typeof slots[number];
export const slotNames = {mcBase:'MC Base',mcMohair:'MC Mohair',ccBase:'CC Base',ccMohair:'CC Mohair'};

// A project keeps the yarn as chosen. Library edits are never a history rewrite.
export type Picked = Pick<Yarn,'id'|'name'|'hex'|'meters'> & {strands?:number};
export type Choice = Picked | 'unused' | 'unset';
export type Mix = Record<Slot,Choice>;
export type Extra = {mix:Mix; status:'candidate'|'used'; memo:string};
export type YarnRecord = {mix?:Partial<Mix>; memo?:string; extras?:Extra[]};

export function snapshot({id,name,hex,meters}:Picked,strands?:number):Picked {
  return {id,name,hex,...(meters ? {meters}:{}),...(strands ? {strands}:{})};
}
export function lengthPer100g({meters,strands}:Pick<Picked,'meters'|'strands'>) {
  return meters && strands ? meters / strands : undefined;
}
export const isHex = (value:unknown):value is string => typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
export function validPick(p:Picked) {
  return !!p && typeof p.id==='string' && !!p.id && p.id.length<=256 &&
    typeof p.name==='string' && !!p.name.trim() && isHex(p.hex) &&
    (p.meters===undefined || Number.isFinite(p.meters) && p.meters>0) &&
    (p.strands===undefined || Number.isSafeInteger(p.strands) && p.strands>0);
}
export function readYarn(raw:unknown):Yarn {
  const y=raw as Yarn;
  if(y?.format!=='colorwork-yarn' || y.version!==1 || !Number.isSafeInteger(y.updatedAt) ||
    !validPick(y) || (y.archived!==undefined && typeof y.archived!=='boolean') ||
    Object.keys(y).some(k=>!['format','version','id','updatedAt','name','hex','meters','archived'].includes(k)))
    throw new Error('Invalid yarn.');
  return y;
}
function validMix(m:Partial<Mix>,complete:boolean) {
  return m && typeof m==='object' && !Array.isArray(m) && Object.keys(m).every(k=>slots.some(s=>s===k)) &&
    slots.every(k=>{
      const v=m[k];
      return v===undefined ? !complete : v==='unused'||v==='unset'||validPick(v);
    });
}
export function validRecord(record:YarnRecord) {
  return !!record && typeof record==='object' && !Array.isArray(record) &&
    (record.mix===undefined || validMix(record.mix,false)) &&
    (record.memo===undefined || typeof record.memo==='string') &&
    (record.extras===undefined || Array.isArray(record.extras) && record.extras.every(e=>
      (e?.status==='candidate'||e?.status==='used') && typeof e.memo==='string' && validMix(e.mix,true)));
}

export const emptyMix:Mix = {mcBase:'unset',mcMohair:'unset',ccBase:'unset',ccMohair:'unset'};
export function resolveMixes(w:Way):Mix[] {
  let previous = emptyMix;
  return w.bands.map(b=>previous={...previous,...b.yarn?.mix});
}
export function endOfRun(w:Way,index:number,slot:Slot) {
  let end=index;
  while(end+1<w.bands.length && w.bands[end+1].yarn?.mix?.[slot]===undefined) end++;
  return end;
}
export type YarnScope='one'|'color'|'run'|'custom'|'all';
export function yarnRange(w:Way,index:number,slot:Slot,scope:YarnScope='one',from=index,to=index) {
  if(scope==='all')return [0,w.bands.length-1];
  if(scope==='custom')return [from,to];
  if(scope==='one')return [index,index];
  const end=endOfRun(w,index,slot);
  if(scope==='run')return [index,end];
  const role=slot.startsWith('mc')?'mc':'cc';
  const color=w.bands[index][role].toUpperCase();
  let last=index;
  while(last<end && w.bands[last+1][role].toUpperCase()===color)last++;
  return [index,last];
}
export function samePick(a:Choice,b:Choice) {
  return a===b || (typeof a==='object' && typeof b==='object' && a.id===b.id && a.hex===b.hex &&
    a.name===b.name && a.meters===b.meters && a.strands===b.strands);
}

export function setRecord(w:Way,index:number,patch:Partial<YarnRecord>):Way {
  const bands=w.bands.slice();
  bands[index]={...bands[index],yarn:{...bands[index].yarn,...patch}};
  return {...w,bands};
}

// Missing means "follow above". Explicit unset restores an undecided run,
// including after a one-band edit at the very beginning of a project.
export function assign(w:Way,index:number,slot:Slot,value:Choice|undefined,only=false,keepColors=false):Way {
  return assignRange(w,index,only?index:endOfRun(w,index,slot),slot,value,keepColors);
}

// Write one start, remove only this column's interior boundaries, and restore
// the original inherited value immediately after the edited range.
export function assignRange(w:Way,index:number,end:number,slot:Slot,value:Choice|undefined,keepColors=false,matchPreview=false):Way {
  if(!Number.isInteger(index)||!Number.isInteger(end)||index<0||index>end||end>=w.bands.length)
    throw new Error('Invalid band range.');
  const previous=resolveMixes(w);
  const effective=value ?? previous[index-1]?.[slot] ?? 'unset';
  const role=slot==='mcBase'?'mc':slot==='ccBase'?'cc':undefined;
  const bands=w.bands.slice();
  function write(i:number,choice:Choice|undefined) {
    const b=bands[i], mix={...b.yarn?.mix};
    if(choice===undefined) delete mix[slot];
    else mix[slot]=choice;
    bands[i]={...b,yarn:{...b.yarn,mix}};
  }
  write(index,value);
  for(let i=index+1;i<=end;i++)if(bands[i].yarn?.mix?.[slot]!==undefined)write(i,undefined);
  if(bands[end+1] && bands[end+1].yarn?.mix?.[slot]===undefined &&
    !samePick(effective,previous[end+1][slot])) write(end+1,previous[end+1][slot]);
  if(!keepColors && role && typeof effective==='object') {
    for(let i=index;i<=end;i++) {
      const old=previous[i][slot];
      // Changing only the strand count keeps a manually adjusted preview.
      if(matchPreview || typeof old!=='object' || old.id!==effective.id || old.hex!==effective.hex)
        bands[i]={...bands[i],[role]:effective.hex};
    }
  }
  return {...w,bands};
}

// Carry the resolved values across structural edits. Add a boundary only if
// a previously blank cell would take on a different value in its new place.
export function reorder(w:Way,ordered:Band[]):Way {
  const old=resolveMixes(w);
  const byBand=new Map(w.bands.map((b,i)=>[b,old[i]]));
  let previous=emptyMix;
  const bands=ordered.map(b=>{
    const wanted=byBand.get(b)!;
    const mix={...b.yarn?.mix};
    let changed=false;
    for(const k of slots) {
      if(mix[k]===undefined && !samePick(previous[k],wanted[k])) {
        mix[k]=wanted[k];
        changed=true;
      }
    }
    previous=wanted;
    return changed?{...b,yarn:{...b.yarn,mix}}:b;
  });
  return {...w,bands};
}

export function promote(w:Way,index:number,extraIndex:number):Way {
  const record=w.bands[index].yarn!;
  const extras=record.extras!.slice();
  const replacement=extras[extraIndex];
  extras[extraIndex]={mix:resolveMixes(w)[index],status:'candidate',memo:record.memo??''};
  let next=w;
  for(const key of slots) {
    if(!samePick(extras[extraIndex].mix[key],replacement.mix[key]))
      next=assign(next,index,key,replacement.mix[key],true);
  }
  return setRecord(next,index,{extras,memo:replacement.memo});
}

export function suffix(index:number) {
  let text='';
  for(let n=index+1;n>0;n=Math.floor((n-1)/26)) text=String.fromCharCode(65+(n-1)%26)+text;
  return text;
}

export function yarnRows(w:Way) {
  const mixes=resolveMixes(w);
  return w.bands.flatMap((b,index)=>{
    const extras=b.yarn?.extras??[];
    const main={index,extra:-1,number:String(index+1)+(extras.length?'A':''),mix:mixes[index],
      memo:b.yarn?.memo??'',status:'main' as const};
    return [main,...extras.map((record,extra)=>({
      ...record,index,extra,number:String(index+1)+suffix(extra+1),
    }))];
  });
}
export type YarnRow = ReturnType<typeof yarnRows>[number];

// A color-only plan still needs a shopping list. Keep candidates separate
// from actual usage and never merge different yarns on name or HEX.
export function materials(w:Way,rows:YarnRow[]) {
  type Material = {yarn?:Picked;hex:string;locations:Map<string,string[]>;candidate:boolean};
  const entries=new Map<string,Material>();
  function add(row:YarnRow,role:string,hex:string,yarn?:Picked) {
    const candidate=row.status==='candidate';
    const key=JSON.stringify([candidate,hex,yarn?.id,yarn?.name,yarn?.meters,yarn?.strands]);
    const item=entries.get(key)??{candidate,yarn,hex,locations:new Map<string,string[]>()};
    const numbers=item.locations.get(role)??[];
    numbers.push(row.number);
    item.locations.set(role,numbers);
    entries.set(key,item);
  }
  for(const row of rows) {
    for(const key of slots) {
      const pick=row.mix[key];
      if(typeof pick==='object') add(row,slotNames[key],pick.hex,pick);
      else if(pick==='unset'&&row.status==='main'&&(key==='mcBase'||key==='ccBase'))
        add(row,slotNames[key],w.bands[row.index][key==='mcBase'?'mc':'cc']);
    }
  }
  return [...entries.values()];
}

// Keep letters visible for actual changes and candidate records.
export function bandNumbers(numbers:string[]) {
  const ranges:string[]=[];
  for(let i=0;i<numbers.length;i++) {
    const start=numbers[i];
    while(Number(numbers[i+1])===Number(numbers[i])+1)i++;
    ranges.push(start===numbers[i]?start:start+'–'+numbers[i]);
  }
  return ranges.join(', ');
}
