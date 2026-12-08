import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** Crisp SVG QR code (error correction M), dark modules on a light quiet zone. */
export function QrCode({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value, 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { path: d, count: n };
  }, [value]);
  const q = 4; // quiet zone, in modules
  return (
    <svg
      className="qr-code"
      width={size}
      height={size}
      viewBox={`${-q} ${-q} ${count + q * 2} ${count + q * 2}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect x={-q} y={-q} width={count + q * 2} height={count + q * 2} fill="#fff" />
      <path d={path} fill="#0b1238" />
    </svg>
  );
}
