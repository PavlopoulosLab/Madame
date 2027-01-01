// The rule for every file a user gives to MADAME: its extension and its first bytes must fit the place it is given to.
// A file that does not fit is refused with a message that says what is wrong and what to do; nothing is changed.
// All file inputs go through ui/FileInput.tsx and all files are read with readFile(); src/test/files.ts checks that.

const SIGNATURE = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]; // \x89HDF\r\n\x1a\n
export const isHdf5 = (b: Uint8Array) => SIGNATURE.every((x, i) => b[i] === x);

/** The places that take files. */
export type FileKind = 'table' | 'metadata' | 'taxonomy' | 'tree' | 'viral' | 'grid' | 'bgc' | 'resistome' | 'strains' | 'crispr' | 'fasta' | 'session' | 'recipe' | 'copynumbers' | 'rda';

type Shape = 'text table' | 'JSON' | 'Newick' | 'FASTA' | 'plain text';
/** `inside`: what is looked for in a ZIP archive, for places that take one */
interface Rule { ext: readonly string[]; inside?: readonly string[]; shapes: readonly Shape[]; say: string; help?: string; mb?: number }

const TABLE = ['.tsv', '.csv', '.txt', '.tab'], NEWICK = ['.nwk', '.newick', '.nw', '.tre', '.tree', '.treefile'], FASTA = ['.fasta', '.fa', '.fna', '.fas'];
export const MAX_MB = 200;

const RULES: Record<FileKind, Rule> = {
  table: { ext: [...TABLE, '.biom', '.json', '.mpa', '.zip'], inside: ['.biom'], shapes: ['text table', 'JSON'], say: 'an abundance table (TSV, CSV or BIOM)', help: 'format-table' },
  metadata: { ext: [...TABLE, '.zip'], inside: TABLE, shapes: ['text table'], say: 'a table of sample metadata (TSV or CSV)', help: 'format-metadata' },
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
  // these two are checked and read by lib/io/referenceCopyNumbers.ts and lib/io/curated.ts
  copynumbers: { ext: ['.zip', '.tsv'], shapes: ['text table'], say: 'the table of copy numbers of rrnDB (ZIP or TSV)' },
  rda: { ext: ['.rda'], shapes: [], say: 'the file of a study of curatedMetagenomicData (.rda)' },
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
  if (/^[\u0089\uFFFD]HDF/.test(t)) return { text: kind === 'table' ? 'This is BIOM 2 (HDF5). Convert it with `biom convert -i table.biom -o table.json --to-json`, or export TSV.' : 'This is an abundance table in BIOM 2 (HDF5). Open it under Load data as the abundance table.', help: 'format-biom' }; // as text, a table comes here through the API only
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
  if (/\.(json|biom)$/.test(own) && shape !== 'JSON') return { text: `The name ends in ${own}, but the file does not hold JSON${own === '.biom' ? ' or HDF5' : ''}. ${kind === 'table' ? 'If it is a text table, give it the extension .tsv or .csv.' : `Choose ${say}.`}`, help };
  if (own === '.csv' && shape === 'JSON') return wrong(WHAT.JSON);
  if (shape === 'FASTA' && !shapes.includes('FASTA')) return { text: `This is a FASTA sequence file, but ${say} is expected here. Sequences are attached on Check data › Marker genes.`, help: 'format-marker' };
  if (shape === 'JSON' && !shapes.includes('JSON')) return wrong(WHAT.JSON);
  if (shape === 'Newick' && !shapes.includes('Newick')) return wrong(WHAT.Newick);
  if (!shapes.some((s) => s === 'text table' || s === 'plain text') && !shapes.includes(shape)) return wrong(WHAT[shape]);
  return null;
}

/** An error whose message can be shown to the user as it is. */
export class FileError extends Error { constructor(message: string, readonly help?: string) { super(message); this.name = 'FileError'; } }

// ---------- ZIP archives ----------
// Qiita gives a table inside an archive that can be larger than 1 GB. Only its list of contents, which stands at the end, and
// the one file that is wanted are read.
interface Entry { path: string; packed: number; size: number; at: number; method: number; locked: boolean; crc: number }

/** A file of the archive has to be chosen first. */
export class ChooseInside extends FileError { constructor(readonly paths: string[]) { super(`This archive holds ${paths.length} files that fit here. Choose one.`); this.name = 'ChooseInside'; } }

const broken = () => new FileError('This ZIP archive is damaged or incomplete. Download it again.');
const part = async (file: Blob, from: number, to: number) => {
  if (!(from >= 0 && to >= from && to <= file.size)) throw broken();
  return new DataView(await file.slice(from, to).arrayBuffer());
};
const big = (v: DataView, at: number) => v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32;

async function listZip(file: File): Promise<Entry[]> {
  const tail = await part(file, Math.max(0, file.size - 65557), file.size); // the end record and the longest remark behind it
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw broken();
  let size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  if (e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) { // above 4 GB the numbers stand in a record of their own
    const wide = big(tail, e - 12), v = await part(file, wide, wide + 56);
    if (v.getUint32(0, true) !== 0x06064b50) throw broken();
    size = big(v, 40); at = big(v, 48);
  }
  if (size > 50e6) throw new FileError('This ZIP archive holds too many files. Unpack it first and choose the file itself.');
  const v = await part(file, at, at + size), out: Entry[] = [];
  for (let p = 0; p + 46 <= size;) {
    if (v.getUint32(p, true) !== 0x02014b50) throw broken();
    const n = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), end = p + 46 + n + extra;
    if (end > size) throw broken();
    const entry: Entry = { path: new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, n)), method: v.getUint16(p + 10, true), locked: !!(v.getUint16(p + 8, true) & 1), crc: v.getUint32(p + 16, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) };
    for (let x = p + 46 + n; x + 4 <= end; x += 4 + v.getUint16(x + 2, true)) if (v.getUint16(x, true) === 1) { // numbers of 8 bytes, only those that did not fit above
      let k = x + 4;
      const to = Math.min(end, k + v.getUint16(x + 2, true));
      for (const key of ['size', 'packed', 'at'] as const) if (entry[key] === 0xffffffff && k + 8 <= to) { entry[key] = big(v, k); k += 8; }
    }
    out.push(entry);
    p = end + v.getUint16(p + 32, true);
  }
  return out;
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

