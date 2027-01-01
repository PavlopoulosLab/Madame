// npm test: bundles each test file of this folder and runs all of them at the same time.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { cpus } from 'node:os';
import { build } from 'esbuild';

// validation, reference, references and the benchmarks have their own scripts; validation.ts takes in the other files
const names = ['selftest', 'evidence', 'depth', 'ml', 'sources', ...readdirSync('src/test').filter((f) => /^bugs_\w+\.ts$/.test(f)).map((f) => f.slice(0, -3))];
const out = 'node_modules/.cache/tests';
await build({ entryPoints: names.map((n) => `src/test/${n}.ts`), outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', logLevel: 'warning' });
const run = (n) => new Promise((done) => {
  const child = spawn(process.execPath, [`${out}/${n}.mjs`]);
  let text = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { text += d; });
  child.on('close', (code) => { console.log(`\n== ${n}: ${code === 0 ? 'passed' : `FAILED (${code})`}\n${text}`); done(code === 0); });
});
const queue = [...names], failed = [];
await Promise.all(Array.from({ length: Math.min(4, cpus().length) }, async () => { for (let n = queue.shift(); n; n = queue.shift()) if (!(await run(n))) failed.push(n); }));
console.log(failed.length ? `FAILED: ${failed.join(', ')}` : `All ${names.length} test files passed.`);
process.exit(failed.length ? 1 : 0);
