// Layout chooser grouped by family (d3 + cytoscape.js layouts).
import { LAYOUTS, type Layout } from './layouts';

export default function LayoutPick({ value, onChange }: { value: Layout; onChange: (l: Layout) => void }) {
  const families = [...new Set(LAYOUTS.map((l) => l.family))];
  return (
    <select className="input" style={{ width: 'auto' }} value={value} onChange={(e) => onChange(e.target.value as Layout)} aria-label="Layout"
      title={LAYOUTS.find((l) => l.value === value)?.hint}>
      {families.map((f) => <optgroup key={f} label={f}>{LAYOUTS.filter((l) => l.family === f).map((l) => <option key={l.value} value={l.value} title={l.hint}>Layout: {l.label}</option>)}</optgroup>)}
    </select>
  );
}
