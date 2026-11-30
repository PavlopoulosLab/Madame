// Client side of the "Open in …" relays (server/send.ts). Data leave the browser only after the user confirms.
export type Tool = 'arena3d' | 'norma' | 'itol';
export const TOOL_INFO: Record<Tool, { name: string; host: string; logo: string; logoDark?: string }> = {
  arena3d: { name: 'Arena3D', host: 'arena3d.org', logo: './logos/arena3d-light.webp', logoDark: './logos/arena3d-dark.webp' },
  norma: { name: 'NORMA', host: 'normaviz.org', logo: './logos/norma.svg' },
  itol: { name: 'iTOL', host: 'itol.embl.de', logo: './logos/itol.png' },
};
export const CYTOSCAPE_LOGO = './logos/cytoscape.svg';

export async function sendTo(tool: Tool, payload: unknown): Promise<{ url: string; expires?: string }> {
  const r = await fetch(`./api/v1/send/${tool}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  let j: { url?: string; expires?: string; error?: string } = {};
  try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !j.url) throw new Error(j.error || (r.status === 404 ? 'The MADAME server is not running (start it with `npm start`): sending to external tools needs it.' : `Request failed (${r.status}).`));
  const u = new URL(j.url);
  if (u.protocol !== 'https:' || !u.hostname.endsWith(TOOL_INFO[tool].host)) throw new Error('Unexpected link returned.');
  return { url: u.toString(), expires: j.expires };
}
