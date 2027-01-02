// Help: a start page (#help) with a search, the usual tasks and the categories, and one topic at a time (#help/<topic>). The
// categories and what stands in them come from helpTree.ts, the text from helpContent.ts.
import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import type { Ctx } from '../../app/context';
import { titleOf } from '../../app/navigation';
import { offered } from '../../app/postponed';
import { Chevron } from '../../app/StepPath';
import { download } from '../../lib/io/export';
import { fullRef, linkOf, reference, REFERENCES, shortRef, type RefKey } from '../../lib/references';
import { ToolMarks } from '../../ui';
import { Modal } from '../../ui/Modal';
import { ExampleLines } from '../data/FormatPreview';
import { formatsOf } from './fileFormats';
import { CATEGORIES, categoryOf, search, TASKS, topicAt, topicsOf, type Hit, type Topic } from './helpTree';
import './help.css';

type Go = (id: string, unfold?: boolean) => void;
const MOST = 10; // results that are shown

/** **bold**, `code`, [[topic]] and web addresses in help text */
function rich(s: string): ReactNode {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|https:\/\/[^\s,)]+[^\s,.)])/g).map((p, i) => {
    if (p.startsWith('**')) return <b key={i}>{p.slice(2, -2)}</b>;
    if (p.startsWith('`')) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith('https://')) return <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a>;
    if (!p.startsWith('[[')) return <Fragment key={i}>{p}</Fragment>;
    const [id, text] = p.slice(2, -2).split('|'), t = topicAt(id);
    return t && <a key={i} href={`#help/${t.id}`}>{text ?? t.title}</a>;
  });
}

export const topicFromHash = (h: string) => { const [page, id = ''] = h.replace('#', '').split('/'); return page === 'help' ? decodeURIComponent(id) : ''; };
/** A link within Help. What it does on the page is done at once; a click for a new tab is left to the browser. */
const link = (id: string, go: Go, unfold?: boolean) => ({ href: `#help/${id}`, onClick: (e: MouseEvent) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) go(id, unfold); } });

export default function Help({ ctx }: { ctx: Ctx }) {
  const [id, setId] = useState(() => topicFromHash(location.hash));
  const [q, setQ] = useState(''), [sheet, setSheet] = useState(false);
  const [visit, setVisit] = useState({ n: 0, unfold: false }); // raised by every choice, also of the topic that is open already
  const title = useRef<HTMLHeadingElement>(null), first = useRef(true);
  const topic = id ? topicAt(id) : undefined;
  useEffect(() => {
    const on = () => { const next = topicFromHash(location.hash); setId((now) => { if (now !== next) { setQ(''); setSheet(false); } return next; }); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    const timer = window.setTimeout(() => { document.title = `${topic ? `${topic.title}, Help` : 'Help'}, MADAME`; }); // after the name that the app gives the page
    if (!first.current) title.current?.focus({ preventScroll: true }); // on the way in the app has placed the focus
    first.current = false;
    return () => clearTimeout(timer);
  }, [topic?.id, visit]);
  const hits = useMemo(() => search(q), [q]), asking = !!q.trim();

  const go: Go = (to, unfold = false) => { setQ(''); setSheet(false); setId(to); setVisit((v) => ({ n: v.n + 1, unfold })); };
  const field = () => <SearchField q={q} setQ={setQ} onEnter={() => { if (hits.length) { location.hash = `help/${hits[0].topic.id}`; go(hits[0].topic.id, hits[0].folded); } }} />;
  const results = <Results q={q} hits={hits} go={go} />;
  if (!topic) return (
    <div className="help help-start">
      <h1 ref={title} tabIndex={-1}>Help</h1>
      {id && <p className="note" role="status">There is no help topic with this address. Search for it, or choose one below.</p>}
      {field()}
      {asking ? results : <div className="help-two">
        <section><h2>I want to</h2><ul className="help-tasks">{TASKS.map((t) => <li key={t.id}><a {...link(t.id, go)}>{t.want}</a></li>)}</ul></section>
        <section><h2>All topics</h2><Menu go={go} blurbs /></section>
      </div>}
    </div>
  );
  return (
    <div className="help help-open">
      <aside className="help-toc">{field()}<Menu current={topic.id} go={go} /></aside>
      <div className="help-body">
        <div className="help-bar"><button type="button" className="btn" aria-haspopup="dialog" onClick={() => setSheet(true)}>Topics <Chevron /></button></div>
        {asking && !sheet ? <><h1 ref={title} tabIndex={-1}>Search in Help</h1>{results}</> : <TopicPage key={topic.id} t={topic} ctx={ctx} title={title} unfold={visit.unfold} />}
      </div>
      {sheet && <Modal title="Help topics" className="explain help-sheet" close="Close" onDismiss={() => { setSheet(false); setQ(''); }} onOutside={() => { setSheet(false); setQ(''); }}>
        {field()}{asking ? results : <Menu current={topic.id} go={go} />}
      </Modal>}
    </div>
  );
}

function SearchField({ q, setQ, onEnter }: { q: string; setQ: (q: string) => void; onEnter: () => void }) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter(); }
    if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ(''); } // clears the field; only then it closes the sheet
  };
  return <input className="input help-search" type="search" placeholder="Search help" aria-label="Search help" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} />;
}

