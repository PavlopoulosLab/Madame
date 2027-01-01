// iTOL export of the taxonomy tree (current rank) or the uploaded phylogeny (feature level), with annotation datasets.
import { useMemo } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { parseNewick } from '../../lib/core/newick';
import { labelAt } from '../../lib/core/taxonomy';
import { RANKS } from '../../lib/core/types';
import { colorStrip, heatmap, labels, prunedNewick, simpleBar, treeColors, treeNodeNewick, type ItolFile } from '../../lib/io/itol';
import { hitDirection, hitName } from '../../lib/methods/da';
import { taxonomyTree } from '../../lib/stats/cluster';
import { matchTree } from '../../lib/stats/phylo';
import { Seg, TAXON_COLORS, shade } from '../../ui';
import ItolExport from './ItolExport';
import { levelName } from './names';
import { rowsName, wasTested } from '../compare/wording';

/** the change along a number has no groups to take the colours from */
const FALL = '#0D9488', RISE = '#E11D48';

interface Leaf { id: string; phylum: string; mean: number; groupMeans: number[]; taxon: string; display?: string }

export default function ItolCard({ ctx }: { ctx: Ctx }) {
  const { ds, proc, st, levels, groups, da, methods } = ctx;
  const hasPhylo = !!ds.newick && ctx.div.phylo?.kind !== undefined;
  const [source, setSource] = useKept<'taxonomy' | 'phylogeny'>('itol tree', 'taxonomy', (v) => ['taxonomy', 'phylogeny'].includes(v));
  const src = hasPhylo ? source : 'taxonomy';

  const built = useMemo(() => {
    const call = new Map(da?.map((r) => [r.taxon, r]) ?? []);
    let newick: string, leaves: Leaf[];
    if (src === 'taxonomy') {
      newick = treeNodeNewick(taxonomyTree(proc.lineage, proc.taxa), 'unit');
      leaves = proc.taxa.map((t, i) => ({
        id: t, taxon: t, phylum: proc.lineage[i][1] || proc.lineage[i][0] || 'Unassigned',
        mean: proc.rel[i].reduce((a, b) => a + b, 0) / Math.max(1, proc.samples.length),
        groupMeans: levels.map((l) => { const idx = groups.get(l) ?? []; return idx.reduce((s, j) => s + proc.rel[i][j], 0) / Math.max(1, idx.length); }),
      }));
    } else {
      const tree = parseNewick(ds.newick!);
      const m = matchTree(tree, ds);
      newick = prunedNewick(tree, new Set(m.tipRow.keys()));
      const sIdx = proc.samples.map((s) => ds.samples.indexOf(s));
      const tot = sIdx.map((j) => ds.counts.reduce((s, r) => s + (r[j] || 0), 0) || 1);
      const rankIdx = RANKS.indexOf(st.rank), named = new Map(proc.lineage.map((p, i) => [p.join('|'), proc.taxa[i]])); // two taxa of one name have longer names in the results
      leaves = [...m.tipRow.entries()].map(([tip, row]) => {
        const f = ds.features[row];
        const lin = ds.taxonomy[f] ?? [];
        const rel = sIdx.map((j, k) => (ds.counts[row][j] || 0) / tot[k]);
        const at = labelAt(lin, rankIdx), taxon = lin.some((x) => x) ? named.get(at.path.join('|')) ?? at.label : f;
        const deepest = [...lin].reverse().find((x) => x) ?? '';
        return {
          id: tree.label[tip], taxon, phylum: lin[1] || lin[0] || 'Unassigned', display: deepest ? `${deepest} (${f.slice(0, 8)})` : undefined,
          mean: rel.reduce((a, b) => a + b, 0) / Math.max(1, rel.length),
          groupMeans: levels.map((l) => { const idx = groups.get(l) ?? []; return idx.reduce((s, j) => s + rel[j], 0) / Math.max(1, idx.length); }),
        };
      });
    }
    const phyla = [...new Set(leaves.map((l) => l.phylum))];
    const pre = `madame_${src}_itol_`;
    const files: ItolFile[] = [
      { name: `${pre}phylum_strip.txt`, content: colorStrip('Phylum', leaves.map((l) => ({ id: l.id, cat: l.phylum, color: shade(TAXON_COLORS, phyla.indexOf(l.phylum)) }))) },
      { name: `${pre}mean_abundance_bars.txt`, content: simpleBar('Mean relative abundance (%)', '#0F766E', leaves.map((l) => ({ id: l.id, value: l.mean * 100 }))) },
    ];
    if (levels.length > 1) files.push({ name: `${pre}group_means_heatmap.txt`, content: heatmap('log10 mean relative abundance', levels.map(levelName), leaves.map((l) => ({ id: l.id, values: l.groupMeans.map((v) => (v > 0 ? Math.log10(v) : NaN)) })), { min: '#F1F5F9', max: '#0F766E' }) });
    if (da) {
      const withCall = leaves.map((l) => ({ l, r: call.get(l.taxon) })).filter((x) => x.r);
      files.push({ name: `${pre}log2FC_heatmap.txt`, content: heatmap(`${hitName(methods)} log2 effect ${ctx.contrast.title}`, ['log2FC'], withCall.map(({ l, r }) => ({ id: l.id, values: [wasTested(r!, methods) ? r!.consensusEffect : NaN] })), { min: FALL, mid: '#FFFFFF', max: RISE }) });
      const hits = withCall.map(({ l, r }) => ({ l, direction: hitDirection(r!, methods, st.alpha) })).filter((h) => h.direction !== 'ns');
      if (hits.length) files.push({ name: `${pre}differential_label_colours.txt`, content: treeColors(hits.map(({ l, direction }) => ({ id: l.id, color: ctx.contrast.numeric ? (direction === 'up' ? RISE : FALL) : ctx.groupColor(direction === 'up' ? st.groupB : st.groupA) }))) });
    }
    if (src === 'phylogeny') files.push({ name: `${pre}taxonomy_labels.txt`, content: labels(leaves.filter((l) => l.display).map((l) => ({ id: l.id, label: l.display! }))) });
    return { newick, files, n: leaves.length };
  }, [src, ds, proc, st.rank, st.groupA, st.groupB, levels, groups, da, methods, ctx.contrast.title, st.alpha, ctx.palette]);

  return (
    <div className="card" data-closed>
      <div className="figure-head">
        <div>
          <h2>Export the tree to iTOL</h2>
          <p className="lede">
            {src === 'taxonomy' ? `Taxonomy tree of the ${built.n} ${rowsName(ctx.ds, ctx.proc, built.n)} (one unit per rank)` : `Uploaded phylogeny pruned to the ${built.n} features in the table (branch lengths kept)`}, with annotation files that colour it in iTOL.
          </p>
        </div>
        {hasPhylo && <div className="figure-tools"><Seg value={src} options={[{ value: 'taxonomy', label: 'Taxonomy tree' }, { value: 'phylogeny', label: 'Phylogeny' }]} onChange={setSource} /></div>}
      </div>
      <ItolExport name={`madame_${src}`} newick={built.newick} datasets={built.files} />
    </div>
  );
}
