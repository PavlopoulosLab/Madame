// The share of the virome that is integrated in host genomes (CheckV, geNomad) or induced (PropagAtE), per sample and group
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import type { Dataset } from '../../lib/core/types';
import { isMissing } from '../../lib/core/missing';
import { percentText } from '../../lib/core/subset';
import { levelName } from '../explore/names';
import { download, toTsv } from '../../lib/io/export';
import { median } from '../../lib/stats/stats';
import { Figure, PHONE_W, esc, fmtPct, hideTip, lin, niceTicks, showTip, trunc, useNarrow } from '../../ui';

export const hasProviruses = (ds: Dataset) => !!ds.virome && Object.values(ds.virome).some((v) => v.provirus);

export default function Proviruses({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, dsAll } = ctx;
  const v = dsAll.virome!;
  const act = dsAll.prophageActivity;
  const rows = useMemo(() => ds.samples.map((s, j) => {
    let tot = 0, pro = 0, active = 0;
    ds.features.forEach((f, i) => { const c = ds.counts[i][j]; tot += c; if (v[f]?.provirus) { pro += c; if (act?.[f]?.active) active += c; } });
    return { s, g: isMissing(ds.metadata[s]?.[ctx.st.groupField]) ? 'NA' : ds.metadata[s][ctx.st.groupField], frac: tot ? pro / tot : 0, act: tot ? active / tot : 0 };
  }), [ds, v, act, ctx.st.groupField]);
  const nPro = ds.features.filter((f) => v[f]?.provirus).length;
  const levels = ctx.levels.filter((l) => rows.some((r) => r.g === l));
  const W = narrow ? PHONE_W : 500, H = narrow ? 280 : 300, m = { l: 44, r: 10, t: 10, b: 36 };
  const ymax = Math.max(0.05, ...rows.map((r) => r.frac)) * 1.1;
  const y = lin(0, ymax, H - m.b, m.t), bw = (W - m.l - m.r) / Math.max(1, levels.length);
  return (
    <div className="card">
      <Figure title="Proviruses: integrated and induced" name="proviruses" subtitle={`Share of viral reads from vOTUs integrated in a host genome (${nPro} proviral vOTUs, from CheckV or geNomad), per sample.${act ? ' Darker dots: reads from prophages PropagAtE calls active (induced).' : ''}`}
        onCsv={() => download('provirus_fraction.tsv', toTsv(['sample', 'group', 'proviral_fraction', 'active_fraction'], rows.map((r) => [r.s, r.g, r.frac, r.act])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Proviral fraction by group" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{percentText(t)}%</text></g>)}
          {levels.map((l, k) => {
            const vals = rows.filter((r) => r.g === l);
            const cx = m.l + (k + 0.5) * bw, col = ctx.groupColor(l);
            const med = vals.length ? median(vals.map((r) => r.frac)) : 0;
            return (
              <g key={l}>
                <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={y(med)} y2={y(med)} stroke={col} strokeWidth={3} />
                {vals.map((r, i) => <circle key={r.s} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(r.frac)} r={3.5} fill={col} fillOpacity={0.6} onMouseMove={(e) => showTip(e, `<b>${esc(r.s)}</b><br>proviral ${fmtPct(r.frac)}${act ? `, active ${fmtPct(r.act)}` : ''}`)} onMouseLeave={hideTip} />)}
                {act && vals.map((r, i) => r.act > 0 ? <circle key={'a' + r.s} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(r.act)} r={2.6} fill="var(--ink)" /> : null)}
                <text x={cx} y={H - 16} textAnchor="middle" fontSize={12}>{trunc(levelName(l), 16)}</text>
              </g>
            );
          })}
        </svg>
      </Figure>
    </div>
  );
}
