import { axisNumbers, printedNumbering, validateProject, validGridSize, type Cell, type Chart, type PaletteEntry, type RepeatBox } from './model.ts';
import { validGauge, type Gauge } from './motif.ts';
import { fromRecolor } from './knit.ts';

export type Yoke = {
  format:'colorwork-yoke'; version:1; id:string; name:string; updatedAt:number;
  chart:Chart; palette:PaletteEntry[]; direction:'bottom-up'|'top-down';
  repeats:number; omitted:number[]; size:string; castOn?:number;
  gauge?:Gauge; patternGauge?:Gauge; neckBelow?:boolean;
};
export type YokeSource={chart:Chart;palette:PaletteEntry[]};

export const whole=(c:Chart):RepeatBox=>({left:0,top:0,right:c.cols-1,bottom:c.rows-1});
function validBox(c:Chart,b:RepeatBox) {
  return b && [b.top,b.bottom,b.left,b.right].every(Number.isInteger) &&
    b.left>=0 && b.right>=b.left && b.right<c.cols && b.top>=0 && b.bottom>=b.top && b.bottom<c.rows;
}
export function readYoke(raw:unknown):Yoke {
  const p=raw as Yoke;
  if(p?.format!=='colorwork-yoke'||p.version!==1||typeof p.id!=='string'||!p.id||p.id.length>256||
    !Number.isSafeInteger(p.updatedAt)||typeof p.size!=='string'||!p.chart||'sourceImage' in p.chart||
    ['charts','rows','designs','ways','motif'].some(k=>k in p)||
    !validateProject({version:1,id:p.id,name:p.name,updatedAt:p.updatedAt,charts:[p.chart],palette:p.palette,combinations:[]})||
    (p.chart.repeat!==null&&!validBox(p.chart,p.chart.repeat))||
    (p.neckBelow!==undefined&&typeof p.neckBelow!=='boolean')||
    !['top-down','bottom-up'].includes(p.direction)||
    !Number.isInteger(p.repeats)||p.repeats<1||p.repeats>1024||
    (p.castOn!==undefined&&(!Number.isSafeInteger(p.castOn)||p.castOn<1))||
    [p.gauge,p.patternGauge].some(g=>g!==undefined&&!validGauge(g))||
    !Array.isArray(p.omitted)||new Set(p.omitted).size!==p.omitted.length||
    !p.omitted.every(y=>Number.isInteger(y)&&y>=0&&y<p.chart.rows))throw new Error('Invalid Yoke project.');
  return p;
}

export function newYoke(name:string,source:YokeSource,repeats:number,direction:Yoke['direction']='bottom-up',neckBelow=false):Yoke {
  const {sourceImage:_,...data}=source.chart;
  const chart=structuredClone(data);
  if(!validBox(chart,chart.repeat!))chart.repeat=null;
  if(neckBelow){
    chart.cells.reverse();
    const b=chart.repeat;
    if(b)chart.repeat={...b,top:chart.rows-1-b.bottom,bottom:chart.rows-1-b.top};
  }
  return readYoke({format:'colorwork-yoke',version:1,id:crypto.randomUUID(),name,updatedAt:Date.now(),
    chart,palette:structuredClone(source.palette),repeats,direction,neckBelow,omitted:[],size:''});
}
export function blankYoke(cols:number,rows:number):YokeSource {
  if(!validGridSize(rows,cols))throw new Error('Use 1–300 columns and rows, up to 50,000 cells.');
  const palette=['#213754','#FFF1D4','#B95543','#76A399'].map((color,i)=>({
    id:crypto.randomUUID(),label:String.fromCharCode(65+i),color,originalColor:color}));
  const cells=Array.from({length:rows},()=>Array.from({length:cols},()=>({
    sourceColor:palette[0].color,groupId:palette[0].id,symbol:null,noStitch:false,uncertain:false})));
  return {palette,chart:{id:crypto.randomUUID(),name:'Yoke',rows,cols,cells,...printedNumbering(rows,cols,1,1,1,1),
    repeat:{left:0,right:cols-1,top:0,bottom:rows-1},sourceWidth:cols,sourceHeight:rows,
    crop:{x:0,y:0,width:cols,height:rows},legendNames:[],legendSamples:{},createdAt:Date.now()}};
}

export function colorLookup(p:Yoke) {
  const colors=new Map(p.palette.map(c=>[c.id,c.color]));
  return (cell:Cell)=>cell.groupId===null?cell.sourceColor:colors.get(cell.groupId)??cell.sourceColor;
}
export const decrease=(c:Cell)=>c.symbol==='K2tog'||c.symbol==='SSK';
export const increase=(c:Cell)=>!!c.symbol&&!decrease(c);

