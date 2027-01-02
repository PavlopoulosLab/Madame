import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { unzipSync, strFromU8 } from 'fflate';
import { asDownload, expectNoSidewaysScroll, openData, pagesOf, publishedStudies, question, sessionEntry, steps } from './helpers';

test.beforeEach(async ({ context }) => { await publishedStudies(context); await asDownload(context); });

test('independent groups, prevalence preview and analysis archive', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.route('**/api/v1/r/status', route => route.fulfill({ json: { available:false } }));
  await page.goto('/#differential');
  await expect(page.getByRole('heading',{name:'Study design checks'})).toBeVisible();
  await page.locator('.da-sure > summary').click();
  await expect(page.getByText(/incomplete status response/)).toBeVisible();
  await page.getByRole('button',{name:/Change the taxonomic level and filters$/}).click();
  const slider = page.getByRole('slider',{name:'Preview minimum prevalence'});
  await slider.press('ArrowRight');
  await expect(page.getByText('Apply prevalence')).toBeVisible();
  await page.getByText('Discard',{exact:true}).click();
  await expect(slider).toHaveValue('0.1');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Add to ZIP'}).first().click();
  await page.getByRole('button',{name:/^Step 5: Report & export/}).click();
  await expect(page).toHaveURL(/#code$/);
  await page.getByRole('checkbox',{name:/Include the/}).check();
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
  await expect(page.getByText(/^tables, with the differential results/)).toBeVisible();
  expect(strFromU8(files['figures/panels.html'])).toContain('1.svg');
});
test('mobile search, theme and help', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#composition');
  await page.getByRole('button',{name:'Theme: light'}).click();
  await expect(page.getByRole('banner').getByRole('img',{name:'MADAME'})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'Find',exact:true}).click();
  await page.getByRole('textbox',{name:'Find'}).fill('diversity');
  await page.getByRole('dialog',{name:'Find'}).getByRole('button',{name:/^Diversity.*Explore$/}).click();
  await expect(page).toHaveURL(/#diversity$/);
  await page.getByRole('button',{name:'Help',exact:true}).click();
  await expect(page).toHaveURL(/#help\/diversity$/);
  await expect(page.getByRole('heading',{level:1})).toHaveText(['Diversity']);
  await expect(page.locator('#help-diversity')).toBeInViewport();
  await page.goto('/#help/diagnostics'); // the address that the warnings link to
  await expect(page.getByRole('heading',{level:1})).toHaveText(['Warnings about the study design']);
});