/** The categories; one is open at a time, at first that of the open topic. */
function Menu({ current, go, blurbs }: { current?: string; go: Go; blurbs?: boolean }) {
  const mine = current ? categoryOf(current)?.id ?? '' : '', [open, setOpen] = useState(mine), name = useId();
  useEffect(() => setOpen(mine), [mine, current]);
  return (
    <nav className={`help-menu${blurbs ? ' with-blurbs' : ''}`} aria-label="Help topics"><ul>
      {CATEGORIES.map((c) => <li key={c.id}>
        <button type="button" className="help-cat" aria-expanded={open === c.id} aria-controls={open === c.id ? `${name}${c.id}` : undefined} onClick={() => setOpen(open === c.id ? '' : c.id)}>
          <span><b>{c.label}</b>{blurbs && <small>{c.blurb}</small>}</span><Chevron /></button>
        {open === c.id && <div id={`${name}${c.id}`} className="help-topics">{c.parts.map((p) => <Fragment key={p.under}>
          {p.under && <p id={`${name}${p.under}`}>{p.under}</p>}
          <ul aria-labelledby={p.under ? `${name}${p.under}` : undefined}>{p.topics.map((t) => <li key={t.id}><a {...link(t.id, go)} aria-current={t.id === current ? 'page' : undefined}>{t.menu}</a></li>)}</ul>
        </Fragment>)}</div>}
      </li>)}
    </ul></nav>
  );
}

function Results({ q, hits, go }: { q: string; hits: Hit[]; go: Go }) {
  return (
    <section className="help-results" aria-label="Search results">
      <p role="status" className="small muted">{!hits.length ? `Nothing matches “${q.trim()}”. Try a shorter or more general word, or clear the search and choose a topic.`
        : hits[0].partly ? 'No topic has all of these words. These come closest.'
        : hits.length > MOST ? `The best ${MOST} of ${hits.length} topics. Add a word to find fewer.` : `${hits.length} ${hits.length === 1 ? 'topic' : 'topics'}. Enter opens the first.`}</p>
      <ol>{hits.slice(0, MOST).map(({ topic: t, line, folded }) => <li key={t.id}>
        <a {...link(t.id, go, folded)}><b>{t.title}</b><small className="where">{categoryOf(t.id)!.label}</small>
          <span>{line.map((p, i) => (p.on ? <mark key={i}>{p.text}</mark> : <Fragment key={i}>{p.text}</Fragment>))}</span></a></li>)}</ol>
    </section>
  );
}

const shownRef = (k: RefKey) => { const { postponed } = reference(k); return !postponed || offered(postponed); };
const cited = (refs: NonNullable<Topic['refs']>) => (Object.entries(refs) as [RefKey, string][]).filter(([k]) => shownRef(k));

