import type { Dataset, Processed, Settings } from '../core/types';
import { groupsOf, processDataset } from '../core/process';
import { runDA } from './da';
import { cooccurrence, type Assoc } from './network';
import { mean, mulberry32, tTwoSided } from '../stats/stats';
import { reportProgress, subProgress } from '../progress';

export type Variant = { label: string; prevalence: number; detection: number; depth: number };
export function robustness({ds, st, variants}: {ds: Dataset; st: Settings; variants: Variant[]}) {
  if (st.design?.enabled || st.groupA === st.groupB || !st.groupField) throw Error('Choose an independent two-group comparison.');
  return variants.map((v,i) => {
    const p = processDataset(ds,{...st,minPrevalence:v.prevalence,minRelAbundance:v.detection,minDepth:v.depth,normalisation:'relative'});
    const groups = groupsOf(ds,p.samples,st.groupField);
    const a=groups.get(st.groupA) ?? [], b=groups.get(st.groupB) ?? [];
    const valid = a.length>=2 && b.length>=2 && p.taxa.length>=2;
    const rows = valid ? subProgress(i/variants.length,(i+1)/variants.length,()=>runDA(p,a,b,st.alpha,11)) : [];
    reportProgress((i+1)/variants.length);
    return { ...v, a:a.length, b:b.length, valid, taxa:p.taxa.length, rows:rows.map(r=>({
      key:JSON.stringify(r.lineage), taxon:r.taxon, effect:r.consensusEffect, call:r.call, votes:r.nSig, methods:r.methods
    })) };
  });
}

export type NetworkOptions = {method:Assoc; alpha:number; minAbs:number; minPrev:number};
const edgeKey = (e:{source:string;target:string}) => JSON.stringify([e.source,e.target].sort());
export function stability({proc, samples, options, runs}: {proc:Processed; samples:number[]; options:NetworkOptions; runs:number}) {
  if (samples.length<10 || runs<1) throw Error('Use at least ten independent samples.');
  if (new Set(proc.taxa).size !== proc.taxa.length) throw Error('Resolve duplicate feature labels before comparing edges.');
  const rng=mulberry32(753);
  const base=cooccurrence(proc,samples,options);
  const edges=base.edges.map(e=>({...e,same:0,opposite:0,together:0}));
  const nodes=base.nodes.map(n=>({...n,present:0,totalDegree:0,hub:0}));
  const lookup = new Map(edges.map(e=>[edgeKey(e),e]));
  for(let i=0;i<runs;i++){
    const draw=samples.map(()=>samples[Math.floor(rng()*samples.length)]);
    const net=cooccurrence(proc,draw,options);
    const byId=new Map(net.nodes.map(n=>[n.id,n]));
    const threshold=net.nodes.map(n=>n.degree).sort((a,b)=>b-a)[Math.max(0,Math.ceil(net.nodes.length/10)-1)];
    for(const node of nodes){
      const n=byId.get(node.id);
      if(!n) continue;
      node.present++;
      node.totalDegree+=n.degree;
      if(n.degree>0 && n.degree>=threshold) node.hub++;
    }
    for(const e of edges){
      const a=byId.get(e.source), b=byId.get(e.target);
      if(a && b && a.module>=0 && a.module===b.module) e.together++;
    }
    for(const e of net.edges){
      const hit=lookup.get(edgeKey(e));
      if(hit) Math.sign(e.weight)===Math.sign(hit.weight) ? hit.same++ : hit.opposite++;
    }
    reportProgress((i+1)/runs);
  }
  return {runs,edges:edges.sort((a,b)=>b.same-a.same),nodes:nodes.sort((a,b)=>b.hub-a.hub)};
}

export function calibration(pred:number[], y:number[]) {
  if (!pred.length || pred.length!==y.length || pred.some((p,i)=>!Number.isFinite(p)||p<0||p>1||![0,1].includes(y[i]))) return null;
  const bins=Array.from({length:10},(_,k)=>{
    const ids=pred.map((_,i)=>i).filter(i=>Math.min(9,Math.floor(pred[i]*10))===k);
    return {k,n:ids.length,prob:mean(ids.map(i=>pred[i])),rate:mean(ids.map(i=>y[i]))};
  }).filter(b=>b.n);
  const prevalence=mean(y);
  return {bins,brier:mean(pred.map((p,i)=>(p-y[i])**2)),baseline:prevalence*(1-prevalence)};
}

export function predictionInterval(f:{k:number;est:number;se:number;tau2:number}) {
  if(f.k<3 || ![f.est,f.se,f.tau2].every(Number.isFinite)) return null;
  let l=0,h=16;
  for(let i=0;i<42;i++){
    const m=(l+h)/2;
    if(tTwoSided(m,f.k-2)>.05) l=m; else h=m;
  }
  const w=h*Math.sqrt(f.tau2+f.se**2);
  return [f.est-w,f.est+w];
}
