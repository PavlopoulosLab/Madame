import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// /api (analyses) and /relay (sources that do not answer browsers) go to the MADAME server (`npm run api`, port 8787) during development.
const target = { target: 'http://localhost:8787', changeOrigin: true };
const proxy = { '/api': target, '/relay': target };

// What the About page, the health address and every exported file say about the build: the version of package.json, the commit
// and its date. In an image without the repository the commit comes from MADAME_REVISION (see deploy/README.md).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const git = (...args: string[]) => { try { return execFileSync('git', args, { cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const named = process.env.MADAME_REVISION || process.env.GITHUB_SHA || '';
const revision = (named || git('rev-parse', 'HEAD')).slice(0, 12) + (!named && git('status', '--porcelain', '--', '.') ? '-modified' : '');
const updated = new Date(process.env.MADAME_RELEASED || git('log', '-1', '--format=%cI', '--', '.') || Date.now()).toISOString();
if (!revision) console.warn('MADAME: this build does not know its commit. Set MADAME_REVISION=$(git rev-parse HEAD).');

// release.json beside the page: what is deployed can be read without opening the app; the server repeats it in /api/v1/health
const release: Plugin = { name: 'release', generateBundle() { this.emitFile({ type: 'asset', fileName: 'release.json', source: JSON.stringify({ version, revision: revision || 'unknown', updated }) + '\n' }); } };

// module workers: the compute worker lazily imports cytoscape, so it is code-split like the app
export default defineConfig({ define: {
  __UPDATED__: JSON.stringify(updated),
  __APP_VERSION__: JSON.stringify(version),
  __REVISION__: JSON.stringify(revision || 'unknown'),
}, plugins: [react(), release], base: './', worker: { format: 'es' }, server: { port: 5178, proxy }, preview: { port: 5179, proxy } });
