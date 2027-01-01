// Data that open with one click: published studies bundled with MADAME, and the simulated tutorials.
import { useState } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { viewOf } from '../../app/navigation';
import { About, whileLoading } from '../../ui';
import { PUBLIC_EXAMPLES, loadPublicExample } from '../../lib/io/publicExamples';
import { TUTORIALS, tutorialDataset } from './tutorials';
import { offered } from '../../app/postponed';

/** Published studies: open on the data check like any other data, or go straight to the page they suit best. */
export function PublishedStudies({ ctx }: { ctx: Ctx }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const load = async (id: string, open: TabId) => {
    setBusy(id + open); setErr('');
    try { await whileLoading('Loading the study…', async () => { ctx.loadDataset(await loadPublicExample(id)); ctx.goto(open); }); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  };
  return (
    <>
      <p className="lede">Load a study, or go straight to the page it suits best. Please cite the original study when you use one.</p>
      {err && <div className="note" role="alert">{err} Try loading the study again.</div>}
      <div className="study-cards">
        {PUBLIC_EXAMPLES.map((e) => {
          const suited = e.open as TabId;
          return (
            <div key={e.id} className="result">
              <h4>{e.title}</h4>
              <div className="small muted">{e.study}</div>
              <p>{e.type}, {e.size}.</p>
              <p><b>Good for:</b> {e.goodFor}.</p>
              <div className="row">
                <button className="btn small" aria-label={`Load this study: ${e.title}`} disabled={busy !== null} onClick={() => load(e.id, 'check')}>{busy === e.id + 'check' ? 'Loading…' : 'Load this study'}</button>
                <button className="link-btn" disabled={busy !== null} onClick={() => load(e.id, suited)}>{busy === e.id + suited ? 'Loading…' : `Load and open ${viewOf(suited).label}`}</button>
              </div>
            </div>
          );
        })}
      </div>
      <About title="Where these data come from">The data come from R packages that redistribute them: phyloseq, microbiome, SpiecEasi, SIAMCAT, MMUPHin, DirichletMultinomial, MicrobiomeStat, maaslin3 and coda4microbiome.</About>
    </>
  );
}

export function Tutorials({ ctx }: { ctx: Ctx }) {
  return (
    <>
      <p className="lede">Simulated data, <b>not measurements</b>. Each set has a clear signal for one kind of analysis. Taxon names are real; use a published study for anything you report.</p>
      <div className="study-cards">
        {TUTORIALS.filter((t) => offered(t.id)).map((t) => (
          <div key={t.id} className="result">
            <h4>{t.title}</h4>
            <p>{t.what}</p>
            <div className="row"><button className="btn small" onClick={() => { ctx.loadDataset(tutorialDataset(t.id)); ctx.goto(t.open); }}>Load and open {viewOf(t.open).label}</button></div>
          </div>
        ))}
      </div>
    </>
  );
}
