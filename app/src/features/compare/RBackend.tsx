// Opt-in card: run reference R packages on the MADAME server and merge their results into the consensus.
import { kindOf } from '../../lib/core/design';
import { AllNone } from '../../ui';
import { useEffect, useRef, useState } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import type { MethodDef, MethodResult } from '../../lib/methods/da';
import { bh } from '../../lib/stats/stats';

interface RMethod { id: string; name: string; pkg: string; note: string; version: string | null; available: boolean }
interface RStatus { available: boolean; reason?: string; R?: string; methods: RMethod[] }

const DESC: Record<string, string> = {
  ancombc2: 'ANCOM-BC2 (Lin & Peddada 2024): bias-corrected log fold changes; taxa failing the pseudo-count sensitivity analysis are counted as not significant.',
  maaslin3: 'MaAsLin 3 abundance model (Nickols et al.): TSS + log linear (mixed) model.',
  maaslin3_prev: 'MaAsLin 3 prevalence model: logistic regression of presence (effect = log-odds; votes but is not averaged into the consensus effect).',
  linda: 'MicrobiomeStat::linda with the design formula; random intercept for the block.',
  aldex2: 'ALDEx2 aldex.glm, 128 Monte-Carlo instances; block as fixed effect.',
};

/** The jobs that run on the server, by analysis: a job goes on when another page is opened, and is followed again when this one is. */
const running = new Map<string, string>();

