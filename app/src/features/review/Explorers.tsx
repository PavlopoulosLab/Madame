import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import type { NetworkOptions, Variant } from '../../lib/methods/explorers';
import { ASSOC_LABEL } from '../../lib/methods/network';
import { useTask, idOf } from '../../workers/useTask';
import { download, toTsv } from '../../lib/io/export';
import { fmtPct, fmtP, TaskProgress } from '../../ui';
import { mean } from '../../lib/stats/stats';


export function Robustness({ctx}:{ctx:Ctx}) {
  const {st,ds}=ctx;
  const [query,search]=useState(ctx.focused.taxa);
  const [axis,setAxis]=useState('prevalence');
  const [choice,setMetric]=useState('consensus');
  const metric=ds.isRelative && ['aldex','linda'].includes(choice)?'consensus':choice;
  const base={prevalence:st.minPrevalence,detection:st.minRelAbundance,depth:st.minDepth};
  const values=axis==='depth'?[0,500,1000,5000]:axis==='detection'?[0,.0001,.001,.005]:[.05,.1,.2,.3,.5];
  const field=axis as keyof typeof base;
  const variants:Variant[]=[...new Set([...values,base[field]])].sort((a,b)=>a-b).map(v=>({
    ...base,[axis]:v,label:(axis==='depth'?String(v):Number((100*v).toFixed(5))+'%')+(v===base[field]?' *':'')
  }));
  const task=useTask('robustness',()=>({ds,st,variants}),JSON.stringify([ctx.analysisKey,variants]),{auto:false});
  const result=task.data;
  const rows=useMemo(()=>{
    if(!result) return [];
    const maps=result.map(s=>new Map(s.rows.map(r=>[r.key,r])));
    const names=new Map(result.flatMap(s=>s.rows.map(r=>[r.key,r.taxon] as const)));
    return [...names].map(([key,name])=>{
      const cells=maps.map(m=>{
        const row=m.get(key);
        if(!row) return null;
        if(metric==='consensus') return row;
        const t=row.methods[metric];
        if(!Number.isFinite(t?.q)) return null;
        return {effect:t.effect,call:t.q<st.alpha && t.effect!==0 ? t.effect>0?'up':'down':'ns'};
      });
      const up=cells.filter(c=>c?.call==='up').length, down=cells.filter(c=>c?.call==='down').length;
      return {key,name,cells,up,down,support:Math.max(up,down)};
    }).sort((a,b)=>b.support-a.support || a.name.localeCompare(b.name));
  },[result,metric,st.alpha]);
  const shown=rows.filter(r=>r.name.toLowerCase().includes(query.toLowerCase()));
  const ready=!st.design?.enabled && st.groupA!==st.groupB && !!st.groupField;
  return <>
    <section className="card">
      <h2>Which findings survive a change in filtering?</h2>
      <p>Refit compatible browser methods for {ctx.contrast.title} at {st.rank} level. One threshold varies at a time. The active value has a star. Your settings stay unchanged.</p>
      <div className="row">
        <select aria-label="Vary filter" value={axis} onChange={e=>setAxis(e.target.value)}>
          <option value="prevalence">Minimum prevalence</option>
          <option value="detection">Detection threshold</option>
          {!ds.isRelative && <option value="depth">Minimum depth</option>}
        </select>
        <button className="btn primary" disabled={!ready} onClick={task.busy?task.cancel:task.run}>{task.busy?'Cancel':'Run sensitivity analysis'}</button>
      </div>
      {!ready && <p className="note">Select two independent groups in Settings. Designs with covariates or repeated measures require a separate analysis.</p>}
      {ds.isRelative && <p className="note">Only CLR Welch and Wilcoxon are available. Agreement requires both.</p>}
      {task.busy && <TaskProgress label="Refitting filters" progress={task.progress}/>}
      {task.error && <p role="alert">{task.error}</p>}
      <p className="small muted">Exploratory only. Correlated refits do not provide independent validation. Thresholds that leave fewer than two features or fewer than two samples per group are skipped.</p>
    </section>
    {result && <section className="card">
      <h2>Directional support</h2>
      <p>Arrows show calls at {st.alpha}. A dot means no call. A dash means filtered or unavailable. Support counts the more frequent direction across all valid runs, including runs where the feature disappears.</p>
      <div className="row">
        <input type="search" aria-label="Filter findings" placeholder="Find a taxon" value={query} onChange={e=>search(e.target.value)}/>
        <select value={metric} aria-label="Compare method" onChange={e=>setMetric(e.target.value)}>
          {Object.entries({consensus:'Consensus',clr_t:'CLR Welch',wilcox:'Wilcoxon',aldex:'ALDEx2-like',linda:'LinDA-like'}).filter(([v])=>!ds.isRelative || !['aldex','linda'].includes(v)).map(([v,t])=><option key={v} value={v}>{t}</option>)}
        </select>
        <button className="btn" onClick={()=>download('sensitivity.json',JSON.stringify({settings:st,axis,seed:11,result}))}>Export all refits</button>
      </div>
      <div className="scroll"><table className="data" data-nosort><thead><tr><th>Feature</th>{result.map(s=><th key={s.label}>{s.label}<br/>{s.valid?s.a+' / '+s.b+' samples':'Skipped'}<br/>{s.taxa} retained</th>)}<th>Support</th></tr></thead>
      <tbody>{shown.slice(0,200).map(r=><tr key={r.key}><td><button className="btn small" onClick={()=>ctx.toggle(r.name)} aria-pressed={ctx.selected.has(r.name)}>{r.name}</button></td>
        {r.cells.map((c,i)=><td key={i} style={{background:c?.call==='up'?'var(--coral-soft)':c?.call==='down'?'var(--teal-soft)':undefined}}>
          {c?(c.call==='up'?'↑ ':c.call==='down'?'↓ ':'· ')+c.effect.toFixed(2):'—'}</td>)}
        <td>{r.support}/{result.filter(s=>s.valid).length}{r.up*r.down>0?' · reversal':''}</td></tr>)}</tbody></table></div>
        <p>{shown.length} matching features · showing up to 200. Values are signed log2 effects at each setting.</p>
    </section>}
  </>;
}

