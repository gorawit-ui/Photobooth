/**
 * Person segmentation with MediaPipe Image Segmenter, fully in the browser.
 * The WASM runtime is served from /mediapipe/ (see vite.config.ts) and the
 * model from /models/, so it works offline. Loaded lazily on first use.
 *
 * Group photos: with one pass over the whole photo every guest is only a few
 * dozen pixels in the 256×256 model input, so edges are rough and people at
 * the frame edge get lost. We therefore also run the model on overlapping
 * square tiles (each filling the model input), blend the confidences with
 * feathered tile borders, clean up stray blobs/pinholes, and finally snap the
 * matte to the photo's real edges with a colour guided filter at full size.
 */

import { SEGMENTATION_MODEL } from '../config/app';
import { createCanvas, get2d } from './canvas';
import { cleanMask, guidedUpsample, resampleBilinear, smoothstep } from './matte';

/** Per-pixel person probability (0–1), row-major, same size as the input. */
export interface PersonMask {
  width: number;
  height: number;
  data: Float32Array;
}

type Segmenter = import('@mediapipe/tasks-vision').ImageSegmenter;

/** Model input size (selfie_multiclass_256x256). */
const MODEL_SIZE = 256;
/** Long side of the working grid the model outputs are merged on. */
const WORK_LONG_SIDE = 640;
/**
 * Max number of tiles (model runs on top of the whole-photo pass). Each run
 * costs one model inference (~20–60 ms on a laptop CPU, much more on slow
 * devices). 4 → 2×2 tiles, each ~1.7× the detail of the single pass;
 * 6 → 3×2/2×3, ~2–2.5× the detail.
 */
const MAX_TILE_BUDGET = 4;
/** Current tile budget; lowered automatically on slow devices (see warmUpSegmenter). */
let tileBudget = MAX_TILE_BUDGET;
/** Minimum overlap between neighbouring tiles (share of the tile side). */
const TILE_OVERLAP = 0.25;
/** Weight of the whole-photo pass vs. the tiles when blending. */
const GLOBAL_WEIGHT = 0.35;
/** Largest matte we return (long side); bigger photos get an upscaled matte. */
const MAX_OUTPUT_LONG_SIDE = 2048;

let segmenterPromise: Promise<Segmenter> | null = null;

