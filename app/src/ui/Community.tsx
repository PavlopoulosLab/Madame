// The loaded dataset as a picture of itself: one thin column per sample, coloured by its most abundant taxa. The header
// shows it as a small strip (you see which data are open), the home page across the whole width.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import type { Processed } from '../lib/core/types';
import { TAXON_COLORS, colorStore } from './palette';
import { fmtPct } from './format';
import { esc, hideTip, showTip } from './tooltip';

const TAXA = 10;
const useColors = () => useSyncExternalStore(colorStore.subscribe, colorStore.get).version;
interface Shown { proc: Processed; groups: Map<string, number[]>; levels: string[] }
interface Column { sample: number; group: string }

/** Samples sorted by group, then by their share of the most abundant taxon; at most `most`, evenly picked. */
function columns({ proc, groups, levels }: Shown, top: number[], most: number): Column[] {
  const group = new Array<string>(proc.samples.length).fill(''), rank = new Map(levels.map((l, i) => [l, i]));
  groups.forEach((idx, g) => idx.forEach((j) => { group[j] = g; }));
  const at = (j: number) => rank.get(group[j]) ?? levels.length;
  const all = proc.samples.map((_, j) => j).sort((a, b) => at(a) - at(b) || (proc.rel[top[0]]?.[b] ?? 0) - (proc.rel[top[0]]?.[a] ?? 0));
  const step = Math.max(1, all.length / most);
  return Array.from({ length: Math.min(all.length, most) }, (_, k) => all[Math.floor(k * step)]).map((sample) => ({ sample, group: group[sample] }));
}

function useTop(proc: Processed) {
  return useMemo(() => proc.rel.map((r, i) => ({ i, m: r.reduce((a, b) => a + b, 0) })).sort((a, b) => b.m - a.m).slice(0, TAXA).map((d) => d.i), [proc]);
}

/** The strip in the header. Decorative: the button around it carries the name. */
export function CommunityStrip({ proc, groups, levels }: Shown) {
  const ref = useRef<HTMLCanvasElement>(null);
  const top = useTop(proc);
  const version = useColors();
  useEffect(() => {
    const c = ref.current, g = c?.getContext('2d');
    if (!c || !g) return;
    const cols = columns({ proc, groups, levels }, top, c.width);
    g.fillStyle = '#dce6e4'; // the other taxa: light, as in the picture on the home page
    g.fillRect(0, 0, c.width, c.height);
    cols.forEach(({ sample }, k) => {
      const x = Math.round((k * c.width) / cols.length), w = Math.round(((k + 1) * c.width) / cols.length) - x;
      let y = c.height;
      top.forEach((t, i) => { const h = proc.rel[t][sample] * c.height; g.fillStyle = TAXON_COLORS[i % TAXON_COLORS.length]; g.fillRect(x, y - h, w, h); y -= h; });
    });
  }, [proc, groups, levels, top, version]);
  return <canvas ref={ref} className="community-strip" width={240} height={44} aria-hidden />;
}

const MOST = 160, H = 100;

/** The picture on the home page. It opens in a mixed order and sorts itself into the groups once: what MADAME does. */
export function CommunityPicture({ proc, groups, levels, onOpen }: Shown & { onOpen: () => void }) {
  const top = useTop(proc);
  useColors();
  const cols = useMemo(() => columns({ proc, groups, levels }, top, MOST), [proc, groups, levels, top]);
  // a fixed mixed order (the golden-ratio sequence), so every visit starts the same
  const mixed = useMemo(() => {
    const order = cols.map((_, k) => k).sort((a, b) => ((a * 0.618) % 1) - ((b * 0.618) % 1));
    const place = new Array<number>(cols.length);
    order.forEach((k, at) => { place[k] = at; });
    return place;
  }, [cols]);
  const [sorted, setSorted] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setSorted(true), 900); return () => clearTimeout(t); }, []);
  const [lit, setLit] = useState<number | null>(null);
  const n = cols.length;
  const shown = levels.map((l) => ({ l, n: cols.filter((c) => c.group === l).length })).filter((g) => g.n > 0);
  const rest = n - shown.reduce((s, g) => s + g.n, 0);
  const tip = (e: MouseEvent<SVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const c = cols[Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * n)))];
    let left = (1 - (e.clientY - box.top) / box.height);
    const t = top.find((i) => (left -= proc.rel[i][c.sample]) < 0);
    showTip(e, `<b>${esc(proc.samples[c.sample])}</b>${c.group ? `, ${esc(c.group)}` : ''}<br>${t === undefined ? 'Other taxa' : `${esc(proc.taxa[t])}: ${fmtPct(proc.rel[t][c.sample])}`}`);
  };
  return (
    <figure className={'community' + (sorted ? ' sorted' : '')}>
      <svg viewBox={`0 0 ${n} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Community composition of ${proc.samples.length} samples, sorted by group`}
        onMouseMove={sorted ? tip : undefined} onMouseLeave={hideTip} onClick={onOpen}>
        {cols.map(({ sample }, k) => {
          let y = H;
          return (
            <g key={sample} style={{ transform: `translateX(${sorted ? k : mixed[k]}px)`, transitionDelay: `${(k % 12) * 25}ms` }}>
              <rect width={0.9} height={H} className="community-rest" />
              {top.map((t, i) => { const h = proc.rel[t][sample] * H; y -= h; return <rect key={t} y={y} width={0.9} height={h} fill={TAXON_COLORS[i % TAXON_COLORS.length]} opacity={lit === null || lit === i ? 1 : 0.18} />; })}
            </g>
          );
        })}
      </svg>
      {shown.length > 1 && <div className="community-groups" aria-hidden>
        {shown.map((g) => <span key={g.l} style={{ flex: g.n }}>{g.l}</span>)}{rest > 0 && <span style={{ flex: rest }}>no group</span>}
      </div>}
      <figcaption>
        {top.map((t, i) => <span key={t} onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)}><i style={{ background: TAXON_COLORS[i % TAXON_COLORS.length] }} />{proc.taxa[t]}</span>)}
      </figcaption>
    </figure>
  );
}
