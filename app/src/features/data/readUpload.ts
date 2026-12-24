// Reads one uploaded file: is it the right kind of file, what does it hold, and what is worth a remark. Runs inside
// read.worker.ts, so a large table does not freeze the page.
import { parseNewick } from '../../lib/core/newick';
import { parseAnyAbundance, parseMetadata, parseTaxonomyConfidence, parseTaxonomyFile, type ParseOptions, type ParsedTable } from '../../lib/core/parse';
import { checkTable, sniff, type Issue } from '../../lib/core/validate';
import { parseViralAnnotation, type ViromeAnnotation } from '../../lib/core/virome';
import type { Slot } from './FormatPreview';

export const MAX_MB = 200;
const HELP_TOPIC: Record<Slot, string> = { table: 'format-table', meta: 'format-metadata', taxonomy: 'format-taxonomy', tree: 'format-tree', viral: 'format-virome' };

/** where the samples of an abundance table are */
export type Orientation = NonNullable<ParseOptions['orientation']>;

export type Read =
  | { slot: 'table'; table: ParsedTable }
  | { slot: 'meta'; text: string } & ReturnType<typeof parseMetadata>
  | { slot: 'taxonomy'; taxonomy: Record<string, string[]>; confidence: Record<string, number> | null }
  | { slot: 'tree'; newick: string }
  | { slot: 'viral'; records: ViromeAnnotation };

export interface ReadResult {
  /** null when the file could not be used */
  read: Read | null;
  label: string;
  issues: Issue[];
  /** a text table that could not be read; it may be readable with the samples in rows */
  mayTurn?: boolean;
}

function parse(slot: Slot, text: string, name: string, orientation: Orientation): ReadResult {
  switch (slot) {
    case 'table': {
      const table = parseAnyAbundance(text, name, { orientation });
      return { read: { slot, table }, label: name, issues: checkTable(text, name, table) };
    }
    case 'meta': return { read: { slot, ...parseMetadata(text), text }, label: name, issues: [] };
    case 'taxonomy': {
      const taxonomy = parseTaxonomyFile(text), issues: Issue[] = [];
      let confidence: Record<string, number> | null = null;
      // the lineages are still useful without the confidence
      try { confidence = parseTaxonomyConfidence(text); } catch (e) { issues.push({ severity: 'warning', file: name, text: `The classification confidence was left out. ${(e as Error).message}`, help: HELP_TOPIC.taxonomy }); }
      return { read: { slot, taxonomy, confidence }, label: name, issues };
    }
    case 'tree': {
      const tree = parseNewick(text);
      return { read: { slot, newick: text }, label: `${name} (${tree.tips.length} tips${tree.hasLengths ? '' : ', no branch lengths'})`, issues: [] };
    }
    case 'viral': {
      const a = parseViralAnnotation(text, name);
      return { read: { slot, records: a.records }, label: `${a.tool} (${Object.keys(a.records).length})`, issues: [] };
    }
  }
}

export async function readUpload(slot: Slot, file: File, orientation: Orientation): Promise<ReadResult> {
  const fail = (issue: Issue): ReadResult => ({ read: null, label: file.name, issues: [issue] });
  const error = (text: string, help?: string) => fail({ severity: 'error', file: file.name, text, help });
  if (file.size > MAX_MB * 1048576) return error(`This file is ${(file.size / 1048576).toFixed(1)} MB. MADAME takes processed tables up to ${MAX_MB} MB.`);
  let mayTurn = false;
  try {
    const text = await file.text();
    const wrong = sniff(text, file.name, slot);
    if (wrong) return fail(wrong);
    mayTurn = slot === 'table' && !text.trimStart().startsWith('{'); // BIOM (JSON) says itself what is a sample
    return parse(slot, text, file.name, orientation);
  } catch (e) { return { ...error(`Could not read this file: ${(e as Error).message}`, HELP_TOPIC[slot]), mayTurn }; }
}
