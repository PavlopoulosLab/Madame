// The question before another dataset takes the place of an analysis with unsaved work, or before such an analysis leaves the
// list of open ones, and the frame that the dialogs of this folder share. Nothing here discards anything: the answer goes to the caller.
import { Modal } from '../../ui/Modal';
import { NOT_IN_FILE } from './names';
import type { Answer, Question } from './types';
import { MAX_OPEN } from './workspace';
import './switch.css';

const count = (n: number, one: string) => `${n.toLocaleString('en')} ${n === 1 ? one : one + 's'}`;
export const sizeText = (samples: number, features: number) => `${count(samples, 'sample')}, ${count(features, 'feature')}`;

export { Modal } from '../../ui/Modal';

/** "settings, 2 branches and edited report text"; of a long list the first four */
export function listChanges(all: readonly { text: string }[]) {
  const words = all.length > 5 ? [...all.slice(0, 4).map((c) => c.text), `${all.length - 4} more`] : all.map((c) => c.text);
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** `onAnswer('zip')`: nothing is replaced, and the page with "Download analysis ZIP" opens for this analysis */
export function SwitchDialog({ question: q, onAnswer, busy = false }: { question: Question; onAnswer: (a: Answer | 'zip') => void; busy?: boolean }) {
  // aria-disabled keeps the focus on the button that was pressed
  const button = (answer: Answer, text: string, more: { className: string; 'data-first'?: boolean }) =>
    <button type="button" {...more} aria-disabled={busy || undefined} onClick={() => { if (!busy) onAnswer(answer); }}>{text}</button>;
  return (
    <Modal title={q.about === 'close' ? 'Close this analysis?' : q.about ? 'An open analysis has to leave this tab' : 'You have an analysis in progress'} className="switch" busy={busy} onDismiss={() => onAnswer('cancel')}>
      <div className="switch-open">
        <b>{q.open.name}</b>
        <span>{sizeText(q.open.samples, q.open.features)}</span>
        {q.changes.length > 0 && <span>Not saved yet: {listChanges(q.changes)}.</span>}
      </div>
      <p>{q.about === 'close' ? 'It will leave this tab. Save it first?'
        : q.about === 'limit' ? <><b>{q.incoming}</b> is one too many: this tab holds {MAX_OPEN} open analyses at most. Save this one first?</>
        : q.about ? <>There is not enough memory for it beside <b>{q.incoming}</b>. Save it first?</>
        : <><b>{q.incoming}</b> will take its place. Save your analysis first?</>}</p>
      {q.problem && <p className="note" role="alert"><b>The analysis was not saved.</b> {q.problem} It is still open and unchanged, so you can try again.</p>}
      <p className="ws-small">{q.recoverable
        ? 'Without saving, it stays in the list “Open analyses” of this tab until the tab is closed or reloaded.'
        : q.about ? 'After that, only a session file brings this analysis back.'
        : 'These data are too large to be kept in memory. After the switch, only a session file brings this analysis back.'}</p>
      {q.changes.some((c) => c.part === 'figures') && <p>{NOT_IN_FILE} <button type="button" className="link-btn" disabled={busy} onClick={() => onAnswer('zip')}>Go to “Download analysis ZIP”</button></p>}
      <div className={q.elsewhere ? 'switch-actions' : 'switch-actions three'}>
        {button('save', busy ? 'Saving…' : q.about === 'close' ? 'Save and close' : 'Save and continue', { className: 'btn primary', 'data-first': true })}
        {q.elsewhere && button('elsewhere', 'Open in another tab', { className: 'btn' })}
        {button('discard', q.about === 'close' ? 'Close without saving' : 'Continue without saving', { className: 'btn quiet' })}
        {button('cancel', 'Cancel', { className: 'btn quiet' })}
      </div>
      <p className="ws-small">A session file holds all data and metadata, which can include clinical information.{q.changes.some((c) => c.part === 'results') && ' Finished calculations are not in it: their settings are, and you run them again.'}</p>
    </Modal>
  );
}

/** before a session with studies or results of R packages is saved */
export function SaveDialog({ onSave, onClose }: { onSave: (results: boolean) => void; onClose: () => void }) {
  return (
    <Modal title="What should the file hold?" onDismiss={onClose}>
      <p>This analysis has results that take time or other files to get back: studies of the meta-analysis, or results of R packages.</p>
      <div className="ws-foot"><button data-first type="button" className="btn primary" onClick={() => onSave(true)}>Save data, settings and computed results</button>
        <button type="button" className="btn" onClick={() => onSave(false)}>Save data and settings</button>
        <button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}
