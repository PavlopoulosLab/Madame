// Network exports for the Pavlopoulos-lab viewers.
// Arena3D(web): tab-separated, header SourceNode TargetNode Weight SourceLayer TargetLayer; an inter-layer edge names two layers.
// NORMA: a two-column network file, an annotation file (one group per line: name, then members, tab-separated),
//        or the JSON accepted by its API ({ name, edges: [{source, target}], groups: {name: [nodes]} }).
export interface XEdge { source: string; target: string; weight?: number; sourceLayer?: string; targetLayer?: string }

const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim();

export function arena3dTsv(edges: XEdge[], defaultLayer = 'Network'): string {
  const rows = edges.map((e) => [clean(e.source), clean(e.target), (e.weight ?? 1).toPrecision(4).replace(/\.?0+$/, ''), clean(e.sourceLayer ?? defaultLayer), clean(e.targetLayer ?? e.sourceLayer ?? defaultLayer)].join('\t'));
  return ['SourceNode\tTargetNode\tWeight\tSourceLayer\tTargetLayer', ...rows].join('\n') + '\n';
}

/** Arena3D weights are kept as magnitudes (sign goes into a separate edge list); NORMA is unweighted. */
export function normaNetworkTsv(edges: XEdge[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of edges) {
    const k = [e.source, e.target].sort().join('␟');
    if (seen.has(k) || e.source === e.target) continue;
    seen.add(k);
    out.push(`${clean(e.source)}\t${clean(e.target)}`);
  }
  return out.join('\n') + '\n';
}

export function normaAnnotationTsv(groups: Record<string, string[]>): string {
  return Object.entries(groups).filter(([, v]) => v.length).map(([k, v]) => [clean(k), ...v.map(clean)].join('\t')).join('\n') + '\n';
}

export function normaJson(name: string, edges: XEdge[], groups: Record<string, string[]>): string {
  return JSON.stringify({ name, edges: edges.map((e) => ({ source: e.source, target: e.target })), groups }, null, 1);
}

/** Layered copy of two networks on the same nodes (e.g. one per group), with inter-layer edges joining each node to itself. */
export function twoLayerEdges(a: XEdge[], b: XEdge[], la: string, lb: string, linkSame = true): XEdge[] {
  const nodes = new Set<string>();
  const A = a.map((e) => { nodes.add(e.source); nodes.add(e.target); return { ...e, sourceLayer: la, targetLayer: la }; });
  const B = b.map((e) => { nodes.add(e.source); nodes.add(e.target); return { ...e, sourceLayer: lb, targetLayer: lb }; });
  const inA = new Set(a.flatMap((e) => [e.source, e.target])), inB = new Set(b.flatMap((e) => [e.source, e.target]));
  const links = linkSame ? [...nodes].filter((n) => inA.has(n) && inB.has(n)).map((n) => ({ source: n, target: n, weight: 1, sourceLayer: la, targetLayer: lb })) : [];
  return [...A, ...B, ...links];
}
