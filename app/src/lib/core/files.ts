// The rule for every file a user gives to MADAME: its extension and its first bytes must fit the place it is given to.
// A file that does not fit is refused with a message that says what is wrong and what to do; nothing is changed.
// All file inputs go through ui/FileInput.tsx and all files are read with readFile(); src/test/files.ts checks that.

/** The places that take files. */
export type FileKind = 'table' | 'metadata' | 'taxonomy' | 'tree' | 'viral' | 'grid' | 'bgc' | 'resistome' | 'strains' | 'crispr' | 'fasta' | 'session' | 'recipe';

type Shape = 'text table' | 'JSON' | 'Newick' | 'FASTA' | 'plain text';
interface Rule { ext: readonly string[]; shapes: readonly Shape[]; say: string; help?: string; mb?: number }

const TABLE = ['.tsv', '.csv', '.txt', '.tab'], NEWICK = ['.nwk', '.newick', '.nw', '.tre', '.tree', '.treefile'], FASTA = ['.fasta', '.fa', '.fna', '.fas'];
export const MAX_MB = 200;

const RULES: Record<FileKind, Rule> = {
  table: { ext: [...TABLE, '.biom', '.json', '.mpa'], shapes: ['text table', 'JSON'], say: 'an abundance table (TSV, CSV or BIOM in JSON)', help: 'format-table' },
  metadata: { ext: TABLE, shapes: ['text table'], say: 'a table of sample metadata (TSV or CSV)', help: 'format-metadata' },
  taxonomy: { ext: TABLE, shapes: ['text table'], say: 'a taxonomy table (TSV or CSV)', help: 'format-taxonomy' },
  tree: { ext: [...NEWICK, '.txt'], shapes: ['Newick'], say: 'a tree in Newick format', help: 'format-tree' },
  viral: { ext: [...TABLE, '.bacphlip'], shapes: ['text table'], say: 'a viral annotation table (TSV or CSV)', help: 'format-virome' },
  grid: { ext: TABLE, shapes: ['text table'], say: 'a table (TSV or CSV)' },
  bgc: { ext: ['.json', ...TABLE], shapes: ['JSON', 'text table'], say: 'an antiSMASH JSON file or a table (TSV or CSV)', mb: 400 },
  resistome: { ext: TABLE, shapes: ['text table'], say: 'a table of resistance genes (TSV or CSV)', help: 'format-resistome' },
  strains: { ext: [...NEWICK, ...TABLE], shapes: ['Newick', 'text table'], say: 'a StrainPhlAn tree (Newick) or a table (TSV or CSV)', help: 'format-strains' },
  crispr: { ext: [...TABLE, '.crisprs', ...FASTA], shapes: ['plain text', 'text table', 'FASTA'], say: 'MinCED output, a table (TSV or CSV) or sequences (FASTA)', help: 'format-crispr', mb: 400 },
  fasta: { ext: [...FASTA, '.txt'], shapes: ['FASTA'], say: 'sequences in FASTA format', help: 'format-marker', mb: 400 },
  session: { ext: ['.json'], shapes: ['JSON'], say: 'a session saved with “Save session” (.madame.json)' },
  recipe: { ext: ['.json'], shapes: ['JSON'], say: 'a recipe saved on this page (.json)' },
};

export interface FileProblem { text: string; help?: string }

/** value of the `accept` attribute: what the file dialog offers. Dropped files and "All files" pass it by, so it is no check. */
export const acceptOf = (kind: FileKind) => RULES[kind].ext.join(',');
export const helpOf = (kind: FileKind) => RULES[kind].help;

const extOf = (name: string) => name.match(/\.[A-Za-z0-9_-]{1,12}$/)?.[0].toLowerCase() ?? '';
const list = (ext: readonly string[]) => (ext.length < 2 ? ext.join('') : `${ext.slice(0, -1).join(', ')} or ${ext[ext.length - 1]}`);

