// Landing page. Everything shown is real: the showcase figures are computed live from the loaded dataset, the counts
// come from the app's own registries, and the package list is what the validation reports compare against.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { SECTIONS, TABS } from '../../app/navigation';
import { exampleDataset } from '../../data/example';
import { METHODS } from '../../lib/methods/da';
import { PUBLIC_EXAMPLES, loadPublicExample } from '../../lib/io/publicExamples';
import { CYTOSCAPE_LOGO, TOOL_INFO } from '../../lib/io/sendTo';
import { Logo, TAXON_COLORS, ToolLogo, esc, hideTip, lin, showTip } from '../../ui';
import HeroCanvas from './HeroCanvas';

/** reference packages MADAME's results are checked against (see validation/) */
const VALIDATED = ['ALDEx2', 'MicrobiomeStat', 'vegan', 'phyloseq', 'GUniFrac', 'picante', 'SpiecEasi', 'breakaway', 'bipartite', 'MMUPHin', 'gemelli', 'DirichletMultinomial', 'FEAST', 'decontam', 'TaxSEA', 'metafor', 'glmnet', 'SIAMCAT', 'pROC', 'mixOmics', 'lme4'];
const N_VALIDATION_REPORTS = 13;

const SECTION_ICON: Record<string, ReactNode> = {
  data: <g fill="none" strokeWidth="2"><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></g>,
  what: <g><rect x="4" y="10" width="4" height="10" rx="1" /><rect x="10" y="5" width="4" height="15" rx="1" /><rect x="16" y="8" width="4" height="12" rx="1" /></g>,
  differs: <g fill="none" strokeWidth="2.2"><circle cx="9" cy="10" r="5" /><circle cx="15" cy="10" r="5" /><circle cx="12" cy="15" r="5" /></g>,
  organised: <g fill="none" strokeWidth="2"><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="7" r="2.5" /><circle cx="12" cy="17" r="2.5" /><path d="M8 7l8 0.5M7.5 8l3.5 7M16.8 9l-3.6 6" /></g>,
  time: <g fill="none" strokeWidth="2.2"><path d="M3 17l5-6 4 3 5-7 4 4" /></g>,
  modules: <g fill="none" strokeWidth="2"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></g>,
  report: <g fill="none" strokeWidth="2"><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h7M9 8h3" /></g>,
  help: <g fill="none" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" /></g>,
};

