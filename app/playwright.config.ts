import { defineConfig } from '@playwright/test';
// The built app and its API come from one server, as in production, so a run never talks to a server that is already open
// on another port. Build first (npm run build); MADAME_STATIC tests a build in another folder, MADAME_E2E_PORT moves the port.
const port = process.env.MADAME_E2E_PORT || '47231';
const origin = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './e2e',
  outputDir: 'node_modules/.cache/browser-tests',
  fullyParallel: true,
  use: { baseURL: origin, launchOptions: { executablePath: process.env.MADAME_CHROMIUM_PATH }, channel: process.env.MADAME_CHROME ? 'chrome' : undefined },
  webServer: {
    command: 'node_modules/.bin/esbuild server/index.ts --bundle --platform=node --format=esm --target=node20 --outfile=node_modules/.cache/api-e2e.mjs && node node_modules/.cache/api-e2e.mjs',
    // R is off, so results do not depend on the packages of the machine; the request limit is for the public server
    env: { PORT: port, MADAME_HOST: '127.0.0.1', MADAME_SHARE_DIR: 'node_modules/.cache/e2e-shares', MADAME_R: 'off', MADAME_API_PER_MIN: '10000' },
    url: `${origin}/api/v1`,
  },
});
