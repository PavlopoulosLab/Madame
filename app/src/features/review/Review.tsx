import {useState,useEffect,useRef} from 'react';
import {TABS, matchesTool} from '../../app/navigation';
import type {Ctx} from '../../app/context';
import {RANKS,type Settings} from '../../lib/core/types';
import {download,toTsv} from '../../lib/io/export';

export function Metadata({ctx:c}:{ctx:Ctx}){
 const d=c.dsAll;
 const [key,pick]=useState(''),[name,setName]=useState(''),[lower,fold]=useState(false),[missing,mark]=useState(''),[changes,set]=useState<Record<string,string>>({});
 const [page,showPage]=useState(0);
 const size=100;
 const field=d.metaFields.includes(key)?key:d.metaFields[0];
 const dest=name.trim()||field+'_clean';
 const valid=/^[a-zA-Z][\w.-]{0,62}$/.test(dest)&&!(dest in {})&&!d.metaFields.includes(dest);
 const rows=d.samples.map(s=>{
   const raw=d.metadata[s]?.[field]??'';
   const v=raw.trim()===missing.trim()?'':raw.trim();
   return [s,raw,Object.prototype.hasOwnProperty.call(changes,s)?changes[s]:lower?v.toLowerCase():v];
 });
 if(!field)return <p className="card">Load sample metadata first.</p>;
 return <section className="card review"><h2>Metadata quality</h2>
 <p>All {rows.length} samples before filtering. Blanks count as missing. Select a field to preview trimmed values.</p>
 <table className="data"><thead><tr><th>Field</th><th>Missing</th><th>Distinct nonblank</th></tr></thead><tbody>{d.metaFields.map(f=>{
 const values=d.samples.map(s=>d.metadata[s]?.[f]?.trim()).filter(Boolean);
 return <tr key={f}><td><button aria-pressed={field===f} onClick={()=>{pick(f);set({});setName('');showPage(0)}}>{f}</button></td><td>{rows.length-values.length}</td><td>{new Set(values).size}</td></tr>
 })}</tbody></table>
 <h3>Harmonize {field}</h3>
 <label>New field <input placeholder={dest} value={name} onChange={e=>setName(e.target.value)}/></label>
 <label>Missing marker <input value={missing} onChange={e=>mark(e.target.value)}/></label>
 <label><input type="checkbox" checked={lower} onChange={e=>fold(e.target.checked)}/> Lowercase</label>
 <p>{rows.filter(([,a,b])=>a!==b).length} changed. Manual edits override rules. Adding a field preserves originals and clears review history and figures.</p>
 <button disabled={!valid} onClick={()=>{
 const metadata={...d.metadata};
 for(const [s,,v] of rows)Object.defineProperty(metadata,s,{value:{...d.metadata[s],[dest]:v},enumerable:true,configurable:true,writable:true});
 c.patchDataset({...d,metadata,metaFields:[...d.metaFields,dest]});
 }}>Add {dest}</button> <button onClick={()=>download('metadata.tsv',toTsv(['Sample',field,dest],rows))}>Download preview</button>
 {!valid&&<p>Choose an unused field starting with a letter.</p>}
 {rows.length>size && <div role="group" aria-label="Metadata pages">
   <button disabled={!page} onClick={()=>showPage(page-1)}>Previous</button>
   <span role="status">{page*size+1} to {Math.min(rows.length,(page+1)*size)} of {rows.length}</span>
   <button disabled={(page+1)*size>=rows.length} onClick={()=>showPage(page+1)}>Next</button>
 </div>}
 <div style={{maxHeight:400,overflow:'auto'}}><table className="data"><thead><tr><th>Sample</th><th>Original</th><th>Preview</th></tr></thead><tbody>{rows.slice(page*size,(page+1)*size).map(([s,a,b])=><tr key={s}><td>{s}</td><td>{a}</td><td><input aria-label={'Value for '+s} value={b} onChange={e=>set({...changes,[s]:e.target.value})}/></td></tr>)}</tbody></table></div></section>
}

export function Quick({ctx:c}:{ctx:Ctx}){
 const ref=useRef<HTMLDialogElement>(null);
 const [q,set]=useState('');
 const [pins,pin]=useState<string[]>(()=>{try{const a=JSON.parse(localStorage.getItem('madame.tools')||'[]');return Array.isArray(a)?a:[]}catch{return []}});
 useEffect(()=>{function key(e:KeyboardEvent){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();ref.current?.showModal()}}window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)},[]);
 const match=(s:string)=>s.toLowerCase().includes(q.trim().toLowerCase());
 return <><button className="work-toggle quick-find" onClick={()=>ref.current?.showModal()} title="⌘ K or Ctrl K">Find</button>
 <dialog className="review" ref={ref} aria-label="Find in workspace"><button onClick={()=>ref.current?.close()}>Close</button>
 <input autoFocus aria-label="Find" placeholder="Tools, samples or taxa" value={q} onChange={e=>set(e.target.value)}/>
 {q.trim()&&(['samples','taxa'] as const).map(k=><div key={k}>{c.proc[k].filter(match).slice(0,6).map(x=><button key={x} onClick={()=>{ref.current?.close();c.focus(k,x);c.goto(k==='samples'?'samples':'taxon')}}>{k} · {x}</button>)}</div>)}
 {TABS.filter(t=>matchesTool(t.id,q)).sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))).map(t=><div key={t.id}><button aria-label={'Favourite '+t.label} aria-pressed={pins.includes(t.id)} onClick={()=>{const a=pins.includes(t.id)?pins.filter(x=>x!==t.id):[...pins,t.id];pin(a);try{localStorage.setItem('madame.tools',JSON.stringify(a))}catch{ /* session only */ }}}>{pins.includes(t.id)?'★':'☆'}</button><button onClick={()=>{ref.current?.close();c.goto(t.id)}}>{t.label}</button></div>)}</dialog></>
}

