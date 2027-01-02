import { strToU8, zipSync } from 'fflate';
import { diagnostics } from '../../lib/core/diagnostics';
import type { Ctx } from '../../app/context';
import { buildSession } from '../../lib/io/session';
import { keptNow } from '../../app/kept';
import { readNotes } from '../../lib/io/checklistKeys';
import { reportStore } from '../../lib/io/report';
import { download } from '../../lib/io/export';
import { DISTANCE_FILE, distanceLines } from '../../lib/io/scripts';
import { provenanceCitations } from '../../lib/io/methods';
import { describeProvenance } from '../../lib/io/provenance';
import { sourceById } from '../../lib/io/sources';
import type { Dataset } from '../../lib/core/types';
import { isMissing } from '../../lib/core/missing';
import { manyDistances, nmdsRuns, NMDS_SEED } from '../../lib/stats/diversity';
import { PERMANOVA_SEED, permanovaFormula, permutationsFor } from '../../lib/stats/permanova';
import { runTask } from '../../workers/pool';
import { testsRun } from '../explore/diversityRuns';
import { differentialTsv } from '../compare/ResultsTable';

export async function makeArchive(files: Record<string,string>, manifest: object) {
  const buffers: Record<string,Uint8Array> = {};
  const sha256: Record<string,string> = {};
  for (const [name,text] of Object.entries(files)) {
    const bytes = strToU8(text);
    buffers[name] = bytes;
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    sha256[name] = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2,'0')).join('');
  }
  buffers['manifest.json'] = strToU8(JSON.stringify({...manifest,sha256},null,2));
  return zipSync(buffers,{level: 1});
}

/** Name and main version of the browser. The whole user agent would also tell the system and its version. */
export function browserName(agent: string): string {
  const m = agent.match(/(Firefox|Edg|OPR|Chrome|CriOS|FxiOS)\/(\d+)/g)?.pop() ?? agent.match(/Version\/(\d+)[\d.]* .*Safari/)?.[0].replace(/^Version\/(\d+).*/, 'Safari/$1');
  return m ? m.replace(/^Edg/, 'Edge').replace(/^OPR/, 'Opera').replace(/^CriOS/, 'Chrome').replace(/^FxiOS/, 'Firefox').replace('/', ' ') : 'unknown';
}

/** The paragraph of README.txt on where the data came from, their terms and what to cite. */
export function sourceParagraph({ provenance: p, edited }: Pick<Dataset, 'provenance' | 'edited'>): string[] {
  if (!p) return [];
  return ['', 'SOURCE OF THE DATA',
    `${describeProvenance(p)}${edited ? ' They were then changed in MADAME, so the session and the tables are not those of the source.' : ''}`,
    ...(p.urls[0] ? [`Address: ${p.urls[0]}`] : []),
    `Terms: ${p.terms ? `${p.terms.text}, ${p.terms.url}` : 'not stated by the source, as far as MADAME knows'}.`,
    'The terms of the repository and of the original study apply if you pass these files on. Sample metadata can describe people.',
    ...(sourceById(p.source) ? [`How to cite: ${sourceById(p.source)!.attribution}`] : []),
    ...provenanceCitations(p).map((c) => `- ${c}`),
    'provenance.json holds the full record: all addresses, the choices of the import, and checksums of the table and the metadata as they were retrieved.', ''];
}

