// The parts shared by the pages that read their own files (resistance genes, strains, CRISPR arrays, genomes, a second
// table): the drop box with the other ways to start below it, and what was read from the files.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { announce } from '../../lib/announce';
import type { FileKind } from '../../lib/core/files';
import { About, FileInput, onlyFirst } from '../../ui';
import { MissingInput, RequiredFormat } from './MissingInput';
import './missing.css';
import type { Place } from '../help/fileFormats';

interface FileBox {
  place: Place; /** of the button */ label: string; /** in one line */ formats: ReactNode; kind: FileKind; single?: boolean; /** the page has results: adding is no longer the main thing to do */ more?: boolean;
  /** `left`: what to say when several files came where one belongs */ onFiles: (files: File[], left: string) => void; onExample?: () => void;
}

/** One box that takes files by button or by drop, with the other ways to start beside the button. */
export function AddFiles({ place, label, formats, kind, single, more, onFiles, onExample }: FileBox) {
  const [over, setOver] = useState(false);
  const take = (list: Iterable<File>) => { const files = [...list]; if (files.length) onFiles(files.slice(0, single ? 1 : undefined), single && files.length > 1 ? onlyFirst(files) : ''); };
  return (
    <div className={'add-files' + (over ? ' over' : '')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
      <div className="row">
        <label className={'btn' + (more ? '' : ' primary')}>{label}<FileInput kind={kind} multiple={!single} className="sr-only" onFiles={take} /></label>
        {onExample && <button type="button" className="btn" onClick={onExample}>Try an example</button>}
        <RequiredFormat places={[place]} />
      </div>
      <p className="small muted">Or drop {single ? 'it' : 'them'} here. {formats}</p>
    </div>
  );
}

/** The card with the files of a page. Without results it says what is missing and why; with results it is folded below them. */
export function FilesCard({ ready, missing, why, add, methods, children, ...files }: Omit<FileBox, 'more'> & {
  ready: boolean; /** title without results */ missing: string; why: ReactNode; /** title with results */ add: string; /** formats and methods, in a popup */ methods: ReactNode; /** with results, above the box */ children?: ReactNode;
}) {
  if (!ready) return <MissingInput title={missing} why={why} more={methods}><AddFiles {...files} /></MissingInput>;
  return (
    <section key="more" className="card" data-closed>
      <h2>{add}</h2>
      {children}
      <AddFiles {...files} more />
      <About title="Formats and methods">{methods}</About>
    </section>
  );
}

/** What was read, and what went wrong, at the top of the page: the drop box itself moves below the results. */
export function FileReport({ read, problems }: { read: string[]; problems: string[] }) {
  const latest = [...problems, ...read.slice(0, 1)].join(' ');
  useEffect(() => { if (latest) announce(latest); }, [latest]);
  if (!latest) return null;
  return (
    <ul className="issues">
      {problems.map((m) => <li key={m} className="issue warning"><span className="issue-tag">check</span><span>{m}</span></li>)}
      {read.map((m, i) => <li key={i} className="issue info"><span className="issue-tag">read</span><span>{m}</span></li>)}
    </ul>
  );
}

/** After a click that takes its own button away: the focus goes to the first match of `next` in the same card, or to the first card. */
export function moveFocus(from: Element, next: string) {
  const card = from.closest('.card');
  requestAnimationFrame(() => {
    const to = (card?.isConnected ? card.querySelector<HTMLElement>(next) : null) ?? document.querySelector<HTMLElement>('.page > .card');
    if (to && to.tabIndex < 0) to.tabIndex = -1;
    to?.focus();
  });
}

/** When the first results appear above the button that loaded them, the page goes to them, with the keyboard focus: that button is
 * now far below, or gone. */
export function useFocusResults(ready: boolean) {
  const was = useRef(ready);
  useEffect(() => {
    const card = document.querySelector<HTMLElement>('.page > .card');
    if (ready && !was.current && card) { card.tabIndex = -1; card.focus({ preventScroll: true }); window.scrollTo(0, 0); }
    was.current = ready;
  }, [ready]);
}