export default function Home({ ctx }: { ctx: Ctx }) {
  const { ds } = ctx;
  const isExample = ds.source === 'example';
  const [busy, setBusy] = useState<string | null>(null);
  const loadReal = async (id: string, open: string) => {
    setBusy(id);
    try { ctx.loadDataset(await loadPublicExample(id)); ctx.goto(open as TabId); } finally { setBusy(null); }
  };
  const nViews = TABS.filter((t) => t.id !== 'home').length;

  return (
    <div className="home-page">
      <section className="hero2">
        <HeroCanvas />
        <div className="hero2-inner">
          <div className="hero2-text">
            <div className="hero2-brand">
              <Logo size={52} />
              <div>
                <div className="hero2-word">M<span>A</span>DAME</div>
                <div className="hero2-acr">Microbiome Analysis · Data integration · Annotation · Meta-analysis · Exploration</div>
              </div>
            </div>
            <h1>See your microbiome <span className="grad">from every angle.</span></h1>
            <p className="hero2-lede">
              From a taxon table to a publishable story in minutes: composition, diversity, consensus differential abundance,
              networks, viruses, MAGs and multi-omics, all in your browser. Nothing to install, and <b>your data never leave this computer</b>.
            </p>
            <div className="hero2-cta">
              <button className="btn big glow" onClick={() => ctx.goto('data')}>Analyse your data</button>
              <button className="btn big glass" onClick={() => { if (!isExample) ctx.loadDataset(exampleDataset()); ctx.goto('differential'); }}>Try the example →</button>
            </div>
            <div className="hero2-stats">
              <Stat n={nViews} label="analysis views" />
              <Stat n={METHODS.length} label="DA methods in consensus" />
              <Stat n={N_VALIDATION_REPORTS} label="modules validated against R" />
              <Stat n={0} label="bytes uploaded" />
            </div>
          </div>
          <Showcase ctx={ctx} />
        </div>
      </section>

      <section className="marquee" aria-label="Results checked against these R packages">
        <span className="marquee-label">Validated against</span>
        <div className="marquee-track">
          <div className="marquee-run">{[...VALIDATED, ...VALIDATED].map((p, i) => <span key={i} aria-hidden={i >= VALIDATED.length}>{p}</span>)}</div>
        </div>
      </section>

      <div className="home">
        <section>
          <div className="eyebrow">One workflow</div>
          <h2 className="home-h2">Follow the questions, not the menus.</h2>
          <div className="journey">
            {SECTIONS.filter((s) => s.id !== 'start' && s.id !== 'help').map((s, i) => (
              <button key={s.id} className="journey-step" onClick={() => ctx.goto(s.tabs[0].id)} title={s.blurb}>
                <span className="journey-n">{i + 1}</span>
                <svg viewBox="0 0 24 24" width="26" height="26" className="journey-icon" aria-hidden>{SECTION_ICON[s.id]}</svg>
                <b>{s.label}</b>
                <span className="journey-q">{s.question}</span>
                <span className="journey-tabs">{s.tabs.filter((t) => !('parent' in t)).map((t) => t.label).join(' · ')}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <div className="eyebrow">Why MADAME</div>
          <h2 className="home-h2">Built for answers you can defend.</h2>
          <div className="bento">
            <button className="tile tile-big" onClick={() => ctx.goto('differential')}>
              <b>Consensus, not a single p-value</b>
              <span>{METHODS.length} differential abundance methods run side by side; a taxon is a hit only when they agree. Optional ANCOM-BC2, MaAsLin 3 and ALDEx2 runs in R join the vote.</span>
              <AgreementMatrix ctx={ctx} />
              <span className="tile-go">Open differential abundance →</span>
            </button>
            <button className="tile" onClick={() => ctx.goto('network')}>
              <b>Networks that travel</b>
              <span>SparCC co-occurrence, modules and hubs, twelve layouts. Open any network in NORMA, Arena3D or Cytoscape.</span>
              <span className="tile-logos">
                <ToolLogo src={TOOL_INFO.norma.logo} alt="NORMA" h={22} />
                <ToolLogo src={TOOL_INFO.arena3d.logo} srcDark={TOOL_INFO.arena3d.logoDark} alt="Arena3D" h={22} />
                <ToolLogo src={CYTOSCAPE_LOGO} alt="Cytoscape" h={22} />
                <ToolLogo src={TOOL_INFO.itol.logo} alt="iTOL" h={18} />
              </span>
            </button>
            <button className="tile" onClick={() => ctx.goto('virome')}>
              <b>Viruses and MAGs</b>
              <span>geNomad, CheckV and iPHoP annotations; CheckM2 quality, GTDB novelty, DRAM potential and growth rates.</span>
            </button>
            <button className="tile" onClick={() => ctx.goto('integration')}>
              <b>Multi-omics</b>
              <span>Link taxa to metabolites or host genes: correlations, Mantel and Procrustes, sparse PLS.</span>
            </button>
            <button className="tile" onClick={() => ctx.goto('code')}>
              <b>Reproducible by design</b>
              <span>A methods paragraph with citations that follows your settings, plus R and Python code that reruns the analysis.</span>
            </button>
            <div className="tile tile-dark">
              <b>Private by design</b>
              <span>Tables are parsed and analysed in your browser. Nothing is uploaded unless you choose to share or send a result.</span>
              <svg viewBox="0 0 24 24" width="34" height="34" className="tile-lock" aria-hidden><g fill="none" strokeWidth="2"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></g></svg>
            </div>
          </div>
        </section>

        <section>
          <div className="eyebrow">Real data, one click</div>
          <h2 className="home-h2">Start from a published study.</h2>
          <div className="datasets">
            {PUBLIC_EXAMPLES.map((e) => (
              <div key={e.id} className="dataset">
                <div className="dataset-type">{e.type}</div>
                <b>{e.title}</b>
                <span className="small muted">{e.study}</span>
                <span className="small">{e.size}</span>
                <button className="btn small primary" disabled={busy !== null} onClick={() => loadReal(e.id, e.open)}>{busy === e.id ? 'Loading…' : 'Explore →'}</button>
              </div>
            ))}
          </div>
        </section>

        <section className="cta-band">
          <div>
            <h2>Your next figure is a drop away.</h2>
            <p>QIIME 2, BIOM, MetaPhlAn, Kraken/Bracken, HUMAnN, CoverM, MGnify or a plain TSV.</p>
          </div>
          <div className="hero2-cta">
            <button className="btn big glow" onClick={() => ctx.goto('data')}>Load your data</button>
            <button className="btn big glass" onClick={() => ctx.goto('public')}>Search public studies</button>
          </div>
        </section>

        <section className="siblings">
          <span className="muted small">From the Pavlopoulos lab, alongside</span>
          {[['Flame', 'functional enrichment'], ['SRAscout', 'finding studies in the SRA'], ['NORMA', 'network annotation'], ['Arena3D', 'multilayer networks']].map(([n, t]) => <span key={n} className="pill" title={t}><b>{n}</b>&nbsp;<span className="muted">{t}</span></span>)}
        </section>
      </div>
    </div>
  );
}

/** a number that counts up once when it scrolls into view */
function Stat({ n, label }: { n: number; label: string }) {
  const [v, setV] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || n === 0) { setV(n); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 1100); setV(Math.round(n * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return <div className="stat2" ref={ref}><b>{v}</b><span>{label}</span></div>;
}

/** Rotating live figures computed from the loaded dataset. */
function Showcase({ ctx }: { ctx: Ctx }) {
  const views = [
    { id: 'volcano', label: 'Differential', node: <MiniVolcano ctx={ctx} />, caption: `Consensus volcano, ${ctx.contrast.title}. Click a point to open it.` },
    { id: 'bars', label: 'Composition', node: <MiniBars ctx={ctx} />, caption: `Top ${ctx.proc.rank.toLowerCase()} taxa in every sample, grouped by ${ctx.st.groupField || 'sample'}.` },
    { id: 'alpha', label: 'Diversity', node: <MiniAlpha ctx={ctx} />, caption: 'Shannon diversity per sample and group.' },
  ];
  const [k, setK] = useState(0);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (hover || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setK((x) => (x + 1) % views.length), 5500);
    return () => clearInterval(id);
  }, [hover, views.length]);
  return (
    <div className="showcase" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="showcase-head">
        <span className="live-dot" /> <span>Live on <b>{ctx.ds.name}</b></span>
      </div>
      <div className="showcase-tabs" role="tablist">
        {views.map((v, i) => <button key={v.id} role="tab" aria-selected={k === i} className={k === i ? 'on' : ''} onClick={() => setK(i)}>{v.label}</button>)}
      </div>
      <div className="showcase-fig" key={views[k].id}>{views[k].node}</div>
      <div className="showcase-cap">{views[k].caption}</div>
      <div className="showcase-progress" aria-hidden><i key={`${k}${hover}`} className={hover ? 'paused' : ''} /></div>
    </div>
  );
}

const W = 440, H = 270, M = 26;

function MiniVolcano({ ctx }: { ctx: Ctx }) {
  const da = ctx.da;
  if (!da) return <div className="showcase-empty">{ctx.daStatus.busy ? 'Computing differential abundance…' : 'Choose two groups to compare.'}</div>;
  const pts = da.map((r) => {
    const q = [...METHODS.map((mm) => r.methods[mm.id]?.q ?? 1)].sort((a, b) => a - b)[Math.ceil(METHODS.length / 2) - 1];
    return { r, x: r.consensusEffect, y: -Math.log10(Math.max(q, 1e-12)) };
  });
  const ex = Math.max(1, ...pts.map((p) => Math.abs(p.x))) * 1.1;
  const ey = Math.max(2, ...pts.map((p) => p.y)) * 1.1;
  const x = lin(-ex, ex, M, W - M), y = lin(0, ey, H - M, M);
  const labels = [...pts].filter((p) => p.r.call !== 'ns').sort((a, b) => b.y - a.y).slice(0, 4);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Consensus volcano plot">
      <line x1={x(0)} x2={x(0)} y1={M} y2={H - M} className="sc-axis" />
      <line x1={M} x2={W - M} y1={H - M} y2={H - M} className="sc-axis" />
      <line x1={M} x2={W - M} y1={y(-Math.log10(ctx.st.alpha))} y2={y(-Math.log10(ctx.st.alpha))} stroke="#fbbf24" strokeDasharray="4 4" opacity={0.7} />
      {pts.map((p, i) => (
        <circle key={p.r.taxon} cx={x(p.x)} cy={y(p.y)} r={p.r.call === 'ns' ? 3.5 : 6} className="sc-pop" style={{ animationDelay: `${Math.min(i * 6, 600)}ms`, cursor: 'pointer' }}
          fill={p.r.call === 'up' ? '#fb7185' : p.r.call === 'down' ? '#2dd4bf' : 'rgba(255,255,255,0.28)'}
          onClick={() => { ctx.toggle(p.r.taxon); ctx.goto('differential'); }}
          onMouseMove={(e) => showTip(e, `<b>${esc(p.r.taxon)}</b><br>log2FC ${p.x.toFixed(2)} · ${p.r.nSig}/${METHODS.length} methods agree`)} onMouseLeave={hideTip} />
      ))}
      {labels.map((p) => <text key={'l' + p.r.taxon} x={x(p.x) + (p.x > 0 ? -9 : 9)} y={y(p.y) + 4} textAnchor={p.x > 0 ? 'end' : 'start'} className="sc-label">{p.r.taxon}</text>)}
      <text x={M} y={H - 6} className="sc-label" style={{ fill: '#2dd4bf' }}>← {ctx.contrast.a}</text>
      <text x={W - M} y={H - 6} textAnchor="end" className="sc-label" style={{ fill: '#fb7185' }}>{ctx.contrast.b} →</text>
    </svg>
  );
}

function MiniBars({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const data = useMemo(() => {
    const mean = proc.rel.map((r) => r.reduce((a, b) => a + b, 0) / Math.max(1, r.length));
    const top = mean.map((m, i) => ({ m, i })).sort((a, b) => b.m - a.m).slice(0, 8).map((d) => d.i);
    const order = proc.samples.map((_, j) => j).sort((a, b) => ctx.sampleGroup(a).localeCompare(ctx.sampleGroup(b)) || proc.rel[top[0]][b] - proc.rel[top[0]][a]);
    return { top, order };
  }, [proc]);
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

/** methods × top taxa: which methods call each taxon significant (live) */
function AgreementMatrix({ ctx }: { ctx: Ctx }) {
  const da = ctx.da;
  if (!da) return null;
  const top = [...da].sort((a, b) => b.nSig - a.nSig || Math.abs(b.consensusEffect) - Math.abs(a.consensusEffect)).slice(0, 10);
  return (
    <div className="agree" aria-label="Which methods call the top taxa significant">
      <div className="agree-row agree-head"><span />{METHODS.map((m) => <span key={m.id} title={m.name}>{m.short}</span>)}</div>
      {top.map((r) => (
        <div key={r.taxon} className="agree-row">
          <span className="agree-taxon">{r.taxon}</span>
          {METHODS.map((m) => {
            const res = r.methods[m.id];
            const sig = res && res.q < ctx.st.alpha;
            return <span key={m.id}><i className={sig ? (res.effect > 0 ? 'up' : 'down') : ''} /></span>;
          })}
        </div>
      ))}
    </div>
  );
}