test('workflow and network navigation', async ({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/#samples');
 await expect(page.locator('.review-grid')).toBeVisible();
 await expect(steps(page).getByRole('button',{name:/^Networks/})).toHaveCount(0);
 await steps(page).getByRole('button',{name:'Advanced analyses'}).click();
 await steps(page).getByRole('button',{name:/^Networks/}).click();
 await expect(page).toHaveURL(/#network$/);
 await expect(pagesOf(page,'Advanced analyses').getByRole('button',{name:'Networks',exact:true})).toHaveAttribute('aria-current','page');
 await steps(page).getByRole('button',{name:/^Step 4: Compare groups/}).click();
 await pagesOf(page,'Pages of Compare groups').getByRole('button',{name:'Robustness',exact:true}).click();
 await page.getByRole('tab',{name:'Compare settings'}).click();
 await expect(page).toHaveURL(/#workflow$/);
 const draft=page.getByRole('textbox',{name:'Manuscript draft'});
 await expect(draft).toHaveValue(/samples, .* features/);
 await expect(draft).not.toHaveValue(/flagged|at least one|discoveries/);
 await page.getByLabel('Name for these settings').fill('Baseline');
 await page.getByRole('button',{name:'Save settings'}).click();
  await page.getByRole('spinbutton',{name:'Minimum reads per sample',exact:true}).fill('120');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button',{name:'Download Markdown'})).toBeDisabled();
  await expect(page.getByText(/draft belongs to earlier/)).toBeVisible();
  await page.getByRole('button',{name:'Restore Baseline'}).click();
  await page.getByRole('button',{name:'Refresh from results'}).click();
  await expect(page.getByRole('button',{name:'Download Markdown'})).toBeEnabled();
 await page.keyboard.press('Control+k');
 await page.getByRole('dialog').getByRole('button',{name:/^Clean up metadata.*Check data$/}).click();
 await expect(page.getByRole('button',{name:'Download preview'})).toBeVisible();
});

test('relative input excludes count models from results and exports',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#data');
  const samples=Array.from({length:16},(_,i)=>'s'+i);
  const dataset={samples,features:['x','y','z'],isRelative:true,name:'proportions',source:'test',notes:[],taxonomy:{},
    metadata:Object.fromEntries(samples.map((s,i)=>[s,{group:i<8?'A':'B'}])),metaFields:['group'],
    counts:[samples.map((_,i)=>.1+.03*i),samples.map((_,i)=>.8-.03*i),samples.map(()=>.1)]};
  const session={madame:'session',version:1,created:new Date().toISOString(),tab:'differential',dataset,selected:[],lists:[],
    settings:{groupField:'group',groupA:'A',groupB:'B',rank:'Genus',minDepth:0,minPrevalence:0,minRelAbundance:0,alpha:.05,normalisation:'relative',topN:10}};
  await page.locator('input[type=file]').first().setInputFiles({name:'relative.madame.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(session))});
  await page.locator('.da-sure > summary').click();
  await expect(page.getByText(/Methods for counts and the R submission are switched off/)).toBeVisible();
  await expect(page.getByLabel('Volcano method').locator('option')).toHaveCount(3);
  await steps(page).getByRole('button',{name:/^Step 5: Report & export/}).click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download analysis ZIP'}).click();
  const files=unzipSync(readFileSync(await (await pending).path()));
  expect(files['madame_counts.tsv']).toBeUndefined();
  expect(JSON.parse(strFromU8(files['processed.json'])).counts).toBeUndefined();
  expect(JSON.parse(strFromU8(files['manifest.json'])).methods).toEqual(['clr_t','wilcox']);
  expect(strFromU8(files['methods.txt'])).toContain('Count models were excluded');
  await page.goto('/#network');
  await expect(page.getByText(/Prevalence uses observed proportions/)).toBeAttached(); // in the explanation behind the i button
  await expect(page.getByLabel('Association method').locator('option[value=sparcc]')).toBeDisabled();
  for (const id of ['types', 'core']) {
    await page.goto('/#' + id);
    await expect(page.getByText(/Original read counts are required/)).toBeVisible();
  }
});

function fixture(tab: string, n = 12) {
  const samples = Array.from({length:n}, (_,i) => 'S'+i);
  const dataset = {
    name:'Test cohort', samples, features:['x','y','z'], isRelative:false, taxonomy:{},
    metaFields:['group','batch'], metadata:Object.fromEntries(samples.map((s,i) =>
      [s, {group:i<n/2?'A':'B', batch:i<n/2?'Run1':'Run2'}])),
    counts:[samples.map((_,i)=>10+i),samples.map((_,i)=>20+i%3),samples.map(()=>8)]
  };
  return {madame:'session',version:1,created:new Date().toISOString(),tab,dataset,
    settings:{groupField:'group',groupA:'A',groupB:'B',rank:'Genus',minDepth:0,minPrevalence:0}};
}

async function restore(page: import('@playwright/test').Page, data: unknown) {
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({
    name:'study.madame.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))
  });
}

test('home opens each data source and recovers from an unavailable study', async ({page}) => {
  await page.goto('/#home');
  await page.getByRole('button',{name:'Analyse your data'}).click();
  await expect(page.getByRole('tab',{name:/Your files/})).toHaveAttribute('aria-selected','true');
  for (const line of ['Upload your own processed microbiome data.','Selected published datasets, ready to open.','Find studies in MGnify, curatedMetagenomicData, Qiita and others.','Learn with simulated data.']) await expect(page.getByRole('tab').filter({hasText:line})).toBeVisible();
  await page.goBack();
  await page.getByRole('button',{name:'Search repositories'}).click();
  await expect(page).toHaveURL(/#public$/);
  await expect(page.getByRole('tab',{name:/Search repositories/})).toHaveAttribute('aria-selected','true');
  await page.goBack();
  await page.getByRole('button',{name:'Try an example'}).click();
  await expect(page.getByRole('tab',{name:/Guided examples/})).toHaveAttribute('aria-selected','true');
  await page.goBack();
  await page.getByRole('button',{name:'Explore published studies'}).click();
  await expect(page.getByRole('tab',{name:/Featured studies/})).toHaveAttribute('aria-selected','true');
  await page.route('**/GlobalPatterns.RData', route => route.fulfill({status:404,headers:{'access-control-allow-origin':'*'}}), {times:1});
  await page.getByRole('tab',{name:/Featured studies/}).press('ArrowRight');
  await expect(page.getByRole('tab',{name:/Search repositories/})).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  const load = page.locator('.result').filter({hasText:'GlobalPatterns'}).getByRole('button',{name:'Load and open Beta diversity'});
  await load.click();
  await expect(page.getByRole('alert')).toContainText('GitHub does not have this file');
  await load.click();
  await expect(openData(page)).toContainText('published study');
  await expect(page.getByRole('img',{name:'PCoA ordination'})).toBeVisible();
});

test('a published study names its source before it is read, and a file that changed is refused', async ({page}) => {
  await page.setViewportSize({width:320,height:800});
  const asked:string[] = [];
  page.on('request', r => { if (r.url().includes('githubusercontent')) asked.push(r.url()); });
  await page.goto('/#data/real');
  const card = page.locator('.result').filter({hasText:'Smokers'});
  await card.getByText('Details',{exact:true}).click();
  await expect(card.getByRole('link',{name:/MicrobiomeStat/})).toHaveAttribute('href',/^https:\/\/github\.com\/cran\/MicrobiomeStat\/tree\/[0-9a-f]{40}$/);
  await expect(page.getByRole('tabpanel')).toContainText('GitHub');
  expect(asked).toEqual([]);
  await expectNoSidewaysScroll(page,'Featured studies');
  await page.route('**/smokers.rda', route => route.fulfill({body:'not the file',headers:{'access-control-allow-origin':'*'}}), {times:1});
  const load = card.getByRole('button',{name:/^Load this study/});
  await load.click();
  await expect(page.getByRole('alert')).toContainText(/changed|not the file/);
  await load.click();
  await expect(openData(page)).toContainText('published study');
  expect(asked).toHaveLength(2);
});

test('view tabs, sections, method search and focus recovery', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#composition');
  await pagesOf(page,'Pages of Explore').getByRole('button',{name:'Hierarchy',exact:true}).click();
  await expect(page.getByRole('heading',{level:2,name:/Hierarchy/}).first()).toBeInViewport();
  await page.getByRole('tab',{name:/Bars/}).press('ArrowRight');
  await expect(page.getByRole('tab',{name:/Krona/})).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/#composition$/);
  await page.getByRole('button',{name:'Find',exact:true}).click();
  const find = page.getByRole('textbox',{name:'Find'}), box = page.getByRole('dialog',{name:'Find'});
  await expect(find).toBeFocused();
  await find.fill('no results expected');
  await expect(box.getByRole('status')).toContainText('Nothing found');
  await find.fill('SparCC');
  await expect(box.getByRole('listitem')).toHaveCount(1);
  await find.press('Enter');
  await expect(page).toHaveURL(/#network$/);
  await expect(page.getByRole('main')).toBeFocused();
});

test('mobile plot controls wrap and full screen returns keyboard focus', async ({page,browserName}) => {
  await page.setViewportSize({width:375,height:812});
  await page.goto('/#diversity');
  const options = page.getByRole('group',{name:'Alpha diversity options'});
  const last = options.getByRole('button').last();
  await expect(last).toBeInViewport({ratio:0.99});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const expand = page.getByRole('group',{name:'Alpha diversity actions'}).getByRole('button',{name:'Full screen'});
  await expand.click();
  const dialog = page.getByRole('dialog',{name:'Alpha diversity'});
  await expect(dialog.getByRole('button',{name:/Close/})).toBeFocused();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab'); // Safari: Tab stops at buttons only with Option
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(expand).toBeFocused();
});

test('session validation preserves the current study and flags batch confounding', async ({page}) => {
  await page.route('**/api/v1/r/status', route => route.fulfill({ json: { available:false } }));
  await page.goto('/#data');
  const input = fixture('differential');
  input.settings.rank = 'invalid';
  await restore(page,input);
  await expect(page.getByText(/Invalid analysis setting/)).toBeVisible();
  await expect(openData(page)).toContainText('example data');
  input.settings.rank = 'Genus';
  await restore(page,input);
  await expect(page.getByRole('region', { name: 'Study design checks' }).getByRole('alert')).toBeVisible(); // named before the results, and explained on demand
  await page.getByRole('button', { name: 'Review concerns' }).click();
  await expect(page.getByRole('dialog').getByText(/does not by itself show a batch effect/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(openData(page).locator('b')).toHaveText('Test cohort');
});

test('no stale UniFrac results when switching studies without leaving diversity', async ({page}) => {
  await page.goto('/#beta');
  const plot = page.getByRole('img',{name:'PCoA ordination'});
  await expect(plot).toBeVisible();
  const distance = page.getByRole('combobox',{name:'Distance',exact:true}).first();
  await distance.selectOption({value:'Weighted UniFrac'});
  await expect(page.getByText(/^Weighted UniFrac distance\./)).toBeVisible();
  await restore(page,fixture('beta'));
  await question(page).getByRole('button',{name:'Continue without saving'}).click(); // the chosen distance is a change
  // a session opens the page afresh, so the choice made for the other study is gone with its result
  await expect(page.getByText(/Weighted UniFrac/)).toHaveCount(0);
  await expect(distance).toHaveValue('Bray–Curtis');
  await expect(plot).toBeVisible();
  await distance.selectOption({value:'Jaccard'});
  await expect(plot).toBeVisible();
  await expect(page.getByText(/Jaccard distance/).first()).toBeVisible();
});

test('large cohort waits for explicit computation and paginates editable metadata', async ({page}) => {
  await page.goto('/#data');
  await restore(page,fixture('beta',501));
  await expect(page.getByRole('button',{name:'Compare all samples'})).toBeVisible();
  await expect(page.getByRole('img',{name:'PCoA ordination'})).toHaveCount(0);
  await page.goto('/#metadata');
  await expect(page.getByRole('textbox',{name:/Value for S/})).toHaveCount(100);
  await page.getByLabel('Value for S0',{exact:true}).fill('edited');
  const pages = page.getByRole('group',{name:'Metadata pages'});
  await pages.getByText('Next').click();
  await expect(page.getByLabel('Value for S100',{exact:true})).toBeVisible();
  await pages.getByText('Previous').click();
  await expect(page.getByLabel('Value for S0',{exact:true})).toHaveValue('edited');
  const pending = page.waitForEvent('download');
  await page.getByText('Download preview',{exact:true}).click();
  const table = readFileSync(await (await pending).path(),'utf8').trim().split('\n');
  expect(table).toHaveLength(502);
  expect(table[1]).toContain('edited');
});

test('settings links reopen the selected tutorial instead of the default example', async ({page}) => {
  await page.goto('/#data/tutorial');
  await page.locator('.result').filter({hasText:'Mother–infant strain sharing'}).getByRole('button',{name:/^Load and open /}).click();
  await expect(page).toHaveURL(/#strains$/);
  const title = await openData(page).locator('b').innerText();
  await page.getByRole('button',{name:'Share this analysis'}).click();
  const link = await page.getByRole('textbox',{name:/^Link \(/}).inputValue();
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page).toHaveURL(/#strains$/);
  await expect(openData(page).locator('b')).toHaveText(title);
});

test('save and reopen a named branch, rejecting an invalid import',async({page})=>{
 await page.goto('/#workflow');
 await page.getByLabel('Name for these settings').fill('Study baseline');
 await page.getByRole('button',{name:'Save settings'}).click();
 const saved=page.waitForEvent('download');
 await sessionEntry(page,/^Save session/);
 const session=JSON.parse(readFileSync(await (await saved).path(),'utf8'));
 expect(session.snapshots[0].settings.alpha).toBe(0.05);
 await page.reload();
 const load=()=>page.locator('input[type=file]').first().setInputFiles({name:'test.madame.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(session))});
 await load();
 await expect(page.getByRole('button',{name:'Restore Study baseline'})).toBeVisible();
 session.settings.alpha=2;
 await load();
 await expect(page.getByText(/Invalid analysis setting/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Restore Study baseline'})).toBeVisible();
});

test('comparison selectors swap groups without overlapping',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/#differential');
 await page.getByRole('button',{name:/Change the groups$/}).click();
 const a=page.getByLabel('Reference group',{exact:true}),b=page.getByLabel('Comparison group',{exact:true});
 const oldA=await a.inputValue(),oldB=await b.inputValue();
 await a.selectOption(oldB);
 await expect(b).toHaveValue(oldA);
 await expect(a).toHaveValue(oldB);
});

test('taxon evidence and prediction on the example',async({page})=>{
  await page.goto('/#taxon');
  await expect(page.getByText(/Leave-one-out direction/)).toBeVisible();
  await page.goto('/#ml');
  await page.getByText('Advanced settings').first().click();
  const block = page.getByLabel('Keep samples together by');
  await expect(block).toHaveValue('');
  await block.selectOption('country');
  await expect(page.getByText(/Both classes need at least/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Train and evaluate',exact:true})).toBeDisabled();
  await block.selectOption('');
  await page.getByRole('button',{name:'Train and evaluate',exact:true}).click();
  await expect(page.getByText(/approximate 95% interval/).first()).toBeVisible({timeout:20000});
});

test('edited metadata stays local and survives reopening the comparison', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#metadata');
  await page.getByRole('button',{name:'Add diagnosis_clean'}).click();
  await page.getByRole('button',{name:/Change the groups$/}).click();
  await page.getByLabel('Group samples by').selectOption('diagnosis_clean');
  await page.keyboard.press('Escape');
  await page.goto('/#differential');
  await page.getByRole('button',{name:'Share this analysis'}).click();
  await expect(page.getByText(/would omit your local edits/)).toBeVisible();
  await expect(page.getByRole('textbox',{name:/^Link \(/})).toHaveCount(0);
  const pending = page.waitForEvent('download');
  await page.getByRole('button',{name:'Save local session'}).click();
  const saved = JSON.parse(readFileSync(await (await pending).path(),'utf8'));
  expect(saved.settings.groupField).toBe('diagnosis_clean');
  await page.reload();
  await restore(page,saved);
  await expect(page.getByText(/Opened the session saved/)).toBeVisible();
  await expect(page.getByRole('region',{name:'Settings of this page'})).toContainText('IBD with Control (26 and 24 samples)');
  const link = {v:1, dataset:{kind:'example',name:saved.dataset.name,samples:50,features:saved.dataset.features.length},
    settings:saved.settings,tab:'differential',selected:[],lists:[],created:saved.created};
  await page.goto('/#s=0.'+Buffer.from(JSON.stringify(link)).toString('base64url'));
  await expect(page.getByText(/Missing metadata field “diagnosis_clean”/)).toBeVisible();
  await expect(page.getByRole('region',{name:'Settings of this page'})).toContainText('IBD with Control (26 and 24 samples)');
});

test('scales control bar and heatmap exports, including raw counts and rarefaction', async ({page}) => {
  await page.goto('/#data');
  const input = fixture('composition');
  await restore(page,input);
  const scale = page.getByLabel('Plot scale',{exact:true});
  async function tsv(name: RegExp) {
    const pending = page.waitForEvent('download');
    await page.getByRole('group',{name}).getByRole('button',{name:'TSV'}).click();
    return readFileSync(await (await pending).path(),'utf8').trim().split('\n').map(line=>line.split('\t'));
  }
  for (const [mode,unit] of [['relative','Relative abundance'],['none','Raw counts'],['rarefy','Rarefied counts'],['clr','Centred log-ratio']]) {
    await scale.selectOption(mode);
    const [barHeader,...bars] = await tsv(/^Composition:.* actions/);
    const [header,...heat] = await tsv(/^Heatmap actions/);
    expect(barHeader[0]).toContain(mode==='clr'?'Relative abundance':unit);
    expect(header[0]).toContain(unit);
    for(const [sample,...values] of bars) {
      const j = input.dataset.samples.indexOf(sample);
      const depth = input.dataset.counts.reduce((sum,row)=>sum+row[j],0);
      const total = mode==='none'?depth:mode==='rarefy'?38:1;
      expect(values.reduce((sum,v)=>sum+Number(v),0)).toBeCloseTo(total);
      const col = header.indexOf(sample);
      expect(heat.reduce((sum,row)=>sum+Number(row[col]),0)).toBeCloseTo(mode==='clr'?0:total);
      if (mode==='none') for (const row of heat) expect(Number(row[col])).toBe(input.dataset.counts[input.dataset.features.indexOf(row[0])][j]);
    }
  }
  await page.getByLabel('Column order').selectOption('cluster');
  await expect(page.getByText(/Samples clustered by Euclidean distance/)).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('empty samples have no invalid statistics and can be restored', async ({page}) => {
  await page.goto('/#data');
  const study = fixture('data');
  study.settings.minDepth = 10000;
  await restore(page, study);
  await expect(page.getByText(/No samples remain/)).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/NaN|∞|Infinity/);
  await page.goto('/#composition');
  await expect(page.getByRole('heading',{name:'Nothing to analyse yet'})).toBeVisible();
  await page.getByRole('button',{name:'restore the settings these data started with'}).click();
  await expect(page.getByRole('img',{name:'Stacked bar chart'})).toBeVisible();
});

test('keyboard users can filter samples, inspect chart controls and return from Share', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#composition');
  await page.getByRole('button',{name:/Change the samples$/}).click();
  await page.getByRole('button',{name:'Filter samples'}).press('Enter');
  await page.getByLabel('Add a filter rule').selectOption('diagnosis');
  const control = page.getByRole('button',{name:/^Control 24/});
  await expect(control).toHaveAttribute('aria-pressed','true');
  await control.press('Space');
  await expect(control).toHaveAttribute('aria-pressed','false');
  await page.getByRole('button',{name:'Remove filter on diagnosis'}).press('Enter');
  await page.keyboard.press('Escape');
  const actions = page.getByRole('group',{name:/^Composition:.* actions/});
  for (const name of [/Style/,/Colours/,/Export/]) {
    const trigger = actions.getByRole('button',{name});
    await trigger.press('Enter');
    await expect(actions.getByRole('dialog')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  const share = page.getByRole('button',{name:'Share this analysis'});
  await share.press('Enter');
  const dialog = page.getByRole('dialog',{name:'Share this analysis'});
  await expect(dialog.getByRole('button',{name:'Close',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();
});

test('absolute quantities require a selected load and positive measurements in both groups',async ({page})=>{
  await page.goto('/#absolute');
  const apply = page.getByRole('button',{name:'Use absolute abundances'});
  const field = page.getByRole('combobox',{name:/Load column/});
  await expect(field).toHaveValue('');
  await expect(apply).toBeDisabled();
  const data=fixture('absolute');
  data.dataset.metaFields.push('cells_per_g');
  data.dataset.samples.forEach((s,j)=>Object.assign(data.dataset.metadata[s],{cells_per_g:j<5?'':'100'}));
  await restore(page,data);
  await expect(page.getByText(/Opened the session/)).toBeVisible();
  await field.selectOption('cells_per_g');
  await apply.click();
  await expect(page.getByText(/at least two samples with a measured load above zero/)).toBeVisible();
  await expect(page.getByRole('region',{name:'Settings of this page'})).toContainText('absolute abundance');
  await expect(page.getByRole('button',{name:'Back to relative'})).toBeVisible();
});

test('manuscript downloads preserve print width, resolution and current workspace context', async ({page})=>{
  await page.goto('/#composition');
  const tools=page.getByRole('group',{name:/^Composition:.* actions/});
  await tools.getByRole('button',{name:/Export/}).click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:/1 column \(85 mm\)/}).click();
  const files=unzipSync(readFileSync(await (await pending).path()));
  expect(strFromU8(files['figure.svg'])).toContain('width="85mm"');
  const png=Buffer.from(files['figure.png']);
  expect(png.readUInt32BE(16)).toBe(Math.round(600*85/25.4));
  const phys=png.indexOf('pHYs');
  expect(phys).toBeGreaterThan(0);
  expect(png.readUInt32BE(phys+4)).toBe(Math.round(600/0.0254));
  expect(strFromU8(files['caption-and-methods.txt'])).toContain('50 imported samples');
  await steps(page).getByRole('button',{name:/^Step 5: Report & export/}).click();
  await expect(page).toHaveURL(/#code$/);
  const md=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download methods (.md)'}).click();
  expect(readFileSync(await (await md).path(),'utf8')).toMatch(/## Methods[\s\S]*## References/);
});

test('a PDF draws labels its font cannot write as pictures, and keeps the others as text', async ({ page }) => {
  await page.goto('/#differential');
  await page.getByRole('group', { name: 'Volcano plot actions' }).getByRole('button', { name: /^Export/ }).click();
  await page.getByRole('button', { name: 'No, solid' }).click();
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const pdf = readFileSync(await (await pending).path()).toString('latin1');
  expect(pdf.startsWith('%PDF')).toBe(true);
  expect(pdf).toContain('/Subtype /Image'); // "Higher in IBD" with its arrow
  expect(pdf).toContain('/Helvetica');
});

test('a reload asks before it throws away data that are not saved, and never for the example', async ({ page }) => {
  let asked = 0;
  page.on('dialog', (d) => { asked++; expect(d.type()).toBe('beforeunload'); void d.accept(); });
  await page.goto('/#data');
  await page.getByRole('heading', { level: 1 }).click();
  await page.reload();
  expect(asked).toBe(0);
  const samples = ['S1', 'S2', 'S3', 'S4'];
  await page.locator('input[type=file]:not([hidden])').first().setInputFiles({ name: 'mine.tsv', mimeType: 'text/plain',
    buffer: Buffer.from(['taxon\t' + samples.join('\t'), 'Blautia\t900\t800\t700\t600', 'Dorea\t1100\t1200\t1300\t1400'].join('\n')) });
  await page.getByRole('main').getByRole('button', { name: 'Load data', exact: true }).click();
  await expect(page.locator('.data-badge')).toContainText('4 samples');
  await page.reload();
  expect(asked).toBe(1);
});

test('damaged lists and colours from a snapshot or an old visit do not stop the app', async ({ page }) => {
  await page.goto('/');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluate(() => {
    localStorage.setItem('madame-lists', 'null');
    localStorage.setItem('madame-figure-colors', '{"Composition":{"palette":"constructor"}}');
  });
  const samples = ['s1', 's2', 's3', 's4'], features = ['a', 'b', 'c'];
  const dataset = { name: 'Crafted', source: 'table', samples, features, counts: features.map((_, i) => samples.map((_, j) => 50 + 10 * i + j)), taxonomy: {}, metadata: {}, metaFields: [], notes: [], isRelative: false, ref: { kind: 'mgnify', mgys: {} } };
  const state = { v: 1, dataset: { kind: 'upload', name: 'Crafted', samples: 4, features: 3 }, settings: {}, tab: 'lists', palette: 'constructor', created: '2026-01-01T00:00:00Z',
    selected: [5, { a: 1 }, 'a'], lists: [null, { id: 'bad' }, { id: 'odd', name: { a: 1 }, taxa: 'x' }, { id: 'good', name: 'Kept list', taxa: ['a', 7], source: 's' }] };
  // the server takes no snapshot of retrieved data any more, but old ones can be there
  const id = 'A'.repeat(22);
  await page.route('**/api/v1/share/' + id, route => route.fulfill({ json: { id, createdAt: '2026-01-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z', dataset, state } }));
  await page.goto('/#share=' + id);
  await page.reload();
  await expect(page.getByText(/Opened from a shared snapshot \(created/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('madame-lists')!))).toEqual([{ id: 'good', name: 'Kept list', taxa: ['a'], source: 's' }]);
  await page.goto('/#composition');
  await expect(page.locator('main svg').first()).toBeVisible();
  expect(errors).toEqual([]);
});
