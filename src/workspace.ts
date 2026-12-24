// The working grid is always viewed upright. Rotations apply to the finished
// section (including its margins) only when assembling the knitting chart.
export const sectionKeys = ['left', 'neck', 'right'] as const;
export type Section = typeof sectionKeys[number];
export type Panel = Section | 'canvas';
export type Workspace = 'scarf' | 'free' | 'triangle';
export type Layout = {
  type: 'scarf';
  matchSides?: boolean;
  backgrounds?: Partial<Record<Section, string>>;
  swapFaces?: Partial<Record<Section, boolean>>;
} & Record<Section, number>;
export const panelNames = { left: 'Left', neck: 'Neck', right: 'Right', canvas: 'Free Canvas' };
export const defaultLayout: Layout = { type: 'scarf', left: 352, neck: 132, right: 352 };

export function totalRows(layout: Layout) {
  return layout.left + layout.neck + layout.right;
}

type Dimensions = { width: number; height: number; layout?: Layout };

export function panelSize(d: Dimensions, key: Panel, upright = false) {
  if (!d.layout || key === 'canvas') return { width: d.width, height: d.height };
  return key === 'neck' && !upright ? { width: d.layout.neck, height: d.width } : { width: d.width, height: d.layout[key] };
}

export function rowRange(layout: Layout, key: Section) {
  const first = key === 'left' ? 1 : key === 'neck' ? layout.left + 1 : layout.left + layout.neck + 1;
  return { first, last: first + layout[key] - 1 };
}

export function assemble<T>(panels: Record<Section, T[][]>) {
  const { left, neck, right } = panels;
  // Arrays are top first. Neck's left edge meets the top edge of the left panel.
  const turnedRight = right.slice().reverse().map(row => row.slice().reverse());
  const turnedNeck = neck[0].map((_, i) => neck.map(row => row[neck[0].length - 1 - i]));
  return [...turnedRight, ...turnedNeck, ...left];
}
