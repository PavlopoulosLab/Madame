import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { unzipSync, strFromU8 } from 'fflate';

test('independent groups, prevalence preview and analysis archive', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.route('**/api/v1/r/status', route => route.fulfill({ json: { available:false } }));
  await page.goto('/#differential');
  await expect(page.getByRole('heading',{name:'Study design checks'})).toBeVisible();
  await expect(page.getByText(/incomplete status response/)).toBeVisible();
  await page.getByRole('button',{name:/Features Genus/}).click();
  const slider = page.getByRole('slider',{name:'Preview minimum prevalence'});
  await slider.press('ArrowRight');
  await expect(page.getByText('Apply prevalence')).toBeVisible();
  await page.getByText('Discard',{exact:true}).click();
  await expect(slider).toHaveValue('0.1');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Add to ZIP'}).first().click();
  await page.getByRole('button',{name:'Report',exact:true}).click();
  await page.getByRole('button',{name:'R / Python code'}).click();
  await page.getByRole('checkbox',{name:/Include snapshots/}).check();
  const pending = page.waitForEvent('download');
  await page.getByRole('button',{name:'Download analysis ZIP'}).click();
  const files = unzipSync(readFileSync(await (await pending).path()));
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  expect(manifest.differentialIncluded).toBe(true);
  expect(strFromU8(files['figures/1.svg'])).toContain('<svg');
  expect(JSON.parse(strFromU8(files['differential.json']))).toHaveLength(61);
  for (const [file,hash] of Object.entries(manifest.sha256)) {
    expect(createHash('sha256').update(files[file]).digest('hex')).toBe(hash);
  }
  await page.locator('input[type=file]').first().setInputFiles({
    name:'analysis.madame.json',mimeType:'application/json',buffer:Buffer.from(files['analysis.madame.json'])
  });
  await expect(page.getByText(/Opened the session saved/)).toBeVisible();
  await expect(page.getByText('Current differential results included.',{exact:false})).toBeVisible();
  expect(strFromU8(files['figures/panels.html'])).toContain('1.svg');
});
test('mobile search, theme and help', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#composition');
  await page.getByRole('button',{name:'Theme: light'}).click();
  await expect(page.getByRole('banner').getByRole('img',{name:'MADAME'})).toHaveAttribute('src',/dark.svg/);
  await page.getByRole('button',{name:/Analyses/}).click();
  await page.getByRole('searchbox',{name:'Find an analysis'}).fill('diversity');
  await page.getByRole('button',{name:'Diversity',exact:true}).click();
  await expect(page).toHaveURL(/#diversity$/);
  await page.getByRole('link',{name:'? Help'}).click();
  await expect(page.getByRole('heading',{name:'Study design checks and uncertainty'})).toBeAttached();
});

test('workflow and advanced navigation', async ({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/#samples');
 await expect(page.locator('.review-grid')).toBeVisible();
 const nav=page.getByRole('navigation',{name:'Analysis navigation'});
 await nav.getByRole('button',{name:'Advanced',exact:true}).click();
 await expect(nav.getByRole('button',{name:/Networks/})).toBeVisible();
 await nav.getByRole('button',{name:'Report',exact:true}).click();
 await nav.getByRole('button',{name:'Workflow review'}).click();
 const draft=page.getByLabel('Manuscript draft');
 await expect(draft).toHaveValue(/samples, .* features/);
 await expect(draft).not.toHaveValue(/flagged|at least one|discoveries/);
 await page.getByLabel('Branch name').fill('Baseline');
 await page.getByRole('button',{name:'Save branch'}).click();
 await page.getByRole('button',{name:'Restore Baseline'}).click();
 await page.keyboard.press('Control+k');
 await page.getByRole('dialog').getByRole('button',{name:'Metadata quality',exact:true}).click();
 await expect(page.getByRole('button',{name:'Download preview'})).toBeVisible();
});
