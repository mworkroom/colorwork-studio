import { axisNumbers, type Project, type SymbolKind } from './model';
import { fileSafeName } from './storage';
import { hexRgb } from './image';

export async function savePdf(project: Project, { includeChartNames = project.charts.length > 1 }: { includeChartNames?: boolean } = {}) {
  if (!project.charts.length) throw new Error('Import a chart before saving a PDF.');
  const { jsPDF } = await import('jspdf');
  const first = project.charts[0];
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: first.cols / first.rows > 1.45 ? 'landscape' : 'portrait' });
  const groupColors = new Map(project.palette.map((entry) => [entry.id, entry.color]));

  function drawTitle(name: string, size: number, baseline: number) {
    const width = pdf.internal.pageSize.getWidth() - 30;
    const lineHeight = size * 1.2 * 25.4 / 72;
    pdf.setTextColor(20, 20, 20);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(size);

    // Helvetica lacks Hangul. Render only unsupported titles with the browser's fonts.
    const canvas = /[^\x20-\x7e]/.test(name) ? document.createElement('canvas') : null;
    const context = canvas?.getContext('2d');
    const scale = 12; // pixels per mm, approximately 300 dpi
    if (canvas && context) {
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(lineHeight * scale);
      context.font = `bold ${size * 25.4 / 72 * scale}px Arial, "Malgun Gothic", sans-serif`;
      context.fillStyle = '#141414';
    }

    const measure = (text: string) => context ? context.measureText(text).width / scale : pdf.getTextWidth(text);
    const lines = [''];
    for (const char of name) {
      const i = lines.length - 1;
      if (measure(lines[i] + char) <= width) lines[i] += char;
      else if (i === 2) {
        // Bound the header height even for unusually long imported filenames.
        while (measure(lines[i] + '...') > width) lines[i] = lines[i].slice(0, -1);
        lines[i] += '...';
        break;
      } else lines.push(char.trimStart());
    }
    lines.forEach((line, index) => {
      const y = baseline + index * lineHeight;
      if (canvas && context) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillText(line, 0, canvas.height * 0.78);
        pdf.addImage(canvas, 'PNG', 15, y - lineHeight * 0.78, width, lineHeight);
      } else pdf.text(line, 15, y);
    });
    return baseline + (lines.length - 1) * lineHeight;
  }

  function drawGlyph(kind: SymbolKind, x: number, y: number, size: number) {
    const line = (x1: number, y1: number, x2: number, y2: number) => pdf.line(x + x1 * size, y + y1 * size, x + x2 * size, y + y2 * size);
    const lines: Record<Exclude<SymbolKind, 'YO' | 'M1'>, number[][]> = {
      SSK: [[0.2, 0.17, 0.8, 0.83]],
      K2tog: [[0.2, 0.83, 0.8, 0.17]],
      M1L: [[0.18, 0.2, 0.72, 0.65], [0.72, 0.25, 0.72, 0.85]],
      M1R: [[0.82, 0.2, 0.28, 0.65], [0.28, 0.25, 0.28, 0.85]],
    };
    const stroke = (r: number, g: number, b: number, width: number) => {
      pdf.setDrawColor(r, g, b);
      pdf.setLineWidth(width);
      if (kind === 'YO') pdf.circle(x + size / 2, y + size / 2, size * 0.31);
      else if (kind === 'M1') { pdf.circle(x + size / 2, y + size * 0.59, size * 0.28); line(0.5, 0.11, 0.5, 0.31); }
      else lines[kind].forEach(([x1, y1, x2, y2]) => line(x1, y1, x2, y2));
    };
    stroke(255, 255, 255, Math.max(0.5, size * 0.18));
    stroke(20, 20, 20, Math.max(0.25, size * 0.09));
  }

  project.charts.forEach((chart, index) => {
    const orientation = chart.cols / chart.rows > 1.45 ? 'landscape' : 'portrait';
    if (index) pdf.addPage('a4', orientation);
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    function drawHeader() {
      const sameName = chart.name === project.name;
      const projectY = drawTitle(project.name, includeChartNames && sameName ? 18 : 16, 16);
      if (includeChartNames && !sameName) return drawTitle(chart.name, 18, projectY + 9) + 10;
      return projectY + 12;
    }
    const y0 = drawHeader();
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const legendWidth = Math.min(48, Math.max(30, ...project.palette.map((entry) => pdf.getTextWidth(entry.label) + 10)));
    const rows = axisNumbers(chart.rows, chart.rowStart, chart.rowStep);
    const cols = axisNumbers(chart.cols, chart.colStart, chart.colStep);
    const left = 15;
    const gap = Math.max(13, pdf.getTextWidth(String(rows[0])) + 7);
    const chartAreaWidth = pageWidth - left - 15 - legendWidth - gap;
    const cell = Math.min(8, chartAreaWidth / chart.cols, (pageHeight - y0 - 14) / chart.rows);
    const x0 = left + (chartAreaWidth - chart.cols * cell) / 2;
    chart.cells.forEach((line, r) => line.forEach((item, c) => {
      const color = item.noStitch ? '#DFE4E8' : groupColors.get(item.groupId || '') || item.sourceColor;
      const [red, green, blue] = hexRgb(color);
      pdf.setFillColor(red, green, blue);
      pdf.rect(x0 + c * cell, y0 + r * cell, cell, cell, 'F');
      if (item.noStitch) {
        pdf.setDrawColor(85, 96, 106);
        pdf.setLineWidth(0.17);
        pdf.line(x0 + c * cell + cell * 0.28, y0 + r * cell + cell * 0.28, x0 + (c + 1) * cell - cell * 0.28, y0 + (r + 1) * cell - cell * 0.28);
        pdf.line(x0 + (c + 1) * cell - cell * 0.28, y0 + r * cell + cell * 0.28, x0 + c * cell + cell * 0.28, y0 + (r + 1) * cell - cell * 0.28);
      }
      if (item.symbol && !item.noStitch) drawGlyph(item.symbol, x0 + c * cell, y0 + r * cell, cell);
    }));
    pdf.setDrawColor(90, 90, 90);
    pdf.setLineWidth(0.12);
    for (let c = 0; c <= chart.cols; c++) pdf.line(x0 + c * cell, y0, x0 + c * cell, y0 + chart.rows * cell);
    for (let r = 0; r <= chart.rows; r++) pdf.line(x0, y0 + r * cell, x0 + chart.cols * cell, y0 + r * cell);
    if (chart.repeat) {
      pdf.setDrawColor(226, 32, 47);
      pdf.setLineWidth(0.9);
      pdf.rect(x0 + chart.repeat.left * cell, y0 + chart.repeat.top * cell, (chart.repeat.right - chart.repeat.left + 1) * cell, (chart.repeat.bottom - chart.repeat.top + 1) * cell);
    }
    pdf.setTextColor(55, 55, 55);
    const numberSize = Math.max(5, Math.min(8, cell * 1.7));
    pdf.setFontSize(numberSize);
    const right = x0 + chart.cols * cell;
    const bottom = y0 + chart.rows * cell;
    // On dense grids, leave enough room between labels, always including the starting corner.
    const rowInterval = Math.ceil(numberSize * 25.4 / 72 / cell);
    const colInterval = Math.ceil((Math.max(...cols.map((n) => pdf.getTextWidth(String(n)))) + 0.35) / cell);
    for (let r = rows.length - 1; r >= 0; r -= rowInterval) {
      pdf.text(String(rows[r]), right + 2.2, y0 + (r + 0.5) * cell, { baseline: 'middle' });
    }
    for (let c = cols.length - 1; c >= 0; c -= colInterval) {
      pdf.text(String(cols[c]), x0 + (c + 0.5) * cell, bottom + 4, { align: 'center' });
    }
    const legendX = right + gap;
    let legendY = y0 + 15;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text('Color key', legendX, y0 + 4);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    for (const entry of project.palette) {
      const lines = pdf.splitTextToSize(entry.label, legendWidth - 8) as string[];
      const rowHeight = Math.max(8, lines.length * 4 + 2);
      if (legendY + rowHeight > pageHeight - 14) {
        pdf.addPage('a4', orientation);
        const top = drawHeader();
        pdf.setFontSize(10);
        pdf.text('Color key (continued)', legendX, top + 1);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        legendY = top + 12;
      }
      const [red, green, blue] = hexRgb(entry.color);
      pdf.setFillColor(red, green, blue);
      pdf.setDrawColor(95, 95, 95);
      pdf.rect(legendX, legendY - 4, 5, 5, 'FD');
      pdf.setTextColor(55, 55, 55);
      pdf.text(lines, legendX + 8, legendY);
      legendY += rowHeight;
    }
  });
  pdf.save(`${fileSafeName(project.name)}.pdf`);
}
