// The words of the session dialogs, the menu and the status: what they must say, and what they must never claim.
import { strict as assert } from 'node:assert';
import { createElement as h, type FunctionComponent } from 'react';
// @ts-expect-error: no types for this entry; the one for Node asks for modules that a bundle cannot give
import { renderToStaticMarkup } from 'react-dom/server.browser';
import { ContinueHere } from '../app/workspace/ContinueHere';
import { LocalSettings, RETENTION, type LocalSettingsProps } from '../app/workspace/LocalSettings';
import { RecentAnalyses, ago, bytesText, type RecentAnalysesProps } from '../app/workspace/RecentAnalyses';
import { RestoreNote } from '../app/workspace/RestoreNote';
import { STATUS, SaveStatus, statusTip } from '../app/workspace/SaveStatus';
import { SessionMenu } from '../app/workspace/SessionMenu';
import { SwitchDialog, listChanges } from '../app/workspace/SwitchDialog';
import type { LocalEntry, Question, SaveState } from '../app/workspace/types';

const no = () => {};
const html = <P extends object>(c: FunctionComponent<P>, p: P) => renderToStaticMarkup(h(c, p)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const words = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const buttons = (s: string) => [...s.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => words(m[1]).trim());
const shown: string[] = [];
const see = <P extends object>(c: FunctionComponent<P>, p: P) => { const s = html(c, p); shown.push(s); return s; };

// the question before a switch
const q: Question = { open: { name: 'Colorectal cancer, five cohorts', samples: 551, features: 1232 }, incoming: 'American Gut', changes: [{ part: 'settings', text: 'settings' }, { part: 'branches', text: '2 branches' }, { part: 'texts', text: 'edited report text' }], elsewhere: true, recoverable: true };
let s = see(SwitchDialog, { question: q, onAnswer: no });
for (const t of ['You have an analysis in progress', 'Colorectal cancer, five cohorts', '551 samples, 1,232 features', 'American Gut will take its place', 'Not saved yet: settings, 2 branches and edited report text.', 'stays in the memory of this tab until', 'can include clinical information']) assert.ok(words(s).includes(t), t);
assert.deepEqual(buttons(s), ['Save and continue', 'Open in another tab', 'Continue without saving', 'Cancel']);
assert.match(s, /class="btn primary"[^>]*>Save and continue/);
assert.equal(s.match(/btn primary/g)!.length, 1, 'one primary button');
assert.ok(!words(s).includes('Finished calculations'));
assert.ok(words(see(SwitchDialog, { question: { ...q, changes: [{ part: 'results', text: '1 finished calculation (network)' }] }, onAnswer: no })).includes('Finished calculations are not in it'), 'saving does not promise results that the file does not hold');
assert.match(s, /<dialog[^>]*aria-labelledby="([^"]+)"[^>]*><h2 id="\1"/);
s = see(SwitchDialog, { question: { ...q, elsewhere: false, recoverable: false, problem: 'The disk is full.' }, onAnswer: no });
assert.ok(!buttons(s).includes('Open in another tab'), 'only what another tab can open is offered there');
assert.ok(words(s).includes('only a session file brings this analysis back') && !words(s).includes('stays in the memory'));
assert.match(s, /role="alert"[^>]*><b>The analysis was not saved\.<\/b> The disk is full\./);
s = see(SwitchDialog, { question: q, onAnswer: no, busy: true });
assert.equal(s.match(/<button[^>]*aria-disabled="true"/g)!.length, 4);
assert.ok(buttons(s).includes('Saving…'));
assert.ok(words(html(SwitchDialog, { question: { ...q, open: { name: 'x', samples: 1, features: 1 }, changes: [] }, onAnswer: no })).includes('1 sample, 1 feature'));
const many = (n: number) => listChanges(Array.from({ length: n }, (_, i) => ({ text: `c${i + 1}` })));
assert.deepEqual([0, 1, 2, 5, 7].map(many), ['', 'c1', 'c1 and c2', 'c1, c2, c3, c4 and c5', 'c1, c2, c3, c4 and 3 more']);

// the status: words and a shape for each state, and the four places in every tooltip
const states = Object.keys(STATUS) as SaveState[], shapes = new Set<string>();
assert.equal(states.length, 8);
for (const state of states) {
  s = see(SaveStatus, { state });
  shapes.add(/<svg[^>]*>(.*?)<\/svg>/.exec(s)![1]);
  assert.ok(words(s).includes(STATUS[state].words), state);
  for (const place of ['Memory:', 'Local copy:', 'Session file:', 'Snapshot:']) assert.ok(statusTip(state).includes(place), `${state}: ${place}`);
}
assert.equal(shapes.size, states.length, 'no two states share a sign');
assert.equal(STATUS.downloading.words, 'Download started');
assert.ok(!/saved/i.test(STATUS.downloading.words + STATUS.downloading.short + STATUS.downloading.means), 'a started download is never called saved');
assert.match(STATUS.local.means, /not in a session file/);

// the menu: drawn closed on the server; its entries are tested in the browser
s = see(SessionMenu, { state: 'unsaved', previous: null, local: { on: false, days: '7', count: 0 }, onSave: no, onOpen: no, onRestore: no, onRecent: no, onSettings: no, onNew: no });
assert.match(s, /aria-haspopup="menu" aria-expanded="false"/);
assert.match(words(s), /Session\s*, Unsaved changes/);

