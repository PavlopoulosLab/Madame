// The published studies as MADAME opens them, for the tests and for validation/: read from app/.cache/examples, which
// scripts/fetch_examples.mjs fills from the official sources when it is empty. Works from every folder of the repository.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Dataset } from '../lib/core/types';

const rootOf = (from: string): string => { if (existsSync(join(from, 'app/scripts/fetch_examples.mjs'))) return from; if (dirname(from) === from) throw new Error('Run this inside the repository.'); return rootOf(dirname(from)); };
export const ROOT = rootOf(process.cwd());
const CACHE = join(ROOT, 'app/.cache/examples');
let ready = false;

export function examplePath(id: string): string {
  if (!ready) { execFileSync(process.execPath, [join(ROOT, 'app/scripts/fetch_examples.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] }); ready = true; }
  const file = join(CACHE, `${id}.json`);
  if (!existsSync(file)) throw new Error(`There is no study ${id} in ${CACHE}. American Gut is made from the R package SpiecEasi: Rscript validation/retired_examples.R`);
  return file;
}
export const example = (id: string): Dataset => JSON.parse(readFileSync(examplePath(id), 'utf8')) as Dataset;

/** The answer to a request of the loader: files of MADAME from public/, files of the sources as they arrived from GitHub. */
export function sourceFile(url: string): Uint8Array | null {
  examplePath('dietswap');
  const file = url.startsWith('./') ? join(ROOT, 'app/public', url) : join(CACHE, 'files', url.replace('https://raw.githubusercontent.com/', ''));
  return existsSync(file) ? new Uint8Array(readFileSync(file)) : null;
}
