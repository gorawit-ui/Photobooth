/**
 * Numeric helpers for the person matte: resampling, box filtering, mask
 * cleanup and an edge-aware (colour guided filter) upsampler. Plain typed
 * arrays, no DOM, so everything here is cheap and deterministic.
 */

export const smoothstep = (lo: number, hi: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Bilinear resample of a single-channel map (pixel centres aligned). */
export function resampleBilinear(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh);
  const { i0: xi0, i1: xi1, f: xf } = axisSamples(sw, dw);
  const { i0: yi0, i1: yi1, f: yf } = axisSamples(sh, dh);
  for (let y = 0; y < dh; y++) {
    const r0 = yi0[y] * sw;
    const r1 = yi1[y] * sw;
    const fy = yf[y];
    const o = y * dw;
    for (let x = 0; x < dw; x++) {
      const a = xi0[x];
      const b = xi1[x];
      const fx = xf[x];
      const top = src[r0 + a] + (src[r0 + b] - src[r0 + a]) * fx;
      const bot = src[r1 + a] + (src[r1 + b] - src[r1 + a]) * fx;
      out[o + x] = top + (bot - top) * fy;
    }
  }
  return out;
}

/** Per-output-index source indices and weights for bilinear sampling along one axis. */
function axisSamples(srcLen: number, dstLen: number) {
  const i0 = new Int32Array(dstLen);
  const i1 = new Int32Array(dstLen);
  const f = new Float32Array(dstLen);
  const s = srcLen / dstLen;
  for (let d = 0; d < dstLen; d++) {
    let p = (d + 0.5) * s - 0.5;
    if (p < 0) p = 0;
    if (p > srcLen - 1) p = srcLen - 1;
    const a = Math.floor(p);
    i0[d] = a;
    i1[d] = Math.min(srcLen - 1, a + 1);
    f[d] = p - a;
  }
  return { i0, i1, f };
}

/**
 * Mean over a (2r+1)² window, clipped at the borders (divides by the number
 * of pixels actually inside). O(n) regardless of r.
 */
export function boxMean(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  out: Float32Array = new Float32Array(w * h),
  tmp: Float32Array = new Float32Array(w * h),
): Float32Array {
  // Horizontal running sums -> tmp.
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    const end = Math.min(r, w - 1);
    for (let x = 0; x <= end; x++) s += src[row + x];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s;
      const add = x + r + 1;
      const sub = x - r;
      if (add < w) s += src[row + add];
      if (sub >= 0) s -= src[row + sub];
    }
  }
  // Column counts (x) are the same on every row.
  const cx = new Float32Array(w);
  for (let x = 0; x < w; x++) cx[x] = Math.min(x + r, w - 1) - Math.max(x - r, 0) + 1;
  // Vertical running sums, row by row (cache friendly).
  const col = new Float64Array(w);
  const endY = Math.min(r, h - 1);
  for (let y = 0; y <= endY; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) col[x] += tmp[row + x];
  }
  for (let y = 0; y < h; y++) {
    const cy = Math.min(y + r, h - 1) - Math.max(y - r, 0) + 1;
    const row = y * w;
    for (let x = 0; x < w; x++) out[row + x] = col[x] / (cx[x] * cy);
    const add = y + r + 1;
    const sub = y - r;
    if (add < h) {
      const ar = add * w;
      for (let x = 0; x < w; x++) col[x] += tmp[ar + x];
    }
    if (sub >= 0) {
      const sr = sub * w;
      for (let x = 0; x < w; x++) col[x] -= tmp[sr + x];
    }
  }
  return out;
}

/**
 * Remove stray blobs and fill pinholes in a person-probability map (in place).
 * Components are taken from the p >= 0.5 region (4-connected).
 * - Person blobs that are small and far from any big blob are dropped.
 * - Small enclosed background holes are filled.
 */
