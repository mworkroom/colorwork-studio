import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from './MotifImport';
import { CLEAR } from './motif';
import { currentDesign, MAX_ROWS, type Scarf } from './scarf';
import type { doubleChart } from './doubleKnitting';
import { defaults, papers, pdfOptions, validPageRows, type PdfOptions } from './pdfLayout';
import { chartPixels, pageSections, paintPage, pdfDocument, saveScarfPdf, type Painter, type PdfDocument } from './scarfPdf';
import './pdfSettings.css';

function canvasPainter(ctx: CanvasRenderingContext2D): Painter {
  return {
    rect(x, y, w, h, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    },
    line(x, y, x2, y2, color, weight) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    },
    text(value, x, y, size, align = 'left', bold = false, color = '#283E51') {
      ctx.fillStyle = color;
      ctx.font = `${bold ? 'bold ' : ''}${size}px Arial, sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(value, x, y);
    },
    title(value, width, y=4) {
      ctx.font = (y===4?'bold 10.67px':'9px')+' Arial, "Malgun Gothic", sans-serif';
      ctx.fillStyle = '#283E51';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(value, 20, y+11.67, width);
    },
  };
}

function PageMap({ doc, page, jump }: { doc: PdfDocument; page: number; jump: (page: number) => void }) {
  const { pixels, design, layout: { pages } } = doc;
  const canvas = useRef<HTMLCanvasElement>(null);
  const { first, last } = pages[page];
  useLayoutEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const image = ctx.createImageData(design.width, design.height);
    let offset = 0;
    for (const line of pixels) for (const color of line) {
      if (color===CLEAR) { offset+=4; continue; }
      const rgb = parseInt(color.slice(1), 16);
      image.data[offset++] = rgb >> 16;
      image.data[offset++] = (rgb >> 8) & 255;
      image.data[offset++] = rgb & 255;
      image.data[offset++] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [pixels, design]);
  const step = pages[0].last;
  return <div className="pdf-map" aria-hidden="true" title="Page breaks · Click to preview a page"
    onClick={e => {
      const box = e.currentTarget.getBoundingClientRect();
      const row = (box.bottom - e.clientY) / box.height * design.height;
      jump(Math.max(0, Math.min(pages.length - 1, Math.floor(row / step))));
    }}>
    <canvas ref={canvas} width={design.width} height={design.height} />
    <div className="pdf-breaks" style={{ backgroundSize: `100% ${step / design.height * 100}%` }} />
    <div className="pdf-current" style={{ bottom: `${(first - 1) / design.height * 100}%`,
      height: `${(last - first + 1) / design.height * 100}%` }} />
  </div>;
}

function Preview({ doc }: { doc: PdfDocument }) {
  const [index, setIndex] = useState(0);
  const [wide, setWide] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { pages, width, height, continuous } = doc.layout;
  const page = Math.min(index, pages.length - 1);
  const range = pages[page];
  const sections = pageSections(doc, page);
  // Render a moving window instead of allocating a scarf-length bitmap.
  useLayoutEffect(() => {
    const el = scroll.current!, sheet = canvas.current!, holder = sheet.parentElement!;
    const ctx = sheet.getContext('2d')!;
    const painter = canvasPainter(ctx);
    let scale = 1;
    function draw() {
      const offset = el.scrollTop;
      const factor = scale * devicePixelRatio;
      ctx.setTransform(factor, 0, 0, factor, 0, -offset * devicePixelRatio);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, offset / scale, width + 1, el.clientHeight / scale + 1);
      paintPage(painter, doc, page, offset / scale, (offset + el.clientHeight) / scale);
    }
    function fit() {
      if (!el.clientWidth || !el.clientHeight) return;
      scale = Math.min((el.clientWidth - 24) / width, continuous || wide ? Infinity : (el.clientHeight - 16) / height);
      const h = Math.ceil(height * scale), visible = Math.min(h, el.clientHeight);
      holder.style.height = h + 'px';
      holder.style.width = Math.floor(width * scale) + 'px';
      sheet.style.height = visible + 'px';
      sheet.width = Math.round(width * scale * devicePixelRatio);
      sheet.height = Math.round(visible * devicePixelRatio);
      el.scrollTop = h;
      draw();
    }
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    el.addEventListener('scroll', draw);
    fit();
    return () => { observer.disconnect(); el.removeEventListener('scroll', draw); };
  }, [doc, page, wide, continuous, width, height]);
  return <section className="pdf-preview" aria-label="PDF preview">
    <div className="pdf-nav sc-group">
      {continuous ? <strong>One page · Rows 1–{range.last}</strong> : <>
        <button aria-label="Previous page" disabled={!page} onClick={() => setIndex(page - 1)}>‹</button>
        <select aria-label="Preview page" value={page} onChange={e => setIndex(+e.target.value)}>
          {pages.map(({ first, last }, i) => <option value={i} key={i}>Page {i+1} · Rows {first}–{last}</option>)}
        </select>
        <button aria-label="Next page" disabled={page === pages.length - 1} onClick={() => setIndex(page + 1)}>›</button>
        <button onClick={() => setWide(!wide)}>{wide ? 'Fit page' : 'Fit width'}</button>
      </>}
    </div>
    <div className="pdf-sheets">
      <div className="pdf-scroll" ref={scroll} tabIndex={0} aria-label="Chart page preview">
        <div><canvas ref={canvas} /></div>
      </div>
      {pages.length > 1 && <PageMap doc={doc} page={page} jump={setIndex} />}
    </div>
    <div className="pdf-caption">{sections && <strong>{sections} · </strong>}
      {continuous ? 'Scroll up from row 1' : `Page ${page + 1} of ${pages.length}`}</div>
  </section>;
}

type Props = {
  project: Scarf; proof?: ReturnType<typeof doubleChart>;
  close: () => void; remember: (options: PdfOptions) => void;
};

export function PdfSettings({ project, proof, close, remember }: Props) {
  const [options, setOptions] = useState(() => pdfOptions(project.pdfOptions));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const d = currentDesign(project);
  const paged = options.format === 'paged';
  const invalid = paged && !validPageRows(options.rows);
  const data = useMemo(() => chartPixels(project, options.chart, proof), [project, options.chart, proof]);
  const doc = useMemo(() => pdfDocument(project, pdfOptions(options), data), [project, options, data]);
  const count = doc.layout.pages.length;
  function update(change: Partial<PdfOptions>) {
    setOptions({ ...options, ...change });
    setError('');
  }
  async function download() {
    setBusy(true);
    try {
      await saveScarfPdf(doc);
      remember(doc.options);
      close();
    } catch (cause) {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : 'PDF export failed.');
    }
  }
  return <Dialog title="PDF settings" close={() => { if (!busy) close(); }}>
    <div className="pdf-body">
      <fieldset disabled={busy} className="pdf-options">
        <div className="motif-heading"><h2>Layout</h2>
          <button className="motif-link" onClick={() => setOptions({ ...defaults })}>Reset defaults</button>
        </div>
        <div className="sc-group pdf-formats">
          <button aria-pressed={paged} onClick={() => update({ format: 'paged' })}>Paged</button>
          <button aria-pressed={!paged} onClick={() => update({ format: 'continuous' })}>Continuous</button>
        </div>
        {paged && <>
          <div className="motif-pair">
            <label>Paper size<select value={options.paper} onChange={e => update({ paper: e.target.value as PdfOptions['paper'] })}>
              {Object.keys(papers).map(size => <option key={size}>{size}</option>)}
            </select></label>
            <label>Orientation<select value={options.landscape ? 'landscape' : 'portrait'} onChange={e => update({ landscape: e.target.value === 'landscape' })}>
              <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
            </select></label>
          </div>
          <label>Rows per page<input type="number" min="1" max={MAX_ROWS} step="1" value={options.rows || ''}
            aria-invalid={invalid} onChange={e => update({ rows: +e.target.value })} /></label>
          {invalid && <span role="alert" className="error-text">Enter a whole number from 1 to {MAX_ROWS}.</span>}
        </>}
        <label>Cell shape<select value={options.ratio} onChange={e => update({ ratio: e.target.value as PdfOptions['ratio'] })}>
          <option value="auto">Auto · {paged ? 'Square' : 'Knit ratio'}</option>
          <option value="square">Square</option><option value="knit">Knit ratio · {d.gauge.stitches} × {d.gauge.rows}</option>
        </select></label>
        <h2>Chart</h2>
        {d.doubleKnit && <label>Double knitting<select value={options.chart} onChange={e => update({ chart: e.target.value as PdfOptions['chart'] })}>
          <option value="combined">Combined chart</option><option value="front">Side A</option><option value="back">Side B</option>
        </select></label>}
        <label>Numbers<select value={options.numbers} onChange={e => update({ numbers: e.target.value as PdfOptions['numbers'] })}>
          <option value="all">All four sides</option><option value="rows">Row numbers only</option><option value="none">None</option>
        </select></label>
        <label>Emphasize lines and numbers<select value={options.interval} onChange={e => update({ interval: +e.target.value })}>
          {[0,5,10,20,25,50].map(n => <option value={n} key={n}>{n ? `Every ${n} cells` : 'None'}</option>)}
        </select></label>
        {doc.layout.combined && <label>Knitting key<select value={options.legend} onChange={e => update({ legend: e.target.value as PdfOptions['legend'] })}>
          <option value="every">Every page</option><option value="first">First page only</option><option value="none">None</option>
        </select></label>}
      </fieldset>
      {invalid ? <div className="pdf-empty">Set the rows per page to preview the chart.</div> : <Preview doc={doc} />}
    </div>
    <footer className="pdf-footer">
      {error ? <span role="alert" className="error-text">{error}</span> :
        <span>All {d.height.toLocaleString('en-US')} rows{!invalid && ` · ${count} page${count === 1 ? '' : 's'} · 1 PDF`}</span>}
      <button className="secondary-button" disabled={busy} onClick={close}>Cancel</button>
      <button className="primary-button" disabled={invalid || busy} onClick={() => void download()}>{busy ? 'Exporting…' : 'Download PDF'}</button>
    </footer>
  </Dialog>;
}
