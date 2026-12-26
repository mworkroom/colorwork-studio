import { currentDesign, readScarf, type Scarf } from './scarf.ts';
import { readColorways, type Colorways } from './colorways.ts';
import type { Workspace } from './workspace.ts';

export type ProjectType = Workspace | 'colorways';
export type StudioProject = Scarf | Colorways;
export const projectTypes = {
  scarf: {title:'Scarf', hint:'Left, neck and right sections'},
  triangle: {title:'Triangle Scarf', hint:'Side to side with shaping'},
  free: {title:'Free Canvas', hint:'One continuous grid'},
  colorways: {title:'Colorways', hint:'Repeating motifs and yarns'},
} satisfies Record<ProjectType,{title:string;hint:string}>;
export const types = Object.keys(projectTypes) as ProjectType[];

export function projectType(item:StudioProject):ProjectType {
  if(item.format==='colorwork-colorways') return 'colorways';
  const design=currentDesign(item);
  return design.triangle?'triangle':design.layout?'scarf':'free';
}

export function projectList(designs:Scarf[],colorways:Colorways[]) {
  return [...designs,...colorways].sort((a,b)=>b.updatedAt-a.updatedAt || a.name.localeCompare(b.name))
    .map(item=>({item,type:projectType(item),key:item.format+':'+item.id}));
}

export function readProjectFile(data:unknown,designs:Scarf[]) {
  if((data as {format?:string})?.format==='colorwork-colorways') {
    const item=readColorways(data);
    return {...item,id:crypto.randomUUID(),name:item.name+' (import)'};
  }
  const item=readScarf(data);
  return designs.some(p=>p.id===item.id)?{...item,id:crypto.randomUUID(),name:item.name+' copy'}:item;
}
