import { useState, type CSSProperties, type SyntheticEvent } from 'react';
import { MagicLoader } from '../components/MagicLoader';
import { FILTERS } from '../lib/filters';
import type { Look } from '../lib/look';
import type { Outputs } from '../types';
import { CheckIcon, ImageIcon, SparkleIcon } from '../components/icons';

interface Props {
  outputs: Outputs | null;
  error: boolean;
  look: Look;
  /** False if segmentation failed or found nobody — hides the scene toggle. */
  sceneAvailable: boolean;
  /** Outputs are being rebuilt after a look change. */
  rendering: boolean;
  /** Magic-background progress while the photos are being prepared. */
  progress?: { done: number; total: number } | null;
  onLookChange: (look: Look) => void;
  onRetake: () => void;
  onConfirm: () => void;
  onRetryGenerate: () => void;
}

export function ResultScreen({
  outputs,
  error,
  look,
  sceneAvailable,
  rendering,
  progress,
  onLookChange,
  onRetake,
  onConfirm,
  onRetryGenerate,
}: Props) {
  // Each picture's real width/height, so both fit the screen whatever their shape
  // (2:3 sheet, landscape or portrait GIF) instead of overflowing.
  const [ar, setAr] = useState({ jpg: 2 / 3, gif: 1 });
  const measure = (key: 'jpg' | 'gif') => (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) setAr((a) => (Math.abs(a[key] - w / h) < 0.001 ? a : { ...a, [key]: w / h }));
  };
  if (error) {
    return (
      <main className="screen result-screen result-screen--center">
        <div className="panel">
          <h2>เวทมนตร์ขัดข้องนิดหน่อย</h2>
          <p className="panel-text">สร้างไฟล์ไม่สำเร็จ ลองอีกครั้งหรือถ่ายใหม่</p>
          <div className="button-row">
            <button type="button" className="btn btn-ghost" onClick={onRetake}>
              ถ่ายใหม่
            </button>
            <button type="button" className="btn btn-gold" onClick={onRetryGenerate}>
              ลองอีกครั้ง
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!outputs) {
    return (
      <main className="screen result-screen result-screen--center">
        <MagicLoader
          text={
            progress && progress.done < progress.total
              ? `กำลังตัดฉากเวทมนตร์ ช็อต ${progress.done + 1}/${progress.total}`
              : undefined
          }
        />
      </main>
    );
  }

  return (
    <main className="screen result-screen">
      <h2 className="screen-title">✨ สำเร็จแล้ว! ✨</h2>
      <div className="result-body">
        <div className={rendering ? 'result-media is-busy' : 'result-media'} aria-busy={rendering}>
          <figure className="result-card" style={{ '--ar': ar.jpg } as CSSProperties}>
            <img src={outputs.jpgUrl} alt="รูปรวม 4 ช็อต" draggable={false} onLoad={measure('jpg')} />
            <figcaption>รูปรวม</figcaption>
          </figure>
          <figure className="result-card is-gif" style={{ '--ar': ar.gif } as CSSProperties}>
            <img src={outputs.gifUrl} alt="GIF เคลื่อนไหว" draggable={false} onLoad={measure('gif')} />
            <figcaption>GIF</figcaption>
          </figure>
          {rendering && <div className="result-busy" aria-hidden="true" />}
        </div>

        <aside className="result-side">
          {sceneAvailable && (
            <section className="look-group">
              <h3>ฉากหลัง</h3>
              <div className="seg-toggle" role="radiogroup" aria-label="ฉากหลัง">
                <button
                  type="button"
                  role="radio"
                  aria-checked={look.scene}
                  className={look.scene ? 'seg is-on' : 'seg'}
                  onClick={() => onLookChange({ ...look, scene: true })}
                >
                  <SparkleIcon /> ฉากเวทมนตร์
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!look.scene}
                  className={!look.scene ? 'seg is-on' : 'seg'}
                  onClick={() => onLookChange({ ...look, scene: false })}
                >
                  <ImageIcon /> ฉากจริง
                </button>
              </div>
            </section>
          )}
          <section className="look-group">
            <h3>ฟิลเตอร์</h3>
            <div className="filter-chips" role="radiogroup" aria-label="ฟิลเตอร์สี">
              {FILTERS.map((f) => (
                <button
                  type="button"
                  key={f.id}
                  role="radio"
                  aria-checked={look.filter === f.id}
                  className={look.filter === f.id ? 'chip is-on' : 'chip'}
                  onClick={() => onLookChange({ ...look, filter: f.id })}
                >
                  <span className="chip-swatch" style={{ background: f.swatch }} />
                  {f.name}
                </button>
              ))}
            </div>
          </section>
          <div className="result-actions">
            <button type="button" className="btn btn-ghost btn-large" onClick={onRetake}>
              ↺ ถ่ายใหม่
            </button>
            <button type="button" className="btn btn-gold btn-large" onClick={onConfirm} disabled={rendering}>
              ยืนยัน <CheckIcon />
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}
