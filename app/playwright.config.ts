import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  outputDir: 'node_modules/.cache/browser-tests',
  use: {launchOptions:{executablePath:process.env.MADAME_CHROMIUM_PATH}, baseURL: 'http://127.0.0.1:4197', channel: process.env.MADAME_CHROME ? 'chrome' : undefined},
  webServer: [{command: 'node_modules/.bin/vite preview --host 127.0.0.1 --port 4197 --strictPort', url:'http://127.0.0.1:4197'},
    {command:'node_modules/.bin/esbuild server/index.ts --bundle --platform=node --format=esm --target=node20 --outfile=node_modules/.cache/api-e2e.mjs && node node_modules/.cache/api-e2e.mjs',
     env:{PORT:'47231',MADAME_HOST:'127.0.0.1',MADAME_SHARE_DIR:'node_modules/.cache/e2e-shares'},
     url:'http://127.0.0.1:47231/api/v1'}]
});
