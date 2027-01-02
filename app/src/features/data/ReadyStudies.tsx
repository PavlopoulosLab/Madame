// Data that open with one click: featured studies, read from their official source, and the simulated guided examples. A card says in
// a few words what it holds; the publication, the source and the rest fold out.
import { useState } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { viewOf } from '../../app/navigation';
import { Explain, whileLoading } from '../../ui';
import { PUBLIC_EXAMPLES, loadPublicExample, type PublicExample } from '../../lib/io/publicExamples';
import { OpenElsewhere } from '../../app/workspace/OpenElsewhere';
import { TUTORIALS, openTutorial, tutorialDataset } from './tutorials';
import { offered } from '../../app/postponed';
import type { Dataset } from '../../lib/core/types';
import { PreviewWindow } from './OpenData';

const size = (e: PublicExample) => { const b = e.from!.files.reduce((n, f) => n + f.bytes, 0); return b < 1e5 ? `${Math.round(b / 1e3)} kB` : `${(b / 1e6).toFixed(1)} MB`; };

/** Published studies: they open on the data check like any other data, or go straight to the page they suit best. */
export function FeaturedStudies({ ctx }: { ctx: Ctx }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<{ text: string; again: () => void } | null>(null);
  const [preview, setPreview] = useState<Dataset | null>(null);
  const load = async (id: string, open: TabId | 'preview') => {
    setBusy(id + open); setErr(null);
    if (open !== 'preview') {
      await ctx.requestWorkspace({ name: PUBLIC_EXAMPLES.find((e) => e.id === id)!.title, tab: open, elsewhere: { kind: 'public', id }, loading: 'Loading the study…',
        get: async (tell, signal) => ({ dataset: await loadPublicExample(id, tell, signal) }), onError: (e) => setErr({ text: (e as Error).message, again: () => load(id, open) }) });
      return setBusy(null);
    }
    try {
      await whileLoading('Loading the study…', async (tell, signal) => {
        const ds = await loadPublicExample(id, tell, signal);
        if (signal.aborted) return;
        setPreview(ds);
      });
    } catch (e) { setErr({ text: (e as Error).message, again: () => load(id, open) }); }
    finally { setBusy(null); }
  };
  return (
    <>
      <p className="lede">The files come from GitHub, which then sees your internet address and which files you ask for.
        <Explain title="Where these studies come from" label="More">
          <p>MADAME keeps no copy of these studies, except for Diet swap. Your browser reads the files from GitHub when you open a study. Please cite the original study when you use one; it is under Details.</p>
          <p>Each study is read from the repository of an R package, always in the same version, and checked: a file that has changed is not opened. MADAME then makes the table by fixed rules, for example the species found in at least 5% of the samples, and keeps only the sample fields that the analyses use. The source and the date are saved with the data and named in the methods text.</p>
          <p>Diet swap was released by its authors into the public domain and comes in the form of the microbiome R package. The ranks of four studies come from NCBI Taxonomy.</p>
        </Explain></p>
      {err && <div className="note" role="alert">{err.text} <button type="button" className="link-btn" onClick={err.again}>Try again</button></div>}
      <div className="study-cards">
        {PUBLIC_EXAMPLES.map((e) => {
          const suited = e.open as TabId;
          return (
            <div key={e.id} className="result">
              <h3>{e.title}</h3>
              <p>{e.about}</p>
              <p className="small muted">{e.size}</p>
              {e.care && <p className="small">{e.care}</p>}
              <details><summary aria-label={`Details of ${e.title}`}>Details</summary>
              <p>{e.type}. Good for: {e.goodFor}.</p>
              <p>Please cite {e.study}.</p>
              <p>{e.from ? <>Source: <a href={`https://github.com/${e.from.repo}/tree/${e.from.commit}`} target="_blank" rel="noreferrer">{e.from.package} package on GitHub</a>, {size(e)}.</>
                : <>Source: <a href="https://doi.org/10.5061/dryad.1mn1n" target="_blank" rel="noreferrer">Dryad</a>, public domain (CC0). Part of MADAME, so nothing is read from elsewhere.</>}</p></details>
              <div className="row">
                <button className="btn small" aria-label={`Load this study: ${e.title}`} disabled={busy !== null} onClick={() => load(e.id, 'check')}>{busy === e.id + 'check' ? 'Loading…' : 'Load this study'}</button>
                <button className="btn small" aria-label={`Preview: ${e.title}`} disabled={busy !== null} onClick={() => load(e.id, 'preview')}>{busy === e.id + 'preview' ? 'Reading…' : 'Preview'}</button>
                <OpenElsewhere data={{ kind: 'public', id: e.id }} tab="check" name={e.title} disabled={busy !== null} />
                <button className="link-btn" disabled={busy !== null} onClick={() => load(e.id, suited)}>{busy === e.id + suited ? 'Loading…' : `Load and open ${viewOf(suited).label}`}</button>
              </div>
            </div>
          );
        })}
      </div>
      {preview && <PreviewWindow ds={preview} action="Load this study" onLoad={(d) => void ctx.requestWorkspace({ name: d.name, tab: 'check', get: () => ({ dataset: d }) }).then((end) => { if (end !== 'cancelled') setPreview(null); })} onClose={() => setPreview(null)} />}
    </>
  );
}

/** Simulated data, each set with a clear signal for one page. */
export function GuidedExamples({ ctx }: { ctx: Ctx }) {
  const [preview, setPreview] = useState<{ ds: Dataset; open: TabId } | null>(null);
  return (
    <>
      <p className="lede"><b>Simulated data, not measurements.</b> Do not report them as results. <Explain title="What the guided examples hold" label="More">Each set has a clear signal for one kind of analysis. Taxon names are real, the numbers are not. Use a featured study for anything you report.</Explain></p>
      <div className="study-cards">
        {TUTORIALS.filter((t) => offered(t.id)).map((t) => (
          <div key={t.id} className="result">
            <h3>{t.title}</h3>
            <p>{t.about}</p>
            <details><summary aria-label={`Details of ${t.title}`}>Details</summary><p>{t.what}</p></details>
            <div className="row"><button className="btn small" onClick={() => void ctx.requestWorkspace(openTutorial(t.id, t.open))}>Load and open {viewOf(t.open).label}</button>
              <button className="btn small" aria-label={`Preview: ${t.title}`} onClick={() => setPreview({ ds: tutorialDataset(t.id), open: t.open })}>Preview</button>
              <OpenElsewhere data={{ kind: 'example', example: t.id }} tab={t.open} name={t.title} /></div>
          </div>
        ))}
      </div>
      {preview && <PreviewWindow ds={preview.ds} action="Load this example" onLoad={(d) => void ctx.requestWorkspace({ name: d.name, tab: preview.open, get: () => ({ dataset: d }) }).then((end) => { if (end !== 'cancelled') setPreview(null); })} onClose={() => setPreview(null)} />}
    </>
  );
}
