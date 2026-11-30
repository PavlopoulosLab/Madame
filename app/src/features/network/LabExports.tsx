// One row of buttons that sends a network (and its node groups) to Arena3D and NORMA.
import type { ReactNode } from 'react';
import { download } from '../../lib/io/export';
import { arena3dTsv, normaAnnotationTsv, normaJson, normaNetworkTsv, type XEdge } from '../../lib/io/networkExport';

export default function LabExports({ name, edges, groupings, layered, children, note }: {
  /** file-name prefix, e.g. "network_all" */
  name: string;
  edges: XEdge[];
  /** node groupings for NORMA annotations, e.g. { modules: {...}, phyla: {...} } */
  groupings?: Record<string, Record<string, string[]>>;
  /** true when edges carry layers (multi-omics, group comparison): the Arena3D file is then multilayer */
  layered?: boolean;
  children?: ReactNode;
  note?: ReactNode;
}) {
  const first = groupings ? Object.entries(groupings)[0] : undefined;
  const disabled = edges.length === 0;
  return (
    <div className="lab-exports">
      <div className="row">
        <button className="btn small" disabled={disabled} title={layered ? 'Multilayer network: one layer per block, inter-layer edges between them' : 'Single-layer network'}
          onClick={() => download(`${name}_arena3d.tsv`, arena3dTsv(edges))}>Arena3D{layered ? ' (multilayer)' : ''}</button>
        <button className="btn small" disabled={disabled} onClick={() => download(`${name}_norma_network.txt`, normaNetworkTsv(edges.filter((e) => e.source !== e.target)))}>NORMA network</button>
        {groupings && Object.entries(groupings).map(([k, g]) => (
          <button key={k} className="btn small" disabled={!Object.keys(g).length} onClick={() => download(`${name}_norma_annotation_${k.replace(/\W+/g, '_')}.txt`, normaAnnotationTsv(g))}>NORMA annotation ({k})</button>
        ))}
        <button className="btn small" disabled={disabled} title="JSON accepted by the NORMA API (edges + groups)"
          onClick={() => download(`${name}_norma.json`, normaJson(name, edges.filter((e) => e.source !== e.target), first?.[1] ?? {}), 'application/json')}>NORMA JSON</button>
        {children}
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        Open in <a href="https://arena3d.org" target="_blank" rel="noreferrer">Arena3D</a> (multilayer 3D networks) or <a href="https://normaviz.org" target="_blank" rel="noreferrer">NORMA</a> (networks with annotation groups). {note}
      </p>
    </div>
  );
}
