// Find: one box for pages, samples and taxa, opened with the button in the header or ⌘K / Ctrl K.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Ctx } from './context';
import { ICON } from './icons';
import { TABS, matchesTool, viewOf, workspaceOf } from './navigation';

const PINS = 'madame.tools';
const storedPins = (): string[] => { try { const a = JSON.parse(localStorage.getItem(PINS) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
interface Hit { key: string; label: string; where: string; tool?: string; go: () => void }

export function Quick({ ctx }: { ctx: Ctx }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [pins, setPins] = useState(storedPins);
  const show = () => { if (!box.current?.open) box.current?.showModal(); input.current?.focus(); input.current?.select(); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); show(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const word = q.trim().toLowerCase();
  const pages: Hit[] = TABS.filter((t) => matchesTool(t.id, q)).sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)))
    .map((t) => ({ key: t.id, label: viewOf(t.id).label, where: workspaceOf(t.id)?.label ?? '', tool: t.id, go: () => ctx.goto(t.id) }));
  const things: Hit[] = !word ? [] : (['samples', 'taxa'] as const).flatMap((k) => ctx.proc[k].filter((x) => x.toLowerCase().includes(word)).slice(0, 6)
    .map((x) => ({ key: `${k} ${x}`, label: x, where: k === 'samples' ? 'Sample' : 'Taxon', go: () => { ctx.focus(k, x); ctx.goto(k === 'samples' ? 'samples' : 'taxon'); } })));
  const hits = [...things, ...pages]; // Enter opens the first one
  const open = (h: Hit) => { box.current?.close(); h.go(); };
  const onKey = (e: ReactKeyboardEvent) => { if (e.key === 'Enter' && word && !e.nativeEvent.isComposing && hits.length) { e.preventDefault(); open(hits[0]); } if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); box.current?.querySelector<HTMLElement>('.find-hit')?.focus(); } };
  const pin = (id: string) => {
    const next = pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id];
    setPins(next);
    try { localStorage.setItem(PINS, JSON.stringify(next)); } catch { /* this visit only */ }
  };
  return (
    <>
      <button className="bar-btn" onClick={show} aria-label="Find" title="Find a page, a sample or a taxon (⌘ K or Ctrl K)">{ICON.find}<span className="label">Find</span></button>
      <dialog className="find" ref={box} aria-label="Find" onClick={(e) => { if (e.target === e.currentTarget) box.current?.close(); }}>
        <div className="row"><input ref={input} className="input" aria-label="Find" placeholder="A page, a sample or a taxon" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
          <button className="btn" onClick={() => box.current?.close()}>Close</button></div>
        <ul>
          {hits.map((h) => <li key={h.key}>
            <button className="find-hit" onClick={() => open(h)}><b>{h.label}</b><small>{h.where}</small></button>
            {h.tool && <button className="find-pin" title="Keep at the top of this list" aria-label={`Favourite ${h.label}`} aria-pressed={pins.includes(h.tool)} onClick={() => pin(h.tool!)}>{pins.includes(h.tool) ? '★' : '☆'}</button>}
          </li>)}
        </ul>
        <p role="status" className={hits.length ? 'sr-only' : undefined}>{!hits.length ? 'Nothing found. Try another word, or a part of the name.' : word ? `${hits.length} found, first: ${hits[0].label}` : ''}</p>
      </dialog>
    </>
  );
}
