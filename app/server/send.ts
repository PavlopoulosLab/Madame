// "Open in iTOL": passes a tree on and returns the link that iTOL creates. iTOL does not answer other websites, so the browser
// cannot send it itself. (Networks go to Arena3D and NORMA directly: src/lib/io/sendTo.ts.)
//   POST https://itol.embl.de/batch_uploader.cgi (multipart: zipFile, APIkey, projectName, treeName)
// The key of the user is passed on once; it is never logged, stored or part of an answer.
// sendItol builds what it sends before it waits for iTOL, so that the uploaded body (up to 25 MB, several times more once
// unpacked) can leave memory; nothing after the request may use `body`.
import { ApiError } from './analysis';
import { readLimited } from './security';
import { zip } from '../src/lib/io/itol';

const TIMEOUT = 45_000;
const AGENT = 'microbiome-analysis-tool'; // the same generic name as in relay.ts
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export function sendItol(body: any) {
  const key = str(body?.apiKey, 200).trim();
  const project = str(body?.projectName, 200).trim();
  if (!key) throw new ApiError(400, 'An iTOL API key is required (iTOL batch upload needs a subscription; the key is on your iTOL account page).');
  if (!project) throw new ApiError(400, 'An iTOL project name is required (it must exist in your iTOL account).');
  const files = body?.files;
  if (!Array.isArray(files) || !files.length || files.length > 50) throw new ApiError(400, 'files must list the tree and its annotation files.');
  if (!files.every((f: any) => typeof f?.name === 'string' && typeof f.content === 'string')) throw new ApiError(400, 'Every file needs a name and its content.');
  if (!files.some((f: any) => f.name.endsWith('.tree'))) throw new ApiError(400, 'One file must be the tree (.tree).');
  const blob = zip(files.map((f: any) => ({ name: str(f.name, 120).replace(/[^\w.-]/g, '_'), content: f.content })));
  if (blob.size > 20 * 1024 * 1024) throw new ApiError(413, 'The iTOL bundle is larger than 20 MB.');
  const form = new FormData();
  form.append('zipFile', blob, 'tree.zip');
  form.append('APIkey', key);
  form.append('projectName', project);
  if (body?.treeName) form.append('treeName', str(body.treeName, 200));
  return postItol(form, key);
}

async function postItol(form: FormData, key: string) {
  const r = await fetch('https://itol.embl.de/batch_uploader.cgi', { method: 'POST', body: form, headers: { 'User-Agent': AGENT }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  const text = (await readLimited(r, 1024 * 1024)).toString('utf8').replaceAll(key, '(key)'); // should iTOL repeat it
  const ok = text.match(/SUCCESS:\s*(\d+)/);
  if (!ok) throw new ApiError(502, `iTOL: ${text.split('\n').find((l) => /ERR/.test(l))?.slice(0, 300) ?? `upload failed (${r.status})`}`);
  return { url: `https://itol.embl.de/tree/${ok[1]}`, treeId: ok[1] };
}
