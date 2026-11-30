// Hero background: drifting microbes (cocci and rods) linked like a co-occurrence network; links form between
// neighbours and the cursor pulls nearby cells gently. Static under prefers-reduced-motion; paused off-screen.
import { useEffect, useRef } from 'react';

const COLORS = ['#2dd4bf', '#fb7185', '#a78bfa', '#fbbf24', '#38bdf8'];

interface Cell { x: number; y: number; vx: number; vy: number; r: number; rod: boolean; a: number; va: number; c: string }

export default function HeroCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, cells: Cell[] = [], raf = 0, visible = true;
    const mouse = { x: -1e4, y: -1e4 };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(90, Math.max(30, (w * h) / 14000)));
      seed = 7;
      cells = Array.from({ length: n }, () => ({
        x: rnd() * w, y: rnd() * h, vx: (rnd() - 0.5) * 0.25, vy: (rnd() - 0.5) * 0.25,
        r: 2 + rnd() * 3.5, rod: rnd() < 0.35, a: rnd() * Math.PI, va: (rnd() - 0.5) * 0.004, c: COLORS[Math.floor(rnd() * COLORS.length)],
      }));
    };

    const draw = () => {
      g.clearRect(0, 0, w, h);
      const D = 130;
      for (let i = 0; i < cells.length; i++) {
        for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i], b = cells[j];
          const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
          if (d < D) {
            g.strokeStyle = `rgba(148, 230, 220, ${(1 - d / D) * 0.22})`;
            g.lineWidth = 1;
            g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
          }
        }
      }
      for (const c of cells) {
        g.save();
        g.translate(c.x, c.y); g.rotate(c.a);
        g.fillStyle = c.c; g.globalAlpha = 0.75;
        g.shadowColor = c.c; g.shadowBlur = 12;
        g.beginPath();
        if (c.rod) { const L = c.r * 2.4; g.roundRect(-L, -c.r * 0.8, 2 * L, c.r * 1.6, c.r * 0.8); }
        else g.arc(0, 0, c.r, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    };

    const step = () => {
      for (const c of cells) {
        const dx = mouse.x - c.x, dy = mouse.y - c.y, d = Math.hypot(dx, dy);
        if (d < 160 && d > 1) { c.vx += (dx / d) * 0.012; c.vy += (dy / d) * 0.012; }
        c.vx *= 0.985; c.vy *= 0.985;
        c.vx += (Math.random() - 0.5) * 0.02; c.vy += (Math.random() - 0.5) * 0.02;
        c.x += c.vx; c.y += c.vy; c.a += c.va;
        if (c.x < -20) c.x = w + 20; if (c.x > w + 20) c.x = -20;
        if (c.y < -20) c.y = h + 20; if (c.y > h + 20) c.y = -20;
      }
      draw();
      if (visible && !document.hidden) raf = requestAnimationFrame(step);
    };

    resize();
    draw();
    const ro = new ResizeObserver(() => { resize(); draw(); });
    ro.observe(cv);
    const onMove = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; };
    const onLeave = () => { mouse.x = mouse.y = -1e4; };
    const restart = () => { cancelAnimationFrame(raf); if (!reduce && visible && !document.hidden) raf = requestAnimationFrame(step); };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; restart(); });
    io.observe(cv);
    const host = cv.parentElement;
    host?.addEventListener('pointermove', onMove);
    host?.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', restart);
    restart();
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      host?.removeEventListener('pointermove', onMove); host?.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', restart);
    };
  }, []);
  return <canvas ref={ref} className="hero2-canvas" aria-hidden />;
}
