// Finger signature, saved as a PNG.
import { useEffect, useRef, useState } from 'react';
import { Button } from './ui';

export function SignaturePad({ onDone, onClear }: { onDone: (png: Blob) => void; onClear: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const [saved, setSaved] = useState(false);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    const c = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    let g: CanvasRenderingContext2D | null = null;
    try {
      g = c.getContext('2d');
    } catch {
      g = null;
    }
    if (!g) {
      setUnsupported(true);
      return;
    }
    g.scale(ratio, ratio);
    g.lineWidth = 2.5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#0E1217';
    let down = false;
    const pos = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const start = (e: PointerEvent) => {
      down = true;
      c.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      g.beginPath();
      g.moveTo(x, y);
    };
    const move = (e: PointerEvent) => {
      if (!down) return;
      const [x, y] = pos(e);
      g.lineTo(x, y);
      g.stroke();
      setDrawn(true);
      setSaved(false);
    };
    const end = () => {
      down = false;
    };
    c.addEventListener('pointerdown', start);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    return () => {
      c.removeEventListener('pointerdown', start);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', end);
      c.removeEventListener('pointercancel', end);
    };
  }, []);

  const clear = () => {
    const c = canvas.current!;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setDrawn(false);
    setSaved(false);
    onClear();
  };
  const save = () =>
    canvas.current!.toBlob((b) => {
      if (b) {
        onDone(b);
        setSaved(true);
      }
    }, 'image/png');

  if (unsupported) return <p className="text-sm text-warn">This browser can't capture signatures. Use the Apex Watch Dogs app or Chrome.</p>;
  return (
    <div className="space-y-2">
      <canvas ref={canvas} className="h-36 w-full touch-none rounded-md bg-white" aria-label="Sign here" />
      <div className="flex gap-2">
        <Button variant="ghost" onClick={clear}>
          Clear
        </Button>
        <Button variant={saved ? 'ghost' : 'primary'} disabled={!drawn || saved} onClick={save}>
          {saved ? '✓ Signed' : 'Use signature'}
        </Button>
      </div>
    </div>
  );
}