/** Known files that need another program or another page first. Better advice than "wrong extension". */
function known(name: string, t: string, kind: FileKind): FileProblem | null {
  if (/\.(xlsx?|xlsm|xlsb|ods|numbers)$/i.test(name)) return { text: 'Spreadsheets cannot be read directly. Save the sheet as tab-separated text (TSV) or CSV.', help: 'format-table' };
  if (/\.(qza|qzv)$/i.test(name)) return { text: 'QIIME 2 archives cannot be read directly. Export them with `qiime tools export`, then choose the TSV or BIOM file.', help: 'format-qiime2' };
  if (/\.(fastq|fq)(\.gz)?$/i.test(name) || /^@\S[^\n]*\n[ACGTN]+\r?\n\+/i.test(t)) return { text: 'This is a FASTQ file of raw reads. MADAME starts from processed tables: run QIIME 2, DADA2, MetaPhlAn or Kraken first.', help: 'faq-size' };
  if (/^[\u0089\uFFFD]HDF/.test(t)) return { text: 'This is BIOM 2 (HDF5). Convert it with `biom convert -i table.biom -o table.json --to-json`, or export TSV.', help: 'format-biom' };
  if (/\.(gz|bz2|xz|zip|7z|rar|tar|tgz)$/i.test(name) || /^\u001f[\u008b\uFFFD]/.test(t) || t.startsWith('BZh')) return { text: 'Compressed files are not read. Decompress the file first.' };
  if (/\.rds$|\.rdata$|\.rda$/i.test(name)) return { text: 'R objects are not read. Write the table from R with write.table(x, "table.tsv", sep = "\\t", quote = FALSE, col.names = NA).', help: 'format-dada2' };
  if (t.startsWith('PK\u0003\u0004')) return { text: 'This is a spreadsheet, a Word file or a ZIP archive, whatever its name says. Save the data as tab-separated text (TSV) or CSV.' };
  if (t.startsWith('%PDF')) return { text: 'This is a PDF document, not a data file.' };
  if (t.startsWith('{\\rtf')) return { text: 'This is a rich-text document. Save it as plain text (TSV or CSV).' };
  if (/^<(!doctype|html|\?xml|[a-z]+[\s>])/i.test(t)) return { text: 'This is a web page (HTML) or XML, not a data file. Download the raw file instead.' };
  if (kind !== 'session' && /^\{\s*"madame"\s*:\s*"session"/.test(t)) return { text: 'This is a saved MADAME session. Open it with “Open session” at the top of the page.' };
  return null;
}

/** what the text is, by how it starts */
function shapeOf(t: string): Shape | 'binary' {
  const head = t.slice(0, 4000), odd = head.match(/[\u0000-\u0008\u000e-\u001f\uFFFD]/g)?.length ?? 0;
  if (head.includes('\u0000') || odd > head.length * 0.1) return 'binary';
  if (/^(\[[^\]]*\]\s*)+\(/.test(head)) return 'Newick'; // a tree may start with a comment, such as [&R]
  if (/^\{|^\[\s*[[{\]"\d-]/.test(head)) return 'JSON';
  if (head.startsWith('>')) return 'FASTA';
  if (head.startsWith('(')) return 'Newick';
  return /[\t,;]/.test(head) || / {2,}|\|/.test(head) ? 'text table' : 'plain text';
}

const WHAT: Record<Shape, string> = { 'text table': 'a text table', JSON: 'a JSON file', Newick: 'a tree (Newick)', FASTA: 'a FASTA sequence file', 'plain text': 'plain text without columns' };

/** Whether a file fits the place it is given to. `text`: its contents, or the beginning of them. */
export function checkFile(name: string, text: string, kind: FileKind): FileProblem | null {
  const { ext, shapes, say, help } = RULES[kind], own = extOf(name);
  const t = text.slice(0, 5000).replace(/^\uFEFF/, '').trimStart();
  const special = known(name, t, kind);
  if (special) return special;
  if (!t) return { text: 'This file is empty.' };
  if (!ext.includes(own)) return { text: `${own ? `Files that end in ${own} are not accepted here` : 'The name of this file has no extension'}. Choose ${say}. The name must end in ${list(ext)}.`, help };
  const shape = shapeOf(t);
  if (shape === 'binary') return { text: /^\uFFFD{2}|\u0000/.test(t) && /[A-Za-z]\u0000/.test(t) ? 'This text is saved as UTF-16 (“Unicode text”). Save it as UTF-8, TSV or CSV.'
    : !/[\u0000-\u0008\u000e-\u001f]/.test(t) && /[A-Za-z0-9,;\t]/.test(t) ? 'Many letters of this file cannot be read, because it is not saved as UTF-8. Save it again as “CSV UTF-8”, or as TSV in UTF-8.' : `This file does not hold text, although its name ends in ${own}. Choose ${say}.`, help };
  const wrong = (is: string) => ({ text: `This is ${is}, but ${say} is expected here.`, help });
  if (/\.(json|biom)$/.test(own) && shape !== 'JSON') return { text: `The name ends in ${own}, but the file does not hold JSON. ${kind === 'table' ? 'If it is a text table, give it the extension .tsv or .csv.' : `Choose ${say}.`}`, help };
  if (own === '.csv' && shape === 'JSON') return wrong(WHAT.JSON);
  if (shape === 'FASTA' && !shapes.includes('FASTA')) return { text: `This is a FASTA sequence file, but ${say} is expected here. Sequences are attached on Check data › Marker genes.`, help: 'format-marker' };
  if (shape === 'JSON' && !shapes.includes('JSON')) return wrong(WHAT.JSON);
  if (shape === 'Newick' && !shapes.includes('Newick')) return wrong(WHAT.Newick);
  if (!shapes.some((s) => s === 'text table' || s === 'plain text') && !shapes.includes(shape)) return wrong(WHAT[shape]);
  return null;
}

/** An error whose message can be shown to the user as it is. */
export class FileError extends Error { constructor(message: string, readonly help?: string) { super(message); this.name = 'FileError'; } }

/** The text of a file that fits its place; throws a FileError that says what is wrong with any other file. */
export async function readFile(file: File, kind: FileKind): Promise<string> {
  const max = RULES[kind].mb ?? MAX_MB, mb = file.size / 1048576;
  // the first part is enough to recognise a wrong file, so a huge one is not read for nothing
  const problem = checkFile(file.name, await file.slice(0, 20000).text(), kind)
    ?? (mb > max ? { text: `This file is ${mb.toFixed(1)} MB. MADAME takes ${kind === 'fasta' || kind === 'crispr' ? 'files' : 'processed tables'} up to ${max} MB.` } : null);
  if (problem) throw new FileError(problem.text, problem.help);
  return file.text();
}

/** "name: what is wrong", for pages that take several files; many parsers already name the file. */
export const fileMessage = (file: File, e: unknown) => { const m = (e as Error).message || String(e); return m.includes(file.name) ? m : `${file.name}: ${m}`; };
