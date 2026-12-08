import { useEffect, useState, type CSSProperties } from 'react';
import { MIRROR_OUTPUT } from '../config/app';
import type { FrameConfig, FrameGroup } from '../config/frames';
import { useSpacebar } from '../hooks/useSpacebar';
import { canvasToBlob, releaseCanvas } from '../lib/canvas';
import { composeFrame, loadFrameAssets } from '../lib/compose';
import { frameSize } from '../config/frames';

interface Props {
  frames: FrameConfig[];
  /** Picker tabs; empty → show every frame without tabs. */
  groups: FrameGroup[];
  selectedId: string;
  onSelect: (id: string) => void;
  onConfirm: () => void;
  onBack: () => void;
}

/** Render every frame (with placeholder slots) into a small preview image. */
function useFramePreviews(frames: FrameConfig[]) {
  const [previews, setPreviews] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    frames.forEach(async (frame) => {
      const assets = await loadFrameAssets(frame);
      const { width, height } = frameSize(frame);
      const canvas = composeFrame(frame, assets, [], { width: Math.round((600 * width) / height), height: 600, mirror: MIRROR_OUTPUT });
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      releaseCanvas(canvas);
      if (cancelled) return;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      setPreviews((p) => ({ ...p, [frame.id]: url }));
    });
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [frames]);
  return previews;
}

/** One line under each section heading. */
const GROUP_NOTES: Record<string, string> = {
  classic: '4 รูป 4 ท่า · ช่องรูปแนวตั้ง',
  twin: '4 รูปแนวนอน เรียงเป็นแถบยาว (2×6 นิ้ว)',
};

export function FrameSelectScreen({ frames, groups, selectedId, onSelect, onConfirm, onBack }: Props) {
  const previews = useFramePreviews(frames);
  useSpacebar(onConfirm);

  // Every format is shown at once, in labelled sections (no tabs to hide one).
  const sections = groups.length
    ? groups.map((g) => ({ ...g, frames: frames.filter((f) => f.group === g.id) })).filter((g) => g.frames.length)
    : [{ id: 'all', name: '', frames }];
  const perRow = Math.max(...sections.map((g) => g.frames.length));

  const card = (f: FrameConfig) => {
    const selected = f.id === selectedId;
    const { width, height } = frameSize(f);
    // Cards share one height; a narrow strip gets a narrower card.
    const style = { '--thumb-ar': width / height, '--card-k': width / height / (2 / 3) } as CSSProperties;
    return (
      <button
        type="button"
        key={f.id}
        role="radio"
        aria-checked={selected}
        style={style}
        className={selected ? 'frame-card is-selected' : 'frame-card'}
        onClick={() => onSelect(f.id)}
        onDoubleClick={onConfirm}
      >
        <div className="frame-thumb">
          {previews[f.id] ? <img src={previews[f.id]} alt="" draggable={false} /> : <div className="frame-thumb-loading" />}
          {selected && <span className="frame-check" aria-hidden="true">✓</span>}
        </div>
        <span className="frame-name">{f.name}</span>
      </button>
    );
  };

  return (
    <main className={sections.length > 1 ? 'screen frame-screen has-sections' : 'screen frame-screen'}>
      <header className="screen-header">
        <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
          ‹ หน้าแรก
        </button>
        <h2>เลือกกรอบรูป</h2>
        <span className="header-spacer" />
      </header>

      <div
        className="frame-grid scrollable"
        style={{ '--n': frames.length, '--cols-p': perRow } as CSSProperties}
      >
        <div className="frame-grid-inner" role="radiogroup" aria-label="กรอบรูป">
          {sections.map((g) => (
            <section key={g.id} className="frame-section" aria-label={g.name || undefined}>
              {g.name && (
                <header className="frame-section-head">
                  <h3>{g.name}</h3>
                  {GROUP_NOTES[g.id] && <p>{GROUP_NOTES[g.id]}</p>}
                </header>
              )}
              <div className="frame-section-cards">{g.frames.map(card)}</div>
            </section>
          ))}
        </div>
      </div>

      <footer className="screen-footer">
        <button type="button" className="btn btn-gold btn-large" onClick={onConfirm}>
          ใช้กรอบนี้ ›
        </button>
      </footer>
    </main>
  );
}
