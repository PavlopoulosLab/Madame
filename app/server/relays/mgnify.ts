// MGnify: search, study record, publications, samples and analyses. The tables of taxa are read by the browser itself.
import { ApiError } from '../analysis';
import { jsonOf, type Ask, type Reply } from '../relay';

const MGNIFY = 'https://www.ebi.ac.uk/metagenomics/api/v2/';
const PATHS = [/^studies\/$/, /^studies\/MGYS\d{8}$/, /^studies\/insdc\/[A-Z]{3,6}\d{3,12}$/, /^studies\/MGYS\d{8}\/(publications|samples|analyses)\/$/];
const QUERY = new Set(['search', 'biome_lineage', 'experiment_type', 'has_analyses_from_pipeline', 'order', 'page', 'page_size']);
const MAX_LETTERS = 200;

export async function mgnify(url: URL, ask: Ask): Promise<Reply> {
  const path = url.pathname.slice('/relay/mgnify/'.length);
  if (!PATHS.some((p) => p.test(path))) throw new ApiError(404, 'MADAME does not pass on this address of MGnify.');
  const query = new URLSearchParams([...url.searchParams].filter(([k]) => QUERY.has(k)));
  // without it MGnify would answer another question
  if ([...query.values()].some((v) => v.length > MAX_LETTERS)) throw new ApiError(400, `The search is too long. Use at most ${MAX_LETTERS} letters.`);
  const a = await ask({ url: `${MGNIFY}${path}${query.size ? `?${query}` : ''}`, from: 'MGnify', maxBytes: 20e6, keep: !/\/(samples|analyses)\/$/.test(path), check: (x) => jsonOf(x, 'MGnify') });
  if (a.status === 404) throw new ApiError(404, 'MGnify does not have this study.');
  if (a.status !== 200) throw new ApiError(502, `MGnify answered with error ${a.status}.`);
  return { type: 'application/json; charset=utf-8', body: a.body };
}
