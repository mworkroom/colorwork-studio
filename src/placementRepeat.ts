// Coordinates are whole stitches and rows, measured from the bottom left.
export type PlacementBox = { x: number; bottom: number; width: number; height: number };
export type PlacementRepeat = {
  axis: 'horizontal' | 'vertical' | 'both';
  style: 'straight' | 'staggered' | 'diagonal';
  gapX: number;
  gapY: number;
  shift: number; // signed stitches per band, independent of the layer's x/bottom
  turns?: number; // clockwise quarter turns of the repeat axes when moving across scarf panels
  // Members stay in the flat layer stack. The unit includes any internal margins.
  group?: { id: string; width: number; height: number };
};

export function validRepeat(rule: PlacementRepeat, limit: number) {
  return !!rule && !Array.isArray(rule)
    && ['horizontal', 'vertical', 'both'].includes(rule.axis)
    && ['straight', 'staggered', 'diagonal'].includes(rule.style)
    // A detached motif inherits the gap plus the space occupied by its former neighbours.
    && Number.isInteger(rule.gapX) && rule.gapX >= 0 && rule.gapX <= (rule.group ? limit : 2 * limit)
    && Number.isInteger(rule.gapY) && rule.gapY > -(rule.group?.height ?? limit) && rule.gapY <= (rule.group ? limit : 2 * limit)
    && Number.isInteger(rule.shift) && Math.abs(rule.shift) <= limit
    && (rule.turns === undefined || (Number.isInteger(rule.turns) && rule.turns >= 0 && rule.turns < 4))
    && (rule.group === undefined || (!!rule.group && typeof rule.group.id === 'string'
      && !!rule.group.id.trim() && rule.group.id.length <= 256
      && [rule.group.width,rule.group.height].every(n => Number.isInteger(n) && n > 0 && n <= limit)));
}

export function turnRepeat(rule: PlacementRepeat, clockwise: boolean): PlacementRepeat {
  const { turns = 0, ...rest } = rule;
  const next = (turns + (clockwise ? 1 : 3)) % 4;
  return next ? { ...rest, turns: next } : rest;
}

export function sameRepeat(a: PlacementRepeat, b: PlacementRepeat) {
  return a.axis === b.axis && a.style === b.style && a.gapX === b.gapX && a.gapY === b.gapY
    && a.shift === b.shift && (a.turns ?? 0) === (b.turns ?? 0)
    && a.group?.width === b.group?.width && a.group?.height === b.group?.height;
}

export function repeatHeight(rule:PlacementRepeat, width:number, height:number) {
  return rule.group?.height ?? ((rule.turns ?? 0)%2 ? width : height);
}

export function fitsUnit(rule: PlacementRepeat, width: number, height: number) {
  if (repeatHeight(rule,width,height)+rule.gapY<=0) return false;
  if (!rule.group) return true;
  return (rule.turns ?? 0) % 2
    ? height <= rule.group.width && width <= rule.group.height
    : width <= rule.group.width && height <= rule.group.height;
}

// Side B reverses the horizontal axis in knitting coordinates, vertical on the flat neck.
export function mirrorRepeat(rule: PlacementRepeat, neck: boolean): PlacementRepeat {
  const turns = ((neck ? 6 : 4) - (rule.turns ?? 0)) % 4;
  return { ...rule, turns, shift: -rule.shift };
}

export function bandShift(rule: PlacementRepeat, row: number) {
  if (rule.style === 'straight') return 0;
  if (rule.style === 'staggered') return row % 2 ? rule.shift : 0;
  return row * rule.shift;
}

function rotate(x: number, y: number, turns: number) {
  switch (turns) {
    case 1: return [y, -x];
    case 2: return [-x, -y];
    case 3: return [-y, x];
    default: return [x, y];
  }
}

// Resolve an edit by its signed lattice indices even if its original tile
// has moved outside the visible canvas. Disabled axes leave the edit dormant.
export function placementAt(tile: PlacementBox, rule: PlacementRepeat | undefined, row: number, col: number) {
  if (!rule || (row && rule.axis === 'horizontal') || (col && rule.axis === 'vertical')
    || !fitsUnit(rule,tile.width,tile.height)) return;
  const turns = rule.turns ?? 0;
  const width = rule.group?.width ?? (turns % 2 ? tile.height : tile.width);
  const height = repeatHeight(rule,tile.width,tile.height);
  const [dx,dy] = rotate(col*(width+rule.gapX)+bandShift(rule,row),row*(height+rule.gapY),turns);
  return {row,col,x:tile.x+dx,bottom:tile.bottom+dy};
}

// Only visit copies intersecting the requested box. Index (0, 0) is always
// the original, including when it is offscreen. Never wrap the identity of
// a diagonal copy when its displacement exceeds a horizontal period.
export function* placements(tile: PlacementBox, rule: PlacementRepeat | undefined, view: PlacementBox) {
  if (view.width <= 0 || view.height <= 0 || tile.width <= 0 || tile.height <= 0) return;
  if (rule && !fitsUnit(rule, tile.width, tile.height)) return;
  const turns = rule?.turns ?? 0;
  // Bounds on translations that leave at least one cell in the view.
  const [x0, y0] = rotate(view.x - tile.x - tile.width + 1, view.bottom - tile.bottom - tile.height + 1, 4 - turns);
  const [x1, y1] = rotate(view.x - tile.x + view.width - 1, view.bottom - tile.bottom + view.height - 1, 4 - turns);
  const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
  const dx = (rule?.group?.width ?? (turns % 2 ? tile.height : tile.width)) + (rule?.gapX ?? 0);
  const dy = rule ? repeatHeight(rule,tile.width,tile.height)+rule.gapY : tile.height;
  if (dx <= 0 || dy <= 0) return;
  const across = rule && rule.axis !== 'vertical';
  const up = rule && rule.axis !== 'horizontal';
  if (!up && (minY > 0 || maxY < 0)) return;
  const firstRow = up ? Math.ceil(minY / dy) || 0 : 0;
  const lastRow = up ? Math.floor(maxY / dy) : 0;
  for (let row = firstRow; row <= lastRow; row++) {
    const shift = rule ? bandShift(rule, row) : 0;
    if (!across && (shift < minX || shift > maxX)) continue;
    const firstCol = across ? Math.ceil((minX - shift) / dx) || 0 : 0;
    const lastCol = across ? Math.floor((maxX - shift) / dx) : 0;
    for (let col = firstCol; col <= lastCol; col++) {
      const [x, y] = rotate(col * dx + shift, row * dy, turns);
      yield { row, col, x: tile.x + x, bottom: tile.bottom + y };
    }
  }
}
