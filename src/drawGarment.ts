import type { Garment, garmentSize } from './garment';

// All paths use the same fabric origin. Cutting the armholes or changing
// the length of a sleeve never scales, flips or restarts a repeat.
export function drawGarment(ctx:CanvasRenderingContext2D, fabric:CanvasPattern,
  g:Garment, size:ReturnType<typeof garmentSize>, w:number, total:number, ratio:number, flat:boolean) {
  const h=(total+size.top)*ratio, mid=w/2, shoulder=w*(100-g.shoulders)/200;
  const slope=size.slope*ratio, under=(size.top+total*g.armhole/100)*ratio, depth=size.depth*ratio;
  const neck=w*.17, edge=size.edge*ratio;
  const sleeve=(size.sleeve+size.top)*ratio, out=size.margin, wrist=out*.48;
  ctx.translate(out,0);
  const front=g.neckline==='round'
    ? `C${mid-neck} ${depth*1.32} ${mid+neck} ${depth*1.32} ${mid+neck} 0`
    : `L${mid} ${depth} L${mid+neck} 0`;
  const opening=`M${mid-neck} 0 ${front}`;
  const leftArm=`M${shoulder} ${slope} Q${shoulder*1.55} ${under} 0 ${under}`;
  const rightArm=`M${w-shoulder} ${slope} Q${w-shoulder*1.55} ${under} ${w} ${under}`;
  const rightSleeve=`Q${w+out*.58} ${slope*1.45} ${w+out} ${sleeve} L${w+wrist} ${sleeve} L${w} ${under}`;
  const leftSleeve=`L${-wrist} ${sleeve} L${-out} ${sleeve} Q${-out*.58} ${slope*1.45} ${shoulder} ${slope}`;
  const vest=g.shape==='vest';
  const outline=new Path2D(`${opening} L${w-shoulder} ${slope}
    ${vest?`Q${w-shoulder*1.55} ${under} ${w} ${under}`:rightSleeve}
    L${w*.96} ${h} L${w*.04} ${h} L0 ${under}
    ${vest?`Q${shoulder*1.55} ${under} ${shoulder} ${slope}`:leftSleeve} Z`);

  function rib(path:Path2D,color:string,width:number) {
    if(!width)return;
    ctx.strokeStyle=color;
    ctx.lineWidth=width;
    ctx.stroke(path);
    if(flat)return;
    ctx.save();
    ctx.strokeStyle='rgba(0,0,0,.16)';
    ctx.setLineDash([.48,1.12]);
    ctx.stroke(path);
    ctx.restore();
  }
  if(edge) {
    // A narrow back neck edge sits behind the opening.
    const back=new Path2D(`M${mid-neck} ${edge/2} Q${mid} ${Math.min(depth*.52,neck*.45)} ${mid+neck} ${edge/2}`);
    rib(back,g.neck,edge);
  }
  ctx.save();
  ctx.clip(outline);
  ctx.fillStyle=fabric;
  ctx.fillRect(-out,0,size.width,Math.max(h,sleeve));
  ctx.lineJoin='round';
  rib(new Path2D(opening),g.neck,2*edge);
  const arms=new Path2D(leftArm+' '+rightArm);
  if(vest)rib(arms,g.arms,2*edge);
  else if(!flat) {
    ctx.strokeStyle='rgba(0,0,0,.14)';
    ctx.lineWidth=.45;
    ctx.stroke(arms);
  }
  ctx.restore();
  function welt(x:number,y:number,width:number,rows:number,color:string) {
    const path=new Path2D();
    path.moveTo(x,y+rows*ratio/2);
    path.lineTo(x+width,y+rows*ratio/2);
    rib(path,color,rows*ratio);
  }
  welt(.04*w,h,.92*w,g.hemRows,g.hem);
  if(!vest) {
    welt(-out,sleeve,out-wrist,g.cuffRows,g.cuffs);
    welt(w+wrist,sleeve,out-wrist,g.cuffRows,g.cuffs);
  }
}
