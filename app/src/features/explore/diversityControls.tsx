// Shared diversity controls: distance picker (UniFrac appears when a tree is available) and alpha metrics incl. Faith's PD.
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Ctx } from '../../app/context';
import { columnTotals } from '../../lib/core/process';
import type { Processed } from '../../lib/core/types';
import { ALPHA_METRICS, alphaDiversity, type AlphaMetric, type Distance } from '../../lib/stats/diversity';

/** Beside a test of the groups alone, while a design formula with other variables is on */
export function unadjusted(ctx: Ctx): string {
  const main = ctx.contrast.numeric ? ctx.st.design?.main : undefined;
  const others = ctx.design?.d.terms.map((t) => t.name).filter((f) => f !== ctx.st.groupField && f !== main) ?? [];
  return (main ? ` This compares the groups, not the change with ${main} of your design formula.` : '') + (others.length ? ` Not adjusted for ${others.join(', ')}.` : '');
}

// A new distance replaces the figure by a status line and then by the new figure, and each brings its own picker.
// The next picker of the same card (the same state setter) takes the focus that the old one had.
let lastPicked: ((d: Distance) => void) | null = null;

export function DistancePick({ ctx, value, onChange }: { ctx: Ctx; value: Distance; onChange: (d: Distance) => void }) {
  const opts = ctx.div.distances;
  const v = value;
  const p = ctx.div.phylo;
  const pick = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => { if (lastPicked === onChange && document.activeElement === document.body) pick.current?.focus({ preventScroll: true }); }, []);
  return (
    <>
    <select ref={pick} className="input" value={v} onChange={(e) => { lastPicked = onChange; onChange(e.target.value as Distance); }} onBlur={(e) => { if (e.relatedTarget) lastPicked = null; }} aria-label="Distance"
      title={ctx.div.phylo ? `UniFrac uses the ${ctx.div.phylo.kind === 'phylogeny' ? 'uploaded phylogeny' : 'taxonomy tree (one unit per rank)'} at feature level` : 'Add a Newick tree on the Load data page for UniFrac'}>
      {!opts.includes(v) && <option disabled value={v}>{v} unavailable</option>}
      <optgroup label="Abundance-based">{opts.filter((d) => !d.includes('UniFrac')).map((d) => <option key={d} value={d}>{d}</option>)}</optgroup>
      {opts.some((d) => d.includes('UniFrac')) && <optgroup label={ctx.div.phylo?.kind === 'phylogeny' ? 'Phylogenetic' : 'Taxonomic tree'}>{opts.filter((d) => d.includes('UniFrac')).map((d) => <option key={d} value={d}>{d}</option>)}</optgroup>}
    </select>
    {p?.hasPhylogeny && v.includes('UniFrac') && (
      <select className="input" value={ctx.st.tree ?? 'phylogeny'} onChange={(e) => ctx.setSt({ tree: e.target.value as 'phylogeny' | 'taxonomy' })} aria-label="Tree">
        <option value="phylogeny">Tree: phylogeny</option><option value="taxonomy">Tree: taxonomy</option>
      </select>
    )}
    </>
  );
}

/** The table with its rarefied counts in place of the original ones, and the common depth. */
export function rarefiedTable(proc: Processed): { proc: Processed; depth: number } {
  const totals = columnTotals(proc.norm, proc.samples.length);
  return { proc: { ...proc, counts: proc.norm, rel: proc.norm.map((r) => r.map((v, j) => v / totals[j])) }, depth: totals[0] ?? 0 };
}

/** Alpha metrics for the analysed samples, with Faith's PD when a tree is available. When the scale is "Rarefy" they are
 * computed on the rarefied counts (`depth` reads per sample), except Faith's PD, which uses the original features. */
export function useAlpha(ctx: Ctx): { values: Record<AlphaMetric, number[]>; metrics: AlphaMetric[]; depth: number | null } {
  const rarefy = ctx.st.normalisation === 'rarefy' && !ctx.proc.isRelative;
  return useMemo(() => {
    const table = rarefy ? rarefiedTable(ctx.proc) : { proc: ctx.proc, depth: null };
    const a = alphaDiversity(table.proc) as Record<AlphaMetric, number[]>;
    const metrics: AlphaMetric[] = ALPHA_METRICS.filter((m) => !(m === 'Chao1' && ctx.proc.isRelative));
    const pd = ctx.div.faith();
    if (pd) { a['Faith PD'] = pd; metrics.push('Faith PD'); }
    return { values: a, metrics, depth: table.depth };
  }, [ctx.proc, ctx.div, rarefy]);
}

/** Which reads a metric was computed on, for subtitles ('' without rarefying). */
export function depthNote(metric: AlphaMetric, depth: number | null): string {
  if (depth === null) return '';
  return metric === 'Faith PD' ? ' Faith PD uses all reads (not rarefied).' : ` Counts rarefied to ${depth.toLocaleString('en')} reads per sample.`;
}

/** One line describing the tree behind UniFrac / Faith's PD. */
export function treeNote(ctx: Ctx, dist?: Distance | AlphaMetric): string {
  const p = ctx.div.phylo;
  if (!p || (dist && !String(dist).includes('UniFrac') && dist !== 'Faith PD')) return '';
  return p.kind === 'phylogeny'
    ? ` Tree: uploaded phylogeny, ${p.matched} features matched${p.unmatchedFeatures ? ` (${p.unmatchedFeatures} not in the tree, ignored)` : ''}; computed at feature level, before rank collapsing.`
    : ` Tree: built from the taxonomy (one unit per rank), so this is a taxonomic, not phylogenetic, measure.${p.error ? ` The uploaded tree could not be read: ${p.error}` : ''}`;
}

/** In place of a result while its distances are computed. `title` keeps the section's heading on the page meanwhile. */
export function MatrixStatus({ ctx, dist, setDist, error, title }: { ctx: Ctx; dist: Distance; setDist: (d: Distance) => void; error?: string; title?: string }) {
  return <>
    {title && <h2>{title}</h2>}
    <div className="row"><DistancePick ctx={ctx} value={dist} onChange={setDist} />
      <span role={error ? 'alert' : 'status'}>{error || 'Computing ' + dist + ' distances…'}</span>
    </div>
  </>;
}
