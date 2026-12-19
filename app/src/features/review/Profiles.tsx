import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { fmtPct, fmtP, Figure } from '../../ui';
import { download, toTsv } from '../../lib/io/export';
import { clrEvidence, diagnostics } from '../../lib/core/diagnostics';
import { mean, variance, tTwoSided, bh } from '../../lib/stats/stats';
import { calibration, predictionInterval } from '../../lib/methods/explorers';
import type { MetaRow } from '../../lib/methods/meta';

export function Taxon({ctx}:{ctx:Ctx}) {
  const {proc:p,ds,selected}=ctx;
  const [query,search]=useState('');
  const [choice,choose]=useState(ctx.focused.taxa);
  const [time,setTime]=useState('');
  const hits=p.taxa.filter(t=>t.toLowerCase().includes(query.toLowerCase()));
  const name=hits.includes(choice)?choice:hits.find(t=>selected.has(t))??hits[0];
  const i=p.taxa.indexOf(name);
  const links=useMemo(()=>{
    if(i<0 || p.samples.length<4) return [];
    const x=p.clr[i], mx=mean(x), sx=variance(x);
    if(!sx) return [];
    const all=p.clr.flatMap((y,k)=>{
      if(k===i || !variance(y)) return [];
      const my=mean(y);
      const r=Math.max(-1,Math.min(1,x.reduce((s,v,j)=>s+(v-mx)*(y[j]-my),0)/((x.length-1)*Math.sqrt(sx*variance(y)))));
      return [{name:p.taxa[k],r,p:tTwoSided(r*Math.sqrt((x.length-2)/Math.max(1e-12,1-r*r)),x.length-2)}];
    });
    const q=bh(all.map(t=>t.p));
    return all.map((t,k)=>({...t,q:q[k]})).sort((a,b)=>Math.abs(b.r)-Math.abs(a.r)).slice(0,8);
  },[p,i]);
  const da=ctx.da?.find(r=>r.index===i);
  const review=useMemo(()=>diagnostics(ctx),[p,ds,ctx.st,ctx.idxA,ctx.idxB,ctx.design]);
  const ci=da && !ctx.st.design?.enabled ? clrEvidence(ctx.idxA.map(j=>p.clr[i][j]),ctx.idxB.map(j=>p.clr[i][j])) : null;
  const data=p.samples.map((s,j)=>({s,j,v:p.rel[i]?.[j]??0,group:ctx.sampleGroup(j),time:ds.metadata[s]?.[time]??''}))
    .sort((a,b)=>time?a.time.localeCompare(b.time,undefined,{numeric:true}):b.v-a.v);
  const scale=data.reduce((m,r)=>Math.max(m,r.v),1e-12);
  return <>
    <section className="card"><h2>Taxon explorer</h2>
      <div className="row"><input type="search" value={query} aria-label="Search taxon" placeholder="Search features" onChange={e=>{search(e.target.value);choose('');}}/>
      <select aria-label="Profile feature" value={name??''} onChange={e=>choose(e.target.value)}>{hits.map((t,k)=><option key={k}>{t}</option>)}</select>
      {name && <button className="btn" aria-pressed={selected.has(name)} onClick={()=>ctx.toggle(name)}>{selected.has(name)?'Remove selection':'Select feature'}</button>}</div>
      <div className="row">{[...selected].filter(t=>p.taxa.includes(t)).slice(0,10).map(t=><button key={t} className="btn small" onClick={()=>{search('');choose(t);}}>{t}</button>)}</div>
      {i<0?<p>No retained feature matches.</p>:<>
        <h3>{name}</h3><p>{p.lineage[i].join(' › ')}</p>
        <div className="grid3">{[...ctx.groups].map(([g,idx])=><div key={g} className="stat"><span>{g} · n = {idx.length}</span><b>{fmtPct(mean(idx.map(j=>p.rel[i][j])))}</b><span>Mean abundance · {fmtPct(idx.filter(j=>p.rel[i][j]>0).length/idx.length)} present</span></div>)}</div>
        <p>External searches send this label to the chosen service.</p>
        <div className="row">{Object.entries({'NCBI Taxonomy':'https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?name=','PubMed':'https://pubmed.ncbi.nlm.nih.gov/?term=','BacDive':'https://bacdive.dsmz.de/search?search='}).map(([label,url])=><a key={label} target="_blank" rel="noreferrer" href={url+encodeURIComponent(name)}>{label} ↗</a>)}</div>
      </>}
    </section>
    {i>=0 && <>
    <section className="card"><Figure name="feature_profile" title={name+' by sample'} subtitle="Relative abundance. Each bar is a retained sample. Colour indicates group."
      tools={<select value={time} aria-label="Order samples by" onChange={e=>setTime(e.target.value)}><option value="">By abundance</option>{ds.metaFields.map(f=><option key={f}>{f}</option>)}</select>}
      onCsv={()=>download('profile.tsv',toTsv(['sample','group',time||'order_field',name],data.map(r=>[r.s,r.group,r.time,r.v])))}>
      <svg viewBox="0 0 760 170" role="img" aria-label={'Sample abundances for '+name}><text x="0" y="13">{fmtPct(scale)}</text>
      {data.map((r,j)=><rect key={r.s} x={j*755/data.length} y={155-130*r.v/scale} width={730/data.length} height={130*r.v/scale} fill={ctx.groupColor(r.group)}><title>{r.s} · {r.group} · {r.time} · {fmtPct(r.v)}</title></rect>)}</svg>
    </Figure>
    <details><summary>Inspect samples and exclude from all views</summary><div className="scroll"><table className="data"><thead><tr><th>Sample</th><th>Group</th><th>{time}</th><th>Abundance</th><th>Action</th></tr></thead><tbody>
    {data.slice(0,200).map(r=><tr key={r.s}><td>{r.s}</td><td>{r.group}</td><td>{r.time}</td><td>{fmtPct(r.v)}</td><td><button className="btn small" onClick={()=>ctx.setSt({excluded:[...ctx.st.excluded??[],r.s]})}>Exclude {r.s}</button></td></tr>)}</tbody></table></div></details></section>
    <section className="card"><h2>Method agreement · {ctx.contrast.title}</h2>
       {da?<><p>{ctx.methods.length>1 ? 'Exploratory vote · '+da.nSig+'/'+ctx.methods.length+' · '+da.call : 'Single model. Agreement cannot be assessed.'}</p>
      {ci && <p>Pointwise 95% CLR interval in log₂ units · {ci.lower.toFixed(2)} to {ci.upper.toFixed(2)}. Leave-one-out direction stability · {ci.stability===null?'undefined':fmtPct(ci.stability)}. Assumes independent observations.</p>}
      {review.warnings.length>0 && <details><summary>Review {review.warnings.length} study design warnings</summary><ul>{review.warnings.map(w=><li key={w}>{w}</li>)}</ul></details>}
      <table className="data"><thead><tr><th>Method</th><th>Signed effect</th><th>Adjusted p</th></tr></thead><tbody>{Object.entries(da.methods).map(([m,t])=><tr key={m}><td>{ctx.methods.find(def=>def.id===m)?.name??m}</td><td>{Number.isFinite(t.effect)?t.effect.toFixed(3):'Unavailable'}</td><td>{fmtP(t.q)}</td></tr>)}</tbody></table></>:<p>No current contrast results.</p>}
      <div className="row">
        {!ctx.st.design?.enabled && <button className="btn small" onClick={()=>{ctx.focus('taxa',name);ctx.goto('robustness')}}>Check filter sensitivity</button>}
        <button className="btn small" onClick={()=>ctx.goto('meta')}>Compare studies</button>
      </div>
      <h3>Strongest CLR neighbours</h3><p>Pairwise Pearson correlations across all retained samples. Adjustment covers this profile only. Associations do not imply interactions.</p>
      <div className="row">{links.map(t=><button key={t.name} className="btn small" onClick={()=>{search('');choose(t.name);}}>{t.name} · r {t.r.toFixed(2)} · q {fmtP(t.q)}</button>)}</div>
    </section></>}
  </>;
}

