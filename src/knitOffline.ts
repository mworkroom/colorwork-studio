import { currentRow, includesRow, validMeta, type KnitItem, type Position } from './knit.ts';

// position and positionRevision always describe the last server acknowledgement.
// Only the most recent local row and an in-flight write need to survive a restart.
export type DeviceItem = KnitItem & {ticket:string; pending?:Position; sending?:Position};
export type RowConflict = {device:DeviceItem; cloud?:KnitItem};

export function deviceRow(item:DeviceItem) {
  return item.pending?.row ?? currentRow(item);
}

export function validDevice(item:DeviceItem) {
  if (!item || typeof item.id !== 'string' || !item.ticket || !validMeta(item.meta)
    || !Number.isSafeInteger(item.revision) || item.revision < 1
    || !Number.isSafeInteger(item.positionRevision) || item.positionRevision < 0) return false;
  return [item.pending,item.sending].every(p => !p || (p.chartRevision === item.revision
    && includesRow(item.meta,p.row) && Number.isSafeInteger(p.openedAt)));
}

export function stageRow(item:DeviceItem,row:number,now:number,ticket:string):DeviceItem {
  if (!includesRow(item.meta,row)) throw new Error('Invalid chart row.');
  return {...item,ticket,pending:{row,openedAt:now,chartRevision:item.revision}};
}

export function reconcile(device:DeviceItem,cloud?:KnitItem):DeviceItem | 'conflict' | undefined {
  const {pending,sending,ticket} = device;
  if (!cloud || cloud.revision !== device.revision) return pending ? 'conflict' : undefined;
  if (cloud.positionRevision < device.positionRevision) return device; // older list response
  const synced = {...cloud,ticket};
  if (!pending) return synced;
  if (cloud.positionRevision === device.positionRevision) return device;
  if (currentRow(cloud) === pending.row) return synced;
  // A response can be lost even after the server committed the previous row.
  const acknowledged = sending && sending.openedAt === cloud.position?.openedAt &&
    sending.row === cloud.position.row && sending.chartRevision === cloud.position.chartRevision;
  if (acknowledged || currentRow(cloud) === currentRow(device)) return {...synced,pending};
  // Merely opening a cached chart must never roll another device back.
  if (pending.row === currentRow(device) && !sending) return synced;
  return 'conflict';
}
