// A single floating tooltip shared by all figures.
let tipEl: HTMLDivElement | null = null;
function el() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.id = 'tip';
    document.body.appendChild(tipEl);
    // touch screens have no mouseleave: hide the tooltip when the page scrolls or another spot is touched
    window.addEventListener('scroll', hideTip, { passive: true });
    window.addEventListener('touchstart', (e) => { if (!(e.target as Element)?.closest?.('svg')) hideTip(); }, { passive: true });
  }
  return tipEl;
}
export function showTip(e: { clientX: number; clientY: number }, html: string) {
  const t = el();
  t.innerHTML = html;
  t.style.opacity = '1';
  const w = t.offsetWidth, h = t.offsetHeight;
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - 14;
  if (y + h > window.innerHeight - 8) y = e.clientY - h - 14;
  t.style.left = `${Math.max(8, x)}px`;
  t.style.top = `${Math.max(8, y)}px`;
}
export function hideTip() {
  if (tipEl) tipEl.style.opacity = '0';
}
export const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
