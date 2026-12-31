import { strict as assert } from 'node:assert';
import { mulberry32, randPoisson } from '../lib/stats/stats';
import { processDataset } from '../lib/core/process';
import { consensusCall, runDA } from '../lib/methods/da';

const runs=1000;
const samples=Array.from({length:24},(_,i)=>'s'+i);
const idxA=Array.from({length:12},(_,i)=>i),idxB=idxA.map(i=>i+12);
const features=Array.from({length:20},(_,i)=>'f'+i);
const settings={rank:'Genus', minPrevalence:0, minRelAbundance:0, minDepth:0, normalisation:'relative',
  groupField:'group',groupA:'A',groupB:'B',alpha:0.05,topN:15} as const;

for (const [s,scenario] of ['null','signal','sparse','depth','batch'].entries()) {
  const rng=mulberry32(804+s);
  const stats=[2,3,4].map(votes=>({votes,any:0,detected:0,fdp:0,fp:0}));
  for(let k=0;k<runs;k++){
    const counts=features.map((_,i)=>samples.map((_,j)=>{
      const b=j>=12;
      const mu=scenario==='sparse' && i>=10 ? 0.4 : 20;
      const shift=(scenario==='signal' && i===0 || scenario==='batch' && i<4) && b;
      return randPoisson(mu*(shift?4.5:1)*(scenario==='depth' && b?4:1),rng);
    }));
    const ds={samples,features,counts,taxonomy:{},metadata:{},metaFields:[],isRelative:false,notes:[],source:'test',name:'test'};
    const p=processDataset(ds,settings);
    const rows=runDA(p,idxA,idxB,settings.alpha);
    for(const result of stats) {
      const hits=rows.filter(r=>consensusCall(r.votes,r.consensusEffect,result.votes)!=='ns');
      const tp=Number(scenario==='signal' && hits.some(r=>r.taxon==='f0'&&r.consensusEffect>0));
      result.any+=Number(hits.length>0);
      result.detected+=tp;
      result.fp+=hits.length-tp;
      result.fdp+=(hits.length-tp)/Math.max(1,hits.length);
    }
  }
  for(const {votes,any,detected,fp,fdp} of stats){
    console.log(JSON.stringify({scenario,votes,runs,any,detected,fp,meanFdp:fdp/runs}));
    assert.ok(Number.isFinite(fdp));
    if(scenario==='signal' && votes===3) assert.ok(detected>=950 && fdp/runs<=.10,'Three-vote regression');
    // Regression limits for these fixed fixtures, not a guarantee of statistical error control.
    if(['null','sparse','depth'].includes(scenario)) assert.ok(any<=100,'Null regression');
    if(scenario==='signal' && votes===2) assert.ok(detected>=950 && fdp/runs<=.25,'Signal regression');
  }
}
