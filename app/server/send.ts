// "Open in …" relays: send a network or tree to an external viewer and return the link it creates.
//   Arena3D  POST https://www.arena3d.org/api/open      {edges:[{source,target,source_layer,target_layer,weight}], layout}
//   NORMA    POST https://normaviz.org/api/external      {name, edges:[{source,target}], groups:{name:[nodes]}}
//   iTOL     POST https://itol.embl.de/batch_uploader.cgi (multipart: zipFile, APIkey, projectName, treeName)
// The browser cannot call these hosts itself (MADAME's Content Security Policy only allows its own origin), so the
// server relays. Only these three hosts are contacted; returned links are accepted only on the tool's own host.
// iTOL API keys are forwarded once and never logged or stored.
// Each function builds what it sends before it waits for the tool, so that the uploaded body (up to 25 MB, several times
// more once unpacked) can leave memory; nothing after the request may use `body`.
import { ApiError } from './analysis';
import { readLimited } from './security';
import { zip } from '../src/lib/io/itol';

const TIMEOUT = 45_000;
const MAX_EDGES = 50_000;
const UA = 'MADAME (microbiome analysis tool)';

function checkUrl(u: unknown, hosts: string[]): string {
  if (typeof u !== 'string') throw new ApiError(502, 'The tool did not return a link.');
  let url: URL;
  try { url = new URL(u); } catch { throw new ApiError(502, 'The tool returned an invalid link.'); }
  if (url.protocol !== 'https:' || !hosts.includes(url.hostname)) throw new ApiError(502, 'The tool returned a link outside its own site.');
  return url.toString();
}
const str = (v: unknown, max = 500) => String(v ?? '').slice(0, max);

function parseEdges(body: any, layered: boolean) {
  const edges = body?.edges;
  if (!Array.isArray(edges) || !edges.length) throw new ApiError(400, 'edges must be a non-empty array.');
  if (edges.length > MAX_EDGES) throw new ApiError(413, `At most ${MAX_EDGES} edges can be sent.`);
  return edges.map((e: any) => {
    const out: Record<string, unknown> = { source: str(e?.source), target: str(e?.target) };
    if (!out.source || !out.target) throw new ApiError(400, 'Every edge needs a source and a target.');
    if (layered) { out.source_layer = str(e?.sourceLayer ?? e?.source_layer ?? 'Network', 100); out.target_layer = str(e?.targetLayer ?? e?.target_layer ?? out.source_layer, 100); }
    const w = Number(e?.weight ?? NaN); // no weight is not a weight of 0
    if (Number.isFinite(w)) out.weight = w;
    return out;
  });
}

async function postJson(url: string, payload: unknown): Promise<any> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  const text = (await readLimited(r, 2 * 1024 * 1024)).toString('utf8');
  if (!r.ok) throw new ApiError(502, `${new URL(url).hostname} answered ${r.status}: ${text.slice(0, 200)}`);
  try { return JSON.parse(text); } catch { throw new ApiError(502, `${new URL(url).hostname} did not answer with JSON.`); }
}

export function sendArena3d(body: any) {
  const edges = parseEdges(body, true);
  return postJson('https://www.arena3d.org/api/open', { edges, layout: str(body?.layout || 'Fruchterman-Reingold', 60) })
    .then((j) => ({ url: checkUrl(j?.url ?? j?.link ?? j?.open ?? j?.session_url, ['www.arena3d.org', 'arena3d.org']), expires: 'about 1 hour' }));
}

export function sendNorma(body: any) {
  const edges = parseEdges(body, false).map((e: any) => ({ source: e.source, target: e.target }));
  const groups: Record<string, string[]> = {};
  if (body?.groups && typeof body.groups === 'object') {
    for (const [k, v] of Object.entries(body.groups).slice(0, 500)) if (Array.isArray(v)) groups[str(k, 200)] = v.slice(0, 20000).map((x) => str(x));
  }
  return postJson('https://normaviz.org/api/external', { name: str(body?.name || 'MADAME network', 200), edges, groups })
    .then((j) => ({ url: checkUrl(j?.url, ['normaviz.org', 'www.normaviz.org']), expires: j?.expiresInHours ? `${j.expiresInHours} hours` : undefined }));
}

export function sendItol(body: any) {
  const key = str(body?.apiKey, 200).trim();
  const project = str(body?.projectName, 200).trim();
  if (!key) throw new ApiError(400, 'An iTOL API key is required (iTOL batch upload needs a subscription; the key is on your iTOL account page).');
  if (!project) throw new ApiError(400, 'An iTOL project name is required (it must exist in your iTOL account).');
  const files = body?.files;
  if (!Array.isArray(files) || !files.length || files.length > 50) throw new ApiError(400, 'files must list the tree and its annotation files.');
  if (!files.every((f: any) => f && typeof f === 'object')) throw new ApiError(400, 'Every file needs a name and its content.');
  if (!files.some((f: any) => /\.tree$/.test(String(f?.name)))) throw new ApiError(400, 'One file must be the tree (.tree).');
  const blob = zip(files.map((f: any) => ({ name: str(f.name, 120).replace(/[^\w.-]/g, '_'), content: String(f.content ?? '') })));
  if (blob.size > 20 * 1024 * 1024) throw new ApiError(413, 'The iTOL bundle is larger than 20 MB.');
  const form = new FormData();
  form.append('zipFile', blob, 'madame_itol.zip');
  form.append('APIkey', key);
  form.append('projectName', project);
  if (body?.treeName) form.append('treeName', str(body.treeName, 200));
  return postItol(form);
}

async function postItol(form: FormData) {
  const r = await fetch('https://itol.embl.de/batch_uploader.cgi', { method: 'POST', body: form, headers: { 'User-Agent': UA }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  const text = (await readLimited(r, 1024 * 1024)).toString('utf8');
  const ok = text.match(/SUCCESS:\s*(\d+)/);
  if (!ok) throw new ApiError(502, `iTOL: ${text.split('\n').find((l) => /ERR/.test(l))?.slice(0, 300) ?? `upload failed (${r.status})`}`);
  return { url: `https://itol.embl.de/tree/${ok[1]}`, treeId: ok[1] };
}
