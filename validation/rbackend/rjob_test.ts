// Submit the IBD example to the R backend (~ diagnosis + age + sex, IBD vs Control) and print a summary.
import { exampleDataset } from '../../app/src/data/example';
import { processDataset } from '../../app/src/lib/core/process';
const ds = exampleDataset();
const p = processDataset(ds, { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 1000, normalisation: 'relative' } as any);
const body = { taxa: p.taxa, samples: p.samples, counts: p.counts, metadata: Object.fromEntries(p.samples.map((s) => [s, ds.metadata[s]])),
  main: 'diagnosis', mainType: 'categorical', reference: 'Control', contrast: 'IBD', covariates: ['age', 'sex'], alpha: 0.05, methods: ['ancombc2', 'maaslin3', 'maaslin3_prev', 'linda', 'aldex2'] };
const base = 'http://localhost:8787/api/v1';
const st = await (await fetch(`${base}/r/status`)).json();
console.log('status:', st.R, st.methods.map((m: any) => `${m.id}=${m.version ?? 'missing'}`).join(', '));
const sub = await fetch(`${base}/r/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const job = await sub.json();
console.log('submitted', sub.status, job);
for (;;) {
  await new Promise((r) => setTimeout(r, 3000));
  const j = await (await fetch(`${base}/r/jobs/${job.id}`)).json();
  if (j.status === 'done' || j.status === 'error') {
    console.log(j.status, `${j.elapsed_s}s`, 'failed:', JSON.stringify(j.failed), j.error ?? '');
    for (const [m, rows] of Object.entries(j.results ?? {}) as [string, any[]][]) {
      const sig = rows.filter((r) => r.q !== null && r.q < 0.05);
      const fae = rows[p.taxa.indexOf('Faecalibacterium')];
      console.log(`  ${m.padEnd(14)} ${sig.length} sig; Faecalibacterium log2FC ${fae.effect?.toFixed(2)} q ${fae.q?.toExponential(1)} ${fae.extra}`);
    }
    console.log('log tail:', j.log.slice(-4).join(' | '));
    break;
  }
}
// bad input is rejected before R sees it
const bad = await fetch(`${base}/r/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, main: 'diagnosis"); system("rm -rf ~")', methods: ['linda'] }) });
console.log('injection attempt →', bad.status, (await bad.json()).error);
