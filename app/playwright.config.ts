import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  outputDir: 'node_modules/.cache/browser-tests',
  use: {launchOptions:{executablePath:process.env.MADAME_CHROMIUM_PATH}, baseURL: 'http://127.0.0.1:4197', channel: process.env.MADAME_CHROME ? 'chrome' : undefined},
  webServer: {command: 'node_modules/.bin/vite preview --host 127.0.0.1 --port 4197 --strictPort', url:'http://127.0.0.1:4197'}
});
