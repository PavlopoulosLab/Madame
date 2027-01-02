// Find: one box for pages, analyses inside pages, samples, taxa and help, opened with the button in the header or ⌘K / Ctrl K.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Ctx } from './context';
import { ICON } from './icons';
import type { search, TOPICS } from './findTopics';
import { TABS, matchesName, matchesPage, matchesTool, titleOf, workspaceOf } from './navigation';

const PINS = 'madame.tools';
const storedPins = (): string[] => { try { const a = JSON.parse(localStorage.getItem(PINS) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const FIND = 'madame:find';
/** Open Find from elsewhere, for example from the menu of advanced analyses. */
export const openFind = () => window.dispatchEvent(new Event(FIND));
interface Hit { key: string; label: string; where: string; /** why it is in the list */ why?: string; tool?: string; go: () => void }

export function Quick({ ctx }: { ctx: Ctx }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [pins, setPins] = useState(storedPins);
  const [known, setKnown] = useState<typeof TOPICS>([]); // the analyses inside the pages, read when Find opens first
  const help = useRef<typeof search>(); // and the search of Help, read with them
  const show = () => { if (!known.length) void import('./findTopics').then((m) => { help.current = m.search; setKnown(m.TOPICS); }, () => { /* the pages are found without them */ }); if (!box.current?.open) box.current?.showModal(); input.current?.focus(); input.current?.select(); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); show(); } };
    window.addEventListener('keydown', key);
    window.addEventListener(FIND, show);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener(FIND, show); };
  }, []);
  const word = q.trim().toLowerCase(), named = !word || /[\p{L}\p{N}]/u.test(word); // a sign such as + is in no name of a page
  const analyses = word && named ? known.filter((t) => matchesName(`${t.label} ${t.words ?? ''}`, q)) : [];
  const topics: Hit[] = analyses.map((t) => ({ key: `topic ${t.label}`, label: t.label, where: titleOf(t.tab), why: t.detail + (t.design && ctx.design ? ', which is set' : ''),
    go: () => { if (t.design && !ctx.design) { ctx.goto(t.tab); ctx.openSettings('compare'); } else ctx.open(t); } }));
  // a page found by its name, or by the name it had before, comes first; one found by a word in its description says so, unless its analyses are listed already
  const pages = TABS.filter((t) => named && matchesTool(t.id, q) && (!word || matchesPage(t.id, q) || !analyses.some((a) => a.tab === t.id)))
    .sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)))
    .map((t): Hit & { named: boolean } => ({ key: t.id, label: t.label, where: workspaceOf(t.id)?.label ?? '', tool: t.id, why: t.blurb, named: !word || matchesPage(t.id, q), go: () => ctx.goto(t.id) }));
  const like = (names: string[]) => (word ? names.filter((x) => x.toLowerCase().includes(word)) : []), alike = { samples: like(ctx.proc.samples), taxa: like(ctx.proc.taxa) };
  const cut = (['samples', 'taxa'] as const).filter((k) => alike[k].length > 6).map((k) => `6 of ${alike[k].length} ${k}`).join(' and ');
  const things: Hit[] = !word ? [] : (['samples', 'taxa'] as const).flatMap((k) => alike[k].slice(0, 6)
    .map((x) => ({ key: `${k} ${x}`, label: x, where: k === 'samples' ? 'Sample' : 'Taxon', go: () => { ctx.focus(k, x); ctx.goto(k === 'samples' ? 'samples' : 'taxon'); } })));
  // help topics found by their name; the topic of a page is left out, because the page itself is listed
  const manual: Hit[] = word && named && help.current ? help.current(q).filter((h) => h.named && h.topic.page !== h.topic.id).slice(0, 5)
    .map(({ topic: t, line }) => ({ key: `help ${t.id}`, label: t.title, where: 'Help', why: line.map((p) => p.text).join(''), go: () => ctx.goto('help', t.id) })) : [];
  const hits: Hit[] = [...things, ...pages.filter((p) => p.named), ...topics, ...pages.filter((p) => !p.named), ...manual]; // Enter opens the first one
  const open = (h: Hit) => { box.current?.close(); h.go(); };
  const onKey = (e: ReactKeyboardEvent) => { if (e.key === 'Enter' && word && !e.nativeEvent.isComposing && hits.length) { e.preventDefault(); open(hits[0]); } if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); box.current?.querySelector<HTMLElement>('.find-hit')?.focus(); } };
  const pin = (id: string) => {
    const next = pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id];
    setPins(next);
    try { localStorage.setItem(PINS, JSON.stringify(next)); } catch { /* this visit only */ }
  };
  return (
    <>
      <button className="bar-btn" onClick={show} aria-label="Find" title="Find a page, an analysis, a sample or a taxon (⌘ K or Ctrl K)">{ICON.find}<span className="label">Find</span></button>
      <dialog className="find" ref={box} aria-label="Find" onClick={(e) => { if (e.target === e.currentTarget) box.current?.close(); }}>
        <div className="row"><input ref={input} className="input" aria-label="Find" placeholder="Page, sample or taxon" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
          <button className="btn" onClick={() => box.current?.close()}>Close</button></div>
        <ul>
          {hits.map((h) => <li key={h.key}>
            <button className="find-hit" onClick={() => open(h)}><span><b>{h.label}</b>{h.why && <small>{h.why}</small>}</span><small className="where">{h.where}</small></button>
            {h.tool && <button className="find-pin" title="Keep at the top of this list" aria-label={`Favourite ${h.label}`} aria-pressed={pins.includes(h.tool)} onClick={() => pin(h.tool!)}>{pins.includes(h.tool) ? '★' : '☆'}</button>}
          </li>)}
        </ul>
        {cut && <p className="small muted">{cut} with this name are shown. Type more of the name to see the others.</p>}
        <p role="status" className={hits.length ? 'sr-only' : undefined}>{!hits.length ? 'Nothing found. Try another word, or a part of the name.' : word ? `${hits.length} ${cut ? 'shown' : 'found'}, first: ${hits[0].label}` : ''}</p>
      </dialog>
    </>
  );
}
