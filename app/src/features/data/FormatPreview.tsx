// The small sign beside a file button: what the file has to look like there. It shows the rule and a real example of each kind
// of file that the place reads (features/help/fileFormats.ts), on hover, keyboard focus or a tap.
import { useState } from 'react';
import { download } from '../../lib/io/export';
import { Hint } from '../../ui';
import { PLACES, type Format, type Place } from '../help/fileFormats';
import './formats.css';

export type Slot = 'table' | 'meta' | 'taxonomy' | 'tree' | 'viral';
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** The first lines of a file: as a table where it is one */
export function ExampleLines({ format: { file, text } }: { format: Format }) {
  const all = text.replace(/\n$/, '').split('\n'), lines = all.filter((l) => !/^#(mpa|\s*Constructed)/.test(l)), sep = /\.csv$/.test(file) ? ',' : '\t';
  if (!lines[0].includes(sep) || /\.(json|fa|fasta|tre|nwk)$/.test(file)) return <pre className="fp-code">{all.slice(0, 9).map((l) => cut(l.replace(/\t+/g, '  '), 220)).join('\n')}</pre>;
  const rows = lines.slice(0, 4).map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '')));
  return (
    <div className="fp-scroll" tabIndex={0} role="group" aria-label={`First lines of ${file}`}>
      <table className="fp-table" data-nosort>
        <thead><tr>{rows[0].map((h, i) => <th key={i} title={h}>{cut(h, 26) || <span className="muted">(empty)</span>}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, i) => <td key={i} title={c}>{cut(c, 30)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** The rule and the examples, for a popup of any kind. */
export function FormatInfo({ place }: { place: Place }) {
  const { title, rule, formats, also, topic } = PLACES[place];
  const [k, setK] = useState(0), format = formats[k];
  return (
    <span className="fp">
      <b className="fp-title">{title}</b>
      <span>{rule}</span>
      {formats.length > 1 && <span className="fp-tools" role="group" aria-label="Kind of file">{formats.map((f, i) => <button key={f.tool} type="button" aria-pressed={i === k} onClick={() => setK(i)}>{f.tool}</button>)}</span>}
      <span className="fp-file"><code>{format.file}</code>{format.text && <button type="button" className="link-btn" onClick={() => download(format.file, format.text)}>Download this example</button>}</span>
      {format.text && <ExampleLines format={format} />}
      {format.note && <span className="fp-also">{format.note}</span>}
      {also && <span className="fp-also">{also}</span>}
      {topic && <a href={`#help/${topic}`} className="fp-link">More in Help</a>}
    </span>
  );
}

export const FormatPreview = ({ place }: { place: Place }) => <Hint label={`Show the expected file format: ${PLACES[place].title}`} wide><FormatInfo place={place} /></Hint>;
