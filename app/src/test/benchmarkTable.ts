// Fixed sparse table. Compare timings on the same host and runtime in fresh Node processes.
// The digest covers numerical output, independent of timing and memory measurements.
import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { processDataset } from '../lib/core/process';
import { alphaDiversity, pcoa, distanceMatrix } from '../lib/stats/diversity';

const samples = Array.from({length:250}, (_,i) => 's'+i);
const features = Array.from({length:10_000}, (_,i) => 'f'+i);
const counts = features.map((_,i) => samples.map((_,j) =>
  (i*10207 + j*17 + i*j*11) % 101 < 91 ? 0 : (i+j)%25+1));
const start = performance.now();
const p = processDataset({
  samples, features, counts, taxonomy:{}, isRelative:false, metadata:{}, metaFields:[],
  name:'Synthetic table', source:'benchmark', notes:[]
}, {
  rank:'Genus', minDepth:0, minRelAbundance:0, minPrevalence:0, normalisation:'clr',
  groupField:'', groupA:'', groupB:'', alpha:0.05, topN:15
});
const alpha = alphaDiversity(p);
const elapsed = Math.round(performance.now()-start);
const distances = distanceMatrix(p,'Bray–Curtis');
const ordination = pcoa(distances);
const peak = process.resourceUsage().maxRSS;
assert.equal(p.samples.length,247);
assert.equal(p.taxa.length,9901);
const hash = createHash('sha256');
for (const row of p.clr) hash.update(JSON.stringify(row));
hash.update(JSON.stringify([alpha,distances,ordination]));
console.log({
  samples:p.samples.length, taxa:p.taxa.length, processingAndAlphaMs:elapsed,
  peakKiB:peak, sha256:hash.digest('hex')
});
