/**
 * "Magic background": keep the people from a photo and replace everything
 * else with a prepared scene image.
 */

import { createCanvas, get2d, loadImage } from './canvas';
import { boxMean, resampleBilinear, smoothstep } from './matte';
import type { PersonMask } from './segment';

const bgCache = new Map<string, Promise<HTMLImageElement | null>>();

export function loadSceneImage(url: string): Promise<HTMLImageElement | null> {
  let p = bgCache.get(url);
  if (!p) {
    p = loadImage(url);
    bgCache.set(url, p);
  }
  return p;
}

/** Share of the photo that is (probably) a person — used to skip empty shots. */
export function personCoverage(mask: PersonMask): number {
  let n = 0;
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i] > 0.5) n++;
  return n / mask.data.length;
}

/**
 * Alpha matte (0–1, photo size) from the person mask. The mask is already
 * edge-refined (see segment.ts); the curve pulls the edge very slightly
 * inward so no wall shows around people, while keeping hair soft.
 */
function buildAlpha(mask: PersonMask, width: number, height: number): Float32Array {
  const src =
    mask.width === width && mask.height === height
      ? mask.data
      : resampleBilinear(mask.data, mask.width, mask.height, width, height);
  const alpha = new Float32Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = smoothstep(0.3, 0.9, src[i]);
  return alpha;
}

/** Block size of the colour-estimate grid used for edge decontamination. */
const DECON_BLOCK = 8;

/**
 * Person layer (photo pixels + matte alpha) with the old background's colour
 * removed from the semi-transparent edge pixels, so no light/dark halo of the
 * real room remains around hair and shoulders.
 *
 * For an edge pixel I = αF + (1-α)B, so F ≈ I + (1-α)(F̂ - B̂), where F̂/B̂ are
 * local averages of nearby confident person/background colours.
 */
function personLayer(photo: HTMLCanvasElement, alpha: Float32Array): ImageData {
  const { width: w, height: h } = photo;
  const img = get2d(photo).getImageData(0, 0, w, h);
  const px = img.data;

  // Local foreground/background colour averages on a coarse grid.
  const gw = Math.ceil(w / DECON_BLOCK);
  const gh = Math.ceil(h / DECON_BLOCK);
  const gn = gw * gh;
  const fSum = [new Float32Array(gn), new Float32Array(gn), new Float32Array(gn)];
  const bSum = [new Float32Array(gn), new Float32Array(gn), new Float32Array(gn)];
  const fW = new Float32Array(gn);
  const bW = new Float32Array(gn);
  let anyEdge = false;
  for (let y = 0; y < h; y++) {
    const gy = ((y / DECON_BLOCK) | 0) * gw;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = alpha[i];
      if (a > 0.02 && a < 0.98) anyEdge = true;
      const g = gy + ((x / DECON_BLOCK) | 0);
      const o = i * 4;
      if (a > 0.9) {
        fSum[0][g] += px[o];
        fSum[1][g] += px[o + 1];
        fSum[2][g] += px[o + 2];
        fW[g]++;
      } else if (a < 0.1) {
        bSum[0][g] += px[o];
        bSum[1][g] += px[o + 1];
        bSum[2][g] += px[o + 2];
        bW[g]++;
      }
    }
  }

  if (anyEdge) {
    // Spread the averages over a few blocks (normalised box blur).
    const r = 2;
    const blur = (a: Float32Array) => boxMean(a, gw, gh, r);
    const fw = blur(fW);
    const bw = blur(bW);
    const fC = fSum.map(blur);
    const bC = bSum.map(blur);
    for (let c = 0; c < 3; c++) {
      for (let g = 0; g < gn; g++) {
        fC[c][g] = fw[g] > 1e-6 ? fC[c][g] / fw[g] : -1;
        bC[c][g] = bw[g] > 1e-6 ? bC[c][g] / bw[g] : -1;
      }
    }
    for (let y = 0; y < h; y++) {
      const gy = Math.min(gh - 1, ((y / DECON_BLOCK) | 0)) * gw;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const a = alpha[i];
        if (a <= 0.02 || a >= 0.98) continue;
        const g = gy + ((x / DECON_BLOCK) | 0);
        if (fC[0][g] < 0 || bC[0][g] < 0) continue;
        const k = 1 - a;
        const o = i * 4;
        for (let c = 0; c < 3; c++) px[o + c] = px[o + c] + k * (fC[c][g] - bC[c][g]);
      }
    }
  }
  for (let i = 0, o = 3; i < alpha.length; i++, o += 4) px[o] = Math.round(alpha[i] * 255);
  return img;
}

/** Draw `img` to fully cover the canvas (center crop). */
function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

/**
 * Photo with its background replaced by `scene`. `photo` and `mask` must
 * describe the same image (already cropped to the slot's shape).
 */
export function composeScene(photo: HTMLCanvasElement, mask: PersonMask, scene: HTMLImageElement): HTMLCanvasElement {
  const { width, height } = photo;
  const alpha = buildAlpha(mask, width, height);

  // Person layer = photo pixels (edge-decontaminated) with the matte as alpha.
  const person = createCanvas(width, height);
  const pctx = get2d(person);
  pctx.putImageData(personLayer(photo, alpha), 0, 0);
  // Gentle cool grade so indoor-lit people sit better in a night scene.
  pctx.globalCompositeOperation = 'source-atop';
  pctx.fillStyle = 'rgba(40, 60, 160, 0.08)';
  pctx.fillRect(0, 0, width, height);

  const out = createCanvas(width, height);
  const ctx = get2d(out);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  drawCoverImage(ctx, scene, width, height);
  // Soft glow from the scene around the silhouette ("light wrap").
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.shadowColor = 'rgba(160, 180, 255, 0.9)';
  ctx.shadowBlur = Math.round(width / 60);
  ctx.drawImage(person, 0, 0);
  ctx.restore();
  ctx.drawImage(person, 0, 0);
  return out;
}
