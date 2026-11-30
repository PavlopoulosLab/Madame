// Help: a searchable manual with a contents list. Links of the form #help/<topic> open a topic directly.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { download } from '../../lib/io/export';
import { ToolMarks } from '../../ui';
import { HELP, HELP_GROUPS, type HelpTopic } from './helpContent';

/** **bold** and `code` in help text */
function rich(s: string): ReactNode {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : <Fragment key={i}>{p}</Fragment>));
}

export const topicFromHash = (h: string) => (h.replace('#', '').split('/')[1] ?? '');

export default function Help({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState(() => topicFromHash(location.hash));
  useEffect(() => {
    const on = () => setTopic(topicFromHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (!topic) return;
    const el = document.getElementById(`help-${topic}`);
    if (el) setTimeout(() => el.scrollIntoView({ behavior: 'auto', block: 'start' }), 250);
  }, [topic]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return HELP;
    return HELP.filter((t) => { const hay = [t.title, ...t.body, ...(t.points ?? []), t.commands ?? ''].join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); });
  }, [q]);
  const go = (id: string) => { history.replaceState(null, '', `#help/${id}`); setTopic(id); };

  return (
    <div className="help">
      <aside className="help-toc card">
        <input className="input" type="search" placeholder="Search help…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search help" />
        {HELP_GROUPS.map((g) => {
          const ts = shown.filter((t) => t.group === g);
          if (!ts.length) return null;
          return (
            <div key={g}>
              <div className="help-group">{g}</div>
              {ts.map((t) => <button key={t.id} className={'help-link' + (topic === t.id ? ' on' : '')} onClick={() => go(t.id)}>{t.title}</button>)}
            </div>
          );
        })}
        {!shown.length && <p className="small muted">Nothing matches “{q}”.</p>}
      </aside>
      <div className="help-body">
        {HELP_GROUPS.map((g) => {
          const ts = shown.filter((t) => t.group === g);
          if (!ts.length) return null;
          return (
            <section key={g}>
              <h2 className="help-h">{g}</h2>
              {ts.map((t) => <TopicCard key={t.id} t={t} ctx={ctx} on={topic === t.id} />)}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function TopicCard({ t, ctx, on }: { t: HelpTopic; ctx: Ctx; on: boolean }) {
  return (
    <article id={`help-${t.id}`} className={'card help-topic' + (on ? ' on' : '')}>
      <div className="help-topic-head">
        <h3>{t.title}</h3>
        {t.tools && <ToolMarks ids={t.tools} h={18} link />}
        {t.open && <button className="btn small" onClick={() => ctx.goto(t.open as TabId)}>Open this view →</button>}
      </div>
      {t.body.map((p, i) => <p key={i}>{rich(p)}</p>)}
      {t.points && <ul>{t.points.map((p, i) => <li key={i}>{rich(p)}</li>)}</ul>}
      {t.commands && <pre className="help-code"><code>{t.commands}</code></pre>}
      {t.example && (
        <div className="help-example">
          <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="small muted">Example: <code>{t.example.name}</code></span>
            <button className="btn small" onClick={() => download(t.example!.name, t.example!.content)}>Download example</button>
          </div>
          <pre className="help-code"><code>{t.example.content}</code></pre>
        </div>
      )}
      {t.refs && <p className="small muted" style={{ marginBottom: 0 }}>See: {t.refs.join('; ')}.</p>}
    </article>
  );
}
