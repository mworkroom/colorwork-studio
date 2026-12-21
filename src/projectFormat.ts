import { validateProject, validGridSize, type Cell, type Chart, type Project } from './model.ts';

type StoredChart = Omit<Chart, 'sourceImage' | 'cells'> & { tiles: Cell[]; grid: number[][] };
type StoredProject = Omit<Project, 'version' | 'charts'> & { version: 2; charts: StoredChart[] };

// Edits replace the cells array. Palette changes and repeated saves can reuse the same grid.
const grids = new WeakMap<Cell[][], Pick<StoredChart, 'tiles' | 'grid'>>();

function packGrid(cells: Cell[][]) {
  const cached = grids.get(cells);
  if (cached) return cached;
  const tiles: Cell[] = [];
  const index = new Map<string, number>();
  const grid = cells.map(row => row.map(cell => {
    const key = JSON.stringify(cell);
    let id = index.get(key);
    if (id === undefined) {
      id = tiles.length;
      index.set(key, id);
      tiles.push(cell);
    }
    return id;
  }));
  const result = { tiles, grid };
  grids.set(cells, result);
  return result;
}

// One boundary for IndexedDB, localStorage, downloads and folder backups.
export function packProject(project: Project): StoredProject {
  const charts = project.charts.map(({ sourceImage: _image, cells, ...chart }) => ({
    ...chart, ...packGrid(cells),
  }));
  return { ...project, version: 2, charts };
}

export function projectJSON(project: Project) {
  return JSON.stringify(packProject(project));
}

export function readProject(input: unknown): Project | undefined {
  if (!input || typeof input !== 'object') return;
  const data = input as Partial<StoredProject>;
  if (data.version !== 2) return validateProject(input) ? input : undefined;
  if (!Array.isArray(data.charts) || data.charts.length > 50) return;
  const charts: Chart[] = [];
  for (const item of data.charts) {
    if (!item || typeof item !== 'object' || 'sourceImage' in item || !validGridSize(item.rows, item.cols)) return;
    const { tiles, grid, ...chart } = item;
    if (!Array.isArray(tiles) || tiles.length > chart.rows * chart.cols ||
        !Array.isArray(grid) || grid.length !== chart.rows) return;
    const cells: Cell[][] = [];
    for (const row of grid) {
      if (!Array.isArray(row) || row.length !== chart.cols ||
          !row.every(i => Number.isInteger(i) && i >= 0 && i < tiles.length)) return;
      cells.push(row.map(i => ({ ...tiles[i] })));
    }
    charts.push({ ...chart, cells });
  }
  const project = { ...data, version: 1, charts };
  return validateProject(project) ? project : undefined;
}
