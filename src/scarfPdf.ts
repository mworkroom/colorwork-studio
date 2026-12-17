import { isTenMark, labelIndices } from './chartGuides';
import { compose, currentDesign, PAGE_ROWS, splitPages, type Scarf } from './scarf';
import { fileSafeName } from './storage';

export async function saveScarfPdf(project: Scarf) {
  const d = currentDesign(project);
  const pixels = compose(d);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ format: 'a4', unit: 'pt', orientation: 'portrait', compress: true, precision: 4 });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const cell = Math.min(8, (pageWidth - 96) / d.width);
  const left = (pageWidth - d.width * cell) / 2;
  const right = pageWidth - left;
  const bottom = (pageHeight + PAGE_ROWS * 8) / 2;
  const pages = splitPages(d.height);
  const columns = Array.from({ length: d.width }, (_, i) => d.width - i);
  const spacing = Math.ceil((String(d.width).length * 4 + 1) / cell);
  const showCol = labelIndices(columns, spacing === 2 ? 1 : spacing);
  const title = `${project.name}  /  ${d.name}`;
  const canvas = document.createElement('canvas');
  canvas.width = 1320;
  canvas.height = 42;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 32px Arial, "Malgun Gothic", sans-serif';
  ctx.fillText(title, 0, 32, canvas.width);

  pages.forEach(({ first, last }, i) => {
    if (i) pdf.addPage();
    const rows = Array.from({ length: last - first + 1 }, (_, j) => last - j);
    const top = bottom - rows.length * cell;
    const showRow = labelIndices(rows, Math.ceil(7.4 / cell));
    pdf.addImage(canvas, 'PNG', 24, 4, 440, 14, 'scarf-title');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor('#354553');
    pdf.text(`Rows ${first} - ${last}`, pageWidth - 24, 14, { align: 'right' });
    pdf.text(`${d.width} stitches x ${d.height} rows`, 24, pageHeight - 9);
    pdf.text(`${i + 1} / ${pages.length}`, pageWidth - 24, pageHeight - 9, { align: 'right' });

    // Runs keep solid backgrounds small while preserving each stitch exactly.
    rows.forEach((n, r) => {
      const row = pixels[d.height - n];
      for (let start = 0; start < d.width;) {
        let end = start + 1;
        while (end < d.width && row[start] === row[end]) end++;
        pdf.setFillColor(row[start]);
        pdf.rect(left + start * cell, top + r * cell, (end - start) * cell, cell, 'F');
        start = end;
      }
    });
    pdf.setFontSize(7);
    for (const major of [false, true]) {
      pdf.setFont('helvetica', major ? 'bold' : 'normal');
      pdf.setDrawColor(major ? '#d16a33' : '#747d85');
      pdf.setTextColor(major ? '#b54108' : '#354553');
      pdf.setLineWidth(major ? .8 : .32);
      if (!major) {
        pdf.line(right, top, right, bottom);
        pdf.line(left, bottom, right, bottom);
      }
      rows.forEach((n, r) => {
        if (isTenMark(n) !== major) return;
        const y = top + r * cell;
        pdf.line(left, y, right, y);
        if (showRow.has(r)) {
          pdf.text(String(n), left - 5, y + cell / 2, { align: 'right', baseline: 'middle' });
          pdf.text(String(n), right + 5, y + cell / 2, { baseline: 'middle' });
        }
      });
      columns.forEach((n, c) => {
        if (isTenMark(n) !== major) return;
        const x = left + c * cell;
        pdf.line(x, top, x, bottom);
        if (showCol.has(c)) {
          const offset = spacing === 2 && n % 2 === 0 ? 14 : 6;
          pdf.text(String(n), x + cell / 2, top - offset, { align: 'center', baseline: 'middle' });
          pdf.text(String(n), x + cell / 2, bottom + offset, { align: 'center', baseline: 'middle' });
        }
      });
    }
  });
  pdf.save(`${fileSafeName(project.name)}-${fileSafeName(d.name)}.pdf`);
}
