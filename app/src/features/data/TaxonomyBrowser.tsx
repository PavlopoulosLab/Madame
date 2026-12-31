// Collapsible taxonomy tree with abundance bars, per-group means and search.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { mean } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { rankLabel } from '../../lib/core/process';
import { RANKS, type Processed } from '../../lib/core/types';
import { levelName } from '../explore/names';
import { Field, RowButton, fmtPct, trunc } from '../../ui';

interface Node { id: string; name: string; /** the label of the taxon on the other pages, at the lowest level */ taxon?: string; depth: number; children: Node[]; taxa: number; value: number; groups: Record<string, number> }

/** Mean relative abundance, overall and per group, of every node: each taxon adds its means to the nodes above it. */
export function taxonomyTree(proc: Pick<Processed, 'lineage' | 'rel' | 'taxa'>, levels: string[], groups: Map<string, number[]>): Node {
  const node = (id: string, name: string, depth: number): Node => ({ id, name, depth, children: [], taxa: 0, value: 0, groups: Object.fromEntries(levels.map((l) => [l, 0])) });
  const root = node('', 'All', -1), nodes = new Map<string, Node>();
  const samplesOf = levels.map((l) => groups.get(l) ?? []);
  proc.lineage.forEach((path, i) => {
    const value = mean(proc.rel[i]), means = samplesOf.map((idx) => mean(idx.map((j) => proc.rel[i][j])));
    let parent = root, id = '';
    path.forEach((name, d) => {
      id = d ? `${id}|${name}` : name;
      let n = nodes.get(id);
      if (!n) { n = node(id, name, d); nodes.set(id, n); parent.children.push(n); }
      n.taxa++;
      n.value += value;
      levels.forEach((l, k) => { n!.groups[l] += means[k]; });
      parent = n;
    });
    parent.taxon = proc.taxa[i];
  });
  for (const n of [root, ...nodes.values()]) n.children.sort((a, b) => b.value - a.value);
  return root;
}

export default function TaxonomyBrowser({ ctx }: { ctx: Ctx }) {
  const { proc, levels, groups, selected } = ctx;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const rank = rankLabel(ctx.ds, proc).toLowerCase();
  const rankName = (d: number) => ctx.ds.rankNames?.[d] ?? RANKS[d];

  const root = useMemo(() => taxonomyTree(proc, levels, groups), [proc, levels, groups]);

  const query = q.trim().toLowerCase();
  const labelOf = (n: Node) => n.taxon ?? n.name; // two genera called alike have a longer label
  const matches = (n: Node): boolean => !query || n.name.toLowerCase().includes(query) || n.children.some(matches);
  const isOpen = (n: Node) => (query ? matches(n) : open.has(n.id));
  const toggle = (id: string) => { const s = new Set(open); s.has(id) ? s.delete(id) : s.add(id); setOpen(s); };
  const expandTo = (d: number) => {
    const s = new Set<string>();
    const walk = (n: Node) => { if (n.depth < d) { s.add(n.id); n.children.forEach(walk); } };
    root.children.forEach(walk);
    setOpen(s);
  };
  const maxV = Math.max(...root.children.map((c) => c.value), 1e-9);

  const rows: Node[] = [];
  const walk = (n: Node) => { if (!matches(n)) return; rows.push(n); if (n.children.length && isOpen(n)) n.children.forEach(walk); };
  root.children.forEach(walk);

  const exportAll = () => {
    const out: (string | number)[][] = [];
    const w = (n: Node) => { out.push([n.id.replace(/\|/g, ';'), RANKS[n.depth], n.taxa, n.value, ...levels.map((l) => n.groups[l])]); n.children.forEach(w); };
    root.children.forEach(w);
    download('taxonomy_tree.tsv', toTsv(['lineage', 'rank', `n_${rank}`, 'mean_rel_abundance', ...levels.map((l) => `mean_${l}`)], out));
  };

  return (
    <>
      <p className="lede">Open a branch to see what is in it. Click a {rank} to select it on every page.</p>
      <div className="fields">
        <Field label="Search taxa"><input type="text" placeholder="Name or part of it" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Open the tree down to"><select onChange={(e) => expandTo(+e.target.value)} defaultValue="-1">
          <option value="-1" disabled>Choose a level</option>
          {RANKS.slice(0, RANKS.indexOf(proc.rank)).map((r, k) => <option key={r} value={k + 1}>{rankName(k + 1)}</option>)}
          <option value={0}>Close all branches</option>
        </select></Field>
        <button className="btn" onClick={exportAll}>Download TSV</button>
      </div>
      <div className="scroll">
        <table className="data tax-tree">
          <thead><tr><th>Taxon</th><th>Level</th><th title={`Number of taxa at ${rank} level`}>Taxa</th><th>Mean abundance</th>{levels.map((l) => <th key={l}><span style={{ color: ctx.groupColor(l) }}>●</span> {trunc(levelName(l), 12)}</th>)}</tr></thead>
          <tbody>
            {rows.map((n) => {
              const leaf = !n.children.length;
              const sel = leaf && selected.has(labelOf(n));
              return (
                <tr key={n.id} className={sel ? 'sel' : ''} onClick={() => (leaf ? ctx.toggle(labelOf(n)) : toggle(n.id))}>
                  <td style={{ paddingLeft: 8 + n.depth * 16 }}>
                    <span className="twisty" aria-hidden>{leaf ? '' : isOpen(n) ? '▼' : '▶\uFE0E'}</span>
                    <RowButton pressed={leaf ? sel : undefined} expanded={leaf ? undefined : isOpen(n)} onClick={() => (leaf ? ctx.toggle(labelOf(n)) : toggle(n.id))}>
                      {query && n.name.toLowerCase().includes(query) ? <mark>{n.name}</mark> : leaf ? n.name : <b>{n.name}</b>}
                    </RowButton>
                  </td>
                  <td className="muted">{rankName(n.depth)}</td>
                  <td>{n.taxa}</td>
                  <td><span className="bar-mini"><i style={{ width: `${Math.max(1, (n.value / maxV) * 100)}%` }} /></span> {fmtPct(n.value)}</td>
                  {levels.map((l) => <td key={l}>{fmtPct(n.groups[l] || 0)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="muted">No taxon matches “{q}”.</p>}
      </div>
    </>
  );
}