function getSegmenter(): Promise<Segmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const fileset = await FilesetResolver.forVisionTasks('/mediapipe');
      return ImageSegmenter.createFromOptions(fileset, {
        // CPU is slower than GPU but behaves the same on every browser incl. iPad Safari;
        // we only segment 4 still photos per session.
        baseOptions: { modelAssetPath: SEGMENTATION_MODEL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
    // Allow a retry later if loading failed (e.g. file missing).
    segmenterPromise.catch(() => {
      segmenterPromise = null;
    });
  }
  return segmenterPromise;
}

/** How fast this device runs the model, measured once after loading. */
export interface SegmentationInfo {
  /** Time of one model run in ms (null until measured). */
  msPerRun: number | null;
  /** full = whole photo + tiles · single = whole photo only · off = real background only. */
  mode: 'pending' | 'full' | 'single' | 'off';
  tiles: number;
}
const info: SegmentationInfo = { msPerRun: null, mode: 'pending', tiles: 0 };
let measuring = false;
export const getSegmentationInfo = (): SegmentationInfo => ({ ...info });

/** Magic background is skipped on devices where even one model run is this slow (ms). */
const OFF_ABOVE_MS = 2500;
/** Tiles are skipped above this (ms per run): 5 runs per photo would be too slow. */
const SINGLE_ABOVE_MS = 220;
/** Only 2 tiles above this. */
const FEW_TILES_ABOVE_MS = 90;

/** While true (a countdown is running) no loading or timing work is started. */
let paused = false;
export function setSegmenterPaused(value: boolean): void {
  paused = value;
}
const whileShooting = async () => {
  while (paused) await new Promise<void>((r) => setTimeout(r, 400));
};

/** Resolves true when the model is loaded and timed, false after `ms` (slow network): then use the real background. */
export function segmenterReady(ms: number): Promise<boolean> {
  const ready = getSegmenter().then(async () => {
    while (info.mode === 'pending') await new Promise<void>((r) => setTimeout(r, 200));
    return true;
  });
  return Promise.race([ready.catch(() => false), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
}

/**
 * Time the model once (after the first, slower warm-up run) and pick how much
 * work each photo gets, so a slow phone or laptop never freezes for minutes.
 * Runs on the home/frame screens, never during a countdown.
 */
async function measureSpeed(segmenter: Segmenter): Promise<void> {
  const probe = createCanvas(MODEL_SIZE, MODEL_SIZE);
  const ctx = get2d(probe);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
  await whileShooting();
  runModel(segmenter, probe); // first run initialises buffers: do not count it
  await yieldToUi();
  const times: number[] = [];
  for (let i = 0; i < 2; i++) {
    await whileShooting();
    const t0 = performance.now();
    runModel(segmenter, probe);
    times.push(performance.now() - t0);
    await yieldToUi();
  }
  const ms = Math.min(...times);
  info.msPerRun = Math.round(ms);
  if (ms > OFF_ABOVE_MS) {
    info.mode = 'off';
    tileBudget = 0;
  } else if (ms > SINGLE_ABOVE_MS) {
    info.mode = 'single';
    tileBudget = 0;
  } else {
    info.mode = 'full';
    tileBudget = ms > FEW_TILES_ABOVE_MS ? 2 : MAX_TILE_BUDGET;
  }
  info.tiles = tileBudget;
  console.info(`Segmentation: ${info.msPerRun} ms/run → ${info.mode}, ${tileBudget} tiles`);
}

/** False when this device is too slow for the magic background (use the real background). */
export const segmentationEnabled = (): boolean => info.mode !== 'off';

/** Start downloading/initialising the model in the background, then measure the device. */
export function preloadSegmenter(): void {
  if (paused) {
    window.setTimeout(preloadSegmenter, 1000); // never start loading during a countdown
    return;
  }
  getSegmenter()
    .then((s) => {
      if (info.mode !== 'pending' || measuring) return undefined;
      measuring = true;
      return measureSpeed(s).finally(() => (measuring = false));
    })
    .catch((err) => console.warn('Segmenter preload failed', err));
}

/** Let the UI breathe between heavy steps (countdown animations keep running). */
const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Run the model on one canvas and return the person probability at the
 * mask's own size. Handles both single-class (person) and multiclass
 * (0 = background) models.
 */
function runModel(segmenter: Segmenter, input: HTMLCanvasElement): PersonMask {
  const result = segmenter.segment(input);
  try {
    const masks = result.confidenceMasks ?? [];
    if (!masks.length) throw new Error('No confidence mask');
    const first = masks[0];
    const { width, height } = first;
    const src = first.getAsFloat32Array();
    const data = new Float32Array(src.length);
    if (masks.length === 1) {
      data.set(src); // selfie_segmenter: the single mask is "person"
    } else {
      for (let i = 0; i < src.length; i++) data[i] = 1 - src[i]; // multiclass: 1 - background
    }
    return { width, height, data };
  } finally {
    result.close();
  }
}

interface Tile {
  x: number;
  y: number;
  size: number;
}

/** Evenly spread starts so `count` windows of `size` cover [0, len). */
function spread(len: number, size: number, count: number): number[] {
  if (count <= 1) return [Math.max(0, Math.round((len - size) / 2))];
  const step = (len - size) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(i * step));
}

/**
 * Square tiles covering a w × h grid: the grid (cols × rows ≤ tileBudget)
 * with the smallest tiles, i.e. the most model detail per person.
 */
function planTiles(w: number, h: number): Tile[] {
  const short = Math.min(w, h);
  let best: { cols: number; rows: number; size: number } | null = null;
  for (let cols = 1; cols <= tileBudget; cols++) {
    for (let rows = 1; cols * rows <= tileBudget; rows++) {
      if (cols * rows < 2) continue;
      const size = Math.ceil(
        Math.max(w / (cols - (cols - 1) * TILE_OVERLAP), h / (rows - (rows - 1) * TILE_OVERLAP)),
      );
      if (size > short) continue; // square tile must fit
      if (!best || size < best.size || (size === best.size && cols * rows < best.cols * best.rows)) {
        best = { cols, rows, size };
      }
    }
  }
  // Not worth it if the tiles are nearly the whole photo.
  if (!best || best.size < 64 || best.size > 0.85 * Math.max(w, h)) return [];
  const xs = spread(w, best.size, best.cols);
  const ys = spread(h, best.size, best.rows);
  const tiles: Tile[] = [];
  for (const y of ys) for (const x of xs) tiles.push({ x, y, size: best.size });
  return tiles;
}

/**
 * Person probability for every pixel of `image`.
 */
export async function segmentPerson(image: HTMLCanvasElement): Promise<PersonMask> {
  const segmenter = await getSegmenter();
  const W0 = image.width;
  const H0 = image.height;

  // Working grid: the photo at ~640 px long side.
  const ws = Math.min(1, WORK_LONG_SIDE / Math.max(W0, H0));
  const w = Math.max(1, Math.round(W0 * ws));
  const h = Math.max(1, Math.round(H0 * ws));
  const work = createCanvas(w, h);
  const wctx = get2d(work, { willReadFrequently: true });
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(image, 0, 0, w, h);

  const input = createCanvas(MODEL_SIZE, MODEL_SIZE);
  const ictx = get2d(input);
  ictx.imageSmoothingEnabled = true;
  ictx.imageSmoothingQuality = 'high';
  /** Model output for a region of the working image, resampled to dw × dh. */
  const infer = (sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) => {
    ictx.clearRect(0, 0, MODEL_SIZE, MODEL_SIZE);
    ictx.drawImage(work, sx, sy, sw, sh, 0, 0, MODEL_SIZE, MODEL_SIZE);
    const m = runModel(segmenter, input);
    return resampleBilinear(m.data, m.width, m.height, dw, dh);
  };

  // 1. Whole photo (the model stretches it to its square input, as before).
  const global = infer(0, 0, w, h, w, h);

  // 2. Overlapping tiles, blended with feathered inner borders.
  let p = global;
  // Skip the tiles when the whole-photo pass sees (almost) nobody: the shot
  // will not get a scene anyway (see MIN_PERSON_COVERAGE).
  let seen = 0;
  for (let i = 0; i < global.length; i++) if (global[i] > 0.5) seen++;
  const tiles = seen >= 0.005 * global.length ? planTiles(w, h) : [];
  if (tiles.length > 1) {
    try {
      const acc = new Float32Array(w * h);
      const wsum = new Float32Array(w * h);
      for (const t of tiles) {
        await yieldToUi();
        const prob = infer(t.x, t.y, t.size, t.size, t.size, t.size);
        const ramp = Math.max(1, t.size * TILE_OVERLAP);
        const left = t.x > 0;
        const right = t.x + t.size < w;
        const top = t.y > 0;
        const bottom = t.y + t.size < h;
        for (let ty = 0; ty < t.size; ty++) {
          const y = t.y + ty;
          if (y >= h) break;
          let wy = 1;
          if (top) wy = Math.min(wy, (ty + 0.5) / ramp);
          if (bottom) wy = Math.min(wy, (t.size - ty - 0.5) / ramp);
          for (let tx = 0; tx < t.size; tx++) {
            const x = t.x + tx;
            if (x >= w) break;
            let wx = 1;
            if (left) wx = Math.min(wx, (tx + 0.5) / ramp);
            if (right) wx = Math.min(wx, (t.size - tx - 0.5) / ramp);
            const wt = Math.max(1e-3, wx * wy);
            const i = y * w + x;
            acc[i] += prob[ty * t.size + tx] * wt;
            wsum[i] += wt;
          }
        }
      }
      p = new Float32Array(w * h);
      for (let i = 0; i < p.length; i++) {
        const t = wsum[i] > 0 ? acc[i] / wsum[i] : global[i];
        p[i] = GLOBAL_WEIGHT * global[i] + (1 - GLOBAL_WEIGHT) * t;
      }
    } catch (err) {
      console.warn('Tiled segmentation failed, using the single pass', err);
      p = global;
    }
  }
  await yieldToUi();

  // 3. Drop stray blobs, fill pinholes, then harden a little so the guided
  //    filter (not the coarse model edge) decides where the edge goes.
  cleanMask(p, w, h);
  for (let i = 0; i < p.length; i++) p[i] = smoothstep(0.2, 0.8, p[i]);

  // 4. Edge refinement guided by the photo, applied at (up to) full size.
  const os = Math.min(1, MAX_OUTPUT_LONG_SIDE / Math.max(W0, H0));
  const W = Math.max(1, Math.round(W0 * os));
  const H = Math.max(1, Math.round(H0 * os));
  let fullPixels: Uint8ClampedArray;
  if (os === 1) {
    fullPixels = get2d(image).getImageData(0, 0, W, H).data;
  } else {
    const c = createCanvas(W, H);
    const cctx = get2d(c, { willReadFrequently: true });
    cctx.imageSmoothingQuality = 'high';
    cctx.drawImage(image, 0, 0, W, H);
    fullPixels = cctx.getImageData(0, 0, W, H).data;
  }
  const guide = wctx.getImageData(0, 0, w, h).data;
  const radius = Math.max(3, Math.round(Math.max(w, h) / 90));
  await yieldToUi();
  const data = guidedUpsample(guide, p, w, h, radius, 2e-3, fullPixels, W, H);
  return { width: W, height: H, data };
}
