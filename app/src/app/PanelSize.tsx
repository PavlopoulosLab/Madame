import { useState } from 'react';

// Keep panel preferences on this device. Both the pointer and keyboard use the same bounds.
export function PanelSize({ side }: { side: 'left' | 'right' }) {
  const name = side === 'left' ? 'navigation' : 'settings';
  const direction = side === 'left' ? 1 : -1;
  const key = 'madame.width.' + name;
  const clamp = (n: number) => Math.max(220, Math.min(340, Math.round(n)));
  const [width, setWidth] = useState(() => {
    try { return clamp(Number(localStorage.getItem(key)) || 264); } catch { return 264; }
  });
  const resize = (n: number) => {
    const next = clamp(n);
    setWidth(next);
    try { localStorage.setItem(key, String(next)); } catch { /* optional */ }
  };
  return <div className={'panel-grip ' + side} role="separator" aria-label={'Resize ' + name}
    aria-orientation="vertical" aria-valuenow={width} aria-valuemin={220} aria-valuemax={340}
    tabIndex={0} title="Drag or use arrow keys to resize. Double click to reset."
    ref={el => el?.parentElement?.style.setProperty('--panel-width', width + 'px')}
    onDoubleClick={() => resize(264)}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      resize(width + (e.key === 'ArrowRight' ? 10 : -10) * direction);
    }}
    onPointerDown={e => {
      const grip = e.currentTarget;
      const start = e.clientX;
      grip.setPointerCapture(e.pointerId);
      grip.onpointermove = move => resize(width + direction * (move.clientX - start));
      grip.onlostpointercapture = () => { grip.onpointermove = null; };
    }} />;
}
