// Read depth of the two groups that are compared. Shown for every table of read counts, also when the depth is even.
import type { DepthByGroup } from '../../lib/core/diagnostics';
import { fmtP } from '../../ui';

const reads = (v: number) => Math.round(v).toLocaleString('en');
const fold = ({ groups, ratio, deeper }: DepthByGroup) => (ratio < 1.005 ? `mean depth is ${reads(groups[0].mean) === reads(groups[1].mean) ? '' : 'practically '}the same in both groups` : `mean depth is ${ratio.toFixed(2)} times as high in ${deeper} as in ${groups.find((g) => g.group !== deeper)!.group}`);
const effect = ({ impact }: DepthByGroup) => (impact === 'review' ? 'review recommended' : 'low');
const pText = ({ p }: DepthByGroup) => (p === null ? 'cannot be tested' : `p ${p < 1e-16 ? fmtP(p) : `= ${fmtP(p)}`}`);

export default function DepthTable({ depth }: { depth: DepthByGroup }) {
  const subjects = depth.groups.some((g) => g.subjects !== undefined);
  return (
    <div className="depth-groups">
      <h2>Read depth of the groups</h2>
      <div className="scroll"><table className="data" data-nosort>
        <thead><tr><th>Group</th><th>Samples</th>{subjects && <th>Subjects</th>}<th>Median reads</th><th>Mean reads</th></tr></thead>
        <tbody>{depth.groups.map((g) => <tr key={g.group}><td>{g.group}</td><td>{g.samples}</td>{subjects && <td>{g.subjects}</td>}<td>{reads(g.median)}</td><td>{reads(g.mean)}</td></tr>)}</tbody>
      </table></div>
      <p>The {fold(depth)}. Association of depth with the group: {pText(depth)} <span className="muted">(Welch t-test on log10 reads{subjects ? ', one mean per subject' : ''})</span>.</p>
      <p><b>Possible effect on the comparison: {effect(depth)}.</b> {depth.impact === 'review' ? 'See the point about read depth above.' : 'The groups do not differ clearly in depth, or only a little.'}</p>
    </div>
  );
}

/** The same in one line, beside the result. */
export const DepthLine = ({ depth, onMore }: { depth: DepthByGroup; onMore: () => void }) => (
  <p className="depth-line">The {fold(depth)} ({pText(depth)}). Possible effect: {effect(depth)}. <button type="button" className="link-btn" onClick={onMore}>See the depth of the groups</button></p>
);