export function Calibration({pred,y}:{pred:number[];y:number[]}) {
  const c=calibration(pred,y);
  if(!c) return <p>Calibration needs finite held-out probabilities for both classes.</p>;
  return <section className="card"><Figure title="Probability calibration" name="calibration"
    subtitle={'Brier score '+c.brier.toFixed(3)+' · constant prevalence baseline '+c.baseline.toFixed(3)+'. Lower is better. Each circle represents a nonempty tenth of out-of-fold predictions. Small bins are uncertain.'}
    onCsv={()=>download('calibration.tsv',toTsv(['bin_start','n','predicted','observed'],c.bins.map(b=>[b.k/10,b.n,b.prob,b.rate])))}>
    <svg viewBox="0 0 440 250" role="img" aria-label="Observed vs predicted probability">
      <path d="M75 15V210H395M75 210L395 15" stroke="var(--muted)" strokeDasharray="5 4" fill="none"/>
      <text x="76" y="228">0</text><text x="390" y="228">1</text><text x="54" y="20">1</text>
      <text x="175" y="244">Predicted probability</text><text transform="translate(40 160) rotate(-90)">Observed fraction</text>
      {c.bins.map(b=><circle key={b.k} cx={75+b.prob*320} cy={210-b.rate*195} r={4+Math.sqrt(b.n/pred.length)*12} fill="var(--teal)" fillOpacity=".8"><title>{b.n} samples · {fmtPct(b.prob)} predicted · {fmtPct(b.rate)} observed</title></circle>)}
    </svg></Figure></section>;
}

