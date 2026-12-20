import { strict as assert } from 'node:assert';
import { buildContext, differential, summary } from '../../server/analysis';
import { parseSession } from '../lib/io/session';
import { absoluteMatrix, computeLoad, numericFields } from '../lib/core/absolute';
import { randomForest } from '../lib/methods/rf';
import { mulberry32 } from '../lib/stats/stats';
import { runDesignDA } from '../lib/methods/designDA';
import { resolveDesign } from '../lib/core/design';

const input = {
  table: 'id\ts1\ts2\ts3\ts4\ts5\ts6\nx\t10\t15\t80\t85\t9\t60\ny\t90\t85\t20\t15\t91\t40\nz\t2\t2\t2\t2\t2\t2',
  metadata: 'id\tgroup\tsubject\tload\ns1\tA\tp1\t\ns2\tA\tp2\t\ns3\tB\tp1\t100\ns4\tB\tp2\t100\ns5\tA\tp3\t90\ns6\tB\tp3\t95',
  settings: {groupField:'group',groupA:'A',groupB:'B',minDepth:0}
};
const base = buildContext(input);
const withSettings = (settings: Partial<typeof base.st>) => buildContext({...input,settings:{...input.settings,...settings}});
for (const row of [2,20,21,25]) {
  const table = 'id\ts1\ts2\n'+Array.from({length:25},(_,j)=>'t'+(j+1)+'\t20\t'+(j+1===row?'oops':'3')).join('\n');
  assert.throws(()=>buildContext({table}),/s2/);
}
const absolute = {method:'load',loadField:'load',unit:'cells/g'} as const;
assert.deepEqual(computeLoad(base.ds,absolute),[NaN,NaN,100,100,90,95]);
const abs = withSettings({absolute,normalisation:'absolute'});
assert.deepEqual(abs.proc.samples,['s3','s4','s5','s6']);
assert.throws(()=>differential(abs),/at least two/);
assert.throws(()=>withSettings({absolute:{method:'load'},normalisation:'absolute'}));
assert.deepEqual(withSettings({removedFeatures:['x']}).proc.taxa,['y','z']);
assert.deepEqual(withSettings({minCount:30,minCountPrev:.5}).proc.taxa,['x','y']);
assert.deepEqual(summary(withSettings({excluded:['s3']})).samples,{imported:6,kept:5,dropped:['s3']});
const design = {enabled:true,main:'group',covariates:[],block:'subject',standardise:true};
const ctx = withSettings({design});
const model = resolveDesign(ctx.ds,ctx.proc,ctx.st);
assert.ok(model?.ok);
const browser = runDesignDA(ctx.proc,model.d,model.col,ctx.st.alpha);
const api = differential(ctx);
assert.deepEqual(api.methods.map(m=>m.id),['clr_lm','aldex_glm','linda']);
for (const r of browser) for (const {id} of api.methods) {
  const result = api.results.find(a=>a.taxon===r.taxon)!;
  assert.equal(result.methods[id].q, Number(r.methods[id].q.toPrecision(6)));
}
const session = {madame:'session',version:1,dataset:{...base.ds,counts:base.proc.rel,isRelative:false},settings:base.st};
assert.throws(()=>parseSession(JSON.stringify(session)),/fractional/i);
for (const seed of [1,2,3]) {
  const rnd = mulberry32(seed);
  const x = Array.from({length:40},()=> {
    const v=Array.from({length:15},()=>rnd()), sum=v.reduce((a,b)=>a+b);
    return v.map(t=>t/sum);
  });
  const y=x.map((_,i)=>i%2?'A':'B');
  const times = <T>(arr:T[]) => arr.flatMap(a=>Array<T>(6).fill(a));
  const blocks = times(x.map((_,i)=>String(i)));
  const fit = randomForest(times(x),times(y),{blocks,trees:150});
  assert.ok(fit.oobError>.2);
  assert.ok(fit.votes.every((v,i)=>v[0]===fit.votes[i-i%6][0] && v[1]===fit.votes[i-i%6][1]));
  assert.throws(()=>randomForest(x,y,{blocks:y.map(()=> '')}),/block/i);
}

// Quantitative profiling must not allocate one array entry per read.
assert.ok(numericFields(base.ds).includes('load'));
const qmp = absoluteMatrix([[1,1],[0,0]],[[1e9,1e9],[0,0]],[1e9,999999999],true,false);
assert.deepEqual(qmp,[[1e9,999999999],[0,0]]);
for(const value of ['0','-1',' ','Infinity','unavailable']) {
  const ds = {...base.ds, metadata:{...base.ds.metadata,s1:{load:value}}};
  assert.ok(Number.isNaN(computeLoad(ds,absolute)[0]));
}
for (const table of ['function\ts1\ts2\np1\t1\tbad','Genome\ts1 Count\ts2 Count\nx\t2\tbad',
  'clade_name\ts1\ts2\nk__Bacteria|s__X\t3\tbad']) {
  assert.throws(()=>buildContext({table}),/s2/);
}

console.log('Workbench regression tests passed');
