// Every section of a page folds to its title. Sections marked `data-closed` start folded: extra views that not everybody needs.
// The arrow is added here, to the cards the page has drawn, so that no page has to take care of it.
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chevron } from './StepPath';

export interface Card { el: HTMLElement; label: string }
/** what the user opened or closed, until the page is reloaded; numbers in a title change with the result */
const choices = new Map<string, boolean>();
const FOLD = 'madame:fold';
/** Open or fold a section from elsewhere, for example from the list of sections. */
export const fold = (el: HTMLElement, closed: boolean) => el.dispatchEvent(new CustomEvent(FOLD, { detail: closed }));

const ids = new WeakMap<HTMLElement, number>();
let last = 0;
const idOf = (el: HTMLElement) => ids.get(el) ?? (ids.set(el, ++last), last);

export const Folds = ({ cards, tab }: { cards: Card[]; tab: string }) => <>{cards.map((c) => <Fold key={idOf(c.el)} {...c} tab={tab} />)}</>;

function Fold({ el, label, tab }: Card & { tab: string }) {
  const key = `${tab} ${label.replace(/[\d.,%]+/g, '')}`;
  const [host] = useState(() => { const h = document.createElement('div'); h.className = 'fold'; return h; });
  const [closed, setClosed] = useState(() => choices.get(key) ?? el.hasAttribute('data-closed'));
  useLayoutEffect(() => { el.prepend(host); return () => { host.remove(); delete el.dataset.fold; }; }, [el, host]);
  useLayoutEffect(() => { el.dataset.fold = closed ? 'closed' : 'open'; }, [el, closed]);
  const change = (next: boolean) => { choices.set(key, next); setClosed(next); };
  useEffect(() => {
    const on = (e: Event) => change((e as CustomEvent<boolean>).detail);
    el.addEventListener(FOLD, on);
    return () => el.removeEventListener(FOLD, on);
  });
  const button = <button type="button" aria-expanded={!closed} aria-label={closed ? undefined : `Fold: ${label}`} title={closed ? 'Open this section' : 'Fold this section'} onClick={() => change(!closed)}><Chevron />{closed && <span>{label}</span>}</button>;
  return createPortal(closed ? <h2>{button}</h2> : button, host);
}
