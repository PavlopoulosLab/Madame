// The picture of the first page: the samples that are open, drawn as microbes that regroup to answer three questions.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { Ctx } from '../../app/context';
import type { TabId } from '../../app/navigation';
import { distanceMatrix, pcoa } from '../../lib/stats/diversity';
import { TAXON_COLORS, columns, esc, fmtPct, hideTip, showTip, useColors, useTop } from '../../ui';
import { barsPlace, coloniesPlace, colonyRadius, columnsPlace, crowd, mapPlace, marksOf, partsPerSample, wingsOf, wingsPlace, type Place, type Scene } from './places';

const MOST = 120, MOVE = 1100, SPREAD = 450;
const OTHER = '#c3d1ce';
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Crowd({ ctx }: { ctx: Ctx }) {
  const { proc, groups, levels, st, dsAll } = ctx;
  const top = useTop(proc), colors = useColors();
  const { cols, shares, parts, marks, side } = useMemo(() => {
    const cols = columns({ proc, groups, levels }, top, MOST), shares = cols.map((c) => top.map((t) => proc.rel[t][c.sample]));
    const parts = partsPerSample(cols.length), two = st.groupA !== st.groupB;
    return { cols, shares, parts, marks: marksOf(shares, parts), side: cols.map((c) => (!two ? null : c.group === st.groupA ? 0 : c.group === st.groupB ? 1 : null)) as (0 | 1 | null)[] };
  }, [proc, groups, levels, top, st.groupA, st.groupB]);
  const bySample = useMemo(() => { const m: number[][] = cols.map(() => []); marks.forEach((x, k) => m[x.sample].push(k)); return m; }, [cols, marks]);
  const everyMark = useMemo(() => marks.map((_, k) => k), [marks]);
  const sizes = [st.groupA, st.groupB].map((g) => groups.get(g)?.length ?? 0), comparable = st.groupA !== st.groupB && Math.min(...sizes) > 0;
  // the means use every sample of the two groups, also those that are not drawn
  const wings = useMemo(() => {
    const of = proc.samples.map((): 0 | 1 | null => null);
    if (st.groupA !== st.groupB) { groups.get(st.groupA)?.forEach((j) => { of[j] = 0; }); groups.get(st.groupB)?.forEach((j) => { of[j] = 1; }); }
    return wingsOf(proc.samples.map((_, j) => top.map((t) => proc.rel[t][j])), of, top.length);
  }, [proc, groups, top, st.groupA, st.groupB]);

  const [asked, setAsked] = useState<Scene>('there');
  const scene: Scene = (asked === 'changes' && !comparable) || (asked === 'alike' && cols.length < 3) ? 'there' : asked;
  const coords = useMemo(() => {
    if (scene !== 'alike') return null;
    const js = cols.map((c) => c.sample);
    return pcoa(distanceMatrix({ ...proc, samples: js.map((j) => proc.samples[j]), rel: proc.rel.map((r) => js.map((j) => r[j])) }, 'Bray–Curtis'), 2);
  }, [scene, cols, proc]);

  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const o = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height); setBox((b) => (b.w === w && b.h === h ? b : { w, h })); });
    o.observe(c); return () => o.disconnect();
  }, []);
  const narrow = box.w < 700, middle = narrow ? 146 : box.w < 1000 ? 346 : 400;
  const radius = colonyRadius(cols.length, box);
  const at = useMemo(() => (coords && box.w ? mapPlace(coords.coords, radius, box) : null), [coords, radius, box]);
  const goal = useMemo(() => (!box.w ? null : scene === 'changes' ? wingsPlace(marks, side, wings, middle, parts, box) : scene === 'alike' && at ? coloniesPlace(marks, at, radius, parts) : columnsPlace(marks, cols.length, parts, box)),
    [box, scene, marks, side, wings, middle, at, radius, parts, cols.length]);

  const bars = useMemo(() => (scene === 'changes' && box.w ? barsPlace(side, wings, middle, parts, box) : null), [scene, side, wings, middle, parts, box]);
  const marked = useMemo(() => new Set(marks.map((m) => `${m.taxon}|${side[m.sample]}`)), [marks, side]);

  // the marks travel from where they are to where the question puts them; a resize or new data places them at once
  const now = useRef<Place[]>([]), last = useRef<{ box: typeof box; marks: typeof marks } | null>(null), ringed = useRef(0), barred = useRef(0);
  const [lit, setLit] = useState<number | null>(null);
  const draw = useRef(() => {});
  draw.current = () => {
    const c = canvas.current, g = c?.getContext('2d'); if (!c || !g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) { c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, box.w, box.h);
    const outline = (path: Path2D, p: Place) => {
      const r = Math.min(p.w, p.h) / 2, l = p.w / 2 - r, v = p.h / 2 - r, cos = Math.cos(p.turn), sin = Math.sin(p.turn);
      if (l >= v) { path.moveTo(p.x + l * cos + r * sin, p.y + l * sin - r * cos); path.arc(p.x + l * cos, p.y + l * sin, r, p.turn - Math.PI / 2, p.turn + Math.PI / 2); path.arc(p.x - l * cos, p.y - l * sin, r, p.turn + Math.PI / 2, p.turn + Math.PI * 1.5); }
      else { path.moveTo(p.x - r, p.y - v); path.arc(p.x, p.y - v, r, Math.PI, 2 * Math.PI); path.arc(p.x, p.y + v, r, 0, Math.PI); }
      path.closePath();
    };
    // marks of one colour go into one path, so that thousands of them stay smooth
    const paint = (ks: number[]) => {
      const paths = new Map<string, Path2D>();
      ks.forEach((k) => {
        const p = now.current[k]; if (!p || p.alpha <= 0.02) return;
        const id = `${marks[k].taxon}|${Math.round(p.alpha * 10) / 10}`, path = paths.get(id) ?? new Path2D();
        paths.set(id, path); outline(path, p);
      });
      paths.forEach((path, id) => { const [t, a] = id.split('|').map(Number); g.fillStyle = t === top.length ? OTHER : TAXON_COLORS[t % TAXON_COLORS.length]; g.globalAlpha = a * (lit === null || lit === t ? 1 : 0.14); g.fill(path); });
    };
    // the bar under the marks has the full length also where few marks, or none, belong to the wing
    if (bars && barred.current > 0) bars.forEach((b) => {
      g.fillStyle = TAXON_COLORS[b.taxon % TAXON_COLORS.length];
      g.globalAlpha = barred.current * (marked.has(`${b.taxon}|${b.side}`) ? 0.3 : 1) * (lit === null || lit === b.taxon ? 1 : 0.14);
      g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, Math.min(3, b.w / 2)); g.fill();
    });
    if (at && ringed.current > 0) at.forEach((p, j) => { // colony by colony, so that a colony in front covers the one behind
      g.globalAlpha = ringed.current; g.beginPath(); g.arc(p.x, p.y, radius + 3, 0, 7); g.fillStyle = '#fff'; g.fill();
      g.lineWidth = 2.5; g.strokeStyle = cols[j].group ? ctx.groupColor(cols[j].group) : OTHER; g.stroke();
      paint(bySample[j]);
    });
    else paint(everyMark);
    g.globalAlpha = 1;
  };
  useEffect(() => {
    hideTip();
    if (!goal) return;
    const first = !last.current, moved = last.current && last.current.box === box && last.current.marks === marks;
    last.current = { box, marks };
    const rings = scene === 'alike' ? 1 : 0, wide = scene === 'changes' ? 1 : 0;
    if (still() || (!first && !moved)) { now.current = goal; ringed.current = rings; barred.current = wide; draw.current(); return; }
    const from = first ? crowd(marks, box) : now.current, r0 = ringed.current;
    const wait = first ? 350 : 0;
    let frame = 0, start = 0;
    const step = (t: number) => {
      start ||= t;
      const ms = t - start - wait;
      now.current = goal.map((p, k) => {
        const f = from[k], u = ease(Math.max(0, Math.min(1, (ms - ((k * 0.618034) % 1) * SPREAD) / MOVE)));
        return u === 1 ? p : { x: f.x + (p.x - f.x) * u, y: f.y + (p.y - f.y) * u, w: f.w + (p.w - f.w) * u, h: f.h + (p.h - f.h) * u, turn: f.turn + (p.turn - f.turn) * u, alpha: f.alpha + (p.alpha - f.alpha) * u };
      });
      barred.current = wide * Math.max(0, Math.min(1, (ms - MOVE * 0.7) / 500));
      ringed.current = r0 + (rings - r0) * Math.max(0, Math.min(1, ms / (MOVE + SPREAD)));
      draw.current();
      if (ms < MOVE + SPREAD) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [goal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { draw.current(); }, [lit, colors]);

  const tip = (e: MouseEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (bars) {
      const b = bars.find((v) => x >= v.x - 4 && x <= v.x + v.w + 4 && y >= v.y - 2 && y <= v.y + v.h + 2), w = b && wings.find((v) => v.taxon === b.taxon);
      if (w) showTip(e, `<b>${esc(proc.taxa[top[w.taxon]])}</b><br>mean in ${esc(st.groupA)}: ${fmtPct(w.a)}<br>mean in ${esc(st.groupB)}: ${fmtPct(w.b)}`); else hideTip();
      return;
    }
    let best = -1, near = 1, front = -1;
    if (at) at.forEach((p, j) => { if (Math.hypot(p.x - x, p.y - y) <= radius + 3) front = j; }); // the colony drawn last is the one you see
    now.current.forEach((p, k) => { if (p.alpha < 0.5 || (at && marks[k].sample !== front)) return; const d = Math.max(Math.abs(p.x - x) / (p.w / 2 + 3), Math.abs(p.y - y) / (p.h / 2 + 3)); if (d < near) { near = d; best = k; } });
    if (best < 0) { hideTip(); return; }
    const m = marks[best], c = cols[m.sample];
    showTip(e, `<b>${esc(proc.samples[c.sample])}</b>${c.group ? `, ${esc(c.group)}` : ''}<br>${m.taxon === top.length ? 'All other taxa' : `${esc(proc.taxa[top[m.taxon]])}: ${fmtPct(shares[m.sample][m.taxon])}`}`);
  };

  const bands = levels.map((l) => ({ l, n: cols.filter((c) => c.group === l).length })).filter((g) => g.n > 0), rest = cols.length - bands.reduce((s, g) => s + g.n, 0);
  const n = cols.length, all = proc.samples.length, some = n < all ? `one of ${n} samples picked from all ${all}` : `one of ${n} samples`;
  const shown = coords ? coords.explained.slice(0, 2).reduce((a, b) => a + b, 0) : 0, same = !!coords && shown < 1e-9;
  const testable = Math.min(...sizes) > 1;
  const SCENES: { id: Scene; ask: string; off?: string; say: string; open?: string; tab: TabId }[] = [
    { id: 'there', ask: 'Who is there?', say: `${n === 1 ? 'The column is the only sample' : `Each column is ${some}`}. Each mark is 1/${parts} of its sample, coloured by taxon.`, open: 'Explore the composition', tab: 'composition' },
    { id: 'alike', ask: 'Which samples are alike?', off: n < 3 ? 'Needs at least three samples' : undefined, open: 'Compare the samples', tab: 'beta',
      say: `Each colony is ${some}${bands.length > 1 ? ', ringed in the colour of its group' : ''}. ${same ? 'They all have the same composition.' : `Samples close together tend to have similar communities (PCoA of Bray–Curtis distances, ${coords ? Math.round(100 * shown) : 100}% of the variation).`}` },
    { id: 'changes', ask: 'What differs?', off: comparable ? undefined : 'Needs two groups of samples', open: testable ? 'Test the differences' : undefined, tab: 'differential',
      say: `Mean share of ${top.length === 1 ? 'the only taxon' : `the ${top.length} most abundant taxa`} in ${st.groupA} and in ${st.groupB}. ${testable ? 'Which of these differences hold up?' : 'A test needs at least two samples per group.'}` },
  ];
  const name = /[.!?]$/.test(dsAll.name) ? dsAll.name : `${dsAll.name}.`;
  const cur = SCENES.find((s) => s.id === scene)!;
  return (
    <section className="crowd" aria-label="The open data, asked three questions">
      <div className="crowd-ask">
        {SCENES.map((s) => <button key={s.id} aria-pressed={scene === s.id} disabled={!!s.off} onClick={() => setAsked(s.id)}>{s.ask}{s.off && <small>{s.off}</small>}</button>)}
      </div>
      <div className="crowd-stage">
        <div className="crowd-say">
          <p aria-live="polite"><b>{name}</b> {cur.say}{cur.open && <> <button className="link-btn" onClick={() => ctx.goto(cur.tab)}>{cur.open}</button></>}</p>
          {/* the other texts keep the height, so that the picture does not jump */}
          {SCENES.filter((s) => s !== cur && !s.off).map((s) => <p key={s.id} className="spare" aria-hidden><b>{name}</b> {s.say} {s.open && <span className="link-btn">{s.open}</span>}</p>)}
        </div>
        <div className={`crowd-plot ${scene}${narrow ? ' narrow' : ''}`}>
          <canvas ref={canvas} role="img" aria-label={`${cur.ask} ${cur.say}`} onMouseMove={tip} onMouseLeave={hideTip} />
          {scene === 'there' && bands.length > 1 && <div className="crowd-bands" aria-hidden>{bands.map((g) => <span key={g.l} title={g.l} style={{ flex: g.n }}>{g.l}</span>)}{rest > 0 && <span style={{ flex: rest }}>no group</span>}</div>}
          {scene === 'alike' && bands.length > 1 && <div className="crowd-bands rings" aria-hidden>Rings:{bands.map((g) => <span key={g.l}><i style={{ borderColor: ctx.groupColor(g.l) }} />{g.l}</span>)}</div>}
          {scene === 'changes' && <>
            <ol className="crowd-names">{wings.map((w) => <li key={w.taxon} style={{ width: middle }} title={`${proc.taxa[top[w.taxon]]}: ${st.groupA} ${fmtPct(w.a)}, ${st.groupB} ${fmtPct(w.b)}`}><span>{fmtPct(w.a)}</span><b>{proc.taxa[top[w.taxon]]}</b><span>{fmtPct(w.b)}</span></li>)}</ol>
            <div className="crowd-bands two" aria-hidden><span>{st.groupA}</span><span>{st.groupB}</span></div>
          </>}
        </div>
        <ul className="crowd-key" aria-label="Taxa">
          {scene === 'alike' && <li className="what">Dots:</li>}
          {top.map((t, i) => <li key={t} onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)}><i style={{ background: TAXON_COLORS[i % TAXON_COLORS.length] }} />{proc.taxa[t]}</li>)}
          <li onMouseEnter={() => setLit(top.length)} onMouseLeave={() => setLit(null)}><i style={{ background: OTHER }} />all others</li>
        </ul>
      </div>
    </section>
  );
}
