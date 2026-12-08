import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Outputs } from '../types';
import { QrCode } from '../components/QrCode';
import { loadSettings } from '../lib/boothSettings';
import { saveSession, type CloudResult } from '../lib/cloud';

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

  return (
    <main className="screen download-screen">
      <h2 className="screen-title">สแกนรับรูปกลับบ้าน</h2>
      <div className="download-body">
        <img className="download-preview" src={outputs.jpgUrl} alt="" draggable={false} />
        <div className="download-actions">
          {/* Guests get their photo only by scanning: no files are left on the booth computer. */}
          <section className="qr-card qr-card--main" aria-live="polite">
            {cloud.state.kind === 'done' ? (
              <>
                <QrCode value={cloud.state.result.shareUrl} size={260} label="QR code สำหรับรับรูปในมือถือ" />
                <div className="qr-text">
                  <strong>สแกนด้วยกล้องมือถือ</strong>
                  <span>ได้ทั้งรูปรวมและ GIF · บันทึกไว้ใน Drive ของงานแล้ว</span>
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
            ) : cloud.state.kind === 'error' ? (
              <div className="qr-text">
                <strong>ยังสร้าง QR ไม่ได้</strong>
                <span>อินเทอร์เน็ตอาจหลุด กดลองอีกครั้ง</span>
                <button type="button" className="btn btn-gold" onClick={cloud.retry}>
                  ลองอีกครั้ง
                </button>
              </div>
            ) : (
              <div className="qr-text">
                <strong>ยังไม่ได้ตั้งค่า Google Drive</strong>
                <span>ทีมงาน: ใส่ Web app URL ที่ปุ่ม (i) หน้าถ่ายรูป หรือตั้ง VITE_DRIVE_UPLOAD_URL (ดู drive/README.md)</span>
              </div>
            )}
          </section>
          <button type="button" className="btn btn-ghost btn-large btn-done" onClick={onDone}>
            เสร็จสิ้น · กลับหน้าแรก
          </button>
        </div>
      </div>
    </main>
  );
}
