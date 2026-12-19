import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import { processDataset, groupsOf, rarefy } from '../lib/core/process';
import { runDA, TWO_GROUP_METHODS, voteThreshold } from '../lib/methods/da';
import { diagnostics, clrEvidence } from '../lib/core/diagnostics';
import { mulberry32, randPoisson } from '../lib/stats/stats';
import { makeArchive } from '../features/reproduce/archive';
import { unzipSync, strFromU8 } from 'fflate';
import type { Settings } from '../lib/core/types';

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
    assert.equal(voteThreshold(r,TWO_GROUP_METHODS)<0.05,r.call!=='ns');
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
assert.equal(voteThreshold({methods,consensusEffect:1},TWO_GROUP_METHODS),.08);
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
    assert.ok(check.warnings.some(x=>x.includes('subject')) && check.warnings.some(x=>x.includes('batch')));
    const hits=runDA(proc,idxA,idxB).filter(x=>x.call!=='ns');
    if(hits.length) runsWithHits++;
    const tp=Number(signal && hits.some(x=>x.index===0 && x.call==='up'));
    detected+=tp;
    meanFdp+=(hits.length-tp)/Math.max(1,hits.length);
  }
  console.log({signal,runs,runsWithHits,detected,meanFdp:meanFdp/runs});
  if (signal) assert.ok(detected>=18);
}
const start=performance.now();
const draws=rarefy(Array.from({length:10000},()=>Array(10).fill(100000)),1000);
assert.ok(draws[0].every((_,j)=>draws.reduce((sum,r)=>sum+r[j],0)===1000));
console.log('10k features x 10 samples at depth 1 billion, rarefy to 1000:', Math.round(performance.now()-start),'ms; process peak RSS KiB:',process.resourceUsage().maxRSS);