// recent analyses
const now = new Date(2027, 0, 1, 14, 30).getTime(), min = 6e4, entry: LocalEntry = { id: 'a', name: 'Diet swap study', samples: 222, features: 130, saved: now - 12 * min, bytes: 4.25e6, kind: 'auto', inUse: true };
const recent: RecentAnalysesProps = { entries: [entry, { ...entry, id: 'b', name: 'CRC', kind: 'kept', inUse: false, saved: new Date(2026, 11, 31, 9).getTime() }], on: true, now, onOpen: no, onDownload: no, onRename: no, onDelete: no, onDeleteAll: no, onSettings: no, onClose: no };
s = see(RecentAnalyses, recent);
for (const t of ['Diet swap study', '222 samples, 130 features, 4.3 MB', 'Last saved 12 minutes ago', 'saved automatically; open in a tab now', 'Last saved yesterday', 'Kept by you', 'Files that you downloaded earlier cannot be listed here']) assert.ok(words(s).includes(t), t);
assert.match(s, /<time[^>]*title="Friday,? 1 January 2027[^"]*14:18"/);
assert.deepEqual(buttons(s), ['Open', 'Download', 'Rename', 'Delete', 'Open', 'Download', 'Rename', 'Delete', 'Delete all locally saved analyses', 'Close']);
s = see(RecentAnalyses, { ...recent, entries: [] });
assert.ok(words(s).includes('No copies yet') && !buttons(s).some((b) => b.startsWith('Delete')));
s = see(RecentAnalyses, { ...recent, entries: [], on: false });
assert.ok(words(s).includes('Local copies are switched off') && buttons(s).includes('Local recovery settings'));
assert.ok(words(see(RecentAnalyses, { ...recent, on: false })).includes('These were saved before'));
assert.ok(words(see(RecentAnalyses, { ...recent, entries: null })).includes('Reading the copies'));

const at = (...d: [number, number, number, number, number]) => ago(new Date(...d).getTime(), now);
assert.deepEqual([at(2027, 0, 1, 14, 30), at(2027, 0, 1, 14, 31), at(2027, 0, 1, 14, 29), at(2027, 0, 1, 13, 0), at(2027, 0, 1, 1, 0), at(2026, 11, 31, 23, 0), at(2026, 11, 29, 9, 0), at(2026, 11, 3, 9, 0)],
  ['just now', 'just now', '1 minute ago', '1 hour ago', '13 hours ago', 'yesterday', '3 days ago', 'on 3 December 2026']);
assert.equal(ago(new Date(2026, 11, 31, 23, 50).getTime(), new Date(2027, 0, 1, 0, 10).getTime()), '20 minutes ago', 'midnight does not make it yesterday');
assert.deepEqual([12, 8400, 999_600, 1e6, 4.25e6, 81.6e6].map(bytesText), ['1 KB', '8 KB', '1000 KB', '1.0 MB', '4.3 MB', '82 MB']);

// local settings: the explanation of the specification, word for word
const local: LocalSettingsProps = { on: false, days: '7', count: 0, bytes: 0, onSwitch: no, onDays: no, onManage: no, onDeleteAll: no, onClose: no };
s = see(LocalSettings, local);
assert.ok(words(s).includes('Automatically save analyses in this browser'));
assert.ok(s.includes("Keep a recovery copy of your analysis on this device. Nothing is uploaded to MADAME's servers. Anyone with access to this browser profile may be able to access saved analyses."));
assert.ok(words(s).includes('may be cleared by the browser') && words(s).includes('not a backup'));
assert.ok(!/<input[^>]* checked/.test(s), 'off');
assert.match(s, /<select[^>]* disabled/);
assert.deepEqual(Object.values(RETENTION).sort(), ['24 hours', '30 days', '7 days', 'Until manually deleted'].sort());
assert.match(s, /<option value="7" selected="">7 days/);
assert.ok(!buttons(s).some((b) => b.startsWith('Delete')), 'nothing to delete');
s = see(LocalSettings, { ...local, on: true, count: 3, bytes: 9.5e6 });
assert.match(s, /<input[^>]* checked/);
assert.ok(buttons(s).includes('Manage locally saved analyses') && buttons(s).includes('Delete all locally saved analyses') && words(s).includes('3 copies, 9.5 MB.'));

// the line after a switch: the live region is there before its text
assert.match(see(RestoreNote, { note: null, onRestore: no, onClose: no }), /<p role="status"><\/p>/);
s = see(RestoreNote, { note: { kind: 'opened', text: 'American Gut loaded.', restore: true }, onRestore: no, onClose: no });
assert.match(s, /role="status">American Gut loaded\./);
assert.deepEqual(buttons(s), ['Restore previous analysis', 'Close']);
assert.deepEqual(buttons(see(RestoreNote, { note: { kind: 'error', text: 'x' }, onRestore: no, onClose: no })), ['Close']);

// the first page
assert.equal(html(ContinueHere, { entry: null, others: 0, onResume: no, onOthers: no }), '');
s = see(ContinueHere, { entry, others: 2, now, onResume: no, onOthers: no });
assert.ok(words(s).includes('Continue where you left off') && words(s).includes('222 samples, last saved 12 minutes ago'));
assert.deepEqual(buttons(s), ['Resume analysis', 'Other saved analyses']);
assert.deepEqual(buttons(html(ContinueHere, { entry, others: 0, now, onResume: no, onOthers: no })), ['Resume analysis']);

for (const t of shown) {
  assert.ok(!/[—–]/.test(words(t)), 'no dashes as punctuation');
  assert.ok(!/never lose|cannot be lost|guarantee|always safe/i.test(words(t)), 'no promise that nothing can be lost');
}
console.log(`session faces: ${shown.length} drawings ok`);