// Keep the stored grid in finished-piece order. A working row number and
// the printed source label are separate even after an omission or reversal.
export function yokeRows(p:Yoke) {
  const c=p.chart,box=c.repeat??whole(c);
  const printed=axisNumbers(c.rows,c.rowStart,c.rowStep);
  if(p.neckBelow)printed.reverse();
  const skip=new Set(p.omitted);
  const rows=c.cells.map((row,y)=>{
    const inside=y>=box.top&&y<=box.bottom;
    const cells=row.slice(box.left,box.right+1);
    const real=cells.flatMap((cell,i)=>cell.noStitch?[]:[i+box.left]);
    const marks=real.reduce((n,x)=>n+(increase(row[x])?1:decrease(row[x])?-1:0),0);
    return {y,source:printed[y],inside,active:inside&&!skip.has(y),real,marks,
      total:real.length*p.repeats,number:0,issue:'',uncertain:cells.filter(cell=>cell.uncertain).length};
  });
  const active=rows.filter(r=>r.active);
  const work=p.direction==='top-down'?active:[...active].reverse();
  work.forEach((r,i)=>{
    r.number=i+1;
    const diff=i?r.real.length-work[i-1].real.length:0;
    if(!r.total)r.issue='No stitches';
    else if(i&&diff!==r.marks)r.issue='Change '+(diff>0?'+':'')+diff+' · marked '+(r.marks>0?'+':'')+r.marks;
    else if(r.uncertain)r.issue=r.uncertain+' to review';
  });
  return {rows,active,work,box,issues:work.filter(r=>r.issue)};
}
export type YokeRows=ReturnType<typeof yokeRows>;

// A bottom-up decrease leaves its result on the narrower row. In reverse,
// a new stitch belongs to the following wider row, in that row's own color.
export function topDownCopy(p:Yoke):Yoke {
  if(p.direction!=='bottom-up'||!p.chart.repeat)throw new Error('Confirm the source repeat first.');
  const copy=structuredClone(p);
  copy.id=crypto.randomUUID();copy.name=p.name+' · Top-down';copy.updatedAt=Date.now();copy.direction='top-down';
  const {active}=yokeRows(p),color=colorLookup(p);
  for(const [i,r] of active.entries()) {
    const row=copy.chart.cells[r.y];
    for(const x of r.real) {
      if(increase(row[x]))row[x].uncertain=true;
      row[x].symbol=null;
    }
    if(!i)continue;
    const prev=active[i-1],above=p.chart.cells[prev.y];
    const old=new Set(prev.real);
    const added=r.real.filter(x=>!old.has(x));
    const results=prev.real.filter(x=>decrease(above[x]));
    const delta=r.real.length-prev.real.length;
    if(!delta&&!results.length&&!added.length)continue;
    // A shifted outline is not a unique alignment. Leave it for manual correction.
    if(delta<=0||added.length!==delta) {
      for(const x of added.length?added:r.real)row[x].uncertain=true;
      continue;
    }
    for(const x of added) {
      const near=results.filter(col=>Math.abs(col-x)===1);
      const result=near[0];
      const clear=results.length===delta&&near.length===1&&
        added.filter(col=>Math.abs(col-result)===1).length===1&&
        !above[result].uncertain&&color(above[result]).toUpperCase()===color(row[result]).toUpperCase();
      row[x].symbol='M1';
      if(!clear)row[x].uncertain=true;
    }
  }
  return copy;
}

export function fromYoke(p:Yoke) {
  const {work,box,issues}=yokeRows(p);
  if(!p.chart.repeat||!work.length||issues.length)throw new Error('Confirm the repeat and check highlighted rounds before sending.');
  const cells=[...work].reverse().map(r=>p.chart.cells[r.y].slice(box.left,box.right+1));
  const rows=cells.length,cols=cells[0].length;
  const chart={...p.chart,cells,rows,cols,name:p.name.trim()||'Yoke',
    rowStart:rows,rowStep:-1,repeat:{left:0,right:cols-1,top:0,bottom:rows-1}};
  const result=fromRecolor(p.id,chart,p.palette);
  result.columns=axisNumbers(p.chart.cols,p.chart.colStart,p.chart.colStep).slice(box.left,box.right+1);
  result.meta.source='composer';
  result.meta.sourceKey=JSON.stringify(['yoke',p.id]);
  result.meta.yoke={repeats:p.repeats,direction:p.direction};
  return result;
}