/** How the diversity pages compute what depends on chance, so that every number can be repeated. */
export function diversityManifest(ctx: Pick<Ctx, 'st' | 'proc' | 'ds' | 'design' | 'groups' | 'div'>) {
  const { st, proc, ds, design, groups, div } = ctx;
  const distance = st.distance ?? 'Bray–Curtis', n = proc.samples.length, available = div.distances.includes(distance);
  const levels = [...groups].filter(([l, idx]) => !isMissing(l) && idx.length), grouped = levels.reduce((s, [, idx]) => s + idx.length, 0);
  const tested = !!st.groupField && levels.length > 1 && levels.length < grouped;
  const chosen = st.permutations ? 'user' : 'automatic';
  const same = { distance, seed: PERMANOVA_SEED, permutationsChosenBy: chosen };
  const overall = tested ? { ...same, grouping: st.groupField, groups: levels.map(([l]) => l), samples: grouped, permutations: permutationsFor(st, 'groups', n), strata: null } : null;
  return {
    resultsSeen: testsRun(ctx), distance, distanceMatrix: !available || n < 3 || manyDistances(n, proc.taxa.length) ? null : DISTANCE_FILE,
    ...(distance.includes('UniFrac') ? { tree: div.phylo?.kind ?? null } : {}),
    permanova: available ? overall : null, permdisp: available ? overall : null,
    permanovaDesign: available && design ? { ...same, formula: permanovaFormula(design.d), samples: design.d.samples.length, permutations: permutationsFor(st, 'design', n), strata: st.design?.block || null } : null,
    varianceExplained: ds.metaFields.length ? { seed: PERMANOVA_SEED, permutations: permutationsFor(st, 'fields', n), permutationsChosenBy: chosen } : null,
    pairwisePermanova: tested && levels.length > 2 ? { permutations: permutationsFor(st, 'groups', n), permutationsChosenBy: chosen, seeds: '7 + 31 i + j for the pair of groups i < j, counted from 0 in the order of the samples' } : null,
    rarefaction: st.normalisation === 'rarefy' && !proc.isRelative ? { seed: 42, depth: Math.min(...proc.depth) } : null,
    nmds: { seed: NMDS_SEED, randomStarts: nmdsRuns(n).tries, maxIterations: nmdsRuns(n).iters, extraStart: 'PCoA' },
    pValue: '(b + 1)/(m + 1): b of the m permutations have a pseudo-F of at least F - 1e-8 max(1, F), where F is the observed one (PERMDISP: F - 1.49e-8)',
    shuffle: {
      generator: 'mulberry32, one number u in [0, 1) per swap',
      method: 'Fisher-Yates: for i from the last position to 1 (counted from 0), swap positions i and floor(u (i + 1))',
      samples: 'in the order of the distance matrix, without those that lack a value',
      permanova: 'the group labels are shuffled again and again, each time from the last arrangement; PERMDISP does so with the residuals',
      permanovaDesign: 'each permutation starts from the original order and shuffles one block after the other, in the order of their first samples; row i of the model then gets the sample at position i',
    },
  };
}

