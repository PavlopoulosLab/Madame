// Opt-in card: run reference R packages on the MADAME server and merge their results into the consensus.
import { AllNone } from '../../ui';
import { useEffect, useRef, useState } from 'react';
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

export default function RBackend({ ctx }: { ctx: Ctx }) {
  const { proc, st, ds } = ctx;
  const [status, setStatus] = useState<RStatus | null>(null);
  const [picked, setPicked] = useState<string[]>(['ancombc2', 'maaslin3']);
  const [consent, setConsent] = useState(false);
  const [job, setJob] = useState<{ id: string; status: string; elapsed_s?: number; log?: string[]; error?: string; failed?: Record<string, string>; position?: number } | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    fetch('./api/v1/r/status').then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((value: RStatus) => {
        if (!Array.isArray(value?.methods)) {
          setStatus({ available: false, reason: 'incomplete status response', methods: [] });
          return;
        }
        setStatus(value);
      })
      .catch(() => setStatus({ available: false, reason: 'no MADAME server reachable (the app is running without its API server)', methods: [] }));
    return () => { if (timer.current) clearInterval(timer.current); };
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

  const run = async () => {
    const samples = sampleIdx.map((j) => proc.samples[j]);
    const body = {
      taxa: proc.taxa, samples, counts: proc.counts.map((r) => sampleIdx.map((j) => r[j])),
      metadata: Object.fromEntries(samples.map((s) => [s, Object.fromEntries([main, ...covariates, ...(block ? [block] : [])].map((f) => [f, ds.metadata[s]?.[f] ?? '']))])),
      main, mainType, reference: mainType === 'categorical' ? st.groupA : undefined, contrast: mainType === 'categorical' ? st.groupB : undefined,
      covariates, block, alpha: st.alpha, methods: picked,
    };
    setJob({ id: '', status: 'submitting' });
    const r = await fetch('./api/v1/r/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { setJob({ id: '', status: 'error', error: j.error }); return; }
    const key = ctx.analysisKey;
    setJob({ id: j.id, status: j.status, position: j.position });
    timer.current = window.setInterval(async () => {
      const s = await (await fetch(`./api/v1/r/jobs/${j.id}`)).json();
      setJob(s);
      if (s.status === 'done' || s.status === 'error') {
        if (timer.current) clearInterval(timer.current);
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

  const avail = status?.methods.filter((m) => m.available) ?? [];
  const busy = job && (job.status === 'queued' || job.status === 'running' || job.status === 'submitting');
  const n = sampleIdx.length;
  return (
    <>
      <div className="figure-head">
        <div>
          <h2>Reference R packages <span className="pill">server</span></h2>
          <p className="lede" style={{ margin: 0 }}>Run the published R implementations on this exact analysis ({ctx.design ? <code>{ctx.design.d.formula}</code> : `${st.groupB} vs ${st.groupA}`}, {n} samples × {proc.taxa.length} taxa{block ? `, random intercept for ${block} where supported` : ''}) and add them to the consensus as extra methods.</p>
        </div>
      </div>
      {!status ? <p className="small muted">Checking the server…</p> : !status.available ? (
        <div className="note">R backend not available: {status.reason}. Start MADAME with <code>npm start</code> on a machine with R and the packages (see README).</div>
      ) : (
        <>
          <div className="row small" style={{ marginBottom: 6 }}>
            <AllNone onAll={() => setPicked(status.methods.filter((m) => m.available).map((m) => m.id))} onNone={() => setPicked([])} />
            {status.methods.map((m) => (
              <label key={m.id} title={`${DESC[m.id] ?? ''} ${m.note}`} style={{ opacity: m.available ? 1 : 0.45 }}>
                <input type="checkbox" disabled={!m.available || !!busy} checked={picked.includes(m.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, m.id] : picked.filter((x) => x !== m.id))} />
                {' '}{m.name} <span className="muted">{m.version ? `v${m.version}` : 'not installed'}</span>
              </label>
            ))}
          </div>
          <label className="small" style={{ display: 'block', margin: '6px 0' }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Send the processed count table ({n} samples × {proc.taxa.length} taxa) and the model variables ({[main, ...covariates, ...(block ? [block] : [])].join(', ')}) to this MADAME server for analysis in R. Files are deleted when the job finishes; results are kept in server memory for one hour. Unlike the rest of MADAME, this leaves your browser.
          </label>
          <div className="row">
            <button className="btn primary" disabled={!consent || !picked.length || !!busy || n < 4 || !avail.length} onClick={run}>{busy ? 'Running in R…' : `Run ${picked.length} package${picked.length === 1 ? '' : 's'} in R`}</button>
            {job && <span className="small muted">{job.status}{job.position ? ` (position ${job.position} in queue)` : ''}{job.elapsed_s !== undefined ? ` · ${job.elapsed_s}s` : ''}{job.log?.length ? ` · ${job.log[job.log.length - 1]}` : ''}</span>}
            {current && <label className="small"><input type="checkbox" checked={current.include} onChange={(e) => ctx.setRResults({ ...current, include: e.target.checked })} /> include R results in the consensus</label>}
          </div>
          {job?.status === 'error' && <div className="note">{job.error}</div>}
          {job?.failed && Object.keys(job.failed).length > 0 && <div className="note">Failed: {Object.entries(job.failed).map(([k, v]) => `${k}: ${v}`).join('; ')}</div>}
          {current && <div className="note info">R results from {current.ran}: {current.defs.map((d) => d.short).join(', ')} {current.include ? 'are part of the consensus below (method columns, UpSet, volcano options).' : 'are hidden from the consensus.'}</div>}
          {stale && <div className="small muted">Earlier R results belong to a different analysis (samples, design or contrast changed) and are not shown. Run again to update.</div>}
        </>
      )}
    </>
  );
}