export type { SavedBranch as Snapshot } from '../../lib/io/session';
export function Workflow({ctx:c}:{ctx:Ctx}){
 const [name,set]=useState(''),[error,warn]=useState('');
 const s=c.st, {rank,minDepth,minPrevalence,minRelAbundance,alpha}=s;
 const recipe={rank,minDepth,minPrevalence,minRelAbundance,alpha};
 const summary=c.proc.samples.length+' retained samples, '+c.proc.taxa.length+' features at '+rank+' rank. '+(s.design?.enabled ? (c.design ? c.design.label+' (model n = '+c.design.d.samples.length+')' : 'Design unavailable') : (s.groupField && s.groupA!==s.groupB ? c.contrast.title+' (group sizes '+c.idxB.length+' and '+c.idxA.length+')' : 'No group contrast'))+'.';
 const draft='## Methods\n\nWe used MADAME with '+(c.proc.isRelative?'relative input (depth filter unavailable)':'minimum depth '+minDepth)+', prevalence '+minPrevalence+' and relative abundance threshold '+minRelAbundance+'.\n\n## Analysis scope\n\n'+summary;
 const version=JSON.stringify([c.analysisKey,s,c.dsAll.name]);
 const [source,stamp]=useState(version);
 const [text,write]=useState(draft);
 const outdated=version!==source;
 return <section className="card review"><h2>Workflow review</h2>
 <h3>1 · Aggregate and filter</h3>
 <label>Rank <select value={rank} onChange={e=>c.setSt({rank:e.target.value as Settings['rank']})}>{RANKS.map(r=><option key={r}>{r}</option>)}</select></label>
 {(['minDepth','minPrevalence','minRelAbundance','alpha'] as const).map((k,i)=><label key={k}>{['Depth','Prevalence','Detection','FDR'][i]} <input type="number" disabled={i===0 && c.proc.isRelative} step={i?0.001:1} min={i===3?0.000001:0} max={i===3?0.999999:i?1:1e9} value={s[k]} onChange={e=>{if(e.target.value&&e.target.validity.rangeOverflow===false&&!e.target.validity.rangeUnderflow&&(i||Number.isInteger(+e.target.value)))c.setSt({[k]:+e.target.value})}}/></label>)}
 <p>Recipes transfer only these five controls. {c.proc.isRelative && 'Depth is ignored for relative inputs.'}</p><button onClick={()=>download('recipe.json',JSON.stringify(recipe))}>Save recipe</button>
 <label> Load recipe <input type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{
 if(f.size>4096)throw Error();
 const {rank,minDepth,minPrevalence,minRelAbundance,alpha}=JSON.parse(await f.text());
 if(!RANKS.includes(rank)||!Number.isInteger(minDepth)||minDepth<0||minDepth>1e9||![alpha,minPrevalence,minRelAbundance].every(x=>Number.isFinite(x)&&x>=0&&x<=1)||alpha<0.000001||alpha>=1)throw Error();
 c.setSt({rank,minDepth,minPrevalence,minRelAbundance,alpha});warn('');
 }catch{warn('Invalid recipe. No changes applied.')}}}/></label>{error}
 <h3>2 · Review and compare</h3><p>{summary}</p>
 <button onClick={()=>c.goto('robustness')}>Check robustness</button>
 <input aria-label="Branch name" placeholder="Branch name" value={name} onChange={e=>set(e.target.value)}/>
 <button disabled={!name.trim()||c.snapshots.some(x=>x.name===name.trim())} onClick={()=>{c.saveSnapshot({name:name.trim(),settings:s,summary});set('')}}>Save branch</button>
 <p>The latest 20 branches for this dataset are included in saved sessions. Restoring settings reruns the analysis.</p>
 {c.snapshots.map(x=><p key={x.name}><button onClick={()=>c.restore(x.settings)}>Restore {x.name}</button> {x.summary} Changed settings · {Object.keys({...s,...x.settings}).filter(k=>JSON.stringify(s[k as keyof Settings])!==JSON.stringify(x.settings[k as keyof Settings])).join(', ')||'none'}</p>)}
 <details><summary>Settings history</summary>{c.history().slice().reverse().map(({at,settings},i)=><div key={i}><button onClick={()=>c.restore(settings)}>Restore {at}</button> {settings.rank} · prevalence {settings.minPrevalence}</div>)}</details>
 <h3>3 · Manuscript draft</h3><p>Refresh replaces your edits. Verify methods, covariates and citations before publication. Edits expire on leaving this view.</p>
  {outdated&&<p role="alert">This draft belongs to earlier analysis settings. Copy any edits you want to keep, then refresh before exporting.</p>}
 <textarea aria-label="Manuscript draft"  style={{width:'100%'}} rows={9} value={text} onChange={e=>write(e.target.value)}/>
 <button onClick={()=>{write(draft);stamp(version)}}>Refresh from results</button> <button disabled={outdated} onClick={()=>download('draft.md',text)}>Download Markdown</button></section>
}
