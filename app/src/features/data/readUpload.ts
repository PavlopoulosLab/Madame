// Reads one uploaded file: is it the right kind of file, what does it hold, and what is worth a remark. Runs inside
// read.worker.ts, so a large table does not freeze the page.
import { hashTips } from '../../lib/core/marker';
import { parseNewick } from '../../lib/core/newick';
import { parseAnyAbundance } from '../../lib/core/parseAny';
import { parseMetadata, parseTaxonomyConfidence, parseTaxonomyFile, type ParseOptions, type ParsedTable } from '../../lib/core/parse';
import { ChooseInside, FileError, helpOf, readFile, type FileKind } from '../../lib/core/files';
import { checkTable, type Issue } from '../../lib/core/validate';
import { parseViralAnnotation, type ViromeAnnotation } from '../../lib/core/virome';
import type { Slot } from './FormatPreview';

export const KIND: Record<Slot, FileKind> = { table: 'table', meta: 'metadata', taxonomy: 'taxonomy', tree: 'tree', viral: 'viral' };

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
  /** files of the archive among which the user has to choose */
  inside?: string[];
}

function parse(slot: Slot, content: string | Uint8Array, name: string, orientation: Orientation): ReadResult {
  const text = typeof content === 'string' ? content : ''; // bytes: BIOM 2
  switch (slot) {
    case 'table': {
      const table = parseAnyAbundance(content, name, { orientation });
      return { read: { slot, table }, label: name, issues: checkTable(text, name, table) };
    }
    case 'meta': return { read: { slot, ...parseMetadata(text), text }, label: name, issues: [] };
    case 'taxonomy': {
      const taxonomy = parseTaxonomyFile(text), issues: Issue[] = [];
      let confidence: Record<string, number> | null = null;
      // the lineages are still useful without the confidence
      try { confidence = parseTaxonomyConfidence(text); } catch (e) { issues.push({ severity: 'warning', file: name, text: `The classification confidence was left out. ${(e as Error).message}`, help: helpOf('taxonomy') }); }
      return { read: { slot, taxonomy, confidence }, label: name, issues };
    }
    case 'tree': {
      const tree = parseNewick(text);
      return { read: { slot, newick: hashTips(text, tree.tips.map((k) => tree.label[k])) }, label: `${name} (${tree.tips.length} tips${tree.hasLengths ? '' : ', no branch lengths'})`, issues: [] };
    }
    case 'viral': {
      const a = parseViralAnnotation(text, name);
      return { read: { slot, records: a.records }, label: `${a.tool} (${Object.keys(a.records).length})`, issues: [] };
    }
  }
}

export async function readUpload(slot: Slot, file: File, orientation: Orientation): Promise<ReadResult> {
  const error = (text: string, help?: string): ReadResult => ({ read: null, label: file.name, issues: [{ severity: 'error', file: file.name, text, help }] });
  let mayTurn = false;
  try {
    const text = await readFile(file, KIND[slot]);
    mayTurn = slot === 'table' && typeof text === 'string' && !text.trimStart().startsWith('{'); // BIOM says itself what is a sample
    const result = parse(slot, text, file.name, orientation);
    // letters of another encoding all become the same sign, so two names can become one
    if (typeof text === 'string' && text.includes('\uFFFD')) result.issues.push({ severity: 'warning', file: file.name, text: 'Some letters of this file cannot be read and are shown as \uFFFD, because it is not saved as UTF-8. Save it again as “CSV UTF-8”, or as TSV in UTF-8.', help: helpOf(KIND[slot]) });
    return result;
  } catch (e) {
    if (e instanceof ChooseInside) return { ...error(e.message), inside: e.paths };
    if (e instanceof FileError) return error(e.message, e.help); // the wrong kind of file
    return { ...error(`Could not read this file: ${(e as Error).message}`, helpOf(KIND[slot])), mayTurn };
  }
}
