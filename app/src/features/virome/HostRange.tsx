// Phage–host network structure: nestedness (NODF) and modularity (Barber's Q, LPAwb+) of the vOTU × host matrix,
// each against null models, with the interaction matrix drawn in nested order and coloured by module.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { widest } from '../explore/chart';
import { hostsOf } from '../../lib/core/virome';
import { download, toTsv } from '../../lib/io/export';
import { barberQ } from '../../lib/stats/bipartiteNet';
import { idOf, useTask } from '../../workers/useTask';
import { Hint, About, Empty, Figure, Seg, TAXON_COLORS, TaskProgress, esc, fmtP, hideTip, showTip, trunc, Pending, PHONE_W, useNarrow, shade } from '../../ui';

export default function HostRange({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, dsAll } = ctx;
  const vir = dsAll.virome ?? {};
  const [level, setLevel] = useKept<'5' | '4'>('host range level', '5', (v) => v === '5' || v === '4');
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
  if (ok && !res) return <div className="card" data-closed><h2>Phage–host network structure</h2><Pending task={structure} label="Finding modules (LPAwb+)" /></div>;
  if (!res) return <div className="card" data-closed><h2>Phage–host network structure</h2><Empty text="This needs at least 3 vOTUs with a predicted host and 2 different hosts." /></div>;

  // nested order: rows and columns by decreasing degree
  const rdeg = mat.M.map((row) => row.reduce((a, b) => a + b, 0));
  const cdeg = mat.cols.map((_, j) => mat.M.reduce((s, row) => s + row[j], 0));
  const ro = rdeg.map((d, i) => [d, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
  const co = cdeg.map((d, j) => [d, j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
  const cell = Math.max(3, Math.min(12, Math.floor(560 / Math.max(mat.rows.length, 1))));
  const names = co.map((j) => `${trunc(mat.cols[j], 22)} (${cdeg[j]})`), long = widest(names); // the names are turned by 55 degrees
  const ml = 10, mt = Math.max(120, 14 + long * 0.82), cw = narrow ? Math.max(14, Math.min(22, (PHONE_W - ml - 60) / co.length)) : 22;
  const W = ml + co.length * cw + Math.max(60, 14 + long * 0.58), H = mt + ro.length * cell + 10;
  const generalists = rdeg.filter((d) => d > 1).length;
  // with one host per vOTU the null model can only exchange rows, so every null matrix has the same NODF and Q
  const oneEach = rdeg.every((d) => d === 1);
  const cannotTest = (sd: number) => (oneEach ? ' Every vOTU has one predicted host, so the null matrices are rearrangements of the same links and there is nothing to test.' : sd > 1e-9 ? '' : ' Every null matrix gives the same value, so there is nothing to test.');
  return (
    <div className="card" data-closed>
      <div className="split">
      <Figure title="Phage–host network structure" name="phage_host_structure"
        subtitle={<>{mat.rows.length} vOTUs × {mat.cols.length} host {r === 5 ? 'genera' : 'families'}, {res.links} links. <Hint label="Reading the plot">Each row is a vOTU, each column a host; coloured cells = links inside a module, dark = links between modules.</Hint></>}
        tools={<>
          <Seg value={level} options={[{ value: '5', label: 'Host genus' }, { value: '4', label: 'Host family' }]} onChange={setLevel} />
          <button className="btn small" onClick={busy ? nullsTask.cancel : nullsTask.run}>{busy ? 'Cancel' : nl ? 'Re-run null models' : 'Test against null models'}</button>
        </>}
        onCsv={() => download('phage_host_matrix.tsv', toTsv(['vOTU', ...mat.cols], mat.rows.map((f, i) => [f, ...mat.M[i]])))}>
        {busy && <TaskProgress label="Null models (499 curveball matrices for NODF, 99 for modularity)" progress={nullsTask.progress} />}
        {nullsTask.error && <div className="note" role="alert">{nullsTask.error}</div>}
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Phage–host interaction matrix" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
          {co.map((j, k) => <text key={j} transform={`translate(${ml + k * cw + cw / 2 + 3},${mt - 6}) rotate(-55)`} fontSize={11}>{names[k]}</text>)}
          {ro.map((i, y) => co.map((j, x) => {
            if (!mat.M[i][j]) return <rect key={`${i}-${j}`} x={ml + x * cw} y={mt + y * cell} width={cw - 1} height={Math.max(1, cell - 1)} fill="var(--panel-2)" />;
            const same = res.mod.rowModule[i] === res.mod.colModule[j];
            return <rect key={`${i}-${j}`} x={ml + x * cw} y={mt + y * cell} width={cw - 1} height={Math.max(1, cell - 1)} fill={same ? shade(TAXON_COLORS, res.mod.rowModule[i]) : 'var(--ink)'}
              onMouseMove={(e) => showTip(e, `<b>${esc(mat.rows[i])}</b> and ${esc(mat.cols[j])}<br>${same ? `module ${res.mod.rowModule[i] + 1}` : 'link between modules'}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(mat.rows[i])} style={{ cursor: 'pointer' }} />;
          }))}
        </svg>
      </Figure>
        <div>
          <h3>Nestedness: NODF = {res.N.nodf.toFixed(1)}</h3>
          <p>From 0 to 100: high when specialists infect subsets of the hosts of generalists.{nl ? (cannotTest(nl.nodf.nullSd) || <> Curveball null {nl.nodf.nullMean.toFixed(1)} ± {nl.nodf.nullSd.toFixed(1)}, z = {nl.nodf.z.toFixed(2)}, <b>p = {fmtP(nl.nodf.p)}</b>.</>) : null}</p>
          <h3>Modularity: Q = {res.mod.Q.toFixed(3)}, {res.mod.n} modules</h3>
          <p>A module is a group of phages that share hosts.{nl ? (cannotTest(nl.q.nullSd) || <> Null {nl.q.nullMean.toFixed(3)} ± {nl.q.nullSd.toFixed(3)}, z = {nl.q.z.toFixed(2)}, <b>p = {fmtP(nl.q.p)}</b>.</>) : null}</p>
          <h3>Generalists: {generalists} vOTUs</h3>
          <p>They have more than one host. Connectance (links present of all possible) is {(res.links / (mat.rows.length * mat.cols.length)).toFixed(3)}.</p>
          {!nl && <p className="muted">Test against null models to see whether these values differ from chance.</p>}
        </div>
      </div>
      <About>
        <p>Rows (vOTUs) and columns (hosts) are sorted by number of links, so a nested network fills the upper-left triangle. NODF as vegan::nestednodf and modularity as bipartite::computeModules (validated); null models keep each phage's and each host's number of links (curveball). Q of this partition: {barberQ(mat.M, res.mod.rowModule, res.mod.colModule).toFixed(3)}.</p>
      </About>
    </div>
  );
}
