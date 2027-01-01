// curatedMetagenomicData: the official file with the MetaPhlAn profile of one study, byte for byte as ExperimentHub has it.
// The browser reads it and keeps it; the server keeps nothing. MADAME_CURATED=off switches this relay off.
import { ApiError } from '../analysis';
import { officialFile } from '../../src/lib/io/curated';
import { STUDY } from '../../src/lib/io/curated.worker';
import type { Ask, Reply } from '../relay';

const PATH = new RegExp(`^/relay/curated/(20\\d\\d-\\d\\d-\\d\\d)/(${STUDY})\\.relative_abundance\\.rda$`);

export async function curated(url: URL, ask: Ask): Promise<Reply> {
  if (process.env.MADAME_CURATED === 'off') throw new ApiError(403, 'This server does not pass on files of curatedMetagenomicData.');
  const m = url.pathname.match(PATH);
  if (!m) throw new ApiError(404, 'There is no such file.');
  const a = await ask({ url: officialFile(m[1], m[2]), from: 'The file server of curatedMetagenomicData', maxBytes: 5e6, accept: '*/*' });
  if (a.status === 404 || a.status === 403) throw new ApiError(404, `${m[2]} has no profile in curatedMetagenomicData.`);
  if (a.status !== 200) throw new ApiError(502, `The file server of curatedMetagenomicData answered with error ${a.status}.`);
  return { type: 'application/octet-stream', body: a.body };
}
