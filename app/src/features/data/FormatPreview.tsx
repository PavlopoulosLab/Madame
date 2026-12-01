// What each upload slot expects, shown when the pointer rests on the slot (or its ⓘ button has keyboard focus, or is
// tapped on a touch screen): a short rule, a few rows of an example file, the accepted variants and a link to the full
// format help. Examples come from the Help topics, so the two never disagree.
import { useEffect, useId, useRef, useState } from 'react';
import { HELP } from '../help/helpContent';

export type Slot = 'table' | 'meta' | 'taxonomy' | 'tree' | 'viral';

// geNomad's virus summary has no example in Help; a short, realistic one (3 vOTUs)
const VIRAL_EXAMPLE = ['seq_name\tlength\ttopology\tn_genes\tvirus_score\ttaxonomy',
  'vOTU_1\t41230\tNo terminal repeats\t58\t0.97\tViruses;Duplodnaviria;Heunggongvirae;Uroviricota;Caudoviricetes',
  'vOTU_2\t5386\tDTR\t9\t0.93\tViruses;Monodnaviria;Sangervirae;Phixviricota;Malgrandaviricetes;Petitvirales;Microviridae',
  'vOTU_3\t18911\tProvirus\t24\t0.88\tViruses;Duplodnaviria;Heunggongvirae;Uroviricota;Caudoviricetes'].join('\n');

const SLOTS: Record<Slot, { topic: string; rule: string; also: string; example?: string }> = {
  table: { topic: 'format-table', rule: 'Features (ASVs, OTUs, taxa, functions) as rows, samples as columns; first column = feature ID; counts or relative abundances; optional taxonomy column.',
    also: 'Also: BIOM 1.0 JSON, QIIME 2 exports, merged MetaPhlAn, Kraken 2/Bracken, DADA2 seqtab (samples as rows), MGnify, CoverM, HUMAnN, PICRUSt2.' },
  meta: { topic: 'format-metadata', rule: 'One row per sample; first column (or sample-id / #SampleID) = the sample names used in the table; any other columns are variables.',
    also: 'QIIME 2 metadata with a #q2:types row is fine. Tab or comma separated.' },
  taxonomy: { topic: 'format-taxonomy', rule: 'Feature ID and lineage per row (QIIME 2 taxonomy.tsv, optionally with Confidence), or one column per rank.',
    also: 'Lineages from SILVA, Greengenes(2), GTDB, UNITE, PR2 and MetaPhlAn are recognised.' },
  tree: { topic: 'format-tree', rule: 'A rooted Newick tree whose tip labels are the feature IDs of the table.',
    also: 'QIIME 2 rooted-tree export, FastTree or IQ-TREE output. Enables UniFrac and Faith\'s PD.' },
  viral: { topic: 'format-virome', rule: 'Annotation tables whose first column is the vOTU / contig ID used in the abundance table. Add them one at a time.', example: VIRAL_EXAMPLE,
    also: 'geNomad *_virus_summary.tsv (shown), CheckV quality_summary.tsv, iPHoP Host_prediction_to_genus, BACPHLIP / PhaTYP lifestyle, vConTACT2 clusters.' },
};

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function ExampleView({ text }: { text: string }) {
  const lines = text.trim().split('\n');
  const tabular = lines[0].includes('\t');
  if (!tabular) return <pre className="fp-code">{lines.slice(0, 6).map((l) => cut(l, 70)).join('\n')}</pre>;
  const rows = lines.slice(0, 4).map((l) => l.split('\t'));
  const nCol = Math.min(rows[0].length, 6);
  return (
    <div className="fp-scroll">
      <table className="fp-table">
        <thead><tr>{rows[0].slice(0, nCol).map((h, i) => <th key={i}>{cut(h, 18)}</th>)}{rows[0].length > nCol && <th>…</th>}</tr></thead>
        <tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.slice(0, nCol).map((c, i) => <td key={i}>{cut(c, i === nCol - 1 && /;/.test(c) ? 34 : 14)}</td>)}{r.length > nCol && <td>…</td>}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** The ⓘ button plus the preview panel; rendered next to the slot's <label> inside .drop-wrap (so clicks on the panel
 * never open the file picker). */
export function FormatPreview({ slot }: { slot: Slot }) {
  const s = SLOTS[slot];
  const topic = HELP.find((t) => t.id === s.topic);
  const example = s.example ?? topic?.example?.content;
  const [pinned, setPinned] = useState(false);
  const [right, setRight] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  // open towards the side with room, so the panel never runs off the screen
  // the panel hangs from the ⓘ (top-right of the slot): open it rightwards when it fits, else leftwards
  const place = () => {
    const a = ref.current?.getBoundingClientRect();
    if (!a) return;
    const w = Math.min(440, window.innerWidth * 0.92);
    setRight(a.left - 12 + w > window.innerWidth - 8);
  };
  // the whole slot is the hover target, not only the ⓘ
  useEffect(() => {
    const wrap = ref.current?.closest('.drop-wrap');
    if (!wrap) return;
    wrap.addEventListener('mouseenter', place);
    return () => wrap.removeEventListener('mouseenter', place);
  }, []);
  useEffect(() => {
    if (!pinned) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.closest('.drop-wrap')?.contains(e.target as Node)) setPinned(false); };
    document.addEventListener('keydown', close); document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [pinned]);
  return (
    <span ref={ref} className="fp-anchor">
      <span className="drop-info" role="button" tabIndex={0} aria-label="Show the expected file format" aria-describedby={id} aria-expanded={pinned}
        onFocus={place}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); place(); setPinned((p) => !p); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); place(); setPinned((p) => !p); } }}>ⓘ</span>
      <span id={id} role="tooltip" className={'drop-preview' + (pinned ? ' pinned' : '') + (right ? ' right' : '')} >
        <b className="fp-title">{topic?.title ?? 'Expected format'}</b>
        <span className="fp-rule">{s.rule}</span>
        {example && <><span className="fp-label">Looks like{topic?.example ? ` (${topic.example.name})` : ''}:</span><ExampleView text={example} /></>}
        <span className="fp-also">{s.also}</span>
        <a href={`#help/${s.topic}`} className="fp-link">Full format help and downloadable example →</a>
      </span>
    </span>
  );
}
