// Shared parts of the benchmark: one guarded browser per run, the record of every request, and small file helpers.
// Every request of a page that is not GET is aborted before it leaves, for all tools, MADAME included. Service workers are blocked,
// because their requests would not pass this guard. Requests that Chrome makes on its own (autofill service, network error reports)
// do not pass it either: with BENCH_NETLOG=1 Chrome also writes its own network log, which network_log.py reads.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const INPUTS = join(HERE, 'inputs');
if (!process.env.BENCH_TMP) throw Error('Set BENCH_TMP to a folder for raw output (figures, downloads, request logs).');
export const RAW = join(process.env.BENCH_TMP, 'raw');
const { chromium } = createRequire(join(HERE, '../../app/package.json'))('playwright');

export const URLS = {
  metatree: 'https://byemaxx.github.io/MetaTree/',
  bioincode: 'https://bioincodeee.github.io/BioInCode/',
  mreport: 'https://douaazak.github.io/microbiome-report/microbiome-report.html',
  amplilearn: 'https://meeg-lab.github.io/amplilearn/',
  madame: process.env.MADAME_URL || 'http://127.0.0.1:47330/',
};
export const input = (name) => join(INPUTS, name);
export const readInput = (name) => readFileSync(input(name), 'utf8');
export const groupsFile = (set) => Object.fromEntries(readInput(`${set}_metadata.tsv`).trim().split('\n').slice(1).map((l) => l.split('\t')));
export const tsv = (rows) => rows.map((r) => r.join('\t')).join('\n') + '\n';

/** Opens a tool in a fresh browser profile. `save` keeps a text or JSON, `download` a file of the tool, in RAW/<tool>_<set>_<run>/. */
export async function open(tool, set, run = 'run1', { init } = {}) {
  const dir = join(RAW, `${tool}_${set}_${run}`);
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: process.env.BENCH_NETLOG ? [`--log-net-log=${join(dir, 'netlog.json')}`, '--net-log-capture-mode=Everything'] : [] });
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true, locale: 'en-GB', serviceWorkers: 'block' });
  const sent = [], errors = [];
  let phase = 'open';
  // names of the samples: what must not be in the address, body or headers of any request
  const names = set === 'none' ? [] : readInput(`${set}_metadata.tsv`).trim().split('\n').slice(1).map((l) => l.split('\t')[0]);
  context.on('request', (r) => {
    const all = `${decodeURIComponent(r.url())} ${r.postDataBuffer()?.toString('latin1') ?? ''} ${JSON.stringify(r.headers())}`;
    sent.push({ phase, method: r.method(), url: r.url(), bodyBytes: r.postDataBuffer()?.length ?? 0, sampleNames: names.filter((s) => all.includes(s)).length });
  });
  await context.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  await context.routeWebSocket(/.*/, (ws) => { sent.push({ phase, method: 'WEBSOCKET', url: ws.url(), bodyBytes: 0, sampleNames: 0 }); ws.close(); });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(60_000);
  await page.goto(URLS[tool], { waitUntil: 'load' });
  return {
    browser, context, page, dir, sent, errors,
    phase: (p) => { phase = p; },
    save: (name, data) => writeFileSync(join(dir, name), typeof data === 'string' ? data : JSON.stringify(data)),
    /** Runs `act` and keeps the file that it makes the page download. */
    download: async (act, name) => {
      const [d] = await Promise.all([page.waitForEvent('download'), act()]);
      const file = join(dir, name ?? d.suggestedFilename());
      await d.saveAs(file);
      return { file, suggested: d.suggestedFilename() };
    },
    close: async () => {
      writeFileSync(join(dir, 'requests.json'), JSON.stringify(sent, null, 1));
      writeFileSync(join(dir, 'errors.json'), JSON.stringify(errors, null, 1));
      await browser.close();
    },
  };
}
