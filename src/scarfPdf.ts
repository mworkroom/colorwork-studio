import { labelIndices } from './chartGuides.ts';
import { compose, currentDesign, type Scarf } from './scarf.ts';
import { sectionKeys, panelNames, rowRange } from './workspace.ts';
import { fileSafeName } from './storage.ts';
import { doubleChart, instructions, pairs } from './doubleKnitting.ts';
import { pdfLayout, type PdfOptions } from './pdfLayout.ts';
import type { jsPDF as Pdf } from 'jspdf';

type Align = 'left' | 'center' | 'right';
export type Painter = {
  rect: (x: number, y: number, w: number, h: number, color: string) => void;
  line: (x: number, y: number, x2: number, y2: number, color: string, weight: number) => void;
  text: (value: string, x: number, y: number, size: number, align?: Align, bold?: boolean, color?: string) => void;
  title: (value: string, width: number) => void;
};

export function chartPixels(project: Scarf, chart: PdfOptions['chart'], proof?: ReturnType<typeof doubleChart>) {
  const d = currentDesign(project);
  if (!d.doubleKnit) return { pixels: compose(d) };
  const result = proof ?? doubleChart(d);
  const { yarns, chart: grid } = result;
  if (chart === 'combined') return { pixels: grid.rows.map(row => Array.from(row, c => grid.palette[+c])), proof: result };
  // Decode the already paired chart so Output sides also applies to single faces.
  const colors = pairs.map(pair => pair[chart] === 'MC' ? yarns.mc : yarns.cc);
  const pixels = grid.rows.map(row => {
    const cells = Array.from(row, c => colors[+c]);
    return chart === 'back' ? cells.reverse() : cells;
  });
  return { pixels };
}

export function pdfDocument(project: Scarf, options: PdfOptions, data: ReturnType<typeof chartPixels>) {
  const design = currentDesign(project);
  const layout = pdfLayout(design, options);
  const face = options.chart === 'front' ? 'Side A' : 'Side B';
  const suffix = !design.doubleKnit ? '' : layout.combined ? '-double' : '-' + face.replace(' ', '-');
  const title = `${project.name}  /  ${design.name}` + (design.doubleKnit && !layout.combined ? '  /  ' + face : '');
  const filename = `${fileSafeName(project.name)}-${fileSafeName(design.name)}${suffix}.pdf`;
  return { design, title, filename, options, layout, ...data };
}
export type PdfDocument = ReturnType<typeof pdfDocument>;

export function pageSections(doc: PdfDocument, page: number) {
  const { layout } = doc.design;
  if (!layout) return '';
  const { first, last } = doc.layout.pages[page];
  return sectionKeys.filter(key => {
    const range = rowRange(layout, key);
    return range.first <= last && range.last >= first;
  }).map(key => panelNames[key]).join(' / ');
}

const ink = '#283E51';
function drawKey(p: Painter, doc: PdfDocument) {
  const { width, bottom } = doc.layout;
  const { yarns, chart } = doc.proof!;
  const y = bottom + 27, col = (width - 40) / 4;
  const size = Math.min(9, col / 11);
  const compact = col < 116;
  p.text('DOUBLE KNITTING', 20, y + 5, size, 'left', true);
  [yarns.mc, yarns.cc].forEach((hex, i) => {
    const x = 20 + (.92 + i * .83) * col;
    p.rect(x, y, 10, 10, '#98A3AE');
    p.rect(x + .6, y + .6, 8.8, 8.8, hex);
    p.text(`${i ? 'CC' : 'MC'} ${hex.toUpperCase()}`, x + 14, y + 5, size, 'left', true);
  });
  p.text('A  Right to left    /    B  Left to right', width - 20, y + 5, size, 'right');
  chart.palette.forEach((color, i) => {
    const x = 20 + i * col;
    const swatch = compact ? 14 : 20;
    p.rect(x, y + 18, swatch, 20, '#98A3AE');
    p.rect(x + .6, y + 18.6, swatch - 1.2, 18.8, color);
    p.text((compact ? 'A   ' : 'Side A   ') + instructions(i, 'A'), x + swatch + 5, y + 22, size);
    p.text((compact ? 'B   ' : 'Side B   ') + instructions(i, 'B'), x + swatch + 5, y + 34, size);
  });
}

