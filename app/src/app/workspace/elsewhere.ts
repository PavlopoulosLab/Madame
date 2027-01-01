// Opening a study in another tab. The address says what to open: a tutorial, a published study, or a study of a repository by
// its public numbers, as #open=<page>/<base64url of a DatasetRef>. Never files of the user: an address is kept in the history
// of the browser. Whatever comes in through an address is checked as if it came from a stranger, because it can.
import type { DatasetRef } from '../../lib/core/types';
import { cleanRef } from '../../lib/io/session';
import { sourceById } from '../../lib/io/sources';
import { TABS, type TabId } from '../navigation';

type Example = NonNullable<Extract<DatasetRef, { kind: 'example' }>['example']>;
// a record, so that the compiler asks for every tutorial
const EXAMPLES: Record<Example, true> = { ibd: true, strains: true, absolute: true, resistome: true, crispr: true, timecourse: true, lowbiomass: true, functions: true, multiomics: true, virome: true, mags: true };
const MAX = 12_000, TEXT = 300;
/** an address as the browser would ask for it, so that `..` cannot lead out of the folder */
const exact = (url: string) => { try { return new URL(url).href === url; } catch { return false; } };
const MGNIFY = ['https://www.ebi.ac.uk/metagenomics/', ...(sourceById('mgnify')?.hosts ?? [])];

/** Exactly the fields that an address may hold, or null. Nothing else of the reference gets in or out. */
function publicRef(raw: unknown): DatasetRef | null {
  const r = raw === undefined ? undefined : cleanRef(raw);
  const plain = (...texts: string[]) => texts.every((t) => t.length <= TEXT && !/\p{C}/u.test(t));
  switch (r?.kind) {
    case 'example': { const example = r.example ?? 'ibd'; return Object.prototype.hasOwnProperty.call(EXAMPLES, example) ? { kind: 'example', example } : null; }
    case 'public': return sourceById(r.id)?.kind === 'example' ? { kind: 'public', id: r.id } : null;
    case 'mgnify': return /^[\w.-]{1,60}$/.test(r.accession) && r.mgys.length <= 20 && plain(r.studyName, r.label, r.tableUrl) && exact(r.tableUrl) && MGNIFY.some((h) => r.tableUrl.startsWith(h))
      ? { kind: 'mgnify', accession: r.accession, mgys: r.mgys, studyName: r.studyName, tableUrl: r.tableUrl, label: r.label } : null;
    case 'curated': return { kind: 'curated', studies: [...r.studies], site: r.site };
    default: return null;
  }
}
const isPage = (tab: string): tab is TabId => tab !== 'home' && TABS.some((t) => t.id === tab);

const encode = (x: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(x)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = (s: string): unknown => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));

/** The part of the address after the page's own, or null for data that another tab cannot open by itself. */
export function addressOf(ref: DatasetRef | undefined, tab: TabId = 'check'): string | null {
  if (!ref) return null;
  // names of studies are only for display, so they are fitted instead of refused
  const fit = (t: string) => [...t.replace(/\p{C}+/gu, ' ')].slice(0, 140).join('');
  const clean = publicRef(ref.kind === 'mgnify' ? { ...ref, studyName: fit(ref.studyName), label: fit(ref.label) } : ref);
  if (!clean || !isPage(tab)) return null;
  const address = `#open=${tab}/${encode(clean)}`;
  return address.length <= MAX ? address : null;
}

/** What an address asks to open; null when it is another kind of address; a problem when it is damaged or not allowed. */
export function parseOpenHash(hash: string): { ref: DatasetRef; tab: TabId } | { problem: string } | null {
  if (!/^#?open=/.test(hash)) return null;
  const broken = { problem: 'This link is incomplete or damaged. Choose the study under Load data.' };
  if (hash.length > MAX) return broken;
  const [, tab, body] = /^#?open=([a-z]{1,30})\/([\w-]+)$/.exec(hash) ?? [];
  if (!body || !isPage(tab)) return broken;
  try {
    const ref = publicRef(decode(body));
    return ref ? { ref, tab } : { problem: 'This link asks for data that MADAME does not open from a link. Choose the study under Load data.' };
  } catch { return broken; }
}

// ---------- the one-time mark ----------
// A repository is asked at once only for a click in MADAME. That click leaves the address in sessionStorage; the browser copies
// it into the tab that opens, which takes it out. A link from anywhere else has no mark, so the new tab asks first.
const MARK = 'madame-open-mark';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** Reading sessionStorage itself throws where storage is switched off. */
const session = (w: { sessionStorage: Store }): Store | null => { try { return w.sessionStorage; } catch { return null; } };

/** True once, when this tab was opened by a click in MADAME on exactly this address. */
export function takeMark(hash: string, store: Store | null = session(window)): boolean {
  try {
    const mark = store?.getItem(MARK);
    store?.removeItem(MARK);
    return !!mark && mark === (hash.startsWith('#') ? hash : `#${hash}`);
  } catch { return false; }
}

interface Opener { sessionStorage: Store; location: Pick<Location, 'pathname' | 'search'>; open: (url: string, target: string) => unknown }
/** Opens the data in a new tab. False when they cannot be opened there, or when the browser does not open one. Needs a click. */
export function openInNewTab(ref: DatasetRef, tab?: TabId, w: Opener = window): boolean {
  const address = addressOf(ref, tab);
  if (!address) return false;
  const store = session(w);
  try { store?.setItem(MARK, address); } catch { /* the new tab asks first */ }
  try {
    // without "noopener": that would also stop the copy of sessionStorage. The page is our own.
    return !!w.open(`${w.location.pathname}${w.location.search}${address}`, '_blank');
  } catch { return false; } finally { try { store?.removeItem(MARK); } catch { /* as above */ } }
}
