/**
 * Save the finished photo + GIF to Google Drive through a Google Apps Script
 * web app (drive/Code.gs, deployed by the event owner), then build the link a
 * guest scans to get their files on their own phone.
 *
 * No server of our own: the browser POSTs the files (base64) to the script,
 * the script stores them in the event's Drive folder, makes them viewable by
 * link and answers with their file ids. Everything is optional — without a
 * configured URL the booth works exactly as before (local download/print).
 */

export interface CloudFile {
  name: string;
  id: string;
}

export interface CloudResult {
  jpg: CloudFile;
  gif: CloudFile | null;
  /** Page the QR code opens (this site, ?p=<jpgId>.<gifId>). */
  shareUrl: string;
}

/** Shared key sent with every upload; must match KEY in drive/Code.gs. */
const UPLOAD_KEY = (import.meta.env.VITE_DRIVE_UPLOAD_KEY as string | undefined) ?? 'tdfb-booth';

async function base64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Upload both files in one request. Content-Type text/plain keeps it a
 * "simple" request (no CORS preflight), which Apps Script web apps require.
 */
export async function uploadToDrive(
  url: string,
  files: { name: string; blob: Blob }[],
  timeoutMs = 45000,
): Promise<CloudFile[]> {
  const payload = {
    key: UPLOAD_KEY,
    files: await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.blob.type || 'application/octet-stream', data: await base64(f.blob) }))),
  };
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
      redirect: 'follow',
    });
    const body = (await res.json()) as { ok?: boolean; files?: CloudFile[]; error?: string };
    if (!body.ok || !body.files?.length) throw new Error(body.error || `upload failed (${res.status})`);
    return body.files;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Upload with a few retries (venue Wi-Fi). */
export async function saveSession(
  url: string,
  jpg: { name: string; blob: Blob },
  gif: { name: string; blob: Blob } | null,
): Promise<CloudResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const files = await uploadToDrive(url, gif ? [jpg, gif] : [jpg]);
      const j = files.find((f) => f.name === jpg.name) ?? files[0];
      const g = gif ? (files.find((f) => f.name === gif.name) ?? null) : null;
      return { jpg: j, gif: g, shareUrl: shareLink(j.id, g?.id) };
    } catch (err) {
      lastErr = err;
      await new Promise((r) => window.setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw lastErr;
}

/** Drive ids are [A-Za-z0-9_-]; anything else is rejected when reading the link back. */
const ID = /^[A-Za-z0-9_-]{10,200}$/;

/**
 * Guest link. /photo.html is a copy of index.html (see "postbuild") on its own
 * path, so a login gateway in front of the booth (Slack login on Cloud Run)
 * can leave it public while the booth itself needs a staff login.
 */
export function shareLink(jpgId: string, gifId?: string): string {
  const u = new URL('/photo.html', window.location.origin);
  u.searchParams.set('p', gifId ? `${jpgId}.${gifId}` : jpgId);
  return u.toString();
}

/** The ids in this page's ?p= (guest photo page), or null. */
export function readShareParam(search = window.location.search): { jpgId: string; gifId: string | null } | null {
  const p = new URLSearchParams(search).get('p');
  if (!p) return null;
  const [jpgId, gifId] = p.split('.');
  if (!jpgId || !ID.test(jpgId) || (gifId && !ID.test(gifId))) return null;
  return { jpgId, gifId: gifId ?? null };
}

/** Public Drive URLs for a file shared "anyone with the link". */
export const driveImageUrl = (id: string, width = 2000) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`;
export const driveDownloadUrl = (id: string) => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
export const driveViewUrl = (id: string) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
