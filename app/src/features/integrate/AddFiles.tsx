// The parts shared by the pages that read their own files (resistance genes, strains, CRISPR arrays, genomes, a second
// table): the drop box with the other ways to start below it, and what was read from the files.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { announce } from '../../lib/announce';
import type { FileKind } from '../../lib/core/files';
import { FileInput } from '../../ui';

/** `children`: the other ways to start, e.g. the example */
export function AddFiles({ title, formats, kind, single, onFiles, children }: {
  title: string; formats: ReactNode; kind: FileKind; single?: boolean; onFiles: (files: File[]) => void; children?: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const take = (list: Iterable<File>) => { const files = [...list]; if (files.length) onFiles(files.slice(0, single ? 1 : undefined)); };
  return <>
    <label className={'drop' + (over ? ' over' : '')} style={{ maxWidth: 720, margin: '14px 0' }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
      <FileInput kind={kind} multiple={!single} className="sr-only" onFiles={take} />
      <b>{title}</b>
      <span className="drop-act"><span className="btn small">{single ? 'Choose a file' : 'Choose files'}</span> or drop {single ? 'it' : 'them'} here</span>
      <span className="small muted">{formats}</span>
    </label>
    <div className="row">{children}</div>
  </>;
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
