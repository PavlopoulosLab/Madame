import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { sessionEntry } from './helpers';

/** The open analysis, as its file has it, without the time and the page. */
export async function analysis(page: Page) {
  const pending = page.waitForEvent('download');
  await sessionEntry(page, /^Save session/);
  const more = page.getByRole('dialog', { name: 'What should the file hold?' });
  if (await more.isVisible()) await more.getByRole('button', { name: 'Save data, settings and computed results' }).click();
  const { created: _c, tab: _t, made: _m, ...rest } = JSON.parse(readFileSync(await (await pending).path(), 'utf8'));
  return rest;
}
