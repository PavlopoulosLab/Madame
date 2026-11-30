import type { Ctx, TabId } from '../../app/context';
import { SECTIONS } from '../../app/navigation';
import { exampleDataset } from '../../data/example';
import { METHODS } from '../../lib/methods/da';
import { Logo, esc, hideTip, lin, showTip } from '../../ui';

const FEATURES: { tab: TabId; title: string; text: string; icon: JSX.Element }[] = [
  {
    tab: 'composition', title: 'Composition', text: 'Stacked bars and CLR heatmaps at any rank, from kingdom to species.',
    icon: <g><rect x="4" y="10" width="4" height="10" rx="1" /><rect x="10" y="5" width="4" height="15" rx="1" /><rect x="16" y="8" width="4" height="12" rx="1" /></g>,
  },
  {
    tab: 'krona', title: 'Krona view', text: 'Zoom through the taxonomy. Two groups side by side, zooming together.',
    icon: <g fill="none" strokeWidth="2.2"><circle cx="12" cy="12" r="3" /><path d="M12 5a7 7 0 0 1 7 7" /><path d="M19 12a7 7 0 0 1-11 5.7" /><path d="M6 15.5A7 7 0 0 1 12 5" /></g>,
  },
  {
    tab: 'diversity', title: 'Diversity', text: 'Alpha diversity with group tests; Bray–Curtis, Jaccard and Aitchison PCoA with PERMANOVA.',
    icon: <g><circle cx="7" cy="8" r="2.2" /><circle cx="11" cy="13" r="2.2" /><circle cx="17" cy="7" r="2.2" /><circle cx="16" cy="16" r="2.2" /><circle cx="6" cy="17" r="2.2" /></g>,
  },
  {
    tab: 'differential', title: 'Consensus differential abundance', text: 'Four methods side by side, a vote and Robust Rank Aggregation. Volcano, UpSet, methods × taxa.',
    icon: <g fill="none" strokeWidth="2.2"><circle cx="9" cy="10" r="5" /><circle cx="15" cy="10" r="5" /><circle cx="12" cy="15" r="5" /></g>,
  },
  {
    tab: 'heattree', title: 'Differential heat tree', text: 'Every rank in one picture: see whether a whole family shifts or a single genus.',
    icon: <g fill="none" strokeWidth="2.2"><circle cx="12" cy="5" r="2" /><circle cx="6" cy="18" r="2" /><circle cx="12" cy="18" r="2" /><circle cx="18" cy="18" r="2" /><path d="M12 7v9M12 10l-5 6M12 10l5 6" /></g>,
  },
  {
    tab: 'code', title: 'Reproducible', text: 'Every result comes with an R (phyloseq) and Python script and a methods paragraph.',
    icon: <g fill="none" strokeWidth="2.2"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></g>,
  },
];

const STEPS = [
  { n: '1', title: 'Bring a table', text: 'QIIME 2, BIOM, DADA2, MetaPhlAn, Kraken, MGnify, or plain TSV. Or pick a public study.' },
  { n: '2', title: 'Harmonise', text: 'Taxonomy strings parsed into seven ranks, filtered, collapsed and normalised compositionally.' },
  { n: '3', title: 'Compare', text: 'Diversity, ordination and four differential abundance methods, combined into a consensus.' },
  { n: '4', title: 'Interpret & export', text: 'Linked figures, taxon lists, SVG/PNG, and code to rerun everything in R or Python.' },
];

const SIBLINGS = [
  { name: 'Flame', text: 'functional enrichment & gene lists' },
  { name: 'SRAscout', text: 'finding studies in the SRA' },
  { name: 'NORMA', text: 'network annotation' },
  { name: 'Arena3D', text: 'multilayer network visualisation' },
];

