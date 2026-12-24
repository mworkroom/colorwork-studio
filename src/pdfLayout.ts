import { MAX_ROWS, PAGE_ROWS, splitPages, type Design } from './scarf.ts';

export const papers = {
  A4: [595.28, 841.89], Letter: [612, 792], A3: [841.89, 1190.55], A5: [419.53, 595.28],
} as const;

export type PdfOptions = {
  format: 'paged' | 'continuous';
  paper: keyof typeof papers;
  landscape: boolean;
  rows: number;
  interval: number;
  numbers: 'all' | 'rows' | 'none';
  legend: 'every' | 'first' | 'none';
  chart: 'combined' | 'front' | 'back';
  ratio: 'auto' | 'square' | 'knit';
};

export const defaults: PdfOptions = {
  format: 'paged', paper: 'A4', landscape: false, rows: PAGE_ROWS, interval: 10,
  numbers: 'all', legend: 'every', chart: 'combined', ratio: 'auto',
};

export function validPageRows(rows: number) {
  return Number.isInteger(rows) && rows >= 1 && rows <= MAX_ROWS;
}

// Ignore unknown preferences in imported backups without losing the artwork.
export function pdfOptions(o?: PdfOptions): PdfOptions {
  if (!o) return { ...defaults };
  return {
    format: o.format === 'continuous' ? o.format : defaults.format,
    paper: Object.hasOwn(papers, o.paper) ? o.paper : defaults.paper,
    landscape: o.landscape === true,
    rows: validPageRows(o.rows) ? o.rows : defaults.rows,
    interval: [0, 5, 10, 20, 25, 50].includes(o.interval) ? o.interval : defaults.interval,
    numbers: ['all', 'rows', 'none'].includes(o.numbers) ? o.numbers : defaults.numbers,
    legend: ['every', 'first', 'none'].includes(o.legend) ? o.legend : defaults.legend,
    chart: ['combined', 'front', 'back'].includes(o.chart) ? o.chart : defaults.chart,
    ratio: ['auto', 'square', 'knit'].includes(o.ratio) ? o.ratio : defaults.ratio,
  };
}

export function pdfLayout(d: Design, o: PdfOptions) {
  const continuous = o.format === 'continuous';
  const combined = !!d.doubleKnit && o.chart === 'combined';
  const key = combined && o.legend !== 'none';
  const knit = o.ratio === 'knit' || (o.ratio === 'auto' && continuous);
  const ratio = knit ? d.gauge.stitches / d.gauge.rows : 1;
  const [short, long] = papers[o.paper];
  const width = continuous ? papers.A4[0] : o.landscape ? long : short;
  const paperHeight = o.landscape ? short : long;
  const pages = splitPages(d.height, continuous ? d.height : o.rows);
  const perPage = pages[0].last;
  const margin = (o.numbers === 'all' ? 37 : 25)+(d.triangle?20:0);
  const footer = (key ? 94 : margin)+(d.triangle?30:0);
  const columnFit = (width - (o.numbers === 'none' ? 48 : 96)) / d.width;
  const rowFit = (paperHeight - margin - footer) / perPage / ratio;
  const cell = Math.min(columnFit, continuous ? 24 : Math.min(24, rowFit));
  const rowHeight = cell * ratio;
  const height = continuous ? margin + d.height * rowHeight + footer : paperHeight;
  // Keep a fixed baseline and cell size on every page, including the last one.
  const bottom = height - footer;
  const left = (width - d.width * cell) / 2;
  // Scale all coordinates together before jsPDF's 14,400 pt page limit.
  const scale = Math.min(1, 14399 / height);
  return { pages, width, height, cell, rowHeight, left, bottom, scale, key, combined, knit, continuous };
}

export type PdfLayout = ReturnType<typeof pdfLayout>;