export function Stability({ctx,samples,options}:{ctx:Ctx;samples:number[];options:NetworkOptions}) {
  const [runs,setRuns]=useState(25);
  const [cut,setCut]=useState(0);
  const task=useTask('stability',()=>({proc:ctx.proc,samples,options,runs}),JSON.stringify([idOf(ctx.proc),samples,options,runs]),{auto:false});
  const result=task.data;
  const edges=result?.edges.filter(e=>e.same/runs>=cut)??[];
  return <section className="card"><h2>Network stability</h2>
    <p>Resample independent samples with replacement and refit {ASSOC_LABEL[options.method]} at the current thresholds. Support is the fraction of all repeats recovering an original edge with the same sign. Missing nodes count as absent. This measures sensitivity, not causation or significance.</p>
    <div className="row"><select aria-label="Bootstrap repeats" value={runs} onChange={e=>setRuns(+e.target.value)}>{[25,50,100,200].map(n=><option key={n} value={n}>{n} repeats</option>)}</select>
    <button className="btn primary" disabled={samples.length<10} onClick={task.busy?task.cancel:task.run}>{task.busy?'Cancel':'Bootstrap network'}</button></div>
    {samples.length<10 && <p>At least 10 samples required for this screen.</p>}
    {task.busy && <TaskProgress label="Bootstrapping edges" progress={task.progress}/>}
    {task.error && <p role="alert">{task.error}</p>}
    {result && <>
      <div className="row"><label>Minimum support <select value={cut} onChange={e=>setCut(+e.target.value)}>{[0,.5,.75,.9].map(v=><option key={v} value={v}>{fmtPct(v)}</option>)}</select></label>
        <button className="btn" onClick={()=>download('edge-stability.tsv',toTsv(['source','target','association','same_sign','opposite_sign','same_module','repeats'],edges.map(e=>[e.source,e.target,e.weight,e.same/runs,e.opposite/runs,e.together/runs,runs])))}>Export edges</button>
        <button className="btn" onClick={()=>download('node-stability.tsv',toTsv(['feature','present','mean_degree','hub_fraction'],result.nodes.map(n=>[n.id,n.present/runs,n.totalDegree/runs,n.hub/runs])))}>Export nodes</button></div>
      <p>{edges.length} of {result.edges.length} original edges meet the threshold. Showing up to 100. Same module measures co-membership in the positive-edge partition.</p>
      <div className="scroll"><table className="data"><thead><tr><th>Pair</th><th>Weight</th><th>Same sign</th><th>Opposite</th><th>Same module</th></tr></thead><tbody>
      {edges.slice(0,100).map((e,i)=><tr key={i}><td>{e.source} · {e.target}</td><td>{e.weight.toFixed(2)}</td><td><meter value={e.same/runs} aria-label="Support"/> {fmtPct(e.same/runs)}</td><td>{fmtPct(e.opposite/runs)}</td><td>{fmtPct(e.together/runs)}</td></tr>)}</tbody></table></div>
      <h3>Most frequent hubs</h3><p>Positive degree in the top tenth by degree, including ties. Seed 753.</p>
      <div className="row">{result.nodes.filter(n=>n.hub).slice(0,10).map(n=><button className="btn small" key={n.id} onClick={()=>ctx.toggle(n.id)}>{n.id} · {fmtPct(n.hub/runs)}</button>)}</div>
    </>}
  </section>;
}