function References() {
  const keys = (Object.keys(REFERENCES) as RefKey[]).filter(shownRef).sort((a, b) => fullRef(a).localeCompare(fullRef(b), 'en'));
  return (
    <details className="help-refs"><summary>All {keys.length} publications</summary>
      <ul>{keys.map((k) => { const r = reference(k), [text] = fullRef(k).split(' https://'); return (
        <li key={k}>{text} <a href={linkOf(r)} target="_blank" rel="noreferrer noopener">{r.doi ? `doi:${r.doi}` : r.pmid ? `PubMed ${r.pmid}` : 'Open'}</a>{r.doi && r.pmid && <>, <a href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`} target="_blank" rel="noreferrer noopener">PubMed {r.pmid}</a></>}<br /><span className="small muted">{r.use}</span></li>
      ); })}</ul>
    </details>
  );
}

const List = ({ items, head, ordered }: { items?: string[]; head?: string; ordered?: boolean }) => {
  if (!items?.length) return null;
  const Tag = ordered ? 'ol' : 'ul';
  return <>{head && <h2>{head}</h2>}<Tag>{items.map((p, i) => <li key={i}>{rich(p)}</li>)}</Tag></>;
};

function TopicPage({ t, ctx, title, unfold }: { t: Topic; ctx: Ctx; title: RefObject<HTMLHeadingElement>; unfold: boolean }) {
  const category = categoryOf(t.id)!, part = category.parts.find((p) => p.topics.includes(t))!;
  const list = topicsOf(category), at = list.indexOf(t), before = list[at - 1], after = list[at + 1];
  const files = formatsOf(t.id), refs = t.refs ? cited(t.refs) : [], see = t.see.map(topicAt).filter((x) => x !== undefined);
  return (
    <article id={`help-${t.id}`} className="help-topic">
      <p className="help-crumb"><a href="#help">Help</a><span aria-hidden> / </span>{category.label}{part.under && <><span aria-hidden> / </span>{part.under}</>}</p>
      <div className="help-topic-head">
        <h1 ref={title} tabIndex={-1}>{t.title}</h1>
        {t.tools && <ToolMarks ids={t.tools} h={18} link />}
      </div>
      <p className="help-lead">{rich(t.lead)}</p>
      {t.page && <button type="button" className="btn" onClick={() => ctx.goto(t.page!, t.open!.split('/')[1])}>Open {titleOf(t.page)}</button>}
      <List items={t.need} head="What you need" />
      <List items={t.means} head="What it means" />
      <List items={t.steps} head="How to" ordered />
      <List items={t.read} head="How to read the result" />
      <List items={t.points} head={t.steps ? 'Good to know' : undefined} />
      {t.commands && <><h2>Commands</h2><pre className="help-code" tabIndex={0} aria-label="Commands"><code>{t.commands}</code></pre></>}
      {files.length > 0 && <h2>What the file looks like</h2>}
      {files.map((f, i) => (
        <details className="help-example" key={f.file} open={i === 0 || undefined}>
          <summary>{files.length > 1 && `${f.tool}: `}<code>{f.file}</code></summary>
          {f.note && <p className="small muted">{f.note}</p>}
          <ExampleLines format={f} />
          <button type="button" className="btn small" aria-label={`Download example: ${f.file}`} onClick={() => download(f.file, f.text)}>Download example</button>
        </details>
      ))}
      {t.list && <References />}
      {(t.details || refs.length > 0) && <details className="help-more" open={unfold || undefined}>
        <summary>Details</summary>
        {t.details?.map((p, i) => <p key={i}>{rich(p)}</p>)}
        {refs.length > 0 && <p className="small muted">Publications: {refs.map(([k, about], i) => <Fragment key={k}>{i > 0 && '; '}<a href={linkOf(reference(k))} target="_blank" rel="noreferrer noopener">{shortRef(k)}</a>{about && ` (${about})`}</Fragment>)}.</p>}
      </details>}
      <h2>See also</h2>
      <ul className="help-see">{see.map((x) => <li key={x.id}><a href={`#help/${x.id}`}>{x.title}</a></li>)}</ul>
      <nav className="help-next" aria-label="Previous and next topic">
        {before && <a href={`#help/${before.id}`} rel="prev"><small>Previous</small>{before.title}</a>}
        {after && <a href={`#help/${after.id}`} rel="next"><small>Next</small>{after.title}</a>}
      </nav>
    </article>
  );
}
