import { layerHeight, MAX_ROWS, type Canvas, type Layer } from './scarf.ts';
import { repeatHeight, type PlacementBox, type PlacementRepeat } from './placementRepeat.ts';
import { bandRange } from './triangle.ts';

export const defaultRepeat: PlacementRepeat = { axis: 'both', style: 'straight', gapX: 0, gapY: 0, shift: 0 };

export function minRowGap(layer:Layer) {
  return layer.repeat ? 1-repeatHeight(layer.repeat,layer.width,layerHeight(layer)) : 0;
}

// A smaller replacement or resize can consume the previous overlap.
export function fitRowGap(layer:Layer):Layer {
  if (!layer.repeat || layer.repeat.gapY>=minRowGap(layer)) return layer;
  return {...layer,repeat:{...layer.repeat,gapY:minRowGap(layer)}};
}

export function members(layers: Layer[], anchor: Layer) {
  const group = anchor.repeat?.group;
  return group ? layers.filter(l => l.section === anchor.section && l.repeat?.group?.id === group.id) : [anchor];
}

export function extent(layers: Layer[]): PlacementBox {
  let x = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  for (const l of layers) {
    x = Math.min(x, l.x);
    bottom = Math.min(bottom, l.bottom);
    right = Math.max(right, l.x + l.width);
    top = Math.max(top, l.bottom + layerHeight(l));
  }
  return { x, bottom, width: right - x, height: top - bottom };
}

// Group margins follow the repeat axes when the neck is viewed upright.
export function unitBox(layers: Layer[], anchor: Layer): PlacementBox {
  const box = extent(members(layers, anchor));
  const group = anchor.repeat?.group;
  if (!group) return box;
  const turns = anchor.repeat?.turns ?? 0;
  const width = turns % 2 ? group.height : group.width;
  const height = turns % 2 ? group.width : group.height;
  return { width, height, x: box.x + (turns >= 2 ? box.width - width : 0),
    bottom: box.bottom + (turns === 1 || turns === 2 ? box.height - height : 0) };
}

export function setRepeat(layers: Layer[], selection: Layer[], repeat?: PlacementRepeat) {
  const ids = new Set(selection.map(l => l.id));
  return layers.map(l => ids.has(l.id) ? { ...l, repeat } : l);
}

export function fitGroup(rule: PlacementRepeat, layers: Layer[], tight = false): PlacementRepeat {
  const group = rule.group!;
  const box = extent(layers);
  const turned = (rule.turns ?? 0) % 2;
  const width = Math.max(tight ? 0 : group.width, turned ? box.height : box.width);
  const height = Math.max(tight ? 0 : group.height, turned ? box.width : box.height);
  if (width > MAX_ROWS || height > MAX_ROWS) throw new Error('The group exceeds the maximum repeat size.');
  return { ...rule, gapY:Math.max(1-height,rule.gapY), group: { ...group, width, height } };
}

export function groupRepeat(layers: Layer[], selection: Layer[], anchor: Layer) {
  if (selection.length < 2 || !selection.includes(anchor) ||
    selection.some(l => l.section !== anchor.section || l.bandId !== anchor.bandId || l.repeat?.group)) {
    throw new Error('Select at least two ungrouped layers in the same panel.');
  }
  const rule = { ...(anchor.repeat ?? defaultRepeat), group: { id: crypto.randomUUID(), width: 0, height: 0 } };
  if (rule.gapX > MAX_ROWS || rule.gapY > MAX_ROWS) throw new Error('Reduce the gap before grouping.');
  return setRepeat(layers, selection, fitGroup(rule, selection, true));
}

export function assignBand(canvas: Canvas, layer: Layer, bandId?: string) {
  if (!canvas.triangle) return canvas.layers;
  const group = members(canvas.layers,layer);
  const band = bandRange(canvas.triangle,canvas.height,bandId);
  const dy = band ? band.bottom - extent(group).bottom : 0;
  return canvas.layers.map(l => group.includes(l) ? {...l,bandId:band?.id,bottom:l.bottom+dy} : l);
}

// Retain each member's visible pitch when detaching it from its neighbours.
export function independentLayer(layer: Layer): Layer {
  const group = layer.repeat?.group;
  if (!group) return layer;
  const { axis, style, shift, turns = 0, gapX, gapY } = layer.repeat!;
  return { ...layer, repeat: { axis, style, shift, turns,
    gapX: Math.max(0, gapX + group.width - (turns % 2 ? layerHeight(layer) : layer.width)),
    gapY: gapY + group.height - (turns % 2 ? layer.width : layerHeight(layer)) } };
}

export function ungroup(layers: Layer[], anchor: Layer) {
  const ids = new Set(members(layers, anchor).map(l => l.id));
  return layers.map(l => ids.has(l.id) ? independentLayer(l) : l);
}

// Ungrouping can leave a member's anchor outside the board. Let it step back
// one cell at a time without snapping to the first visible position.
export function positionLimits(canvas: Canvas, b: PlacementBox) {
  return {
    x: { min: Math.min(b.x, 1 - b.width), max: Math.max(b.x, canvas.width - 1) },
    bottom: { min: Math.min(b.bottom, 1 - b.height), max: Math.max(b.bottom, canvas.height - 1) },
  };
}

export function movePlacement(canvas: Canvas, layer: Layer, dx: number, dy: number): Layer {
  const b = extent(members(canvas.layers, layer));
  const limits = positionLimits(canvas, b);
  const x = Math.max(limits.x.min, Math.min(b.x + dx, limits.x.max));
  const bottom = Math.max(limits.bottom.min, Math.min(b.bottom + dy, limits.bottom.max));
  return { ...layer, x: layer.x + x - b.x, bottom: layer.bottom + bottom - b.bottom };
}

// Board drag, keyboard, previews and numeric positioning use the same translation.
// Placement edits (e.g. resizing one member) can grow the unit but never shrink its margins.
export function editPlacement(layers: Layer[], next: Layer, together = true) {
  const old = layers.find(l => l.id === next.id)!;
  const group = old.repeat?.group;
  if (!group) return layers.map(l => l === old ? fitRowGap(next) : l);
  const dx = together ? next.x - old.x : 0;
  const dy = together ? next.bottom - old.bottom : 0;
  const updated = layers.map(l => {
    if (l === old) return next;
    if ((!dx && !dy) || l.section !== old.section || l.repeat?.group?.id !== group.id) return l;
    return { ...l, x: l.x + dx, bottom: l.bottom + dy };
  });
  if (together && old.width === next.width && layerHeight(old) === layerHeight(next)) return updated;
  const selection = members(updated, next);
  const rule = fitGroup(next.repeat!, selection);
  return rule.group!.width === group.width && rule.group!.height === group.height
    ? updated : setRepeat(updated, selection, rule);
}
