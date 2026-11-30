// Send a network (and its node groups) to Arena3D and NORMA: open it there directly (through their APIs) or download
// their input files.
import { useState, type ReactNode } from 'react';
import { download } from '../../lib/io/export';
import { arena3dTsv, normaAnnotationTsv, normaJson, normaNetworkTsv, type XEdge } from '../../lib/io/networkExport';
import { sendTo, TOOL_INFO, type Tool } from '../../lib/io/sendTo';
import { ToolLogo } from '../../ui';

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
  const [state, setState] = useState<Partial<Record<Tool, { busy?: boolean; url?: string; error?: string; expires?: string }>>>({});
  const open = async (tool: Tool) => {
    const info = TOOL_INFO[tool];
    if (!window.confirm(`Send this network (${edges.length.toLocaleString()} edges with node names${tool === 'norma' && first ? ' and groups' : ''}) to ${info.name} at ${info.host}? It leaves your browser and is stored by ${info.name} for a limited time.`)) return;
    setState((s) => ({ ...s, [tool]: { busy: true } }));
    try {
      const payload = tool === 'arena3d'
        ? { edges, layout: 'Fruchterman-Reingold' }
        : { name, edges: edges.filter((e) => e.source !== e.target), groups: first?.[1] ?? {} };
      const r = await sendTo(tool, payload);
      setState((s) => ({ ...s, [tool]: { url: r.url, expires: r.expires } }));
    } catch (e) { setState((s) => ({ ...s, [tool]: { error: (e as Error).message } })); }
  };
  const status = (tool: Tool) => {
    const st = state[tool];
    if (!st) return null;
    if (st.busy) return <span className="small muted">Sending to {TOOL_INFO[tool].name}…</span>;
    if (st.error) return <span className="small" style={{ color: 'var(--coral)' }}>{TOOL_INFO[tool].name}: {st.error}</span>;
    return <a className="btn small primary" href={st.url} target="_blank" rel="noreferrer noopener">Open the network in {TOOL_INFO[tool].name} ↗</a>;
  };
  return (
    <div className="lab-exports">
      <div className="row" style={{ alignItems: 'center' }}>
        <button className="btn small" disabled={disabled} onClick={() => open('arena3d')} title="Send to Arena3D (its API returns a link, valid about 1 hour)"><ToolLogo src={TOOL_INFO.arena3d.logo} srcDark={TOOL_INFO.arena3d.logoDark} alt="Arena3D" /> Open in Arena3D</button>
        <button className="btn small" disabled={disabled} onClick={() => open('norma')} title="Send to NORMA (its API returns a session link, valid 24 hours)"><ToolLogo src={TOOL_INFO.norma.logo} alt="NORMA" /> Open in NORMA</button>
        {status('arena3d')}{status('norma')}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn small" disabled={disabled} title={layered ? 'Multilayer network: one layer per block, inter-layer edges between them' : 'Single-layer network'}
          onClick={() => download(`${name}_arena3d.tsv`, arena3dTsv(edges))}><ToolLogo src={TOOL_INFO.arena3d.logo} srcDark={TOOL_INFO.arena3d.logoDark} alt="" h={13} /> Arena3D file{layered ? ' (multilayer)' : ''}</button>
        <button className="btn small" disabled={disabled} onClick={() => download(`${name}_norma_network.txt`, normaNetworkTsv(edges.filter((e) => e.source !== e.target)))}><ToolLogo src={TOOL_INFO.norma.logo} alt="" h={13} /> NORMA network</button>
        {groupings && Object.entries(groupings).map(([k, g]) => (
          <button key={k} className="btn small" disabled={!Object.keys(g).length} onClick={() => download(`${name}_norma_annotation_${k.replace(/\W+/g, '_')}.txt`, normaAnnotationTsv(g))}><ToolLogo src={TOOL_INFO.norma.logo} alt="" h={13} /> NORMA annotation ({k})</button>
        ))}
        <button className="btn small" disabled={disabled} title="JSON accepted by the NORMA API (edges + groups)"
          onClick={() => download(`${name}_norma.json`, normaJson(name, edges.filter((e) => e.source !== e.target), first?.[1] ?? {}), 'application/json')}>NORMA JSON</button>
        {children}
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        <b>Open in</b> sends the network to <a href="https://arena3d.org" target="_blank" rel="noreferrer">Arena3D</a> (multilayer 3D networks) or <a href="https://normaviz.org" target="_blank" rel="noreferrer">NORMA</a> (networks with annotation groups) after you confirm; the files work offline. {note}
      </p>
    </div>
  );
}
