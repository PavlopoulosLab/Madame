// Open and save the whole analysis as a file: two named buttons where the header has room, one named menu where it has not.
import { useId } from 'react';
import { ICON } from './icons';
import { Chevron } from './StepPath';
import { usePopover } from './usePopover';

export function SessionButtons({ onOpen, onSave }: { onOpen: () => void; onSave: () => void }) {
  const { open, setOpen, box, button } = usePopover(), id = useId();
  const pick = (act: () => void) => () => { setOpen(false); button.current?.focus(); act(); };
  return (
    <>
      <button className="bar-btn session" title="Open a saved MADAME session file" onClick={onOpen}>{ICON.open}Open session</button>
      <button className="bar-btn session" title="Save the whole analysis (data, settings, figure styles) as a file on your computer" onClick={onSave}>{ICON.save}Save session</button>
      <div className="session-menu" ref={box}>
        <button ref={button} className="bar-btn" aria-label="Session: open or save" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Session<Chevron /></button>
        {open && <div className="session-panel" id={id} data-panel>
          <button onClick={pick(onOpen)}>{ICON.open}<span><b>Open session</b><small>Go on from a saved MADAME file</small></span></button>
          <button onClick={pick(onSave)}>{ICON.save}<span><b>Save session</b><small>Data, settings and figure styles</small></span></button>
        </div>}
      </div>
    </>
  );
}
