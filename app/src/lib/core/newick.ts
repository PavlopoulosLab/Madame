// Newick parser and a compact array-based tree. Handles quoted labels, [comments], internal labels (support values),
// missing branch lengths and multifurcations.

export interface PhyloTree {
  /** parent index (-1 for the root) */
  parent: Int32Array;
  /** length of the branch above each node (0 for the root) */
  length: Float64Array;
  label: string[];
  children: number[][];
  root: number;
  /** leaf node indices */
  tips: number[];
  /** nodes in post-order (children before parents) */
  post: number[];
  hasLengths: boolean;
}

export function parseNewick(text: string): PhyloTree {
  const s = text.replace(/\[[^\]]*\]/g, '').trim();
  if (!s) throw new Error('The tree file is empty.');
  if (s[0] !== '(') throw new Error('Not a Newick tree: it should start with "(".');
  const parent: number[] = [-1], length: number[] = [NaN], label: string[] = [''], children: number[][] = [[]];
  const add = (p: number) => { const k = parent.length; parent.push(p); length.push(NaN); label.push(''); children.push([]); children[p].push(k); return k; };
  let cur = 0, depth = 0, i = 0, sawLength = false, ended = false;
  while (i < s.length && !ended) {
    const c = s[i];
    if (c === '(') { cur = add(cur); depth++; i++; }
    else if (c === ',') { if (parent[cur] < 0) throw new Error(`Unexpected "," at character ${i} of the tree.`); cur = add(parent[cur]); i++; }
    else if (c === ')') { if (parent[cur] < 0) throw new Error(`Unbalanced ")" at character ${i} of the tree.`); cur = parent[cur]; depth--; i++; }
    else if (c === ':') {
      i++;
      const st = i;
      while (i < s.length && !'(),;'.includes(s[i])) i++;
      const v = Number(s.slice(st, i).trim());
      if (Number.isFinite(v)) { length[cur] = v; sawLength = true; }
    }
    else if (c === ';') { ended = true; }
    else if (/\s/.test(c)) { i++; }
    else if (c === "'" || c === '"') {
      const q = c;
      let out = '';
      i++;
      while (i < s.length) {
        if (s[i] === q) { if (s[i + 1] === q) { out += q; i += 2; continue; } i++; break; }
        out += s[i++];
      }
      label[cur] = out;
    }
    else {
      const st = i;
      while (i < s.length && !'(),:;'.includes(s[i])) i++;
      label[cur] = s.slice(st, i).trim();
    }
  }
  if (depth !== 0) throw new Error('Unbalanced parentheses in the Newick tree.');
  const n = parent.length;
  const lengths = new Float64Array(n);
  for (let k = 1; k < n; k++) lengths[k] = Number.isFinite(length[k]) ? Math.max(0, length[k]) : sawLength ? 0 : 1;
  return finish(Int32Array.from(parent), lengths, label, children, 0, sawLength);
}

function finish(parent: Int32Array, length: Float64Array, label: string[], children: number[][], root: number, hasLengths: boolean): PhyloTree {
  const post: number[] = [];
  const st: [number, number][] = [[root, 0]];
  while (st.length) {
    const top = st[st.length - 1];
    if (top[1] < children[top[0]].length) { st.push([children[top[0]][top[1]++], 0]); }
    else { post.push(top[0]); st.pop(); }
  }
  const tips = post.filter((k) => children[k].length === 0);
  return { parent, length, label, children, root, tips, post, hasLengths };
}

/** A taxonomy-derived tree: one branch of length 1 per rank (for profiles without a phylogeny, e.g. MetaPhlAn or MGnify). */
export function taxonomyTree(features: string[], taxonomy: Record<string, string[]>): PhyloTree {
  const parent: number[] = [-1], label: string[] = ['root'], children: number[][] = [[]];
  const key = new Map<string, number>();
  for (const f of features) {
    const lin = taxonomy[f] ?? [];
    let cur = 0, path = '';
    for (let r = 0; r < 7; r++) {
      path += '|' + (lin[r] || `unclassified ${r}`);
      let k = key.get(path);
      if (k === undefined) { k = parent.length; parent.push(cur); label.push(lin[r] || ''); children.push([]); children[cur].push(k); key.set(path, k); }
      cur = k;
    }
    const leaf = parent.length;
    parent.push(cur); label.push(f); children.push([]); children[cur].push(leaf);
  }
  const length = new Float64Array(parent.length).fill(1);
  length[0] = 0;
  // a leaf directly under its species node adds nothing: give it length 0 so the tree stays ultrametric with 7 ranks
  for (let k = 1; k < parent.length; k++) if (children[k].length === 0) length[k] = 0;
  return finish(Int32Array.from(parent), length, label, children, 0, true);
}

/** Write a tree back to Newick (labels quoted when needed). */
export function toNewick(t: PhyloTree): string {
  const q = (s: string) => (/[\s(),:;'[\]]/.test(s) ? `'${s.replace(/'/g, "''")}'` : s);
  const rec = (k: number): string => {
    const lab = q(t.label[k]) + (k === t.root ? '' : `:${+t.length[k].toPrecision(8)}`);
    return t.children[k].length ? `(${t.children[k].map(rec).join(',')})${lab}` : lab;
  };
  return rec(t.root) + ';';
}
