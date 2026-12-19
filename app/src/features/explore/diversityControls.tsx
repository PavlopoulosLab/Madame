// Shared diversity controls: distance picker (UniFrac appears when a tree is available) and alpha metrics incl. Faith's PD.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { ALPHA_METRICS, alphaDiversity, type AlphaMetric, type Distance } from '../../lib/stats/diversity';

export function DistancePick({ ctx, value, onChange }: { ctx: Ctx; value: Distance; onChange: (d: Distance) => void }) {
  const opts = ctx.div.distances;
  const v = value;
  const p = ctx.div.phylo;
  return (
    <>
    <select className="input" style={{ width: 'auto' }} value={v} onChange={(e) => onChange(e.target.value as Distance)} aria-label="Distance"
      title={ctx.div.phylo ? `UniFrac uses the ${ctx.div.phylo.kind === 'phylogeny' ? 'uploaded phylogeny' : 'taxonomy tree (one unit per rank)'} at feature level` : 'Upload a Newick tree (Data → Import) for UniFrac'}>
      {!opts.includes(v) && <option disabled value={v}>{v} unavailable</option>}
      <optgroup label="Abundance-based">{opts.filter((d) => !d.includes('UniFrac')).map((d) => <option key={d}>{d}</option>)}</optgroup>
      {opts.some((d) => d.includes('UniFrac')) && <optgroup label={ctx.div.phylo?.kind === 'phylogeny' ? 'Phylogenetic' : 'Taxonomic tree'}>{opts.filter((d) => d.includes('UniFrac')).map((d) => <option key={d} value={d}>{ctx.div.phylo?.kind === 'taxonomy' ? `${d} · taxonomy tree` : d}</option>)}</optgroup>}
    </select>
    {p?.hasPhylogeny && v.includes('UniFrac') && (
      <select className="input" style={{ width: 'auto' }} value={ctx.st.tree ?? 'phylogeny'} onChange={(e) => ctx.setSt({ tree: e.target.value as 'phylogeny' | 'taxonomy' })} aria-label="Tree">
        <option value="phylogeny">Tree: phylogeny</option><option value="taxonomy">Tree: taxonomy</option>
      </select>
    )}
    </>
  );
}

/** Alpha metrics for the analysed samples, with Faith's PD when a tree is available. */
export function useAlpha(ctx: Ctx): { values: Record<AlphaMetric, number[]>; metrics: AlphaMetric[] } {
  return useMemo(() => {
    const a = alphaDiversity(ctx.proc) as Record<AlphaMetric, number[]>;
    const metrics: AlphaMetric[] = ALPHA_METRICS.filter((m) => !(m === 'Chao1' && ctx.proc.isRelative));
    const pd = ctx.div.faith();
    if (pd) { a['Faith PD'] = pd; metrics.push('Faith PD'); }
    return { values: a, metrics };
  }, [ctx.proc, ctx.div]);
}

/** One line describing the tree behind UniFrac / Faith's PD. */
export function treeNote(ctx: Ctx, dist?: Distance | AlphaMetric): string {
  const p = ctx.div.phylo;
  if (!p || (dist && !String(dist).includes('UniFrac') && dist !== 'Faith PD')) return '';
  return p.kind === 'phylogeny'
    ? ` Tree: uploaded phylogeny, ${p.matched} features matched${p.unmatchedFeatures ? ` (${p.unmatchedFeatures} not in the tree, ignored)` : ''}; computed at feature level, before rank collapsing.`
    : ` Tree: built from the taxonomy (one unit per rank), so this is a taxonomic, not phylogenetic, measure.${p.error ? ` The uploaded tree could not be read: ${p.error}` : ''}`;
}

export function MatrixStatus({ctx, dist, setDist, error}: {ctx: Ctx; dist: Distance; setDist: (d: Distance) => void; error?: string}) {
  return <div className="row"><DistancePick ctx={ctx} value={dist} onChange={setDist}/>
    <span role={error ? 'alert' : 'status'}>{error || 'Computing ' + dist + ' distances…'}</span>
  </div>;
}
