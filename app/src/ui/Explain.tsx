// Explanations that open on demand, so that a page shows what to do and what came out, not how everything works.
import { useState, type ReactNode } from 'react';
import { Modal } from './Modal';
import './modal.css';

/** A text button that opens an explanation in a popup (on a phone a sheet from the bottom). Escape, "Close" and a click outside close it.
 * `title` heads the popup; `label` is the button, when it should be shorter. */
export function Explain({ title, label = title, children }: { title: string; label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false), close = () => setOpen(false);
  return <>
    <button type="button" className="about-btn" aria-haspopup="dialog" aria-label={label === title ? undefined : `${label}: ${title}`} onClick={() => setOpen(true)}>{label}</button>
    {open && <Modal title={title} className="explain" onDismiss={close} onOutside={close} close="Close"><div className="explain-body">{children}</div></Modal>}
  </>;
}

/** How a method works, what it assumes and whom to cite. */
export const About = ({ children, title = 'How this works', inline }: { children: ReactNode; title?: string; /** in the page itself: data, not an explanation */ inline?: boolean }) =>
  inline ? <details className="about"><summary>{title}</summary><div>{children}</div></details> : <Explain title={title}>{children}</Explain>;

/** The one short sentence under the title of a section; everything else about it opens with "More". */
export const Lede = ({ children, more, title = 'More about this' }: { children: ReactNode; more?: ReactNode; title?: string }) =>
  <p className="lede">{children}{more && <> <Explain title={title} label="More">{more}</Explain></>}</p>;
