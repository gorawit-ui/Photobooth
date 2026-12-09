import { useState } from 'react';
import { DownloadIcon } from '../components/icons';
import { driveDownloadUrl, driveImageUrl } from '../lib/cloud';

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
          ยังแสดงรูปไม่ได้ (รูปอาจยังประมวลผลอยู่) ลองรีเฟรชหน้านี้อีกครั้ง หรือกด Download Photo ได้เลย
        </p>
      ) : (
        <img className="photo-page-img" src={driveImageUrl(jpgId)} alt="รูปรวม 4 ช็อต" onError={() => setFailed(true)} />
      )}
      <div className="photo-page-actions">
        <a className="btn btn-gold btn-large" href={driveDownloadUrl(jpgId)}>
          <DownloadIcon /> Download Photo
        </a>
        {gifId && (
          <a className="btn btn-ghost btn-large" href={driveDownloadUrl(gifId)}>
            <DownloadIcon /> Download GIF
          </a>
        )}
      </div>
      <p className="photo-page-note">บน iPhone: เปิดรูปแล้วกดค้างที่รูป › "บันทึกลงรูปภาพ"</p>
    </main>
  );
}
