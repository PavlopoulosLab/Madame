// "Data sources & licences": every outside source and service, from the one list in lib/io/sources.ts.
import { localSetting, removeAll, setLocalSetting, sizes } from '../../lib/io/localAnalyses';
import { useState } from 'react';
import { SOURCES, type DataSource, type Permission, type SourceKind } from '../../lib/io/sources';
import { linkOf, reference, shortRef, type RefKey } from '../../lib/references';
import { Explain } from '../../ui';
import './sources.css';

const GROUPS: { kind: SourceKind; title: string; text?: string; folded?: true }[] = [
  { kind: 'search', title: 'Search and analyse in MADAME' },
  { kind: 'link', title: 'Open at the provider', text: 'You download the files there and open them here, where that is possible.' },
  { kind: 'example', title: 'Featured studies', text: 'Only Diet swap is part of MADAME.', folded: true },
  { kind: 'reference', title: 'Reference data', text: 'Read for single analyses.', folded: true },
  { kind: 'send', title: 'Services that receive your data', text: 'Only when you choose to send something, and only after a question.' },
];
const PERMISSION: Record<Permission, string> = { yes: 'Allowed', conditions: 'Allowed with conditions', unclear: 'No statement found', no: 'No permission' };

const Out = ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

function Entry({ s }: { s: DataSource }) {
  return (
    <details className="source" id={`source-${s.id}`}>
      <summary><b>{s.name}</b><span>{s.what}</span></summary>
      <dl>
        <dt>Provider</dt><dd>{s.provider.replace(/\.$/, '')}. <Out to={s.url}>{s.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}</Out>{s.apiDocs && <>. <Out to={s.apiDocs}>Documentation for programs</Out></>}</dd>
        <dt>How the data travel</dt><dd>{s.retrieval}</dd>
        <dt>What is stored</dt><dd>{s.storage}</dd>
        <dt>Licence of the data</dt><dd>{s.dataLicence.text} <Out to={s.dataLicence.url}>Source</Out></dd>
        {s.terms && <><dt>Terms of the service</dt><dd><Out to={s.terms.url}>{s.terms.text}</Out></dd></>}
        {s.softwareLicence && <><dt>Licence of the software</dt><dd>{s.softwareLicence}</dd></>}
        <dt>Passing the data on</dt><dd><b>{PERMISSION[s.redistribution]}.</b> {s.redistributionNote}</dd>
        {s.privacy && <><dt>Privacy</dt><dd>{s.privacy}</dd></>}
        <dt>How to cite</dt><dd>{s.attribution}{s.refs.length > 0 && <ul>{s.refs.map((k) => <li key={k}><Out to={linkOf(reference(k as RefKey))}>{shortRef(k as RefKey)}</Out></li>)}</ul>}</dd>
        {s.open && <><dt>Not settled yet</dt><dd>{s.open}</dd></>}
      </dl>
    </details>
  );
}

export default function Sources() {
  const [cleared, setCleared] = useState('');
  const clear = async () => {
    let n = 0;
    // the copies of analyses are in IndexedDB, not under a key; off first, so that no tab writes one again
    try { n = (await sizes()).entries; if (localSetting().on) setLocalSetting({ ...localSetting(), on: false }); await removeAll(); } catch { /* this browser keeps none */ }
    try { for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.startsWith('madame')) { store.removeItem(key); n++; } } catch { /* storage is switched off */ }
    setCleared(n ? 'Deleted. Settings of this page return to their defaults when you open it again.' : 'Nothing was stored.');
  };
  return (
    <div className="sources-page">
      <p className="sources-lead">MADAME is not a database: it reads public data from their official source when you ask for them.</p>
      <ul className="sources-rules">
        <li>Your own files are analysed in this browser and never sent to a repository.</li>
        <li>Data about people stay subject to the terms of their source and to data protection law, also when they are public.</li>
        <li>Please cite the source and the original study. <Explain title="What MADAME holds and records" label="More"><p>Only what may be passed on freely is part of MADAME: the study Diet swap and lineages from NCBI.</p><p>Every retrieved dataset carries its source, accession, date and checksum into reports and saved files.</p></Explain></li>
      </ul>
      {GROUPS.map((g) => {
        const all = SOURCES.filter((s) => s.kind === g.kind), body = <>{g.text && <p className="muted">{g.text}</p>}{all.map((s) => <Entry key={s.id} s={s} />)}</>;
        return <section key={g.kind}>{g.folded ? <details><summary><h2>{g.title} ({all.length})</h2></summary>{body}</details> : <><h2>{g.title}</h2>{body}</>}</section>;
      })}
      <section>
        <h2>Software</h2>
        <p>Libraries and adapted code, with their licence texts: <a href="./THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer">third-party notices</a>.</p>
      </section>
      <section>
        <h2>What this browser stores</h2>
        <p>Your taxon lists, checklist notes, colours and other preferences. Data tables only after you switch on local copies in the Session menu. The button deletes all of it.</p>
        <p><button type="button" className="btn small" onClick={clear}>Delete what MADAME stored in this browser</button> <span className="small muted" role="status">{cleared}</span></p>
      </section>
      <p className="small muted">Licences and terms were read on 1 January 2027. This page is information, not legal advice. “No statement found” means that permission must be asked for.</p>
    </div>
  );
}
