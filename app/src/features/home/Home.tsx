import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { WORKSPACE } from '../../app/navigation';
import { SECTION_ICON } from '../../app/sectionStyle';
import { TAXON_COLORS, esc, hideTip, lin, showTip } from '../../ui';
import HeroCanvas from './HeroCanvas';

export default function Home({ ctx }: { ctx: Ctx }) {
  const [bars, setBars] = useState(true);
  const large = ctx.proc.samples.length > 500 || ctx.proc.samples.length * ctx.proc.taxa.length > 5_000_000;
  return <div className="home-page">
    <section className="hero2">
      <HeroCanvas />
      <div className="hero2-inner">
        <div className="hero2-text">
          <h1>A workbench for <span className="grad">microbial analysis</span></h1>
          <p className="hero2-lede">Explore microbial communities, compare groups and export reproducible results from your abundance tables.</p>
          <div className="hero2-cta">
            <button className="btn big glow" onClick={() => ctx.goto('data')}>Analyse your data</button>
            <button className="btn big glass" onClick={() => ctx.goto('data','real')}>Published studies</button>
            <button className="btn big glass" onClick={() => ctx.goto('data','tutorial')}>Try a tutorial</button>
          </div>
          <p className="local-note">Analysis runs locally by default. Sharing and optional server tools can transfer data.</p>
        </div>
        <div className="showcase">
          <div className="showcase-head"><b>{ctx.ds.name}</b></div>
          <div className="showcase-tabs" role="group" aria-label="Dataset preview">
            <button className={bars ? 'on' : ''} aria-pressed={bars} onClick={() => setBars(true)}>Composition</button>
            <button className={!bars ? 'on' : ''} aria-pressed={!bars} onClick={() => setBars(false)}>Diversity</button>
          </div>
          <div className="showcase-fig">
            {!ctx.proc.samples.length || !ctx.proc.taxa.length ? <p>No samples remain after filtering.</p> :
              large ? <p>{ctx.proc.samples.length} samples · {ctx.proc.taxa.length} features. Open the analysis to view this dataset.</p> :
              bars ? <MiniBars ctx={ctx} /> : <MiniAlpha ctx={ctx} />}
          </div>
          <button className="preview-link" onClick={() => ctx.goto(bars ? 'composition' : 'diversity')}>
            {bars ? 'Explore composition' : 'Explore diversity'} →
          </button>
        </div>
      </div>
    </section>
    <section className="analysis-directory">
      <h2>Browse analyses</h2>
      <div className="directory-grid">
        {WORKSPACE.filter(g => g.id !== 'help').map(g =>
          <button key={g.id} onClick={() => ctx.goto(g.tabs[0].id)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden>{SECTION_ICON[g.icon]}</svg>
            <span><b>{g.label}</b><small>{g.question}</small></span>
          </button>)}
      </div>
    </section>
  </div>;
}

const W = 440, H = 270, M = 26;

function MiniBars({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const data = useMemo(() => {
    const mean = proc.rel.map((r) => r.reduce((a, b) => a + b, 0) / Math.max(1, r.length));
    const top = mean.map((m, i) => ({ m, i })).sort((a, b) => b.m - a.m).slice(0, 8).map((d) => d.i);
    const order = proc.samples.map((_, j) => j).sort((a, b) => ctx.sampleGroup(a).localeCompare(ctx.sampleGroup(b)) || proc.rel[top[0]][b] - proc.rel[top[0]][a]);
    return { top, order };
  }, [proc, ctx.groups]);
  const n = data.order.length;
  const bw = (W - 2 * M) / Math.max(1, n);
  const y = lin(0, 1, H - M, M);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Stacked bars of the top taxa">
      {data.order.map((j, k) => {
        let acc = 0;
        return (
          <g key={j} className="sc-grow" style={{ animationDelay: `${Math.min(k * 12, 700)}ms` }}>
            {data.top.map((t, c) => {
              const v = proc.rel[t][j]; const y0 = acc; acc += v;
              return <rect key={t} x={M + k * bw} width={Math.max(0.5, bw - 0.6)} y={y(acc)} height={Math.max(0, y(y0) - y(acc))} fill={TAXON_COLORS[c % TAXON_COLORS.length]}
                onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b> · ${esc(ctx.sampleGroup(j))}<br>${esc(proc.taxa[t])}: ${(v * 100).toFixed(1)}%`)} onMouseLeave={hideTip} />;
            })}
            <rect x={M + k * bw} width={Math.max(0.5, bw - 0.6)} y={y(1)} height={Math.max(0, y(acc) - y(1))} fill="rgba(255,255,255,0.12)" />
          </g>
        );
      })}
      {ctx.levels.map((l) => {
        const ks = data.order.map((j, k) => ({ j, k })).filter(({ j }) => ctx.sampleGroup(j) === l);
        if (!ks.length) return null;
        const x0 = M + ks[0].k * bw, x1 = M + (ks[ks.length - 1].k + 1) * bw;
        return <g key={l}><line x1={x0 + 2} x2={x1 - 2} y1={H - M + 7} y2={H - M + 7} stroke={ctx.groupColor(l)} strokeWidth={4} strokeLinecap="round" /><text x={(x0 + x1) / 2} y={H - 4} textAnchor="middle" className="sc-label">{l}</text></g>;
      })}
    </svg>
  );
}

function MiniAlpha({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const sh = useMemo(() => proc.samples.map((_, j) => -proc.rel.reduce((a, r) => (r[j] > 0 ? a + r[j] * Math.log(r[j]) : a), 0)), [proc]);
  const lv = ctx.levels.filter((l) => proc.samples.some((_, j) => ctx.sampleGroup(j) === l)).slice(0, 6);
  const lo = Math.min(...sh), hi = Math.max(...sh), pad = (hi - lo) * 0.1 || 0.1;
  const y = lin(lo - pad, hi + pad, H - M, M);
  const bw = (W - 2 * M) / Math.max(1, lv.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Shannon diversity by group">
      <line x1={M} x2={W - M} y1={H - M} y2={H - M} className="sc-axis" />
      {lv.map((l, g) => {
        const vals = proc.samples.map((_, j) => j).filter((j) => ctx.sampleGroup(j) === l).map((j) => sh[j]).sort((a, b) => a - b);
        const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * (vals.length - 1)))];
        const cx = M + (g + 0.5) * bw, col = ctx.groupColor(l);
        return (
          <g key={l}>
            <rect x={cx - bw * 0.22} width={bw * 0.44} y={y(q(0.75))} height={Math.max(1, y(q(0.25)) - y(q(0.75)))} fill={col} fillOpacity={0.22} stroke={col} rx={4} />
            <line x1={cx - bw * 0.22} x2={cx + bw * 0.22} y1={y(q(0.5))} y2={y(q(0.5))} stroke={col} strokeWidth={2.5} />
            {vals.map((v, i) => <circle key={i} cx={cx + (((i * 7919) % 100) / 100 - 0.5) * bw * 0.5} cy={y(v)} r={3.2} fill={col} className="sc-pop" style={{ animationDelay: `${i * 15}ms` }} />)}
            <text x={cx} y={H - 6} textAnchor="middle" className="sc-label">{l}</text>
          </g>
        );
      })}
    </svg>
  );
}
