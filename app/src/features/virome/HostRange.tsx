// Phage–host network structure: nestedness (NODF) and modularity (Barber's Q, LPAwb+) of the vOTU × host matrix,
// each against null models, with the interaction matrix drawn in nested order and coloured by module.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { hostsOf } from '../../lib/core/virome';
import { download, toTsv } from '../../lib/io/export';
import { barberQ } from '../../lib/stats/bipartiteNet';
import { idOf, useTask } from '../../workers/useTask';
import { Figure, Seg, TAXON_COLORS, TaskProgress, esc, fmtP, hideTip, showTip, trunc } from '../../ui';

export default function HostRange({ ctx }: { ctx: Ctx }) {
  const { ds, dsAll } = ctx;
  const vir = dsAll.virome ?? {};
  const [level, setLevel] = useState<'5' | '4'>('5');
  const r = +level;
  const mat = useMemo(() => {
    const rows = ds.features.filter((f) => hostsOf(vir[f]).length);
    const name = (l: string[]) => l[r] || `unclassified ${[...l.slice(0, r)].reverse().find((x) => x) ?? ''}`.trim();
    const cols = [...new Set(rows.flatMap((f) => hostsOf(vir[f]).map((h) => name(h.lineage))))];
    const M: number[][] = rows.map((f) => { const hs = new Set(hostsOf(vir[f]).map((h) => name(h.lineage))); return cols.map((c) => (hs.has(c) ? 1 : 0)); });
    return { rows, cols, M };
  }, [ds, vir, r]);
  const ok = mat.rows.length >= 3 && mat.cols.length >= 2;
  const key = String(idOf(mat));
  const structure = useTask('bipartiteStructure', () => (ok ? { M: mat.M } : null), key);
  const nullsTask = useTask('bipartiteNulls', () => (ok ? { M: mat.M } : null), key, { auto: false });
  const res = structure.data ? { N: structure.data.nodf, mod: structure.data.mod, links: mat.M.flat().reduce((a, b) => a + b, 0) } : null;
  const nl = nullsTask.data;
  const busy = nullsTask.busy;
  const runNull = nullsTask.run;
  if (ok && !res) return <div className="card"><h2>Phage–host network structure</h2><TaskProgress label="Finding modules (LPAwb+)" progress={structure.progress} onCancel={structure.cancel} /></div>;
  if (!res) return <div className="card"><h2>Phage–host network structure</h2><p className="muted">Needs at least 3 vOTUs with hosts and 2 different hosts.</p></div>;

  // nested order: rows and columns by decreasing degree
  const rdeg = mat.M.map((row) => row.reduce((a, b) => a + b, 0));
  const cdeg = mat.cols.map((_, j) => mat.M.reduce((s, row) => s + row[j], 0));
  const ro = rdeg.map((d, i) => [d, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
  const co = cdeg.map((d, j) => [d, j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
  const cell = Math.max(3, Math.min(12, Math.floor(560 / Math.max(mat.rows.length, 1))));
  const cw = 16, ml = 10, mt = 110;
  const W = ml + co.length * cw + 20, H = mt + ro.length * cell + 10;
  const generalists = rdeg.filter((d) => d > 1).length;
  return (
    <div className="card">
      <Figure title="Phage–host network structure" name="phage_host_structure"
        subtitle={<>{mat.rows.length} vOTUs × {mat.cols.length} host {r === 5 ? 'genera' : 'families'}, {res.links} links (connectance {(res.links / (mat.rows.length * mat.cols.length)).toFixed(3)}; {generalists} vOTUs with more than one host).
          {' '}<b>Nestedness</b> NODF = {res.N.nodf.toFixed(1)} (0–100; specialists infect subsets of the hosts of generalists){nl ? <> vs curveball null {nl.nodf.nullMean.toFixed(1)} ± {nl.nodf.nullSd.toFixed(1)}, z = {nl.nodf.z.toFixed(2)}, p = {fmtP(nl.nodf.p)}</> : null}.
          {' '}<b>Modularity</b> Q = {res.mod.Q.toFixed(3)} with {res.mod.n} modules (groups of phages sharing hosts){nl ? <> vs null {nl.q.nullMean.toFixed(3)} ± {nl.q.nullSd.toFixed(3)}, z = {nl.q.z.toFixed(2)}, p = {fmtP(nl.q.p)}</> : null}.</>}
        tools={<>
          <Seg value={level} options={[{ value: '5', label: 'Host genus' }, { value: '4', label: 'Host family' }]} onChange={setLevel} />
          {busy ? <button className="btn small" onClick={nullsTask.cancel}>Cancel</button> : <button className="btn small" onClick={runNull}>{nl ? 'Re-run null models' : 'Test against null models'}</button>}
        </>}
        onCsv={() => download('phage_host_matrix.tsv', toTsv(['vOTU', ...mat.cols], mat.rows.map((f, i) => [f, ...mat.M[i]])))}>
        {busy && <TaskProgress label="Null models (499 curveball matrices for NODF, 99 for modularity)" progress={nullsTask.progress} onCancel={nullsTask.cancel} />}
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Phage–host interaction matrix" style={{ maxWidth: W }}>
          {co.map((j, k) => <text key={j} transform={`translate(${ml + k * cw + cw / 2 + 3},${mt - 6}) rotate(-60)`} fontSize={10}>{trunc(mat.cols[j], 22)} ({cdeg[j]})</text>)}
          {ro.map((i, y) => co.map((j, x) => {
            if (!mat.M[i][j]) return <rect key={`${i}-${j}`} x={ml + x * cw} y={mt + y * cell} width={cw - 1} height={Math.max(1, cell - 1)} fill="var(--panel-2)" />;
            const same = res.mod.rowModule[i] === res.mod.colModule[j];
            return <rect key={`${i}-${j}`} x={ml + x * cw} y={mt + y * cell} width={cw - 1} height={Math.max(1, cell - 1)} fill={same ? TAXON_COLORS[res.mod.rowModule[i] % TAXON_COLORS.length] : '#475569'}
              onMouseMove={(e) => showTip(e, `<b>${esc(mat.rows[i])}</b> → ${esc(mat.cols[j])}<br>${same ? `module ${res.mod.rowModule[i] + 1}` : 'link between modules'}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(mat.rows[i])} style={{ cursor: 'pointer' }} />;
          }))}
        </svg>
        <p className="small muted">Rows (vOTUs) and columns (hosts) sorted by number of links, so a nested network fills the upper-left triangle. Coloured cells = links inside a module; dark = links between modules. NODF as vegan::nestednodf and modularity as bipartite::computeModules (validated); null models keep each phage's and each host's number of links (curveball). Q of this partition: {barberQ(mat.M, res.mod.rowModule, res.mod.colModule).toFixed(3)}.</p>
      </Figure>
    </div>
  );
}
