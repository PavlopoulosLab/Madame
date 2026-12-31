import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// MGnify does not send CORS headers, so the dev/preview server relays these public,
// read-only API calls. User data never goes through this proxy.
const proxy = {
  '/proxy/mgnify': { target: 'https://www.ebi.ac.uk', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/proxy\/mgnify/, '/metagenomics/api/v1') },
};

// /api goes to the MADAME API server (`npm run api`, port 8787) during development.
const api = { '/api': { target: 'http://localhost:8787', changeOrigin: true } };

// The date on the About page: the last commit of the app, or the day of the build where there is no repository (Docker).
const updated = () => {
  let date = '';
  try { date = execFileSync('git', ['log', '-1', '--format=%cs', '--', '.'], { cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* no git */ }
  return date || new Date().toISOString().slice(0, 10);
};

// module workers: the compute worker lazily imports cytoscape, so it is code-split like the app
export default defineConfig({ define: {
  __UPDATED__: JSON.stringify(updated()),
  __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'development'),
  __REVISION__: JSON.stringify(process.env.GITHUB_SHA ?? process.env.MADAME_REVISION ?? 'local-unversioned'),
}, plugins: [react()], base: './', worker: { format: 'es' }, server: { port: 5178, proxy: { ...proxy, ...api } }, preview: { port: 5179, proxy: { ...proxy, ...api } } });
