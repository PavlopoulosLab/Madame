import { anosim, mirkat } from '../lib/stats/assoc';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import { processDataset, groupsOf, rarefy } from '../lib/core/process';
import { consensusCall, consensusRows, disputed, runDA, TWO_GROUP_METHODS, voteThreshold, type MethodResult } from '../lib/methods/da';
import { diagnostics, clrEvidence, unevenDepth } from '../lib/core/diagnostics';
assert.deepEqual([unevenDepth(1500, 1000), unevenDepth(1000, 1501), unevenDepth(10, 10)], [false, true, false]); // the limit of the depth warning

import { mulberry32, randPoisson } from '../lib/stats/stats';
import { makeArchive } from '../features/reproduce/archive';
import { unzipSync, strFromU8 } from 'fflate';
import { barsPlace, coloniesPlace, columnsPlace, mapPlace, marksOf, shareOut, wingsOf, wingsPlace } from '../features/home/places';
import { PALETTES } from '../ui/palette';
import { measured, measureOf, type Dataset, type Settings } from '../lib/core/types';

const read = (file:string) => readFileSync('../validation/'+file+'.tsv','utf8');
function rows(file:string) {
  const [header,...lines] = read(file).trim().split(/\r?\n/);
  const fields = header.split('\t');
  return new Map(lines.map(line => {
    const cells = line.split('\t');
    return [cells[0],Object.fromEntries(fields.map((f,i)=>[f,cells[i]]))];
  }));
}
const settings: Settings = {rank:'Genus', minPrevalence:0, minRelAbundance:0, minDepth:0, normalisation:'relative',
  groupField:'group',groupA:'A',groupB:'B',alpha:0.05,topN:15};