// Both renderers draw the same page. Preview may skip rows outside the viewport.
export function paintPage(p: Painter, doc: PdfDocument, page: number, from = 0, to = Infinity) {
  const { design: d, pixels, layout, options: o } = doc;
  const { width, height, pages, left, bottom, cell, rowHeight, combined } = layout;
  const { first, last } = pages[page];
  const right = width - left;
  const count = last - first + 1;
  const top = bottom - count * rowHeight;
  const begin = Math.max(0, Math.floor((from - top - 10) / rowHeight));
  const end = Math.min(count, Math.ceil((to - top + 10) / rowHeight));
  const sections = pageSections(doc, page);
  const header = (sections && width > 480 ? sections + '     ' : '') + `Rows ${first} - ${last}`;
  p.title(doc.title, width - (width > 480 ? 210 : 140));
  p.text(header, width - 20, 12, 9, 'right');
  p.text(`${d.width} ${combined ? 'pairs' : 'stitches'} x ${d.height} rows`, 20, height - 10, 9);
  p.text(`${page + 1} / ${pages.length}`, width - 20, height - 10, 9, 'right');
  const swaps = sectionKeys.filter(key => d.layout?.swapFaces?.[key]);
  if (d.doubleKnit && swaps.length) p.text('Swapped: ' + swaps.map(k => panelNames[k]).join(', '),
    width * .55, height - 10, 9, 'center');

  for (let r = begin; r < end; r++) {
    const row = pixels[d.height - last + r];
    for (let start = 0; start < d.width;) {
      let next = start + 1;
      while (next < d.width && row[start] === row[next]) next++;
      p.rect(left + start * cell, top + r * rowHeight, (next - start) * cell, rowHeight, row[start]);
      start = next;
    }
  }

  const columns = Array.from({ length: d.width }, (_, i) => d.width - i);
  const rows = Array.from({ length: count }, (_, i) => last - i);
  const spacing = Math.ceil((String(d.width).length * 4 + 1) / cell);
  const showCol = labelIndices(columns, spacing === 2 ? 1 : spacing, o.interval);
  const rowFont = Math.min(7, Math.max(6, rowHeight * .94));
  const showRow = labelIndices(rows, Math.ceil((rowFont + .35) / rowHeight), o.interval);
  const major = (n: number) => o.interval > 0 && n % o.interval === 0;
  const thin = Math.min(.32, cell * .18, rowHeight * .18);
  p.line(right, top, right, bottom, '#747D85', thin);
  p.line(left, bottom, right, bottom, '#747D85', thin);
  for (const bold of [false, true]) {
    const stroke = bold ? '#D16A33' : '#747D85';
    const color = bold ? '#B54108' : ink;
    const weight = bold ? thin * 2.5 : thin;
    for (let r = begin; r < end; r++) {
      const n = rows[r];
      if (major(n) !== bold) continue;
      const y = top + r * rowHeight;
      p.line(left, y, right, y, stroke, weight);
      if (o.numbers !== 'none' && showRow.has(r)) {
        p.text(String(n), left - 5, y + rowHeight / 2, rowFont, 'right', bold, color);
        p.text(String(n), right + 5, y + rowHeight / 2, rowFont, 'left', bold, color);
      }
    }
    columns.forEach((n, c) => {
      if (major(n) !== bold) return;
      const x = left + c * cell;
      p.line(x, top, x, bottom, stroke, weight);
      if (o.numbers === 'all' && showCol.has(c)) {
        const offset = spacing === 2 && n % 2 === 0 ? 14 : 6;
        p.text(String(n), x + cell / 2, top - offset, 7, 'center', bold, color);
        p.text(String(n), x + cell / 2, bottom + offset, 7, 'center', bold, color);
      }
    });
  }
  if (layout.key && (page === 0 || o.legend === 'every')) drawKey(p, doc);
}

function vectorPainter(pdf: Pdf, scale: number): Painter {
  let titleImage: HTMLCanvasElement;
  return {
    rect(x, y, w, h, color) {
      pdf.setFillColor(color);
      pdf.rect(x * scale, y * scale, w * scale, h * scale, 'F');
    },
    line(x, y, x2, y2, color, weight) {
      pdf.setDrawColor(color);
      pdf.setLineWidth(weight * scale);
      pdf.line(x * scale, y * scale, x2 * scale, y2 * scale);
    },
    text(value, x, y, size, align = 'left', bold = false, color = ink) {
      pdf.setTextColor(color);
      pdf.setFont('helvetica', bold ? 'bold' : 'normal');
      pdf.setFontSize(size * scale);
      pdf.text(value, x * scale, y * scale, { align, baseline: 'middle' });
    },
    title(value, width) {
      if (!titleImage) {
        titleImage = document.createElement('canvas');
        titleImage.width = Math.round(width * 3);
        titleImage.height = 48;
        const ctx = titleImage.getContext('2d')!;
        ctx.font = 'bold 32px Arial, "Malgun Gothic", sans-serif';
        ctx.fillStyle = ink;
        ctx.fillText(value, 0, 35, titleImage.width);
      }
      pdf.addImage(titleImage, 'PNG', 20 * scale, 4 * scale, width * scale, 16 * scale, 'scarf-title');
    },
  };
}

export async function saveScarfPdf(doc: PdfDocument) {
  const { jsPDF } = await import('jspdf');
  const { width, height, scale, pages } = doc.layout;
  const format = [width * scale, height * scale];
  const orientation = width > height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ format, orientation, unit: 'pt', compress: true, precision: 6 });
  if (doc.layout.continuous) pdf.setDisplayMode('fullwidth', 'continuous');
  const painter = vectorPainter(pdf, scale);
  pages.forEach((_, page) => {
    if (page) pdf.addPage(format, orientation);
    paintPage(painter, doc, page);
  });
  pdf.save(doc.filename);
}
