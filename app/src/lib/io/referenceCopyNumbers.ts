// The table of 16S copy numbers of rrnDB. rrnDB names no licence and does not answer other websites, so the user downloads
// the table there and opens it here. It is kept for the open page only.
import { FileError } from '../core/files';
import type { CopyNumberTable } from '../core/marker';
import { sha256 } from './provenance';

export const RRNDB = { page: 'https://rrndb.umms.med.umich.edu/downloads/', file: 'rrnDB-5.10_pantaxa_stats_NCBI.tsv.zip', size: '316 kB' };
const MAX_BYTES = 30e6; // the table of release 5.10 has 2 MB
const WANTED = `Choose ${RRNDB.file} of rrnDB, or the .tsv file inside it.`;
// "superkingdom" is the older name of the same rank
const RANK_OF: Record<string, number> = { domain: 0, superkingdom: 0, phylum: 1, class: 2, order: 3, family: 4, genus: 5 };

let opened: CopyNumberTable | null = null;
export const openedCopyNumbers = () => opened;

/** Mean copy numbers from domain to genus out of the pan-taxa statistics of rrnDB. */
export function parseCopyNumbers(text: string): CopyNumberTable['table'] {
  const lines = text.split(/\r\n?|\n/), header = lines[0].replace(/^\uFEFF/, '').split('\t');
  const [rank, name, children, mean] = ['rank', 'name', 'childcount', 'mean'].map((c) => header.indexOf(c));
  if (Math.min(rank, name, children, mean) < 0) throw new FileError(`This is not the table of pan-taxa statistics: the columns rank, name, childcount and mean are not all there. ${WANTED}`);
  const table = Array.from({ length: 6 }, (): Record<string, [number, number]> => Object.create(null));
  lines.forEach((line, i) => {
    const cells = line.split('\t'), r = RANK_OF[cells[rank]];
    if (!i || r === undefined) return;
    const value = Number(cells[mean]), n = Number(cells[children]);
    if (!cells[name] || !(value > 0 && value < 1000) || !Number.isInteger(n)) throw new FileError(`Line ${i + 1} of the table has no valid copy number, so the file seems damaged. Download it again.`);
    table[r][cells[name]] = [value, n];
  });
  if (!table[0].Bacteria || !table[0].Archaea || !Object.keys(table[5]).length) throw new FileError('The table has no copy numbers of bacteria, archaea and their genera, so a part seems to be missing. Download it again.');
  return table;
}

/** Name and bytes of the table: the file itself, or the one inside the archive. */
async function unpack(name: string, bytes: Uint8Array): Promise<{ name: string; bytes: Uint8Array }> {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
  if (/\.tsv$/i.test(name)) {
    if (zip) throw new FileError('This is a ZIP archive, although its name ends in .tsv. Rename it so that it ends in .zip.');
    return { name, bytes };
  }
  if (!zip) throw new FileError(`This file is not a ZIP archive, although its name ends in .zip. ${WANTED}`);
  const names: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    const { unzipSync } = await import('fflate');
    files = unzipSync(bytes, { filter: (f) => { names.push(f.name); return /pantaxa_stats_NCBI[^/]*\.tsv$/i.test(f.name) && !/(^|\/)(\.|__MACOSX\/)/.test(f.name) && f.originalSize <= MAX_BYTES; } });
  } catch { throw new FileError('The ZIP archive is damaged. Download it again.'); }
  const [found] = Object.entries(files);
  if (!found) throw new FileError(`${names.some((n) => /RDP/.test(n)) ? 'This archive holds the table with the names of RDP.' : 'This archive does not hold the table of copy numbers.'} ${WANTED}`);
  return { name: found[0], bytes: found[1] };
}

/** Reads the file that the user chose; throws a FileError that says what is wrong with any other file. */
export async function openCopyNumbers(chosen: File): Promise<CopyNumberTable> {
  const end = chosen.name.match(/\.[A-Za-z0-9]{1,12}$/)?.[0].toLowerCase();
  if (end !== '.zip' && end !== '.tsv') throw new FileError(`${end ? `Files that end in ${end} are not accepted here` : 'The name of this file has no extension'}. ${WANTED}`);
  if (!chosen.size) throw new FileError('This file is empty.');
  if (chosen.size > MAX_BYTES) throw new FileError(`This file is too large to be the table of copy numbers. ${WANTED}`);
  const file = await unpack(chosen.name, new Uint8Array(await chosen.arrayBuffer()));
  if (/RDP/.test(file.name)) throw new FileError(`This is the table with the names of RDP. ${WANTED}`);
  const table = parseCopyNumbers(new TextDecoder().decode(file.bytes));
  const release = file.name.match(/rrnDB[-_](\d+(?:\.\d+)+)/i)?.[1];
  if (!release) throw new FileError('The name of the file does not tell the release of rrnDB. Keep the name it has at rrnDB, such as rrnDB-5.10_pantaxa_stats_NCBI.tsv.');
  return (opened = { release, sha256: await sha256(file.bytes), table });
}
