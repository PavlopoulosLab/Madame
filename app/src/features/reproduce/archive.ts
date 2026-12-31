import { strToU8, zipSync } from 'fflate';
import { diagnostics } from '../../lib/core/diagnostics';
import type { Ctx } from '../../app/context';
import { buildSession } from '../../lib/io/session';
import { reportStore } from '../../lib/io/report';
import { download } from '../../lib/io/export';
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

export async function exportStudy(ctx: Ctx, scripts: Record<string,string>, includeFigures: boolean) {
  const {dsAll, st, proc, da, palette, lists, selected} = ctx;
  const session = buildSession({ds:dsAll, st, tab:'code', selected, lists, palette, snapshots:ctx.snapshots});
  const retained = new Set(proc.samples);
  const included = new Set(ctx.ds.samples);
  const excluded = dsAll.samples.filter(s => !retained.has(s)).map(s => ({
    sample:s, reason: !included.has(s) ? 'subset or exclusion' : st.normalisation==='absolute' && !(ctx.ds.sampleLoad?.[s]! > 0) ? 'missing or invalid load' : 'depth or empty after filtering'
  }));
  const files: Record<string,string> = {
    ...scripts,
    'analysis.madame.json': JSON.stringify(session),
    'parameters.json': JSON.stringify(st,null,2),
    'settings-history.json': JSON.stringify(ctx.history()),
    'excluded-samples.json': JSON.stringify(excluded),
    'diagnostics.json': JSON.stringify(diagnostics(ctx)),
    'processed.json': JSON.stringify(proc.isRelative ? {...proc, counts:undefined,depth:undefined, norm:st.normalisation==='none'?undefined:proc.norm} : proc),
    'README.txt': [
      'Contains potentially sensitive sample data and metadata. Review before sharing.',
      'Open analysis.madame.json in MADAME. Run the example scripts from the extracted directory.',
      'Review scripts and dependencies before execution. They cover selected analyses only.',
      'processed.json preserves numeric precision. In differential.json unavailable numeric results are null.',
      'Settings history covers at most 100 states since the dataset last changed in this tab.',
      'Pinned figures are snapshots and may reflect earlier settings. Check the figure index.',
      'The session omits external backend state and separate meta-analysis studies.',
      'The manifest hashes extracted file bytes, not original upload bytes.'
    ].join('\n')
  };
  if (da) {
    files['differential.json'] = JSON.stringify(da);
    files['differential_results.tsv'] = differentialTsv(ctx, da);
  }
  if (includeFigures) {
    const figures = reportStore.get();
    figures.forEach((f,i) => { files['figures/'+(i+1)+'.svg'] = f.svg;
      if (f.methods) files['figures/'+(i+1)+'.txt'] = f.methods; });
    const escape = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    files['figures/panels.html'] = `<!doctype html><meta charset="utf-8"><title>MADAME figures</title>
      <style>body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.5rem;font:14px/1.5 system-ui;color:#172c30}
      figure{break-inside:avoid;margin:0}img{width:100%;height:auto}p{margin-top:.25em}@media screen and (max-width:640px){body{display:block}}</style>
      ${figures.map((f,i) => `<figure><img alt="${escape(f.title)}" src="${i+1}.svg"><figcaption><b>${i+1}. ${escape(f.title)}</b><p>${escape(f.caption)}</p></figcaption></figure>`).join('')}`;
    files['figures/index.json'] = JSON.stringify(figures.map(({svg,...rest}) => rest),null,2);
  }
  const bytes = await makeArchive(files,{
    format: 1, created:session.created, version: __APP_VERSION__, revision: __REVISION__,
    browser: navigator.userAgent, comparison:ctx.contrast.title, relativeInput:!!proc.isRelative, measure:proc.measure,
    agreement: {exploratory:true, rule:'called up when votes up >= minimumVotes, votes up > votes down and the median effect > 0; called down in the mirrored case; a method votes when its adjusted P is below the FDR threshold', minimumVotes: Math.max(2,Math.ceil(ctx.methods.length/2)), enabled:ctx.methods.length>1},
    design:ctx.design?.d.formula, differentialIncluded:!!da, seeds:{
      rarefaction:st.normalisation === 'rarefy' && !proc.isRelative ? 42 : null,
      aldexLike:da?.[0]?.methods.aldex || da?.[0]?.methods.aldex_glm ? 11 : null
    }, methods:da?.length ? Object.keys(da[0].methods) : [],
    serverRun:ctx.rResults?.key === ctx.analysisKey && ctx.rResults.include ? ctx.rResults.ran : null
  });
  download('MADAME-analysis.zip',new Blob([new Uint8Array(bytes)],{type:'application/zip'}));
}