export function cleanMask(p: Float32Array, w: number, h: number): void {
  const n = w * h;
  const labels = new Int32Array(n);
  const stack = new Int32Array(n);

  type Comp = { area: number; x0: number; y0: number; x1: number; y1: number; border: boolean };

  const bin = new Uint8Array(n);
  const label = (fg: boolean): Comp[] => {
    const want = fg ? 1 : 0;
    for (let i = 0; i < n; i++) bin[i] = (p[i] >= 0.5 ? 1 : 0) === want ? 1 : 0;
    labels.fill(0);
    const comps: Comp[] = [{ area: 0, x0: 0, y0: 0, x1: 0, y1: 0, border: false }]; // index 0 unused
    for (let start = 0; start < n; start++) {
      if (labels[start] || !bin[start]) continue;
      const id = comps.length;
      let area = 0;
      let x0 = w;
      let y0 = h;
      let x1 = 0;
      let y1 = 0;
      let sp = 0;
      stack[sp++] = start;
      labels[start] = id;
      while (sp > 0) {
        const i = stack[--sp];
        const y = (i / w) | 0;
        const x = i - y * w;
        area++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        // 4-connected neighbours.
        if (x > 0 && bin[i - 1] && !labels[i - 1]) (labels[i - 1] = id), (stack[sp++] = i - 1);
        if (x < w - 1 && bin[i + 1] && !labels[i + 1]) (labels[i + 1] = id), (stack[sp++] = i + 1);
        if (y > 0 && bin[i - w] && !labels[i - w]) (labels[i - w] = id), (stack[sp++] = i - w);
        if (y < h - 1 && bin[i + w] && !labels[i + w]) (labels[i + w] = id), (stack[sp++] = i + w);
      }
      comps.push({ area, x0, y0, x1, y1, border: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1 });
    }
    return comps;
  };

  // 1. Person blobs.
  const fg = label(true);
  let largest = 0;
  for (let k = 1; k < fg.length; k++) largest = Math.max(largest, fg[k].area);
  if (largest > 0) {
    const bigArea = Math.max(0.012 * n, 0.08 * largest);
    const minArea = 0.0012 * n;
    const big = fg.filter((c, k) => k > 0 && c.area >= bigArea);
    const padX = Math.round(0.04 * w);
    const padY = Math.round(0.04 * h);
    const drop = new Uint8Array(fg.length);
    for (let k = 1; k < fg.length; k++) {
      const c = fg[k];
      if (c.area >= bigArea) continue;
      // A smaller blob survives only if it is not tiny and sits next to a person
      // (e.g. a hand or a shoulder cut off by a thin arm).
      const near = big.some(
        (b) => c.x0 - padX <= b.x1 && c.x1 + padX >= b.x0 && c.y0 - padY <= b.y1 && c.y1 + padY >= b.y0,
      );
      if (c.area < minArea || !near) drop[k] = 1;
    }
    for (let i = 0; i < n; i++) if (drop[labels[i]]) p[i] = Math.min(p[i], 0.1);
  }

  // 2. Pinholes in people (background regions not touching the frame edge).
  const bg = label(false);
  const maxHole = 0.001 * n;
  const fill = new Uint8Array(bg.length);
  for (let k = 1; k < bg.length; k++) if (!bg[k].border && bg[k].area <= maxHole) fill[k] = 1;
  for (let i = 0; i < n; i++) if (fill[labels[i]]) p[i] = Math.max(p[i], 0.8);
}

/**
 * Colour guided filter (He et al.) computed at low resolution and applied at
 * high resolution ("fast guided filter"): the matte follows real colour edges
 * of the photo (hair, shoulders) at full detail.
 *
 * @param guide   low-res RGBA pixels (w × h) the coefficients are fitted on
 * @param p       low-res input matte (w × h), 0–1
 * @param full    high-res RGBA pixels (W × H) of the same image
 * @returns       high-res matte (W × H), clamped to 0–1
 */