export function Replication({rows,names,pick}:{rows:MetaRow[];names:string[];pick:(s:string)=>void}) {
  const [filter,set]=useState('');
  const summary=rows.map(r=>{
    const support=r.perStudy.filter(v=>v && Math.sign(v.effect)===Math.sign(r.fit.est) && v.effect!==0).length;
    const pi=predictionInterval(r.fit);
    return {r,support,pi};
  });
  return <section className="card"><h2>Cross-study replication</h2>
    <p>Direction agreement uses studies with estimates, regardless of significance. Verify that group B means the same thing in each cohort. Dashes indicate missing estimates. The approximate 95% prediction interval uses a t distribution with k − 2 degrees of freedom and is unstable with few cohorts.</p>
    <div className="row"><input type="search" placeholder="Filter taxa" aria-label="Filter replication" value={filter} onChange={e=>set(e.target.value)}/>
      <button className="btn" onClick={()=>download('replication.tsv',toTsv(['feature','aliases',...names,'agree','available','I2','pooled_q','lower_PI','upper_PI'],summary.map(({r,support,pi})=>[r.taxon,r.labels.join(' | '),...r.perStudy.map(v=>v?.effect??'NA'),support,r.k,r.fit.I2,r.q,...(pi??['NA','NA'])])))}>Export replication</button></div>
    <div className="scroll"><table className="data"><thead><tr><th>Taxon</th>{names.map((n,i)=><th key={i}>{n}</th>)}<th>Agree</th><th>I²</th><th>Pooled q</th><th>Prediction interval</th></tr></thead><tbody>
    {summary.filter(({r})=>r.taxon.toLowerCase().includes(filter.toLowerCase())).slice(0,100).map(({r,support,pi})=><tr key={r.taxon}>
      <td><button className="btn small" title={r.labels.join(' · ')} onClick={()=>pick(r.taxon)}>{r.taxon}</button></td>
      {r.perStudy.map((v,i)=><td key={i}>{v?(v.effect>0?'↑ ':v.effect<0?'↓ ':'')+v.effect.toFixed(2):'—'}</td>)}
      <td>{support}/{r.k}</td><td>{r.fit.I2.toFixed(1)}%</td><td>{fmtP(r.q)}</td><td>{pi?pi.map(x=>x.toFixed(2)).join(' to '):'Need ≥3'}</td></tr>)}</tbody></table></div><p>First 100 matches. Choose a taxon to update its forest plot.</p></section>;
}
