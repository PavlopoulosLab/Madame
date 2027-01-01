// Sends a network or a tree to another tool and returns the link that the tool gives for it. Arena3D and NORMA take networks
// from any web page, so the browser sends them directly; iTOL does not, so a tree goes through the server of MADAME
// (server/send.ts). Call these only after the user has agreed: the data leave the browser.
import { allowed } from './download';
import type { XEdge } from './networkExport';

export type Tool = 'arena3d' | 'norma' | 'itol';
export const TOOL_INFO: Record<Tool, { name: string; host: string; logo: string; logoDark?: string }> = {
  arena3d: { name: 'Arena3D', host: 'arena3d.org', logo: './logos/arena3d-light.webp', logoDark: './logos/arena3d-dark.webp' },
  norma: { name: 'NORMA', host: 'normaviz.org', logo: './logos/norma.svg' },
  itol: { name: 'iTOL', host: 'itol.embl.de', logo: './logos/itol.png' },
};
export const CYTOSCAPE_LOGO = './logos/cytoscape.svg';

export interface Sent { url: string; expires?: string }
const ARENA3D_EDGES = 10_000, TIMEOUT = 45_000;
/** What Arena3D would refuse; nothing for a network that it takes. */
export const tooLargeForArena3d = (edges: number) => (edges > ARENA3D_EDGES
  ? `Arena3D takes at most ${ARENA3D_EDGES.toLocaleString('en')} edges, and this network has ${edges.toLocaleString('en')}. It was not sent. Use a stricter threshold, or download the file.` : '');

async function post(tool: Tool, address: string, payload: unknown): Promise<Record<string, unknown>> {
  const { name, host } = TOOL_INFO[tool];
  if (!allowed(address)) throw new Error(`MADAME may not open ${address}.`);
  let r: Response;
  try {
    r = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) { throw new Error((e as Error).name === 'TimeoutError' ? `${name} did not answer in time. Try again in a minute.` : `${tool === 'itol' ? 'The server of MADAME' : name} could not be reached. Check your connection, or try again in a minute.`); }
  const j = await r.json().catch(() => null) as Record<string, unknown> | null;
  // the tools explain a refusal in different fields
  const said = [j?.error, j?.message, j?.detail].find((x): x is string => typeof x === 'string' && !!x)?.slice(0, 300);
  if (r.status === 429) throw new Error(said ?? `${name} has received too many networks from your internet address. Try again later.`);
  if (!r.ok) throw new Error(said ?? (tool === 'itol' && r.status === 404 ? 'This copy of MADAME runs without its server, which is needed to send a tree.' : `${name} answered with error ${r.status}.`));
  let u: URL | null = null;
  try { u = new URL(String(j?.url)); } catch { /* no address */ }
  if (u?.protocol !== 'https:' || (u.hostname !== host && !u.hostname.endsWith(`.${host}`))) throw new Error(`${name} did not return a link of its own.`);
  return { ...j, url: u.href };
}

export async function sendToArena3d(edges: XEdge[]): Promise<Sent> {
  const problem = tooLargeForArena3d(edges.length);
  if (problem) throw new Error(problem);
  const j = await post('arena3d', 'https://www.arena3d.org/api/open', {
    edges: edges.map((e) => ({ source: e.source, target: e.target, source_layer: e.sourceLayer ?? 'Network', target_layer: e.targetLayer ?? e.sourceLayer ?? 'Network', ...(Number.isFinite(e.weight) ? { weight: e.weight } : {}) })),
    layout: 'Fruchterman-Reingold',
  });
  return { url: j.url as string, expires: 'about 1 hour' };
}

export async function sendToNorma(name: string, edges: XEdge[], groups: Record<string, string[]>): Promise<Sent> {
  const j = await post('norma', 'https://normaviz.org/api/external', { name, edges: edges.filter((e) => e.source !== e.target).map((e) => ({ source: e.source, target: e.target })), groups });
  return { url: j.url as string, expires: Number(j.expiresInHours) ? `${Number(j.expiresInHours)} hours` : undefined };
}

export async function sendToItol(tree: { apiKey: string; projectName: string; treeName: string; files: { name: string; content: string }[] }): Promise<Sent> {
  return { url: (await post('itol', '/api/v1/send/itol', tree)).url as string };
}
