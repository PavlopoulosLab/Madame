// One scenario per Node process. Generation and checksums are outside the timed phases.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { processDataset } from '../lib/core/process';
import { alphaDiversity } from '../lib/stats/diversity';
import { mulberry32 } from '../lib/stats/stats';

const [n,f] = process.argv.slice(2).map(Number);
assert.ok([n,f].every(x=>Number.isSafeInteger(x)&&x>0));
const rng = mulberry32(20261220);
const samples = Array.from({length:n},(_,i)=>'s'+i);
const features = Array.from({length:f},(_,i)=>'f'+i);
let nonzero = 0;
const counts = features.map(()=>samples.map(()=>{
  if (rng()<0.95) return 0;
  nonzero++;
  return 1+Math.floor(rng()*100);
}));
const start = performance.now();
const proc = processDataset({samples,features,counts,taxonomy:{},metadata:{},metaFields:[],
  name:'Synthetic metagenome',source:'benchmark',notes:[],isRelative:false},
  {rank:'Species',minDepth:0,minRelAbundance:0,minPrevalence:0.01,normalisation:'clr',
    groupField:'',groupA:'',groupB:'',alpha:0.05,topN:15});
const mid = performance.now();
const alpha = alphaDiversity(proc);
const end = performance.now();
const peakKiB = process.resourceUsage().maxRSS;
assert.equal(proc.samples.length,n);
assert.equal(proc.taxa.length,f);
const sums = new Float64Array(n), centred = new Float64Array(n);
const hash = createHash('sha256');
for (let i=0;i<f;i++) {
  for (let j=0;j<n;j++) {
    sums[j] += proc.rel[i][j];
    centred[j] += proc.clr[i][j];
  }
  hash.update(new Uint8Array(Float64Array.from(proc.clr[i]).buffer));
}
assert.ok(sums.every(x=>Math.abs(x-1)<1e-8));
assert.ok(centred.every(x=>Math.abs(x)<1e-6));
hash.update(JSON.stringify(alpha));
console.log(JSON.stringify({node:process.version,n,f,nonzero,processingMs:Math.round(mid-start),
  alphaMs:Math.round(end-mid),peakKiB,sha256:hash.digest('hex')}));
