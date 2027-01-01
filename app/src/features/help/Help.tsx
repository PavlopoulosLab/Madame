// Help: a searchable manual with a list of topics (a menu on narrow screens). Links of the form #help/<topic> open a topic directly.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { TABS, viewOf } from '../../app/navigation';
import { offered } from '../../app/postponed';
import { download } from '../../lib/io/export';
import { fullRef, linkOf, reference, REFERENCES, shortRef, type RefKey } from '../../lib/references';
import { ToolMarks } from '../../ui';
import { ExampleLines } from '../data/FormatPreview';
import { formatsOf } from './fileFormats';
import { HELP, HELP_GROUPS, type HelpTopic } from './helpContent';
import './help.css';
import { bringIntoView } from '../../ui/bringIntoView';

// Topics about a page carry the name the menu gives it and follow its order; topics about a page that no longer exists are
// left out.
const PAGES = TABS.map((t) => t.id as string);
/** a page before the other topics about it; topics without a page keep their order */
const place = (t: HelpTopic) => (t.group === 'Pages' && t.open ? PAGES.indexOf(t.open) + (t.open === t.id ? 0 : 0.5) : 0);
const TOPICS: HelpTopic[] = HELP_GROUPS.flatMap((g) => HELP.filter((t) => t.group === g && (!t.feature || offered(t.feature)) && (!t.open || PAGES.includes(t.open))).sort((a, b) => place(a) - place(b)))
  .map((t) => (t.open === t.id ? { ...t, title: viewOf(t.id as TabId).label } : t));

/** **bold**, `code` and web addresses in help text */
function rich(s: string): ReactNode {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|https:\/\/[^\s,)]+[^\s,.)])/g).map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : p.startsWith('https://') ? <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a> : <Fragment key={i}>{p}</Fragment>));
}

export const topicFromHash = (h: string) => (h.replace('#', '').split('/')[1] ?? '');
const heading = (id: string) => document.getElementById(`help-${id}`);
const headerHeight = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hdr-vis')) || 0;

