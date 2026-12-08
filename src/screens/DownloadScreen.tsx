import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Outputs } from '../types';
import { QrCode } from '../components/QrCode';
import { loadSettings } from '../lib/boothSettings';
import { saveSession, type CloudResult } from '../lib/cloud';
import { canShareFiles, downloadBlob, shareFiles } from '../lib/download';
import { printPhoto } from '../lib/print';
import { CheckIcon, DownloadIcon, PrinterIcon, ShareIcon } from '../components/icons';

interface Props {
  outputs: Outputs;
  onDone: () => void;
}

/** One upload per finished session, even if the guest goes back and forth. */
const uploads = new WeakMap<Outputs, Promise<CloudResult>>();

type CloudState = { kind: 'off' } | { kind: 'busy' } | { kind: 'done'; result: CloudResult } | { kind: 'error' };

/** Saves the session to the event's Drive and gives the QR link. */
function useCloudSave(outputs: Outputs) {
  const url = useMemo(() => loadSettings().driveUrl, []);
  const [state, setState] = useState<CloudState>(url ? { kind: 'busy' } : { kind: 'off' });
  const run = useCallback(
    (fresh: boolean) => {
      if (!url) return () => {};
      let alive = true;
      if (fresh) uploads.delete(outputs);
      let p = uploads.get(outputs);
      if (!p) {
        p = saveSession(
          url,
          { name: `${outputs.baseName}.jpg`, blob: outputs.jpg },
          { name: `${outputs.baseName}.gif`, blob: outputs.gif },
        );
        uploads.set(outputs, p);
        p.catch(() => uploads.delete(outputs));
      }
      setState({ kind: 'busy' });
      p.then(
        (result) => alive && setState({ kind: 'done', result }),
        (err) => {
          console.warn('Drive upload failed', err);
          if (alive) setState({ kind: 'error' });
        },
      );
      return () => {
        alive = false;
      };
    },
    [url, outputs],
  );
  useEffect(() => run(false), [run]);
  return { state, retry: () => run(true) };
}

export function DownloadScreen({ outputs, onDone }: Props) {
  const cloud = useCloudSave(outputs);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const shareable = useMemo(canShareFiles, []);
  const jpgName = `${outputs.baseName}.jpg`;
  const gifName = `${outputs.baseName}.gif`;

  const mark = (key: string) => setSaved((s) => ({ ...s, [key]: true }));

  return (
    <main className="screen download-screen">
      <h2 className="screen-title">เก็บความทรงจำกลับบ้าน</h2>
      <div className="download-body">
        <img className="download-preview" src={outputs.jpgUrl} alt="" draggable={false} />
        <div className="download-actions">
          {cloud.state.kind !== 'off' && (
            <section className="qr-card" aria-live="polite">
              {cloud.state.kind === 'done' ? (
                <>
                  <QrCode value={cloud.state.result.shareUrl} size={196} label="QR code สำหรับดาวน์โหลดรูปในมือถือ" />
                  <div className="qr-text">
                    <strong>สแกนเพื่อรับรูปในมือถือ</strong>
                    <span>ได้ทั้งรูปรวมและ GIF · เก็บไว้ใน Drive ของงานแล้ว</span>
                  </div>
                </>
              ) : cloud.state.kind === 'busy' ? (
                <>
                  <div className="qr-placeholder" aria-hidden="true" />
                  <div className="qr-text">
                    <strong>กำลังสร้าง QR code…</strong>
                    <span>กำลังบันทึกรูปลง Google Drive ของงาน</span>
                  </div>
                </>
              ) : (
                <div className="qr-text">
                  <strong>ยังสร้าง QR ไม่ได้</strong>
                  <span>อินเทอร์เน็ตอาจหลุด ดาวน์โหลด/พิมพ์จากเครื่องนี้ได้ตามปกติ</span>
                  <button type="button" className="btn btn-ghost btn-small" onClick={cloud.retry}>
                    ลองอีกครั้ง
                  </button>
                </div>
              )}
            </section>
          )}
          <button
            type="button"
            className="btn btn-gold btn-large"
            onClick={() => {
              downloadBlob(outputs.jpg, jpgName);
              mark('jpg');
            }}
          >
            <DownloadIcon /> ดาวน์โหลด JPG {saved.jpg && <CheckIcon />}
          </button>
          <button
            type="button"
            className="btn btn-gold btn-large"
            onClick={() => {
              downloadBlob(outputs.gif, gifName);
              mark('gif');
            }}
          >
            <DownloadIcon /> ดาวน์โหลด GIF {saved.gif && <CheckIcon />}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-large"
            onClick={() => {
              void printPhoto(outputs.jpgUrl);
              mark('print');
            }}
          >
            <PrinterIcon /> พิมพ์รูป 4×6 นิ้ว {saved.print && <CheckIcon />}
          </button>
          {shareable && (
            <button
              type="button"
              className="btn btn-ghost btn-large"
              onClick={async () => {
                const ok = await shareFiles([
                  { blob: outputs.jpg, filename: jpgName },
                  { blob: outputs.gif, filename: gifName },
                ]);
                if (ok) mark('share');
              }}
            >
              <ShareIcon /> บันทึกลงรูปภาพ / แชร์ {saved.share && <CheckIcon />}
            </button>
          )}
          <p className="hint">
            {shareable
              ? 'บน iPad ไฟล์ที่ดาวน์โหลดจะอยู่ในแอป "ไฟล์" › ดาวน์โหลด หรือกด "บันทึกลงรูปภาพ"'
              : 'ไฟล์จะถูกบันทึกในโฟลเดอร์ดาวน์โหลดของเครื่อง'}
          </p>
          <button type="button" className="btn btn-ghost btn-large btn-done" onClick={onDone}>
            เสร็จสิ้น · กลับหน้าแรก
          </button>
        </div>
      </div>
    </main>
  );
}
