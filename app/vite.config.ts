import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// SRAscout and MGnify do not send CORS headers, so the dev/preview server relays
// those public, read-only API calls. User data never goes through this proxy.
const proxy = {
  '/proxy/srascout': { target: 'https://www.srascout.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/proxy\/srascout/, '/api') },
  '/proxy/mgnify': { target: 'https://www.ebi.ac.uk', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/proxy\/mgnify/, '/metagenomics/api/v1') },
};

// /api goes to the MADAME API server (`npm run api`, port 8787) during development.
const api = { '/api': { target: 'http://localhost:8787', changeOrigin: true } };

// module workers: the compute worker lazily imports cytoscape, so it is code-split like the app
export default defineConfig({ define: {
  __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'development'),
  __REVISION__: JSON.stringify(process.env.GITHUB_SHA ?? process.env.MADAME_REVISION ?? 'local-unversioned'),
}, plugins: [react()], base: './', worker: { format: 'es' }, server: { port: 5178, proxy: { ...proxy, ...api } }, preview: { port: 5179, proxy: { ...proxy, ...api } } });
