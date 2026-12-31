import type { Ctx } from '../../app/context';
import { asMeasured, type Settings } from '../../lib/core/types';

export function CompositionScale({ctx, label}: {ctx: Ctx; label: string}) {
  const {st, setSt, ds} = ctx;
  return (
    <select className="input" aria-label={label} value={st.normalisation} onChange={(e) => setSt({ normalisation: e.target.value as Settings['normalisation'] })}>
      <option value="relative">Relative abundance</option>
      <option value="clr">CLR (centred log-ratio)</option>
      <option value="rarefy" disabled={ds.isRelative}>Rarefy to min. depth</option>
      <option value="none" disabled={ds.isRelative && !asMeasured(ds)}>{asMeasured(ds) ? 'Values as measured' : 'Raw counts'}</option>
      <option value="absolute" disabled={!st.absolute}>Absolute abundance</option>
    </select>
  );
}
