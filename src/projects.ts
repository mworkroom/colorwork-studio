import { currentDesign, readScarf, type Scarf } from './scarf.ts';
import { readColorways, type Colorways } from './colorways.ts';
import { readYoke, type Yoke } from './yoke.ts';
import type { Workspace } from './workspace.ts';

export type ProjectType = Workspace | 'colorways' | 'yoke';
export type StudioProject = Scarf | Colorways | Yoke;
// Both color studies use the existing cloud document family. Each study
// has a distinct id and a versioned, independently validated file format.
export function readStudy(data:unknown) {
  return (data as {format?:string})?.format==='colorwork-yoke'?readYoke(data):readColorways(data);
}
export const projectTypes = {
  scarf: {title:'Scarf', hint:'Left, neck and right sections'},
  triangle: {title:'Triangle Scarf', hint:'Side to side with shaping'},
  free: {title:'Free Canvas', hint:'One continuous grid'},
  colorways: {title:'Colorways', hint:'Repeating motifs and yarns'},
  yoke: {title:'Yoke', hint:'Circular preview and top-down conversion'},
} satisfies Record<ProjectType,{title:string;hint:string}>;
export const types = Object.keys(projectTypes) as ProjectType[];

export function projectType(item:StudioProject):ProjectType {
  if(item.format==='colorwork-yoke')return 'yoke';
  if(item.format==='colorwork-colorways') return 'colorways';
  const design=currentDesign(item);
  return design.triangle?'triangle':design.layout?'scarf':'free';
}

export function projectList(designs:Scarf[],colorways:(Colorways|Yoke)[]) {
  return [...designs,...colorways].sort((a,b)=>b.updatedAt-a.updatedAt || a.name.localeCompare(b.name))
    .map(item=>({item,type:projectType(item),key:item.format+':'+item.id}));
}

export function readProjectFile(data:unknown,designs:Scarf[]) {
  const format=(data as {format?:string})?.format;
  if(format==='colorwork-colorways'||format==='colorwork-yoke') {
    const item=readStudy(data);
    return {...item,id:crypto.randomUUID(),name:item.name+' (import)'};
  }
  const item=readScarf(data);
  return designs.some(p=>p.id===item.id)?{...item,id:crypto.randomUUID(),name:item.name+' copy'}:item;
}