export default function RBackend({ ctx }: { ctx: Ctx }) {
  const { proc, st, ds } = ctx;
  const [status, setStatus] = useState<RStatus | null>(null);
  const [picked, setPicked] = useKept('r packages', ['ancombc2', 'maaslin3'], (v) => v.every((m) => Object.keys(DESC).includes(m)));
  const [consent, setConsent] = useState(false);
  const [job, setJob] = useState<{ id: string; status: string; elapsed_s?: number; log?: string[]; error?: string; failed?: Record<string, string>; position?: number } | null>(null);
  const timer = useRef<number | null>(null), open = useRef(true);
  useEffect(() => {
    open.current = true;
    fetch('./api/v1/r/status').then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((value: RStatus) => {
        if (!Array.isArray(value?.methods)) {
          setStatus({ available: false, reason: 'incomplete status response', methods: [] });
          return;
        }
        setStatus(value);
      })
      .catch(() => setStatus({ available: false, reason: 'no MADAME server reachable (the app is running without its API server)', methods: [] }));
    return () => { open.current = false; if (timer.current) clearInterval(timer.current); };
  }, []);

  // what the current analysis is: design formula, or a two-group comparison
  const des = ctx.design;
  const dz = st.design;
  const sampleIdx = des ? des.d.samples : [...ctx.idxA, ...ctx.idxB];
  const main = des ? (dz?.main || st.groupField) : st.groupField;
  const mainType: 'categorical' | 'numeric' = ctx.contrast.numeric ? 'numeric' : 'categorical';
  const covariates = des ? (dz?.covariates ?? []).filter((c) => c !== main && c !== dz?.block) : [];
  const block = des ? dz?.block || undefined : undefined;
  const current = ctx.rResults && ctx.rResults.key === ctx.analysisKey ? ctx.rResults : null;
  const stale = ctx.rResults && ctx.rResults.key !== ctx.analysisKey;

  const avail = status?.methods.filter((m) => m.available) ?? [], chosen = avail.map((m) => m.id).filter((m) => picked.includes(m));

  const run = async () => {
    const samples = sampleIdx.map((j) => proc.samples[j]);
    const coded = covariates.filter((f) => kindOf(ds, f) === 'code'); // R would read batches 1, 2, 3 as a number
    const body = {
      taxa: proc.taxa, samples, counts: proc.counts.map((r) => sampleIdx.map((j) => r[j])),
      metadata: Object.fromEntries(samples.map((s) => [s, Object.fromEntries([main, ...covariates, ...(block ? [block] : [])].map((f) => [f, coded.includes(f) ? `no. ${ds.metadata[s]?.[f]}` : ds.metadata[s]?.[f] ?? '']))])),
      main, mainType, reference: mainType === 'categorical' ? st.groupA : undefined, contrast: mainType === 'categorical' ? st.groupB : undefined,
      covariates, block, alpha: st.alpha, methods: chosen, standardise: dz?.enabled ? dz.standardise : undefined,
    };
    setJob({ id: '', status: 'submitting' });
    let j: { id: string; status: string; position?: number; error?: string };
    try {
      const r = await fetch('./api/v1/r/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      j = await r.json();
      if (!r.ok) { setJob({ id: '', status: 'error', error: j.error ?? `The server answered ${r.status}.` }); return; }
    } catch { lost(ctx.analysisKey); return; }
    running.set(ctx.analysisKey, j.id);
    setJob({ id: j.id, status: j.status, position: j.position });
    if (open.current) follow(j.id, ctx.analysisKey);
  };
  const stop = (key: string) => { if (timer.current) clearInterval(timer.current); running.delete(key); };
  const lost = (key: string) => { stop(key); setJob({ id: '', status: 'error', error: 'The MADAME server could not be reached, or it no longer has this job. Try again.' }); };
  const follow = (id: string, key: string) => {
    let missed = 0;
    timer.current = window.setInterval(async () => {
      const s = await fetch(`./api/v1/r/jobs/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!s?.status) { if (++missed >= 3) lost(key); return; } // one lost answer is no reason to give up
      missed = 0;
      setJob(s);
      if (s.status === 'done' || s.status === 'error') {
        stop(key);
        if (s.status === 'done') {
          const defs: MethodDef[] = [];
          const res: Record<string, MethodResult[]> = {};
          for (const [m, rows] of Object.entries(s.results as Record<string, { effect: number | null; p: number | null; q: number | null; extra: string }[]>)) {
            const id = `r_${m}`;
            const meta = status?.methods.find((x) => x.id === m);
            defs.push({ id, name: `${meta?.name ?? m} [R]`, short: { ancombc2: 'ANCOM-BC2', maaslin3: 'MaAsLin3', maaslin3_prev: 'MaAsLin3-prev', linda: 'LinDA-R', aldex2: 'ALDEx2-R' }[m] ?? m, desc: `${DESC[m] ?? ''} ${meta?.pkg ?? ''} ${meta?.version ?? ''}, run on the MADAME server.`, inEffect: m !== 'maaslin3_prev' });
            // ANCOM-BC2: a taxon failing the sensitivity analysis is not significant (its "diff_robust" call)
            const q = rows.map((x) => (m === 'ancombc2' && x.extra === 'failed_ss' ? 1 : x.q ?? 1));
            const pv = rows.map((x) => x.p ?? 1);
            res[id] = rows.map((x, i) => ({ effect: x.effect ?? 0, p: pv[i], q: Number.isFinite(q[i]) ? q[i] : bh(pv)[i] }));
          }
          ctx.setRResults({ key, defs, res, include: true, ran: new Date().toLocaleTimeString() });
        }
      }
    }, 2000);
  };
  useEffect(() => {
    const id = running.get(ctx.analysisKey);
    if (!status?.available || !id) return;
    setJob({ id, status: 'running' });
    follow(id, ctx.analysisKey);
  }, [status]); // once, when the names of the packages are known

  const busy = job && (job.status === 'queued' || job.status === 'running' || job.status === 'submitting');
  const n = sampleIdx.length;
  return (
    <>
      <h2>Reference R packages</h2>
      <p className="lede">Run the published R implementations on this exact analysis on the MADAME server, and add them to the consensus as extra methods.</p>
      {!status ? <p className="small muted">Checking the server…</p> : !status.available ? (
        <p className="note info">R backend not available: {status.reason}. Start MADAME with <code>npm start</code> on a machine with R and the packages (see README).</p>
      ) : (
        <>
          <p>Analysis: {ctx.design ? <code>{ctx.design.d.formula}</code> : `${st.groupB} vs ${st.groupA}`}, {n} samples × {proc.taxa.length} taxa{block ? `, random intercept for ${block} where supported` : ''}.</p>
          <h3>Packages <AllNone onAll={() => setPicked(avail.map((m) => m.id))} onNone={() => setPicked([])} /></h3>
          <div className="grid3">
            {status.methods.map((m) => (
              <label key={m.id} className="check-row" title={`${DESC[m.id] ?? ''} ${m.note}`}>
                <input type="checkbox" disabled={!m.available || !!busy} checked={chosen.includes(m.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, m.id] : picked.filter((x) => x !== m.id))} />
                <span>{m.name}<br /><span className="small muted">{m.version ? `version ${m.version}` : 'not installed'}</span></span>
              </label>
            ))}
          </div>
          <label className="check-row">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>Send the processed count table ({n} samples × {proc.taxa.length} taxa) and the model variables ({[main, ...covariates, ...(block ? [block] : [])].join(', ')}) to this MADAME server for analysis in R. Files are deleted when the job finishes; results are kept in server memory for one hour. Unlike the rest of MADAME, this leaves your browser.</span>
          </label>
          <div className="row">
            <button className="btn primary" disabled={!consent || !chosen.length || !!busy || n < 4} onClick={run}>{busy ? 'Running in R…' : `Run ${chosen.length} package${chosen.length === 1 ? '' : 's'} in R`}</button>
            {job && <span className="small muted">{job.status}{job.position ? ` (position ${job.position} in queue)` : ''}{job.elapsed_s !== undefined ? `, ${job.elapsed_s} s` : ''}{job.log?.length ? `, ${job.log[job.log.length - 1]}` : ''}</span>}
          </div>
          {current && <label className="check-row"><input type="checkbox" checked={current.include} onChange={(e) => ctx.setRResults({ ...current, include: e.target.checked })} /><span>Include the R results in the consensus</span></label>}
          {job?.status === 'error' && <div className="note">{job.error}</div>}
          {job?.failed && Object.keys(job.failed).length > 0 && <div className="note">Failed: {Object.entries(job.failed).map(([k, v]) => `${k}: ${v}`).join('; ')}</div>}
          {current && <div className="note info">R results from {current.ran}: {current.defs.map((d) => d.short).join(', ')} {current.include ? 'count as extra methods in the answer, the table and every plot.' : 'are not used in the answer.'}</div>}
          {stale && <div className="small muted">Earlier R results belong to a different analysis (samples, design or contrast changed) and are not shown. Run again to update.</div>}
        </>
      )}
    </>
  );
}