for (const [name,A,B] of [['smokers','nonsmoker','smoker'],['dietswap','AAM','AFR'],['selex','NS','S'],['ibd_sim','Control','IBD']]) {
  const ds = parseAbundanceTable(read('data/'+name+'_counts'),name);
  const md = parseMetadata(read('data/'+name+'_groups'));
  ds.metadata = md.metadata;
  ds.metaFields = md.fields;
  const p = processDataset(ds,{...settings,groupA:A,groupB:B});
  const groups = groupsOf(ds,p.samples,'group');
  const start = performance.now();
  const da = runDA(p,groups.get(A)!,groups.get(B)!);
  const ref = rows('results/'+name+'_reference'), saved = rows('results/'+name+'_madame');
  assert.equal(da.length,ref.size);
  assert.equal(new Set(da.map(r=>r.taxon)).size,ref.size);
  for (const r of da) {
    assert.equal(r.call,saved.get(r.taxon)?.call);
    assert.equal(voteThreshold(r,TWO_GROUP_METHODS,0.05)<0.05,r.call!=='ns');
  }
  for (const m of TWO_GROUP_METHODS) {
    const diff = da.filter(r => (r.methods[m.id].q < .05) !== (Number(ref.get(r.taxon)![m.id+'_q']) < .05));
    assert.equal(diff.length,name==='selex' && m.id==='aldex' ? 3 : 0, name+' '+m.id);
    for (const r of da) assert.ok(Math.abs(r.methods[m.id].q - Number(saved.get(r.taxon)![m.id+'_q'])) < 1e-6);
  }
  console.log(name,da.length,'features',Math.round(performance.now()-start),'ms including reference checks');
  if (name==='ibd_sim') {
    const truth = rows('data/ibd_sim_truth');
    const hits = da.filter(r=>r.call!=='ns');
    assert.equal(hits.length,26);
    assert.equal(hits.filter(r=>truth.get(r.taxon)?.true_da===r.call).length,20);
  }
}
const methods = Object.fromEntries(TWO_GROUP_METHODS.map(({id},i)=>[id,{effect:i===0?-1:1,p:0,q:[.001,.02,.08,NaN][i]}]));
assert.equal(voteThreshold({methods,consensusEffect:1,call:'ns'},TWO_GROUP_METHODS,.05),.08);
const interval=clrEvidence([1,2,3],[2,3,4])!;
assert.ok(Math.abs(interval.upper*Math.LN2-(1+2.7764451*Math.sqrt(2/3)))<1e-6);
assert.equal(interval.stability,1);
assert.equal(clrEvidence([1,1],[2,2]),null);
const zip=unzipSync(await makeArchive({'hello.txt':'abc'},{version:1}));
assert.equal(strFromU8(zip['hello.txt']),'abc');
assert.equal(JSON.parse(strFromU8(zip['manifest.json'])).sha256['hello.txt'],'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

const rng=mulberry32(73);
const samples=Array.from({length:24},(_,i)=>'s'+i);
const idxA=Array.from({length:12},(_,i)=>i),idxB=idxA.map(i=>i+12);
const features=Array.from({length:20},(_,i)=>'f'+i);
const metadata=Object.fromEntries(samples.map((s,i)=>[s,{group:i<12?'A':'B',batch:i<12?'first':'second',subject:'id'+i%12}]));
for (const signal of [false,true]) {
  let runsWithHits=0, detected=0, meanFdp=0;
  const runs=20;
  for(let k=0;k<runs;k++){
    const counts=features.map((_,i)=>samples.map((_,j)=>randPoisson(signal && i===0 && j>=12 ? 90 : 20,rng)));
    const ds={samples,features,counts,taxonomy:{},metadata,metaFields:['group','subject','batch'],isRelative:false,notes:[],source:'test',name:'test'};
    const proc=processDataset(ds,settings);
    const check=diagnostics({proc,ds,st:settings,idxA,idxB,design:null});
    assert.ok(check.warnings.some(x=>x.includes('subject')) && check.confounding?.includes('batch'));
    const hits=runDA(proc,idxA,idxB).filter(x=>x.call!=='ns');
    if(hits.length) runsWithHits++;
    const tp=Number(signal && hits.some(x=>x.index===0 && x.call==='up'));
    detected+=tp;
    meanFdp+=(hits.length-tp)/Math.max(1,hits.length);
  }
  console.log({signal,runs,runsWithHits,detected,meanFdp:meanFdp/runs});
  if (signal) {
    assert.ok(detected>=18);
    assert.ok(meanFdp/runs<=.25, 'Check unexpected calls in the fixed signal fixture');
  } else assert.ok(runsWithHits<=2,'Check null fixture regression');
}
const start=performance.now();
const draws=rarefy(Array.from({length:10000},()=>Array(10).fill(100000)),1000);
assert.ok(draws[0].every((_,j)=>draws.reduce((sum,r)=>sum+r[j],0)===1000));
console.log('10k features x 10 samples at depth 1 billion, rarefy to 1000:', Math.round(performance.now()-start),'ms; process peak RSS KiB:',process.resourceUsage().maxRSS);

// Proportions must never enter a count likelihood, even through the API.
import { buildDesign } from '../lib/stats/lm';
import { runDesignDA } from '../lib/methods/designDA';
import { differential, toTsvTable } from '../../server/analysis';
import { trainingFeatures, makeFolds, crossValidate, trainModel } from '../lib/methods/ml';
import { methodsFor } from '../lib/io/methods';
import { calibration, predictionInterval } from '../lib/methods/explorers';

const proportions = samples.map((_,j)=>j<12 ? .1+j/100 : .7+j/100);
const relative = {samples,features:['first','second','rare'],metadata,metaFields:['group'],isRelative:true,
  counts:[proportions,proportions.map(x=>1-x-.000001),samples.map(()=>.000001)],
  taxonomy:{},notes:[],source:'test',name:'relative'};
const rp=processDataset(relative,settings);
assert.equal(rp.isRelative,true);
const noCounts={...rp,get counts():number[][]{throw Error('Count matrix accessed');}};
const relRows=runDA(noCounts,idxA,idxB);
for(const row of relRows) {
  assert.deepEqual(Object.keys(row.methods),['clr_t','wilcox']);
  assert.equal(row.call!=='ns',row.nSig===2 && row.consensusEffect!==0);
}
const design=buildDesign(samples,metadata,{main:{name:'group',type:'categorical'},covariates:[],standardise:false});
for(const row of runDesignDA(rp,design,1)){
  assert.deepEqual(Object.keys(row.methods),['clr_lm']);
  assert.equal(row.call,'ns');
}
const api=differential({ds:relative,proc:rp,st:settings,idxA,idxB,groups:groupsOf(relative,samples,'group'),extra:{distance:'Bray–Curtis',permutations:99}});
assert.deepEqual(api.methods.map(m=>m.id),['clr_t','wilcox']);
assert.doesNotMatch(toTsvTable('differential',api)!,/linda|aldex/i);
const report=methodsFor(['volcano'],{ds:relative,proc:rp,st:settings});
assert.doesNotMatch(report.text,/four methods|ALDEx|LinDA/);
assert.match(report.text,/Both tests/);
const labels=samples.map((_,j)=>Number(j>=12));
const matrix=proportions.map(x=>Float64Array.of(x,1-x,0));
const opts={alpha:1,folds:3,repeats:1,innerFolds:3,nLambda:6,norm:'clr.std' as const,seed:78};
const fitted=trainModel(matrix,labels,opts,mulberry32(78));
assert.deepEqual(fitted.columns,[0,1]);
assert.throws(()=>trainingFeatures([Float64Array.of(0)]));
assert.throws(()=>makeFolds(labels,3,mulberry32(78),['']));
const ids=samples.map((_,j)=>String(Math.floor(j/2)));
const folds=makeFolds(labels,3,mulberry32(78),ids);
for(let j=0;j<24;j+=2) assert.equal(folds[j],folds[j+1]);
await assert.rejects(crossValidate(matrix,labels,{...opts,blocks:labels.map(String)}),/classes/);
const cv=await crossValidate(matrix,labels,{...opts,blocks:ids});
assert.ok(cv.pred.every(p=>Number.isFinite(p)&&p>=0&&p<=1));
assert.ok(cv.auc.auc>.95);
assert.equal(calibration([0,1],[0,1])?.brier,0);
assert.equal(predictionInterval({k:2,est:1,se:1,tau2:0}),null);
console.log('Relative-data compatibility, reporting and nested CV checks passed');


import { parseAnyAbundance } from '../lib/core/parse';
import { loadDataset } from '../../server/analysis';
const percents='feature\tA\tB\nx\t50\t30\ny\t50\t70';
assert.equal(loadDataset({table:percents,relativeInput:true}).isRelative,true);
assert.throws(()=>parseAnyAbundance(percents.replace('A','B'),'duplicate.tsv'),/unique/);
assert.throws(()=>parseAnyAbundance(percents.replace('50','-1'),'negative.tsv'),/nonnegative/);
const transposed=['sample\t'+'A'.repeat(65)+'\t'+'T'.repeat(65),'s1\t.4\t.6','s2\t.2\t.8'].join('\n');
assert.equal(parseAnyAbundance(transposed,'seqtab.tsv').isRelative,true);
const paired=buildDesign(samples,metadata,{main:{name:'group',type:'categorical'},block:'subject',covariates:[],standardise:false});
const countData=processDataset({...relative,isRelative:false,counts:relative.counts.map(row=>row.map(x=>Math.round(x*1e6)))},settings);
const pairedRows=runDesignDA(countData,paired,paired.mainCols[0].col);
assert.deepEqual(Object.keys(pairedRows[0].methods),['clr_lm','aldex_glm','linda']);
console.log('Upload, API and blocked-design checks passed');

import { checkSettings } from '../lib/core/settings';
import { WORKSPACE, TABS, PATH, STEPS, neighbours, parentOf, tabFromHash, workflowGroup, workspaceOf, matchesTool } from '../app/navigation';
import { alphaDiversity, distanceMatrix, pcoa, DISTANCES } from '../lib/stats/diversity';
import { sampleDistances } from '../lib/stats/assoc';
import { parseSession } from '../lib/io/session';
const tiny = {...countData, samples:['a','b','c'], counts:[[1,0,1],[1,2,2]], rel:[[.5,0,1/3],[.5,1,2/3]]};
const metrics = alphaDiversity(tiny);
assert.deepEqual(metrics.Observed,[2,1,2]);
assert.deepEqual(metrics.Chao1,[3,1,2]);
assert.equal(metrics.Shannon[0],Math.log(2));
assert.equal(metrics.Simpson[0],0.5);
assert.ok(alphaDiversity({...tiny,isRelative:true}).Chao1.every(Number.isNaN));
const line = [[0,1,2],[1,0,1],[2,1,0]];
const saved = structuredClone(line);
const axis = pcoa(line,1);
assert.deepEqual(line,saved);
assert.ok(Math.abs(axis.explained[0]-1)<1e-10);
assert.ok(Math.abs(Math.abs(axis.coords[0][0]-axis.coords[2][0])-2)<1e-10);
const session = {madame:'session', version:1, dataset:relative, settings};
assert.doesNotThrow(() => parseSession(JSON.stringify(session)));
for (const bad of [{rank:'invalid'}, {alpha:-1}, {topN:1.5}, {filters:[{kind:'in',field:'group'}]},
  {design:{enabled:true}}, {marker:{minConfidence:3}}, {normalisation:'mystery'}, {normalisation:'none'}, {normalisation:'rarefy'}]) {
  assert.throws(() => parseSession(JSON.stringify({...session, settings:{...settings,...bad}})), /Invalid analysis setting/);
}
assert.doesNotThrow(() => checkSettings({filters:[{kind:'range', field:'age', min:0, max:null}]}));
const routeIds = WORKSPACE.flatMap(g => g.tabs.map(t => t.id));
assert.deepEqual(routeIds.sort(),TABS.filter(t=>t.id!=='home').map(t=>t.id).sort());
for (const t of TABS) {
  assert.equal(tabFromHash('#'+t.id),t.id);
  if (t.parent) assert.equal(workflowGroup(t.id),workflowGroup(t.parent));
}
// every page leads on: no dead end between loading data and the report, and each step is on the path
assert.deepEqual(STEPS.map(g => g.step),[1,2,3,4,5]);
assert.ok(STEPS.every(g => PATH.some(t => workspaceOf(t) === g)));
for (const t of TABS) {
  let at: typeof t.id = t.id, hops = 0;
  if (at === 'home' || at === 'help' || at === 'about' || at === 'licences') continue;
  while (parentOf(at) !== 'code' && workspaceOf(at)?.id !== 'report') { const next: typeof t.id | undefined = neighbours(at).next; assert.ok(next && ++hops < 8, t.id); at = next; }
}
assert.ok(matchesTool('beta','PCoA beta'));
assert.ok(matchesTool('network','SparCC'));
for (const kind of DISTANCES) {
  const [D] = sampleDistances({n:countData.samples.length,rel:countData.rel,clr:countData.clr},[kind]);
  const expected = distanceMatrix(countData,kind);
  assert.deepEqual(D,expected);
  assert.deepEqual(pcoa(D),pcoa(expected));
}
assert.throws(()=>sampleDistances({n:3},['Weighted UniFrac']),/needs a tree/);
console.log('Settings, routing and distance regression checks passed');

import { dataChecks, leftOut } from '../lib/core/checks';
import { isMissing } from '../lib/core/missing';
{
  assert.ok(['', '  ', 'NA', 'n/a', 'NaN', 'null', 'Unknown', 'not collected', 'missing: control sample', null, undefined].every(isMissing));
  assert.ok(!['none', '0', 'no', 'Nanopore', 'missing teeth'].some(isMissing));
  const ids = ['s1','s2','s3','s4','s5'];
  const study: Dataset = {name:'checks',source:'test',samples:ids,features:['x','y'],taxonomy:{},isRelative:false,notes:[],
    counts:[[10,900,800,700,0],[5,100,200,300,0]],metaFields:['arm'],metadata:Object.fromEntries(ids.map((s,i)=>[s,{arm:i%2?'b':'a'}]))};
  const st: Settings = {...settings,minDepth:100,groupField:'arm',groupA:'a',groupB:'b'};
  const proc = processDataset(study,st), at = (g: string) => proc.samples.flatMap((s,j)=>study.metadata[s].arm===g?[j]:[]);
  assert.deepEqual(leftOut(study,proc,st).map(x=>[x.sample,x.reads,x.reason]),[['s1',15,'below 100 reads'],['s5',0,'no reads']]);
  const found = (over: Partial<Settings>, d = study) => { const s = {...st,...over}, p = processDataset(d,s);
    return Object.fromEntries(dataChecks({dsAll:d,ds:d,proc:p,st:s,idxA:at('a'),idxB:at('b')}).map(c=>[c.id,c.level])); };
  assert.equal(found({}).samples,'warn');
  assert.equal(found({}).groups,'warn');
  assert.equal(found({minDepth:1e6}).samples,'stop');
  assert.equal(found({groupField:''},{...study,metaFields:[],metadata:{}}).metadata,'warn');
  // a study with only numbers: every age is a group of one sample, so the design formula is offered, and it is judged by whether it works
  const many = Array.from({length:10},(_,i)=>`p${i}`);
  const aged: Dataset = {...study,samples:many,counts:[many.map((_,i)=>900+i*7),many.map((_,i)=>800-i*5)],metaFields:['age','weight'],metadata:Object.fromEntries(many.map((s,i)=>[s,{age:String(20+3*i),weight:String(120+6*i)}]))};
  const groups = (design?: Partial<Settings['design']>) => { const s = {...st,groupField:'age',groupA:'20',groupB:'23',design:{enabled:!!design,main:'age',covariates:[],block:'',standardise:true,...design}} as Settings;
    return dataChecks({dsAll:aged,ds:aged,proc:processDataset(aged,s),st:s,idxA:[0],idxB:[1]}).find(c=>c.id==='groups')!; };
  assert.equal(groups().action,'Use a design formula');
  assert.deepEqual([groups({}).level,groups({}).title],['ok','A design formula tests age']);
  // the depth check says what the study design checks of the comparison say
  const deep: Dataset = {...study,counts:[[1000,2500,1000,2500,0],[1000,2500,1000,2500,0]]}, deepProc = processDataset(deep,st);
  const reads = (d: Dataset, p = deepProc) => dataChecks({dsAll:d,ds:d,proc:p,st,idxA:[0,2],idxB:[1,3]}).find(c=>c.id==='reads')!;
  assert.deepEqual([reads(deep).level,/^b has 2.5 times the reads per sample of a \(5,000 against 2,000/.test(reads(deep).detail)],['warn',true]);
  const even: Dataset = {...study,counts:[[1000,1500,1000,1500,0],[1000,1500,1000,1500,0]]};
  assert.equal(reads(even,processDataset(even,st)).level,'ok');
  assert.deepEqual([groups({covariates:['weight']}).level,/singular/.test(groups({covariates:['weight']}).detail)],['warn',true]);
  console.log('Data checks passed');
}

import { cooccurrence } from '../lib/methods/network';
import { metaAnalyse, harmonise, type StudyEffects } from '../lib/methods/meta';
import { buildContext } from '../../server/analysis';
for(const alpha of [NaN,Infinity,-1,0,1,2]) {
  assert.throws(()=>checkSettings({...settings,alpha}),/alpha/);
  assert.throws(()=>runDA(countData,idxA,idxB,alpha),/Alpha/);
}
assert.throws(()=>runDA(countData,idxA,[0,13]),/non-overlapping/);
assert.throws(()=>checkSettings({filters:[{kind:'range',field:'age',min:5,max:2}]}));
assert.throws(()=>buildContext({example:true,settings:{groupA:'A',groupB:'A'}}),/must differ/);
const savedState={madame:'session',version:1,dataset:relative,settings,snapshots:[{name:'A',settings,summary:'baseline'}]};
assert.equal(parseSession(JSON.stringify(savedState)).snapshots?.[0].name,'A');
for(const invalid of [{alpha:2},{groupA:'B'}, {minPrevalence:-1},{topN:2.5},{filters:[{}]},{design:{enabled:true}}]){
  const broken={...settings,...invalid};
  assert.throws(()=>parseSession(JSON.stringify({...savedState,settings:broken})));
  assert.throws(()=>parseSession(JSON.stringify({...savedState,snapshots:[{name:'A',settings:broken,summary:''}]})));
}
const networkOptions={minPrev:1,minAbs:0,alpha:0.05};
const net=cooccurrence(noCounts,idxA,{...networkOptions,method:'rho'});
assert.equal(net.nodes.length,3,'Retain taxa present below 0.005%');
assert.ok(net.edges.length>0 && net.edges.every(e=>Number.isNaN(e.q)));
assert.throws(()=>cooccurrence(noCounts,idxA,{...networkOptions,method:'sparcc'}),/original counts/);
const first:StudyEffects={study:'first',proc:rp,idxA,idxB,taxa:['Bacteroides'],effect:[1],se:[0.1],prevalence:[1],nA:12,nB:12};
const second={...first,study:'second'};
const pooled=metaAnalyse([first,second],'Genus','REML',2,.1);
assert.equal(pooled.length,1);
assert.equal(pooled[0].robust,null);
assert.equal(metaAnalyse([first,{...second,nB:1}],'Genus','REML',2,.1).length,0);
assert.deepEqual(harmonise([{...first,taxa:['Bacteroides','Bacteroides']},second],'Genus')[0].members,[null,0]);
console.log('Invalid settings, overlapping groups, session branches, rare features and meta-analysis passed');

import { detectLongitudinal } from '../lib/methods/longitudinal';
import { foldWarning } from '../lib/methods/ml';
import { exampleDataset } from '../data/example';
import { timecourseDataset } from '../data/timecourse';
assert.equal(detectLongitudinal(exampleDataset()).subject, undefined);
assert.equal(detectLongitudinal(timecourseDataset()).subject, 'subject');
assert.equal(foldWarning(labels, 5, ids), '');
assert.match(foldWarning(labels, 10, ids), /independent blocks/);
assert.match(foldWarning(labels, 3, ['']), /nonempty/);
const mixed = makeFolds([0,1,0,0,1,1],3,mulberry32(11),['a','a','b','c','d','e']);
assert.equal(mixed[0],mixed[1]);
assert.deepEqual(new Set(mixed.slice(2)),new Set([1,2]));
assert.deepEqual(alphaDiversity(noCounts).Observed,alphaDiversity(rp).Observed);
assert.equal(rp.counts[2][0],rp.rel[2][0]);
assert.throws(()=>parseSession(JSON.stringify({...session,settings:{...settings,groupField:'unknown'}})), /Missing metadata/);
console.log('Subject detection, mixed blocks and measurement checks passed');
import './workbench';
import './parsing';
import { layout3D } from '../features/network/layouts';
import './files';
import './statistics';
import './metaKnha';
import './references';
import './pages';
import './diversity';

// distances that are all equal carry no information: no R, no p, and no say in the omnibus test
{
  const flat=Array.from({length:8},(_,i)=>Array.from({length:8},(_,j)=>i===j?0:.5)), zero=flat.map(r=>r.map(()=>0));
  const real=flat.map((r,i)=>r.map((_,j)=>i===j?0:(i<4)===(j<4)?.2+.01*(i+j):.8-.01*(i+j)));
  const y=[0,0,0,0,1,1,1,1], labels=y.map(v=>v?'B':'A');
  for (const D of [flat,zero]) { const a=anosim(D,labels,99); assert.ok(Number.isNaN(a.R)&&Number.isNaN(a.p)); }
  const both=mirkat([real,flat],y,null,'D',99), one=mirkat([real],y,null,'D',99);
  assert.ok(Number.isNaN(both.kernels[1].p)&&Number.isNaN(both.kernels[1].R2));
  assert.equal(both.kernels[0].p,one.kernels[0].p);
  assert.ok(Number.isFinite(both.omnibusP)&&Number.isNaN(mirkat([zero,flat],y,null,'D',99).omnibusP));
}
console.log('Association tests without variation passed');

// the picture on the first page shows real shares: no mark is lost, and the wings are as long as the group means
{
  assert.deepEqual(shareOut([.5,.25],8),[4,2,2]); assert.deepEqual(shareOut([1/3,1/3],10).reduce((a,b)=>a+b),10); assert.deepEqual(shareOut([0,0],5),[0,0,5]);
  const shares=[[.6,.1],[.4,.3],[.1,.8],[.1,.6]], side:(0|1|null)[]=[0,0,1,1], marks=marksOf(shares,20), box={w:800,h:300};
  assert.equal(marks.length,80); for (let j=0;j<4;j++) assert.equal(marks.filter(m=>m.sample===j).length,20);
  const wings=wingsOf(shares,side,2); assert.deepEqual(wings.map(w=>w.taxon),[1,0]); assert.ok(Math.abs(wings[0].b-.7)<1e-12&&Math.abs(wings[0].a-.2)<1e-12);
  const at=mapPlace([[0,0],[1,0],[0,1],[1,1]],10,box); assert.ok(Math.abs(Math.hypot(at[0].x-at[1].x,at[0].y-at[1].y)-Math.hypot(at[0].x-at[2].x,at[0].y-at[2].y))<1e-9);
  for (const p of [columnsPlace(marks,4,20,box),coloniesPlace(marks,at,10,20),wingsPlace(marks,side,wings,200,20,box)]) {
    assert.equal(p.length,80); assert.ok(p.every(q=>[q.x,q.y,q.w,q.h].every(Number.isFinite))); assert.ok(p.every(q=>q.alpha===0||(q.x>=0&&q.x<=800&&q.y>=0&&q.y<=300)));
  }
  const w=wingsPlace(marks,side,wings,200,20,box), end=(t:number,s:number)=>Math.max(...w.filter((_,k)=>marks[k].taxon===t&&side[marks[k].sample]===s).map(p=>Math.abs(p.x-400)+p.w/2))-100;
  for (const [t,side2,mean] of [[1,1,.7],[0,0,.5],[0,1,.1],[1,0,.2]]) assert.ok(Math.abs(end(t,side2)-286*mean/.7)<2.5);
  for (const b of barsPlace(side,wings,200,20,box)) { const m=wings.find(v=>v.taxon===b.taxon)!; assert.ok(Math.abs(b.w-286*(b.side?m.b:m.a)/.7)<1e-9); }
  const same=mapPlace([[0,0],[0,0],[0,0]],10,box); assert.ok(Math.hypot(same[0].x-same[1].x,same[0].y-same[1].y)>5&&Math.hypot(same[1].x-same[2].x,same[1].y-same[2].y)>5);
}
console.log('Home picture passed');

// every colour of a palette is used once, so that two taxa never look the same
for (const [id,p] of Object.entries(PALETTES)) assert.equal(new Set(p.colors.map(c=>c.toLowerCase())).size,p.colors.length,`palette ${id} repeats a colour`);

// ---------- 3D views ----------
{
  const nodes = Array.from({ length: 12 }, (_, i) => ({ id: 'n' + i, size: 5 }));
  const edges = [0, 6].flatMap((s) => Array.from({ length: 5 }, (_, i) => ({ source: 'n' + s, target: 'n' + (s + i + 1) })));
  const p = layout3D(nodes, edges), far = (a: string, b: string) => Math.hypot(...p.get(a)!.map((v, k) => v - p.get(b)![k]));
  assert.deepEqual([...p], [...layout3D(nodes, edges)], 'the 3D layout is reproducible');
  assert.ok([...p.values()].every((q) => q.every(Number.isFinite) && Math.hypot(...q) <= 1 + 1e-9));
  assert.ok(far('n0', 'n1') < far('n0', 'n6'), 'connected nodes lie closer than separate parts');
  assert.equal(layout3D([], []).size, 0);
  assert.ok(layout3D([{ id: 'a', size: 1 }], []).get('a')!.every(Number.isFinite));
  // a third axis leaves the first two as they were
  const D = Array.from({ length: 9 }, (_, i) => Array.from({ length: 9 }, (_, j) => Math.abs(Math.sin(i * 3) - Math.sin(j * 3)) + (i === j ? 0 : 0.2)));
  const two = pcoa(D, 2), three = pcoa(D, 3);
  assert.deepEqual(two.coords, three.coords.map((c) => c.slice(0, 2)));
  assert.deepEqual(two.explained, three.explained.slice(0, 2));
}

// ---------- the agreement rule and rank aggregation ----------
{
  const p = (n: number) => ({ taxa: Array.from({ length: n }, (_, i) => 't' + i), samples: ['s'], lineage: Array.from({ length: n }, () => ['x']), rel: Array.from({ length: n }, () => [1]) }) as any;
  const rowsOf = (cells: [number, number][][]) => consensusRows(p(cells.length), TWO_GROUP_METHODS, Object.fromEntries(TWO_GROUP_METHODS.map((m, k) => [m.id, cells.map((c): MethodResult => ({ effect: c[k][0], p: c[k][1], q: c[k][1] }))])), 0.05, cells.map(() => 0), cells.map(() => 0));
  // two methods find an increase and the median effect is a decrease: both votes are counted, and the taxon is not called
  const [against, split, up, three, undefinedTest] = rowsOf([
    [[1, .01], [1, .01], [-2, .8], [-2, .8]], [[3, .01], [3, .01], [-1, .01], [-1, .01]], [[1, .01], [1, .01], [.5, .8], [-.1, .8]],
    [[1, .01], [1, .01], [2, .01], [-1, .01]], [[1, .01], [1, NaN], [1, .9], [1, .9]]]);
  assert.deepEqual([against.votes, against.nSig, against.call, against.consensusEffect], [{ up: 2, down: 0 }, 2, 'ns', -.5]);
  assert.ok(disputed(against, TWO_GROUP_METHODS) && Number.isNaN(voteThreshold(against, TWO_GROUP_METHODS, .05)));
  assert.deepEqual([split.votes, split.call, split.consensusEffect > 0], [{ up: 2, down: 2 }, 'ns', true]);
  assert.deepEqual([up.call, voteThreshold(up, TWO_GROUP_METHODS, .05)], ['up', .01]);
  assert.deepEqual([three.votes, three.call], [{ up: 3, down: 1 }, 'up']);
  assert.deepEqual([undefinedTest.votes, undefinedTest.call], [{ up: 1, down: 0 }, 'ns']);
  assert.equal(consensusCall({ up: 0, down: 2 }, -1, 2), 'down');
  // two methods that contradict each other are reported as such, also when there are only two
  const pair = TWO_GROUP_METHODS.slice(0, 2), [one] = consensusRows(p(1), pair, { clr_t: [{ effect: 2, p: .01, q: .01 }], wilcox: [{ effect: -1, p: .01, q: .01 }] }, 0.05, [0], [0]);
  assert.ok(one.call === 'ns' && disputed(one, pair));
  // 2 for and 2 against at 0.05: not called, although two alone would agree at a stricter cut-off
  const [late] = rowsOf([[[3, .001], [3, .001], [-1, .001], [-1, .02]]]);
  assert.ok(late.call === 'ns' && !(voteThreshold(late, TWO_GROUP_METHODS, .05) < .05));
  // Wilcoxon votes with the ranks it tests, not with the ratio of means that it reports: one large value in A does not turn it round
  const A = Array.from({ length: 12 }, (_, i) => (i ? 10 + i : 4000)), B = Array.from({ length: 12 }, (_, i) => 60 + i), fill = [...A, ...B].map((_, i) => 5000 + 37 * (i % 5));
  const samples = [...A, ...B].map((_, i) => 's' + i), counts = [[...A, ...B], fill, fill.map((v) => 9000 - v)], totals = samples.map((_, j) => counts.reduce((s, r) => s + r[j], 0));
  const [skewed] = runDA({ taxa: ['t', 'u', 'v'], samples, lineage: [['t'], ['u'], ['v']], counts, rel: counts.map((r) => r.map((v, j) => v / totals[j])), clr: counts.map((r) => r.map((v, j) => Math.log(v) - counts.reduce((s, x) => s + Math.log(x[j]), 0) / 3)), isRelative: true } as any, A.map((_, i) => i), B.map((_, i) => 12 + i));
  assert.ok(skewed.methods.wilcox.effect < 0 && skewed.methods.wilcox.q < 0.05 && skewed.votes.down === 0 && skewed.votes.up >= 1, JSON.stringify(skewed));
  // equal evidence gives equal scores, and the order of the table does not matter
  assert.deepEqual(new Set(rowsOf(Array.from({ length: 4 }, () => TWO_GROUP_METHODS.map((): [number, number] => [1, .02]))).map((r) => r.rra)), new Set([1]));
  const rng = mulberry32(5), cells = Array.from({ length: 60 }, () => TWO_GROUP_METHODS.map((): [number, number] => [rng() - .5, Math.round(rng() * 12) / 12]));
  const order = cells.map((_, i) => i).sort((a, b) => (a * 37) % 60 - (b * 37) % 60), base = rowsOf(cells), moved = rowsOf(order.map((i) => cells[i]));
  order.forEach((i, k) => { for (const f of ['rra', 'rraQ', 'call', 'nSig', 'consensusEffect'] as const) assert.equal(moved[k][f], base[i][f], f); });
}
// ---------- what the values are ----------
{
  const chip = measured({ ...relative, isRelative: false, counts: [[10, 20, 30, 40], [40, 30, 20, 10], [1, 2, 3, 4]] } as any, 'intensities');
  const raw = processDataset(chip as any, { ...settings, normalisation: 'none' });
  assert.deepEqual([chip.isRelative, raw.measure, raw.norm[0][0]], [true, 'intensities', 10]);
  assert.doesNotThrow(() => checkSettings({ normalisation: 'none' }, chip));
  assert.throws(() => checkSettings({ normalisation: 'rarefy' }, chip));
  assert.throws(() => checkSettings({ normalisation: 'none' }, { isRelative: true }));
  assert.equal(measureOf({ isRelative: true, measure: 'counts' }), 'proportions');
}
