import { useTask, idOf } from '../../workers/useTask';
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { Figure, fmtPct, trunc, TAXON_COLORS } from '../../ui';
import { median } from '../../lib/stats/stats';
import { alphaDiversity } from '../../lib/stats/diversity';
import { download, toTsv } from '../../lib/io/export';
import { RANKS } from '../../lib/core/types';
import Krona from '../explore/Krona';

export default function SampleReport({ctx}:{ctx:Ctx}) {
  const {proc:p}=ctx;
  const [left,L]=useState(ctx.focused.samples), [right,R]=useState('');
  const [sun,show]=useState(false);
  const [rank,setRank]=useState(-1);
  const [limit,top]=useState(10);
  const n=p.samples.length;
  const a=Math.max(0,p.samples.indexOf(left));
  const b=p.samples.findIndex((s,j)=>j!==a && s===right);
  const other=b>=0?b:a===0&&n>1?1:0;
  const A=p.samples[a],B=p.samples[other];
  const alpha=useMemo(()=>alphaDiversity(p),[p]);
  const map = useTask('sampleMap', () => n>=3 && n<=200 ? {src:ctx.div.source('Bray–Curtis'),kind:'Bray–Curtis'} : null, String(idOf(p))).data;
  if(!n || !p.taxa.length) return <p className="card">No samples retained. Review Settings → Features.</p>;
  const level=rank<0 || rank>RANKS.indexOf(p.rank)?RANKS.indexOf(p.rank):rank;
  const group=new Map<string,{name:string; x:number; y:number; lineage:string; parent:string}>();
  p.lineage.forEach((path,i)=>{
    const lineage=path.slice(0,level+1).join(' › ');
    const r=group.get(lineage)??{name:level===RANKS.indexOf(p.rank)?p.taxa[i]:path[level],x:0,y:0,lineage,parent:path[0]};
    r.x+=p.rel[i][a]; r.y+=p.rel[i][other]; group.set(lineage,r);
  });
  const rows=[...group.values()].filter(r=>r.x||r.y).sort((u,v)=>v.x-u.x);
  const deltas=[...rows].sort((u,v)=>Math.abs(v.y-v.x)-Math.abs(u.y-u.x));
  const deltaMax=Math.max(.000001,Math.abs(deltas[0].y-deltas[0].x));
  const groups=[...new Set(rows.map(r=>r.parent))];
  const stats:[string,number[],(x:number)=>string][]=[
    ['Observed',alpha.Observed,String],['Shannon',alpha.Shannon,x=>x.toFixed(2)],['Simpson',alpha.Simpson,x=>x.toFixed(3)]
  ];
  if(!p.isRelative) stats.unshift(['Retained depth',p.depth,x=>x.toLocaleString()]);
  const select=(value:string,change:(s:string)=>void,label:string)=><label>{label} <select value={value} onChange={e=>change(e.target.value)}>{p.samples.map(s=><option disabled={label==='Sample B' && s===A} key={s}>{s}</option>)}</select></label>;
  const pick=(j:number)=>{if(j===other)R(A); L(p.samples[j]);};
  const exportRows=()=>download('sample-comparison.tsv',toTsv(['lineage','A '+A,'B '+B,'B minus A (pp)'],deltas.map(r=>[r.lineage,r.x,r.y,100*(r.y-r.x)])));
  const coord=(d:number)=>Math.max(1e-10,...(map?.coords.map(r=>Math.abs(r[d]))??[]));
  const scale=Math.max(coord(0),coord(1));
  return <>
    <section className="card">
      <h2>Sample report · {p.rank}</h2>
      <div className="row">{select(A,s=>pick(p.samples.indexOf(s)),'Sample A')}{n>1 && <>{select(B,R,'Sample B')}<button className="btn small" onClick={()=>pick(other)}>Swap samples</button></>}
        <button className="btn small" onClick={()=>show(!sun)}>{sun?'Hide':'Show'} taxonomy wheels</button></div>
      <p>Sample A · {ctx.sampleGroup(a)} · compared with the median of {n} retained samples. All shares use abundance remaining after filters.</p>
      <div className="review-grid">{stats.map(([label,series,format])=>{
        const mid=median(series),max=series.reduce((m,x)=>Math.max(m,x),1e-10);
        return <div key={label} className="stat"><span>{label}</span><b>{format(series[a])}</b>
          <svg viewBox="0 0 170 16" aria-hidden><rect y="4" width="170" height="8" rx="4" fill="var(--line)"/><rect y="4" width={170*series[a]/max} height="8" rx="4" fill="var(--teal)"/><path d={'M'+169*mid/max+' 0v16'} stroke="var(--ink)" strokeWidth="2"/></svg><span>Median {format(mid)}</span></div>;
      })}</div>
    </section>
    {sun && <Krona key={JSON.stringify([A,B])} ctx={ctx} pair={[A,B]}/>}
    <section className="card">
      <div className="row"><label>Roll up retained features <select value={level} onChange={e=>setRank(+e.target.value)}>{RANKS.slice(0,RANKS.indexOf(p.rank)+1).map((v,i)=><option key={v} value={i}>{ctx.ds.rankNames?.[i]??v}</option>)}</select></label>
        <label>Show <select value={limit} onChange={e=>top(+e.target.value)}>{[5,10,20].map(v=><option key={v}>{v}</option>)}</select></label></div>
      <Figure title={'Top features · '+A} name="sample_ranks" subtitle="Bar length shows share of the retained sample. Colour indicates the highest lineage level." onCsv={exportRows}>
        <svg viewBox={'0 0 740 '+(rows.slice(0,limit).length*27+6)} role="img" aria-label="Ranked relative abundance">
          {rows.slice(0,limit).map((r,i)=><g key={r.lineage} transform={'translate(0 '+(27*i+2)+')'}><title>{r.lineage} · {fmtPct(r.x)}</title>
            <text x="0" y="16" fontSize="13">{trunc(r.name,29)}</text><rect x="232" width={420*r.x/rows[0].x} height="19" rx="4" fill={TAXON_COLORS[groups.indexOf(r.parent)%TAXON_COLORS.length]}/><text x="666" y="16" fontSize="13">{fmtPct(r.x)}</text></g>)}
        </svg>
      </Figure>
      <div className="row">{groups.map((g,i)=><span key={g}><span style={{color:TAXON_COLORS[i%TAXON_COLORS.length]}}>●</span> {g}</span>)}</div>
    </section>
    {n>1 && <section className="card"><Figure title={B+' minus '+A} name="sample_deltas" onCsv={exportRows}
      subtitle={'Bray–Curtis dissimilarity '+(rows.reduce((s,r)=>s+Math.abs(r.x-r.y),0)/2).toFixed(3)+' · '+rows.filter(r=>r.x&&r.y).length+' shared · '+rows.filter(r=>!r.y).length+' only in A · '+rows.filter(r=>!r.x).length+' only in B. Percentage point differences are descriptive.'}>
      <svg viewBox={'0 0 740 '+(deltas.slice(0,limit).length*27+34)} role="img" aria-label="Differences in percentage points">
        <text x="226" y="14">← Higher in A</text><text x="550" y="14">Higher in B →</text>
        {deltas.slice(0,limit).map((r,i)=>{const d=r.y-r.x,w=208*Math.abs(d)/deltaMax;
          return <g key={r.lineage} transform={'translate(0 '+(i*27+24)+')'}><title>{r.lineage} · {fmtPct(r.x)} → {fmtPct(r.y)}</title>
            <text y="15" fontSize="13">{trunc(r.name,29)}</text><rect x={d<0?438-w:438} width={w} height="18" rx="3" fill={d<0?'var(--teal)':'var(--coral)'}/><path d="M438 -3v25" stroke="var(--muted)"/><text x="662" y="15" fontSize="13">{d>0?'+':''}{(100*d).toFixed(2)} pp</text></g>;
        })}
      </svg></Figure></section>}
    {map && <section className="card"><Figure title={'Sample similarity · '+p.rank} name="sample_map" subtitle="Bray–Curtis PCoA at the active analysis rank. Choose a point to change A. Nearby samples have similar profiles in this projection.">
      <svg viewBox="0 0 560 335" role="group" aria-label="Select sample A on the ordination">
        <path d="M20 155H540M280 8V302" stroke="var(--line)"/>
        {map.coords.map(([x,y],j)=><g key={j} transform={'translate('+(280+x/scale*143)+' '+(155-y/scale*143)+')'}>
          <circle r={j===a||j===other?8:5} fill={ctx.groupColor(ctx.sampleGroup(j))} stroke={j===a||j===other?'var(--ink)':'var(--panel)'} strokeWidth={j===a||j===other?2:1} role="button" aria-label={'Choose '+p.samples[j]} tabIndex={0} style={{cursor:'pointer'}} onClick={()=>pick(j)} onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();pick(j);}}}><title>{p.samples[j]} · {ctx.sampleGroup(j)}</title></circle>
          {(j===a||j===other)&&<text x="11" y="4" fontWeight="bold">{j===a?'A':'B'}</text>}</g>)}
        <text x="10" y="328">PCoA 1 · {fmtPct(map.explained[0])}   /   PCoA 2 · {fmtPct(map.explained[1])}</text>
      </svg></Figure><div className="row">{ctx.levels.map(g=><span key={g}><span style={{color:ctx.groupColor(g)}}>●</span> {g}</span>)}</div></section>}
    {n>200 && <p>Use Diversity for large-cohort ordination. This interactive overview supports up to 200 samples.</p>}
  </>;
}
