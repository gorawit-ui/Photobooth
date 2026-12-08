import { useState } from 'react';
import { DownloadIcon } from '../components/icons';
import { driveDownloadUrl, driveImageUrl, driveViewUrl } from '../lib/cloud';

/**
 * What a guest sees after scanning the booth's QR code on their own phone:
 * their framed photo and GIF (stored in the event's Google Drive), with
 * download buttons. Opened as /?p=<jpgId>.<gifId>; no camera, no booth UI.
 */
export function PhotoPage({ jpgId, gifId }: { jpgId: string; gifId: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <main className="photo-page">
      <header className="photo-page-head">
        <p className="photo-page-eyebrow">TDFB OUTING · The Order of Unity</p>
        <h1>รูปของคุณจากภาคีแห่งความสามัคคี</h1>
      </header>
      {failed ? (
        <p className="photo-page-note">
          ยังแสดงรูปไม่ได้ (Drive อาจยังประมวลผลอยู่) ลองรีเฟรชอีกครั้ง หรือกด "เปิดใน Google Drive"
        </p>
      ) : (
        <img className="photo-page-img" src={driveImageUrl(jpgId)} alt="รูปรวม 4 ช็อต" onError={() => setFailed(true)} />
      )}
      <div className="photo-page-actions">
        <a className="btn btn-gold btn-large" href={driveDownloadUrl(jpgId)}>
          <DownloadIcon /> ดาวน์โหลดรูป
        </a>
        {gifId && (
          <a className="btn btn-ghost btn-large" href={driveDownloadUrl(gifId)}>
            <DownloadIcon /> ดาวน์โหลด GIF
          </a>
        )}
        <a className="btn btn-ghost btn-small" href={driveViewUrl(jpgId)} target="_blank" rel="noopener noreferrer">
          เปิดใน Google Drive
        </a>
      </div>
      <p className="photo-page-note">บน iPhone: เปิดรูปแล้วกดค้างที่รูป › "บันทึกลงรูปภาพ"</p>
    </main>
  );
}
