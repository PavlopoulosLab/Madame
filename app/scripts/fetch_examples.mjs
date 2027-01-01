// Reads the published studies for the tests and for validation/ with the loader of the app, and writes them to app/.cache/examples:
// <id>.json as MADAME opens them, and the files of the sources under files/. Git ignores the folder. What is there already is not
// read again; the tables are made again when the loader has changed. Run: node scripts/fetch_examples.mjs
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(APP, '.cache/examples'), RAW = 'https://raw.githubusercontent.com/';
const write = (file, data) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.${process.pid}`, data); renameSync(`${file}.${process.pid}`, file); };
const pause = (ms) => new Promise((go) => { setTimeout(go, ms); });

const bundle = await build({ entryPoints: [join(APP, 'src/lib/io/publicExamples.ts')], bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'warning' });
const code = bundle.outputFiles[0].text, stamp = createHash('sha256').update(code).update(readFileSync(join(APP, 'public/data/ncbi_lineages.json'))).digest('hex');
const ready = () => existsSync(join(OUT, 'stamp')) && readFileSync(join(OUT, 'stamp'), 'utf8') === stamp;

if (!ready()) {
  // several tests may start this at the same time: one of them works, the others wait
  const lock = join(OUT, 'lock');
  mkdirSync(OUT, { recursive: true });
  for (;;) {
    try { mkdirSync(lock); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 300_000) rmSync(lock, { recursive: true, force: true }); // left by a run that was stopped
    await pause(200);
  }
  try {
    if (!ready()) {
      write(join(OUT, 'loader.mjs'), code);
      const { PUBLIC_EXAMPLES, loadPublicExample } = await import(pathToFileURL(join(OUT, 'loader.mjs')).href);
      const real = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        if (url.startsWith('./')) return new Response(readFileSync(join(APP, 'public', url)));
        const kept = join(OUT, 'files', url.slice(RAW.length));
        if (existsSync(kept)) return new Response(readFileSync(kept));
        const r = await real(url, { ...init, headers: { 'User-Agent': 'microbiome-analysis-tool' } });
        if (!r.ok) return r;
        const bytes = new Uint8Array(await r.arrayBuffer());
        write(kept, bytes);
        return new Response(bytes);
      };
      for (const { id, from } of PUBLIC_EXAMPLES) {
        try { write(join(OUT, `${id}.json`), JSON.stringify(await loadPublicExample(id))); }
        catch (e) { if (from) rmSync(join(OUT, 'files', from.repo), { recursive: true, force: true }); throw e; } // a wrong file must not stay
        console.log(`${id}: ready`);
      }
      write(join(OUT, 'stamp'), stamp);
    }
  } finally { rmSync(lock, { recursive: true, force: true }); }
}
