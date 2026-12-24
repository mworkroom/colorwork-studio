import { composePanel, type Design } from './scarf.ts';
import { assemble, type Panel } from './workspace.ts';
import { CLEAR } from './motif.ts';

export type ImageView = 'worn' | 'flat';
export type ImageFace = 'front' | 'back' | 'both';
export type ImageOptions = { view: ImageView; face: ImageFace; knit: boolean };
type Piece = { pixels: string[][]; x: number; y: number; width: number; height: number };
export type ImagePlan = { pieces: Piece[]; width: number; height: number; ratio: number };

// Coordinates are in stitch widths. A horizontal neck exchanges stitch and row axes.
export function designImage(d: Design, back: Design | undefined, options: ImageOptions): ImagePlan {
  const ratio = options.knit ? d.gauge.stitches / d.gauge.rows : 1;
  const worn = !!d.layout && options.view === 'worn';
  const both = !!back && options.face === 'both';
  const neck = worn ? d.layout!.neck * ratio : 0;
  const gap = Math.max(1, Math.round(d.width * .12));
  const span = worn ? Math.max(neck, 2 * d.width + gap) : d.width;
  const between = Math.max(1, Math.round(d.width * .5));
  const pieces: Piece[] = [];
  function face(isBack: boolean, offset: number) {
    function panel(key: Panel) {
      // Worn shows the editor. A flat scarf follows the actual knitted faces.
      const swapped = !worn && key !== 'canvas' && !!d.layout?.swapFaces?.[key];
      return composePanel(back && isBack !== swapped ? back : d, key);
    }
    if (!worn) {
      const pixels = d.layout
        ? assemble({ left: panel('left'), neck: panel('neck'), right: panel('right') })
        : panel('canvas');
      pieces.push({ pixels, x: offset, y: 0, width: d.width, height: d.height * ratio });
      return;
    }
    pieces.push({ pixels: panel('neck'), x: offset + (span - neck) / 2, y: 0, width: neck, height: d.width });
    for (const key of ['left', 'right'] as const) {
      pieces.push({ pixels: panel(key), x: offset + (key === 'left' ? 0 : span - d.width), y: d.width + gap,
        width: d.width, height: d.layout![key] * ratio });
    }
  }
  face(!!back && options.face === 'back', 0);
  if (both) face(true, span + between);
  return {
    pieces, ratio, width: both ? span * 2 + between : span,
    height: Math.max(...pieces.map(p => p.y + p.height)),
  };
}

export function imageSize(plan: ImagePlan, scale: number) {
  return { width: Math.round(plan.width * scale), height: Math.round(plan.height * scale) };
}

export function imageScales(plan: ImagePlan) {
  // Avoid losing a row at low resolution, and oversized browser canvas allocations.
  const minimum = Math.max(1, Math.ceil(1 / plan.ratio));
  return [...new Set([minimum, 2, 4, 8, 16, 32])].filter(scale => {
    const { width, height } = imageSize(plan, scale);
    return scale >= minimum && Math.max(width, height) <= 16384 && width * height <= 16777216;
  });
}

export function paintDesign(canvas: HTMLCanvasElement, plan: ImagePlan, scale: number, background: string) {
  const { width, height } = imageSize(plan, scale);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image unavailable. Try a smaller size.');
  if (background !== 'transparent') {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = false;
  const source = document.createElement('canvas');
  for (const piece of plan.pieces) {
    const { pixels, x, y } = piece;
    source.width = pixels[0].length;
    source.height = pixels.length;
    const sourceCtx = source.getContext('2d')!;
    const data = sourceCtx.createImageData(source.width, source.height);
    let i = 0;
    for (const row of pixels) for (const hex of row) {
      if (hex===CLEAR) { i+=4; continue; }
      const color = parseInt(hex.slice(1), 16);
      data.data[i++] = color >> 16;
      data.data[i++] = (color >> 8) & 255;
      data.data[i++] = color & 255;
      data.data[i++] = 255;
    }
    sourceCtx.putImageData(data, 0, 0);
    // Round shared edges, so that fractional gauge ratios cannot clip an end.
    const left = Math.round(x * scale), top = Math.round(y * scale);
    ctx.drawImage(source, left, top, Math.round((x + piece.width) * scale) - left, Math.round((y + piece.height) * scale) - top);
  }
}
