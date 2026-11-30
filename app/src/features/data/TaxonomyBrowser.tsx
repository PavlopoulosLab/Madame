// Collapsible taxonomy tree with abundance bars, per-group means and search.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { mean } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { RANKS } from '../../lib/core/types';
import { fmtPct, trunc } from '../../ui';

interface Node { id: string; name: string; depth: number; children: Node[]; taxa: number[]; value: number; groups: Record<string, number> }

export default function TaxonomyBrowser({ ctx }: { ctx: Ctx }) {
  const { proc, levels, groups, selected } = ctx;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');

  const root = useMemo(() => {
    const r: Node = { id: '', name: 'All', depth: -1, children: [], taxa: [], value: 1, groups: {} };
    proc.lineage.forEach((path, i) => {
      let cur = r;
      path.forEach((name, d) => {
        const id = path.slice(0, d + 1).join('|');
        let nx = cur.children.find((c) => c.id === id);
        if (!nx) { nx = { id, name, depth: d, children: [], taxa: [], value: 0, groups: {} }; cur.children.push(nx); }
        nx.taxa.push(i);
        cur = nx;
      });
    });
    const fill = (n: Node) => {
      n.value = mean(proc.samples.map((_, j) => n.taxa.reduce((s, i) => s + proc.rel[i][j], 0)));
      for (const l of levels) { const idx = groups.get(l) ?? []; n.groups[l] = mean(idx.map((j) => n.taxa.reduce((s, i) => s + proc.rel[i][j], 0))); }
      n.children.sort((a, b) => b.value - a.value || 0);
      n.children.forEach(fill);
    };
    r.children.forEach(fill);
    r.children.sort((a, b) => b.value - a.value);
    return r;
  }, [proc, levels, groups]);

  const query = q.trim().toLowerCase();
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
    const w = (n: Node) => { out.push([n.id.replace(/\|/g, ';'), RANKS[n.depth], n.taxa.length, n.value, ...levels.map((l) => n.groups[l])]); n.children.forEach(w); };
    root.children.forEach(w);
    download('taxonomy_tree.tsv', toTsv(['lineage', 'rank', `n_${proc.rank.toLowerCase()}`, 'mean_rel_abundance', ...levels.map((l) => `mean_${l}`)], out));
  };

  return (
    <>
      <div className="figure-head">
        <div><h2>Taxonomy browser</h2><p className="lede" style={{ margin: 0 }}>The taxonomy as a collapsible tree, with mean relative abundance overall and per group. Click a {proc.rank.toLowerCase()} to select it.</p></div>
        <div className="figure-tools">
          <input className="input" style={{ width: 170 }} placeholder="Search taxa…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search taxa" />
          <select className="input" style={{ width: 'auto' }} onChange={(e) => expandTo(+e.target.value)} defaultValue="-1" aria-label="Expand to rank">
            <option value="-1" disabled>Expand to…</option>
            {RANKS.slice(0, RANKS.indexOf(proc.rank)).map((r, k) => <option key={r} value={k + 1}>{RANKS[k + 1]}</option>)}
            <option value={0}>Collapse all</option>
          </select>
          <button className="btn small" onClick={exportAll}>TSV</button>
        </div>
      </div>
      <div className="scroll" style={{ maxHeight: 480 }}>
        <table className="data tax-tree">
          <thead><tr><th>Taxon</th><th>rank</th><th>{proc.rank.toLowerCase()}</th><th style={{ minWidth: 150 }}>mean abundance</th>{levels.map((l) => <th key={l}><span style={{ color: ctx.groupColor(l) }}>●</span> {trunc(l, 12)}</th>)}</tr></thead>
          <tbody>
            {rows.map((n) => {
              const leaf = !n.children.length;
              const sel = leaf && selected.has(n.name);
              return (
                <tr key={n.id} className={sel ? 'sel' : ''} onClick={() => (leaf ? ctx.toggle(n.name) : toggle(n.id))} style={{ cursor: 'pointer' }}>
                  <td style={{ paddingLeft: 8 + n.depth * 16 }}>
                    <span className="twisty">{leaf ? '·' : isOpen(n) ? '▾' : '▸'}</span>
                    {query && n.name.toLowerCase().includes(query) ? <mark>{n.name}</mark> : leaf ? n.name : <b>{n.name}</b>}
                  </td>
                  <td className="muted">{RANKS[n.depth]}</td>
                  <td>{n.taxa.length}</td>
                  <td><span className="bar"><i style={{ width: `${Math.max(1, (n.value / maxV) * 100)}%` }} /></span> {fmtPct(n.value)}</td>
                  {levels.map((l) => <td key={l}>{fmtPct(n.groups[l] || 0)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