const isZip = (name: string) => extOf(name) === '.zip';
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

async function unzipList(file: File, kind: FileKind): Promise<Entry[]> {
  const fitting = (await listZip(file)).filter((e) => RULES[kind].inside?.includes(extOf(e.path)) && !/(^|\/)(\.|__MACOSX\/)/.test(e.path));
  // Qiita puts the sample information into its archive twice
  return fitting.filter((e, i) => fitting.findIndex((x) => x.path === e.path && x.crc === e.crc && x.size === e.size) === i);
}

/** The file of a ZIP archive that fits the place: the only one, or the one at `path`. */
export async function unzipFor(file: File, kind: FileKind, path?: string): Promise<File> {
  const { inside = [], say, help, mb = MAX_MB } = RULES[kind];
  const found = (await unzipList(file, kind)).filter((e) => path === undefined || e.path === path);
  if (!found.length) throw new FileError(`This ZIP archive holds no file that ends in ${list(inside)}. Unpack it and choose ${say}.`, help);
  if (found.length > 1) throw new ChooseInside(found.map((e) => e.path));
  const [e] = found;
  if (e.locked) throw new FileError('This ZIP archive is locked with a password. Unpack it first.');
  if (e.method !== 0 && e.method !== 8) throw new FileError('This ZIP archive is packed in an unusual way. Unpack it first and choose the file itself.');
  if (Math.max(e.size, e.packed) > mb * 1048576) throw new FileError(`${baseName(e.path)} in this archive is ${(Math.max(e.size, e.packed) / 1048576).toFixed(0)} MB. MADAME takes files up to ${mb} MB.`);
  const head = await part(file, e.at, e.at + 30), from = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  if (head.getUint32(0, true) !== 0x04034b50) throw broken();
  const packed = new Uint8Array((await part(file, from, from + e.packed)).buffer);
  const { inflateSync } = await import('fflate'); // only a ZIP needs it, so it is not part of the first download
  let bytes = packed;
  if (e.method === 8) try { bytes = inflateSync(packed, { out: new Uint8Array(e.size) }); } catch { throw broken(); }
  if (bytes.length !== e.size || crc32(bytes) !== e.crc) throw broken();
  return new File([bytes], baseName(e.path));
}

/** Whether an archive holds a file for this place. */
export const hasInside = async (file: File, kind: FileKind) => unzipList(file, kind).then((l) => l.length > 0, () => false);

/** The contents of a file that fits its place; throws a FileError that says what is wrong with any other file. All is text,
 *  only a table can also be the bytes of BIOM 2 (HDF5), which parseAnyAbundance() reads. */
export async function readFile(file: File, kind: Exclude<FileKind, 'table'>): Promise<string>;
export async function readFile(file: File, kind: FileKind): Promise<string | Uint8Array>;
export async function readFile(file: File, kind: FileKind): Promise<string | Uint8Array> {
  const rule = RULES[kind], max = rule.mb ?? MAX_MB, mb = file.size / 1048576, own = extOf(file.name);
  // the first part is enough to recognise a wrong file, so a huge one is not read for nothing
  const start = new Uint8Array(await file.slice(0, 20000).arrayBuffer()), text = new TextDecoder().decode(start);
  if (isZip(file.name) && rule.inside && start.length) {
    if (!text.startsWith('PK')) throw broken();
    return readFile(await unzipFor(file, kind), kind);
  }
  const hdf = kind === 'table' && isHdf5(start);
  if (hdf && own !== '.biom') throw new FileError('This is BIOM 2 (HDF5), but its name does not end in .biom. Change the name, then choose the file again.', 'format-biom');
  if (!hdf && kind === 'table' && own === '.biom' && /^.?HDF/.test(text)) throw new FileError('This BIOM 2 (HDF5) file is damaged: its first bytes were changed, as if it had been saved as text. Download it again.', 'format-biom');
  const problem = hdf ? null : checkFile(file.name, text, kind);
  if (problem) throw new FileError(problem.text, problem.help);
  if (mb > max) throw new FileError(`This file is ${mb.toFixed(1)} MB. MADAME takes ${kind === 'fasta' || kind === 'crispr' ? 'files' : 'processed tables'} up to ${max} MB.`);
  return hdf ? new Uint8Array(await file.arrayBuffer()) : file.text();
}

/** What the checksum of an opened file is made from: the file, or of a very large archive the table inside. */
export async function bytesOf(file: File, kind: FileKind, upTo = 100e6): Promise<{ name: string; bytes: Uint8Array }> {
  const f = file.size > upTo && isZip(file.name) ? await unzipFor(file, kind) : file;
  return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

/** "name: what is wrong", for pages that take several files; many parsers already name the file. */
export const fileMessage = (file: File, e: unknown) => { const m = (e as Error).message || String(e); return m.includes(file.name) ? m : `${file.name}: ${m}`; };