export default function Help({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const [current, setCurrent] = useState(() => topicFromHash(location.hash) || TOPICS[0].id);
  const list = useRef<HTMLElement>(null), asked = useRef(''), body = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // a link to a topic waits until the page around it is laid out
    let timer = 0;
    const open = () => {
      const id = topicFromHash(location.hash);
      if (!id) return;
      asked.current = id;
      setQ('');
      timer = window.setTimeout(() => bringIntoView(heading(id)), 250);
    };
    open();
    window.addEventListener('hashchange', open);
    return () => { clearTimeout(timer); window.removeEventListener('hashchange', open); };
  }, []);
  const words = useMemo(() => q.toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const shown = useMemo(() => TOPICS.filter((t) => {
    const hay = [t.title, ...t.body, ...(t.steps ?? []), ...(t.points ?? []), t.commands ?? '', ...cited(t.refs ?? {}).flatMap(([k, about]) => [shortRef(k), about])].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  }), [words]);

  // the topic at the top of the screen is the marked one
  useEffect(() => {
    const onScroll = () => {
      const top = headerHeight() + 110;
      const read = shown.filter((t) => (heading(t.id)?.getBoundingClientRect().top ?? Infinity) <= top);
      // the last topics cannot reach the top of the screen: at the end of the page the one that was asked for is marked
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4, wanted = end && shown.find((t) => t.id === asked.current);
      const seen = wanted && (heading(wanted.id)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight;
      setCurrent((seen ? wanted : read[read.length - 1] ?? shown[0])?.id ?? '');
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [shown]);
  useEffect(() => { // keep the marked one in sight in a list longer than the screen, without moving the page
    const box = list.current, on = box?.querySelector<HTMLElement>('.on');
    if (!box || !on) return;
    const a = box.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.top < a.top + 60 || b.bottom > a.bottom - 20) box.scrollTop += b.top - a.top - box.clientHeight / 2;
  }, [current]);

  const go = (id: string) => {
    asked.current = id;
    setCurrent(id); // there is nothing to scroll when the page is at its end already
    history.replaceState(null, '', `#help/${id}`);
    const topic = heading(id);
    bringIntoView(topic);
    topic?.querySelector('h3')?.focus({ preventScroll: true });
  };
  const search = (text: string) => {
    setQ(text);
    const top = (body.current?.getBoundingClientRect().top ?? 0) - headerHeight() - 90;
    if (top < 0) window.scrollBy(0, top); // the first match, not the middle of the last search
  };
  const groups = HELP_GROUPS.map((g) => ({ g, topics: shown.filter((t) => t.group === g) })).filter((x) => x.topics.length);

  return (
    <div className="help">
      <div className="page-head help-head"><div><h1>Help</h1><p>How to use MADAME, which files it reads, and what each page does</p></div></div>
      <aside className="help-toc" ref={list} aria-label="Help topics">
        <input ref={field} className="input" type="search" placeholder="Search help" value={q} onChange={(e) => search(e.target.value)} aria-label="Search help" />
        <select className="help-jump" aria-label="Go to a topic" value={current} onChange={(e) => go(e.target.value)}>
          {groups.map(({ g, topics }) => <optgroup key={g} label={g}>{topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</optgroup>)}
        </select>
        <div className="help-list">
          {groups.map(({ g, topics }) => (
            <div key={g}>
              <div className="help-group">{g}</div>
              {topics.map((t) => <button key={t.id} className={'help-link' + (current === t.id ? ' on' : '')} aria-current={current === t.id || undefined} onClick={() => go(t.id)}>{t.title}</button>)}
            </div>
          ))}
        </div>
      </aside>
      <div className="help-body" ref={body}>
        {words.length > 0 && <div className="help-found" role="status">{shown.length ? `${shown.length} ${shown.length === 1 ? 'topic mentions' : 'topics mention'} “${q.trim()}”.` : `Nothing matches “${q.trim()}”.`} <button className="link-btn" onClick={() => { setQ(''); field.current?.focus(); }}>Show all topics</button></div>}
        {groups.map(({ g, topics }) => (
          <section key={g}>
            <h2 className="help-h">{g}</h2>
            {topics.map((t) => <Topic key={t.id} t={t} ctx={ctx} />)}
          </section>
        ))}
      </div>
    </div>
  );
}

const shownRef = (k: RefKey) => { const { postponed } = reference(k); return !postponed || offered(postponed); };
const cited = (refs: NonNullable<HelpTopic['refs']>) => (Object.entries(refs) as [RefKey, string][]).filter(([k]) => shownRef(k));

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

function Topic({ t, ctx }: { t: HelpTopic; ctx: Ctx }) {
  return (
    <article id={`help-${t.id}`} className="help-topic">
      <div className="help-topic-head">
        <h3 tabIndex={-1}>{t.title}</h3>
        {t.tools && <ToolMarks ids={t.tools} h={18} link />}
        {t.open && <button className="btn small" aria-label={`Open this page: ${viewOf(t.open as TabId).label}`} onClick={() => ctx.goto(t.open as TabId)}>Open this page</button>}
      </div>
      {t.body.map((p, i) => <p key={i}>{rich(p)}</p>)}
      {t.steps && <ol>{t.steps.map((p, i) => <li key={i}>{rich(p)}</li>)}</ol>}
      {t.points && <ul>{t.points.map((p, i) => <li key={i}>{rich(p)}</li>)}</ul>}
      {t.commands && <pre className="help-code"><code>{t.commands}</code></pre>}
      {formatsOf(t.id).map((f, i, all) => (
        <details className="help-example" key={f.file} open={i === 0 || undefined}>
          <summary>{all.length > 1 ? `Example, ${f.tool}` : 'Example'}: <code>{f.file}</code></summary>
          {f.note && <p className="small muted">{f.note}</p>}
          <ExampleLines format={f} />
          <button className="btn small" aria-label={`Download example: ${f.file}`} onClick={() => download(f.file, f.text)}>Download example</button>
        </details>
      ))}
      {t.list && <References />}
      {t.refs && <p className="small muted">See: {cited(t.refs).map(([k, about], i) => <Fragment key={k}>{i > 0 && '; '}<a href={linkOf(reference(k))} target="_blank" rel="noreferrer noopener">{shortRef(k)}</a>{about && ` (${about})`}</Fragment>)}.</p>}
    </article>
  );
}
