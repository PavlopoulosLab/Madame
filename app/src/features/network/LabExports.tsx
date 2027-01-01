// A network (and its node groups) for Arena3D and NORMA: sent from the browser to the tool after a question, or as files.
import { useState, type ReactNode } from 'react';
import { download } from '../../lib/io/export';
import { arena3dTsv, normaAnnotationTsv, normaJson, normaNetworkTsv, type XEdge } from '../../lib/io/networkExport';
import { sendToArena3d, sendToNorma, tooLargeForArena3d, TOOL_INFO, type Tool } from '../../lib/io/sendTo';
import { ToolLogo } from '../../ui';

interface Status { busy?: boolean; url?: string; error?: string; expires?: string }
const NORMA_NODES = 10_000;

export default function LabExports({ name, edges, groupings, layered, children, note }: {
  name: string;
  edges: XEdge[];
  groupings?: Record<string, Record<string, string[]>>;
  layered?: boolean;
  children?: ReactNode;
  note?: ReactNode;
}) {
  const first = groupings ? Object.entries(groupings)[0] : undefined;
  const disabled = edges.length === 0;
  const [state, setState] = useState<Partial<Record<Tool, Status>>>({});
  const open = async (tool: 'arena3d' | 'norma') => {
    const { name: toolName, host } = TOOL_INFO[tool], set = (x: Status) => setState((s) => ({ ...s, [tool]: x }));
    if (state[tool]?.busy) return;
    const problem = tool === 'arena3d' && tooLargeForArena3d(edges.length);
    if (problem) return set({ error: problem });
    const cut = tool === 'norma' && new Set(edges.flatMap((e) => [e.source, e.target])).size > NORMA_NODES ? ` NORMA shows the first ${NORMA_NODES.toLocaleString('en')} nodes only.` : '';
    if (!window.confirm(`Send this network (${edges.length.toLocaleString('en')} edges with node names${tool === 'norma' && first ? ' and groups' : ''}) to ${toolName} at ${host}? It goes straight from your browser to ${toolName}, which sees your internet address and stores the network for a limited time. Anyone with the link can open it.${cut}`)) return;
    set({ busy: true });
    try { set(tool === 'arena3d' ? await sendToArena3d(edges) : await sendToNorma(name, edges, first?.[1] ?? {})); }
    catch (e) { set({ error: (e as Error).message }); }
  };
  const status = (tool: Tool) => {
    const st = state[tool];
    if (!st) return null;
    if (st.busy) return <span className="small muted">Sending to {TOOL_INFO[tool].name}…</span>;
    if (st.error) return <span className="small" role="alert" style={{ color: 'var(--coral-ink)' }}>{st.error}</span>;
    return <><a className="btn small primary" href={st.url} target="_blank" rel="noreferrer noopener">Open the network in {TOOL_INFO[tool].name}</a>{st.expires && <span className="small muted">The link works for {st.expires}.</span>}</>;
  };
  return (
    <div className="lab-exports" style={{ marginTop: 14 }}>
      <div className="row">
        <button className="btn small" disabled={disabled} onClick={() => open('arena3d')} title="Send to Arena3D, which returns a link that works for about 1 hour"><ToolLogo src={TOOL_INFO.arena3d.logo} srcDark={TOOL_INFO.arena3d.logoDark} alt="" /> Open in Arena3D</button>
        <button className="btn small" disabled={disabled} onClick={() => open('norma')} title="Send to NORMA, which returns a link that works for about 24 hours"><ToolLogo src={TOOL_INFO.norma.logo} alt="" /> Open in NORMA</button>
        {children}
        {status('arena3d')}{status('norma')}
      </div>
      <details className="about">
        <summary>Files for Arena3D and NORMA</summary>
        <div>
          <p><b>Open in</b> sends the network to <a href="https://arena3d.org" target="_blank" rel="noreferrer">Arena3D</a> (multilayer 3D networks) or <a href="https://normaviz.org" target="_blank" rel="noreferrer">NORMA</a> (networks with annotation groups) after you confirm; the files work offline. {note}</p>
          <div className="row">
            <button className="btn small" disabled={disabled} title={layered ? 'Multilayer network: one layer per block, inter-layer edges between them' : 'Single-layer network'}
              onClick={() => download(`${name}_arena3d.tsv`, arena3dTsv(edges))}>Arena3D file{layered ? ' (multilayer)' : ''}</button>
            <button className="btn small" disabled={disabled} onClick={() => download(`${name}_norma_network.txt`, normaNetworkTsv(edges.filter((e) => e.source !== e.target)))}>NORMA network</button>
            {groupings && Object.entries(groupings).map(([k, g]) => (
              <button key={k} className="btn small" disabled={!Object.keys(g).length} onClick={() => download(`${name}_norma_annotation_${k.replace(/\W+/g, '_')}.txt`, normaAnnotationTsv(g))}>NORMA annotation ({k})</button>
            ))}
            <button className="btn small" disabled={disabled} title="JSON accepted by the NORMA API (edges + groups)"
              onClick={() => download(`${name}_norma.json`, normaJson(name, edges.filter((e) => e.source !== e.target), first?.[1] ?? {}), 'application/json')}>NORMA JSON</button>
          </div>
        </div>
      </details>
    </div>
  );
}