export function guidedUpsample(
  guide: Uint8ClampedArray,
  p: Float32Array,
  w: number,
  h: number,
  r: number,
  eps: number,
  full: Uint8ClampedArray,
  W: number,
  H: number,
): Float32Array {
  const n = w * h;
  const k = 1 / 255;
  const R = new Float32Array(n);
  const G = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    R[i] = guide[o] * k;
    G[i] = guide[o + 1] * k;
    B[i] = guide[o + 2] * k;
  }
  const tmp = new Float32Array(n);
  const prod = new Float32Array(n);
  const box = (a: Float32Array) => boxMean(a, w, h, r, new Float32Array(n), tmp);
  const boxProd = (a: Float32Array, b: Float32Array) => {
    for (let i = 0; i < n; i++) prod[i] = a[i] * b[i];
    return box(prod);
  };

  const mR = box(R);
  const mG = box(G);
  const mB = box(B);
  const mP = box(p);
  const mRp = boxProd(R, p);
  const mGp = boxProd(G, p);
  const mBp = boxProd(B, p);
  const vRR = boxProd(R, R);
  const vRG = boxProd(R, G);
  const vRB = boxProd(R, B);
  const vGG = boxProd(G, G);
  const vGB = boxProd(G, B);
  const vBB = boxProd(B, B);

  // Solve (Σ + εI) a = cov(I, p) per pixel; reuse the input arrays for a/b.
  const aR = R;
  const aG = G;
  const aB = B;
  const bb = prod;
  for (let i = 0; i < n; i++) {
    const mr = mR[i];
    const mg = mG[i];
    const mb = mB[i];
    const mp = mP[i];
    const cr = mRp[i] - mr * mp;
    const cg = mGp[i] - mg * mp;
    const cb = mBp[i] - mb * mp;
    const rr = vRR[i] - mr * mr + eps;
    const rg = vRG[i] - mr * mg;
    const rb = vRB[i] - mr * mb;
    const gg = vGG[i] - mg * mg + eps;
    const gb = vGB[i] - mg * mb;
    const b2 = vBB[i] - mb * mb + eps;
    // Inverse of the symmetric 3×3 matrix via cofactors.
    const i00 = gg * b2 - gb * gb;
    const i01 = gb * rb - rg * b2;
    const i02 = rg * gb - gg * rb;
    const i11 = rr * b2 - rb * rb;
    const i12 = rb * rg - rr * gb;
    const i22 = rr * gg - rg * rg;
    const det = rr * i00 + rg * i01 + rb * i02;
    const inv = det !== 0 ? 1 / det : 0;
    const ar = (i00 * cr + i01 * cg + i02 * cb) * inv;
    const ag = (i01 * cr + i11 * cg + i12 * cb) * inv;
    const ab = (i02 * cr + i12 * cg + i22 * cb) * inv;
    aR[i] = ar;
    aG[i] = ag;
    aB[i] = ab;
    bb[i] = mp - ar * mr - ag * mg - ab * mb;
  }
  const maR = box(aR);
  const maG = box(aG);
  const maB = box(aB);
  const mb = boxMean(bb, w, h, r, new Float32Array(n), tmp);

  // Apply the (bilinearly upsampled) linear model to the full-res pixels.
  // Interpolate the coefficient maps vertically once per output row, then
  // horizontally per pixel.
  const out = new Float32Array(W * H);
  const xs = axisSamples(w, W);
  const ys = axisSamples(h, H);
  const rowR = new Float32Array(w);
  const rowG = new Float32Array(w);
  const rowB = new Float32Array(w);
  const row0 = new Float32Array(w);
  for (let y = 0; y < H; y++) {
    const r0 = ys.i0[y] * w;
    const r1 = ys.i1[y] * w;
    const fy = ys.f[y];
    for (let x = 0; x < w; x++) {
      const t = r0 + x;
      const u = r1 + x;
      rowR[x] = maR[t] + (maR[u] - maR[t]) * fy;
      rowG[x] = maG[t] + (maG[u] - maG[t]) * fy;
      rowB[x] = maB[t] + (maB[u] - maB[t]) * fy;
      row0[x] = mb[t] + (mb[u] - mb[t]) * fy;
    }
    const o = y * W;
    for (let x = 0; x < W; x++) {
      const a = xs.i0[x];
      const b = xs.i1[x];
      const fx = xs.f[x];
      const cr = rowR[a] + (rowR[b] - rowR[a]) * fx;
      const cg = rowG[a] + (rowG[b] - rowG[a]) * fx;
      const cb = rowB[a] + (rowB[b] - rowB[a]) * fx;
      const c0 = row0[a] + (row0[b] - row0[a]) * fx;
      const po = (o + x) * 4;
      const q = (cr * full[po] + cg * full[po + 1] + cb * full[po + 2]) * k + c0;
      out[o + x] = q < 0 ? 0 : q > 1 ? 1 : q;
    }
  }
  return out;
}