export async function exportStudy(ctx: Ctx, scripts: Record<string,string>, includeFigures: boolean) {
  const {dsAll, st, proc, da, palette, lists, selected} = ctx, figures = includeFigures ? reportStore.get() : []; // now: another analysis may be open when the distances are there
  const session = buildSession({ds:dsAll, st, tab:'code', selected, lists, palette, snapshots:ctx.snapshots, kept:keptNow(), studies:ctx.studies, rResults:ctx.rResults?.key===ctx.analysisKey ? ctx.rResults : null, texts:{ draft:ctx.draft, checklist:readNotes(dsAll) }});
  const retained = new Set(proc.samples);
  const included = new Set(ctx.ds.samples);
  const excluded = dsAll.samples.filter(s => !retained.has(s)).map(s => ({
    sample:s, reason: !included.has(s) ? 'subset or exclusion' : st.normalisation==='absolute' && !(ctx.ds.sampleLoad?.[s]! > 0) ? 'missing or invalid load' : 'depth or empty after filtering'
  }));
  const diversity = diversityManifest(ctx);
  const files: Record<string,string> = {
    ...scripts,
    'analysis.madame.json': JSON.stringify(session),
    ...(dsAll.provenance ? { 'provenance.json': JSON.stringify({ ...dsAll.provenance, changedInMadame: !!dsAll.edited }, null, 2) } : {}),
    'parameters.json': JSON.stringify(st,null,2),
    'settings-history.json': JSON.stringify(ctx.history()),
    'excluded-samples.json': JSON.stringify(excluded),
    'diagnostics.json': JSON.stringify(diagnostics(ctx)),
    'processed.json': JSON.stringify(proc.isRelative ? {...proc, counts:undefined,depth:undefined, norm:st.normalisation==='none'?undefined:proc.norm} : proc),
    'README.txt': [
      'Contains potentially sensitive sample data and metadata. Review before sharing.',
      ...sourceParagraph(dsAll),
      'Open analysis.madame.json in MADAME. Run the example scripts from the extracted directory.',
      'Review scripts and dependencies before execution. They cover selected analyses only.',
      'processed.json preserves numeric precision. In differential.json unavailable numeric results are null.',
      'Settings history covers at most 100 states since the dataset last changed in this tab.',
      'Pinned figures are snapshots and may reflect earlier settings, or earlier data (dataChanged). Check the figure index.',
      'The session leaves out the studies of a meta-analysis and the results of the R packages.',
      ...(diversity.distanceMatrix ? [`${DISTANCE_FILE} holds the ${diversity.distance} distances between all samples, with full precision.`]
        : ['There is no distance matrix, because it was not available or the table is very large. The Beta diversity page can export it.']),
      'The manifest names the distance, permutations, seeds and shuffling of the diversity tests, whether or not you have opened them (resultsSeen lists those with a result for the current settings). Pages with a distance of their own name it in their tables.',
      'The manifest hashes extracted file bytes, not original upload bytes.'
    ].join('\n')
  };
  if (diversity.distanceMatrix) {
    const kind = diversity.distance;
    files[DISTANCE_FILE] = distanceLines(proc.samples, await runTask('matrix', { src: ctx.div.source(kind), kind }).promise, kind).join('\n');
  }
  if (da) {
    files['differential.json'] = JSON.stringify(da);
    files['differential_results.tsv'] = differentialTsv(ctx, da);
  }
  if (includeFigures) {
    figures.forEach((f,i) => { files['figures/'+(i+1)+'.svg'] = f.svg;
      if (f.methods) files['figures/'+(i+1)+'.txt'] = f.methods; });
    const escape = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    files['figures/panels.html'] = `<!doctype html><meta charset="utf-8"><title>MADAME figures</title>
      <style>body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.5rem;font:14px/1.5 system-ui;color:#172c30}
      figure{break-inside:avoid;margin:0}img{width:100%;height:auto}p{margin-top:.25em}@media screen and (max-width:640px){body{display:block}}</style>
      ${dsAll.provenance ? `<p style="grid-column:1/-1">${escape(describeProvenance(dsAll.provenance))}</p>` : ''}
      ${figures.map((f,i) => `<figure><img alt="${escape(f.title)}" src="${i+1}.svg"><figcaption><b>${i+1}. ${escape(f.title)}</b><p>${escape(f.caption)}</p></figcaption></figure>`).join('')}`;
    files['figures/index.json'] = JSON.stringify(figures.map(({svg,...rest}) => rest),null,2);
  }
  const bytes = await makeArchive(files,{
    format: 1, created:session.created, version: __APP_VERSION__, revision: __REVISION__,
    browser: browserName(navigator.userAgent), provenance: dsAll.provenance, comparison:ctx.contrast.title, relativeInput:!!proc.isRelative, measure:proc.measure,
    agreement: {exploratory:true, rule:'called up when votes up >= minimumVotes, votes up > votes down and the median effect > 0; called down in the mirrored case; a method votes when its adjusted P is below the FDR threshold', minimumVotes: Math.max(2,Math.ceil(ctx.methods.length/2)), enabled:ctx.methods.length>1},
    design:ctx.design?.d.formula, differentialIncluded:!!da, seeds:{
      rarefaction:st.normalisation === 'rarefy' && !proc.isRelative ? 42 : null,
      aldexLike:da?.[0]?.methods.aldex || da?.[0]?.methods.aldex_glm ? 11 : null
    }, diversity, methods:da?.length ? Object.keys(da[0].methods) : [],
    serverRun:ctx.rResults?.key === ctx.analysisKey && ctx.rResults.include ? ctx.rResults.ran : null
  });
  download('MADAME-analysis.zip',new Blob([new Uint8Array(bytes)],{type:'application/zip'}));
  reportStore.inZip(figures);
}
