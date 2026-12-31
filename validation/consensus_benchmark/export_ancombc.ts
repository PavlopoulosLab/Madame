// node export_ancombc.mjs TEMPLATE_DIR OUT_DIR   writes the first 50 tables of some scenarios, after the prevalence filter, for ANCOM-BC2.
import { writeFileSync } from 'node:fs';
import { loadTemplate, SCENARIOS, seedOf, simulate } from './simulator';
for (const id of ['null', 'base', 'up20', 'ag_base', 'ag_up20']) {
  const s = SCENARIOS.find((x) => x.id === id)!, t = loadTemplate(process.argv[2], s.template);
  writeFileSync(`${process.argv[3]}/tables_${id}.jsonl`, Array.from({ length: 50 }, (_, run) => {
    const x = simulate(t, s, seedOf(s, run));
    const keep = x.counts.map((_, i) => i).filter((i) => x.counts[i].filter((v) => v > 0).length / x.group.length >= 0.1);
    const lfc = keep.map((i) => x.lfc[i]);
    return JSON.stringify({ id, run, group: x.group, lfc, clrShift: lfc.reduce((a, b) => a + b, 0) / lfc.length, relShift: x.loadShift, counts: keep.map((i) => x.counts[i]) });
  }).join('\n') + '\n');
}
