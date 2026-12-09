import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installInteractionGuards } from './lib/guards';
import { readShareParam } from './lib/cloud';
import { sound } from './lib/sound';
import { PhotoPage } from './screens/PhotoPage';
import './fonts.css';
import './styles.css';

// A guest who scanned the booth's QR code gets only their photo page
// (no kiosk guards, so long-press "save image" works on phones).
const shared = readShareParam();
// /photo.html is public even when the booth sits behind Slack login: it only ever shows a guest photo.
const guestPath = window.location.pathname.endsWith('/photo.html');

if (!shared && !guestPath) {
  installInteractionGuards();
  // Browsers allow audio only after a user gesture.
  const unlockAudio = () => sound.unlock();
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {shared ? (
      <PhotoPage jpgId={shared.jpgId} gifId={shared.gifId} />
    ) : guestPath ? (
      <main className="photo-page">
        <p className="photo-page-note">ลิงก์รูปไม่ถูกต้อง ลองสแกน QR code อีกครั้ง</p>
      </main>
    ) : (
      <App />
    )}
  </StrictMode>,
);