/** A small, live volcano of the loaded dataset's consensus results. */
function HeroVolcano({ ctx }: { ctx: Ctx }) {
  const da = ctx.da;
  const W = 420, H = 300, m = 28;
  if (!da) return null;
  const pts = da.map((r) => {
    const q = [...METHODS.map((mm) => r.methods[mm.id].q)].sort((a, b) => a - b)[Math.ceil(METHODS.length / 2) - 1];
    return { r, x: r.consensusEffect, y: -Math.log10(Math.max(q, 1e-12)) };
  });
  const ex = Math.max(1, ...pts.map((p) => Math.abs(p.x))) * 1.1;
  const ey = Math.max(2, ...pts.map((p) => p.y)) * 1.1;
  const x = lin(-ex, ex, m, W - m), y = lin(0, ey, H - m, m);
  const labels = [...pts].filter((p) => p.r.call !== 'ns').sort((a, b) => b.y - a.y).slice(0, 5);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="hero-fig" role="img" aria-label="Consensus volcano plot of the loaded dataset">
      <line x1={x(0)} x2={x(0)} y1={m} y2={H - m} stroke="var(--line-strong)" />
      <line x1={m} x2={W - m} y1={H - m} y2={H - m} stroke="var(--line-strong)" />
      <line x1={m} x2={W - m} y1={y(-Math.log10(ctx.st.alpha))} y2={y(-Math.log10(ctx.st.alpha))} stroke="var(--amber)" strokeDasharray="4 4" />
      {pts.map((p) => (
        <circle key={p.r.taxon} cx={x(p.x)} cy={y(p.y)} r={p.r.call === 'ns' ? 4 : 6}
          fill={p.r.call === 'up' ? 'var(--coral)' : p.r.call === 'down' ? 'var(--teal)' : 'var(--line-strong)'} fillOpacity={0.85} stroke="var(--panel)"
          style={{ cursor: 'pointer' }} onClick={() => { ctx.toggle(p.r.taxon); ctx.goto('differential'); }}
          onMouseMove={(e) => showTip(e, `<b>${esc(p.r.taxon)}</b><br>log2FC ${p.x.toFixed(2)} · ${p.r.nSig}/${METHODS.length} methods agree`)} onMouseLeave={hideTip} />
      ))}
      {labels.map((p) => (
        <text key={'l' + p.r.taxon} x={x(p.x) + (p.x > 0 ? -8 : 8)} y={y(p.y) + 4} fontSize={11} textAnchor={p.x > 0 ? 'end' : 'start'}
          style={{ pointerEvents: 'none', paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{p.r.taxon}</text>
      ))}
      <text x={m} y={H - 8} fontSize={11} style={{ fill: 'var(--teal)' }}>← {ctx.st.groupA}</text>
      <text x={W - m} y={H - 8} fontSize={11} textAnchor="end" style={{ fill: 'var(--coral)' }}>{ctx.st.groupB} →</text>
    </svg>
  );
}

export default function Home({ ctx }: { ctx: Ctx }) {
  const { ds, proc, da } = ctx;
  const hits = da ? da.filter((r) => r.call !== 'ns').length : 0;
  const isExample = ds.source === 'example';
  return (
    <div className="home">
      <section className="hero">
        <div className="hero-text">
          <div className="hero-brand">
            <Logo size={64} />
            <div>
              <div className="hero-word">M<span>A</span>DAME</div>
              <div className="hero-acr">Microbiome Analysis · Data integration · Annotation · Meta-analysis · Exploration</div>
            </div>
          </div>
          <h1>Look closer at your microbiome data.</h1>
          <p className="hero-lede">
            Upload a processed taxon table, or pull a public study straight from SRAscout and MGnify. MADAME collapses and normalises it,
            runs several differential abundance methods and shows where they agree, in linked, publication-ready figures.
            Your files are analysed in this browser and never uploaded.
          </p>
          <div className="row hero-cta">
            <button className="btn primary big" onClick={() => ctx.goto('data')}>Upload your data</button>
            <button className="btn big" onClick={() => ctx.goto('public')}>Explore public studies</button>
            <button className="btn big ghost" onClick={() => { if (!isExample) ctx.loadDataset(exampleDataset()); ctx.goto('differential'); }}>Try the example →</button>
          </div>
        </div>
        <div className="hero-card card">
          <div className="small muted">{isExample ? 'Live on the built-in example' : 'Live on your dataset'}</div>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{ds.name}</div>
          <div className="row small" style={{ marginBottom: 6 }}>
            <span className="pill">{proc.samples.length} samples</span>
            <span className="pill">{proc.taxa.length} {proc.rank.toLowerCase()} taxa</span>
            {da && <span className="pill up">{hits} consensus hits</span>}
          </div>
          <HeroVolcano ctx={ctx} />
          <div className="small muted">Consensus volcano: {ctx.st.groupB} vs {ctx.st.groupA}. Click a point to open it in the Differential view.</div>
        </div>
      </section>

      <section>
        <h2 className="section-title">How it works</h2>
        <div className="steps">
          {STEPS.map((s) => (
            <div key={s.n} className="step">
              <div className="step-n">{s.n}</div>
              <div><b>{s.title}</b><p>{s.text}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="section-title">Where to find things</h2>
        <div className="sections-map">
          {SECTIONS.filter((sec) => sec.id !== 'start').map((sec) => (
            <div key={sec.id} className="card section-card">
              <b>{sec.label}</b>
              <span className="small muted">{sec.blurb}</span>
              <div className="section-links">
                {sec.tabs.map((t) => <button key={t.id} className="chip" title={t.blurb} onClick={() => ctx.goto(t.id)}>{t.label}</button>)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="section-title">What you can do</h2>
        <div className="features">
          {FEATURES.map((f) => (
            <button key={f.tab} className="feature card" onClick={() => ctx.goto(f.tab)}>
              <svg viewBox="0 0 24 24" width="30" height="30" className="feature-icon" aria-hidden>{f.icon}</svg>
              <b>{f.title}</b>
              <span>{f.text}</span>
              <span className="feature-go">Open →</span>
            </button>
          ))}
        </div>
      </section>

      <section className="band card">
        <div>
          <h2 className="section-title" style={{ marginTop: 0 }}>Public data without uploads</h2>
          <p className="muted" style={{ margin: 0 }}>
            Search SRAscout's index of the Sequence Read Archive by body site, disease or assay. Check whether MGnify has already processed a study,
            then load its taxonomy table and sample metadata in one click.
          </p>
        </div>
        <div className="flow">
          <span className="flow-node">SRAscout search</span><span className="flow-arrow">→</span>
          <span className="flow-node">MGnify tables</span><span className="flow-arrow">→</span>
          <span className="flow-node strong">MADAME</span>
        </div>
      </section>

      <section>
        <h2 className="section-title">Principles</h2>
        <div className="principles">
          <div><b>Processed data only</b><p>No FASTQ, no waiting. Raw reads belong in QIIME 2 or MGnify; MADAME starts from their tables.</p></div>
          <div><b>Compositionally aware</b><p>CLR and Aitchison by default, statistics on detected taxa only, the taxonomy kept as a hierarchy.</p></div>
          <div><b>Comparison by default</b><p>Several methods and, soon, several studies, with agreement shown rather than hidden.</p></div>
          <div><b>Private and reproducible</b><p>Data stays in your browser; every figure has its data and every analysis has its code.</p></div>
        </div>
      </section>

      <section className="siblings">
        <span className="muted small">From the Pavlopoulos lab, alongside</span>
        {SIBLINGS.map((s) => <span key={s.name} className="pill" title={s.text}><b>{s.name}</b>&nbsp;<span className="muted">{s.text}</span></span>)}
      </section>
    </div>
  );
}
