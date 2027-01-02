// A page whose input is missing says so in one form: what is needed and why, then three ways on, each with its real target:
// load it, try an example, or see what the file has to look like.
import { useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { MEASURES, measureOf } from '../../lib/core/types';
import { Lede, Modal } from '../../ui';
import { FormatInfo } from '../data/FormatPreview';
import type { Place } from '../help/fileFormats';

/** Opens the rule and the real examples of the files that are needed here. */
export function RequiredFormat({ places }: { places: Place[] }) {
  const [open, setOpen] = useState(false), close = () => setOpen(false);
  return <>
    <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>View required format</button>
    {open && <Modal title="Required format" className="explain" onDismiss={close} onOutside={close} close="Close"><div className="explain-body formats">{places.map((p) => <FormatInfo key={p} place={p} />)}</div></Modal>}
  </>;
}

/** `children`: choices of the page that can supply the input too, above the buttons, or the drop box in their place */
export function MissingInput({ title, why, more, load, onExample, format, children }: {
  title: string; /** one or two short sentences */ why: ReactNode; /** everything else, in a popup */ more?: ReactNode;
  load?: { label: string; go: () => void }; onExample?: () => void; format?: Place[]; children?: ReactNode;
}) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <Lede title={title} more={more}>{why}</Lede>
      {children}
      {load && <div className="row">
        <button type="button" className="btn primary" onClick={load.go}>{load.label}</button>
        {onExample && <button type="button" className="btn" onClick={onExample}>Try an example</button>}
        {format && <RequiredFormat places={format} />}
      </div>}
    </section>
  );
}

/** For methods that need to know how many reads a sample had. */
export const NoCounts = ({ ctx, example }: { ctx: Ctx; example: () => void }) => (
  <MissingInput title="Read counts are missing" why={`Original read counts are required. These data hold ${MEASURES[measureOf(ctx.ds)].plural}, which do not say how many reads a sample had.`}
    load={{ label: 'Load counts', go: () => ctx.goto('data') }} onExample={example} format={['table']} />
);
