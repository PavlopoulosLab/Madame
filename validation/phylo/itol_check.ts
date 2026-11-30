// Check iTOL/Newick writers: pruned phylogeny is read by ape with identical cophenetic distances; zip is valid.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseNewick } from '../../app/src/lib/core/newick';
import { prunedNewick, zip, colorStrip, treeNodeNewick } from '../../app/src/lib/io/itol';
import { taxonomyTree } from '../../app/src/lib/stats/cluster';
const tree = parseNewick(readFileSync('gp_tree.nwk', 'utf8'));
const ids = new Set(readFileSync('gp_bacteroidetes_ids.txt', 'utf8').trim().split('\n'));
const keep = new Set(tree.tips.filter((t) => ids.has(tree.label[t])));
writeFileSync('../build/gp_bacteroidetes_pruned.nwk', prunedNewick(tree, keep));
writeFileSync('../build/taxonomy_tree.nwk', treeNodeNewick(taxonomyTree([['Bacteria', 'Firmicutes', 'Clostridia'], ['Bacteria', 'Firmicutes', 'Bacilli'], ['Bacteria', 'Bacteroidetes', 'Bacteroidia']], ['A b', 'C(d)', 'E:f']), 'unit'));
const blob = zip([{ name: 'x.tree', content: '(a,b);' }, { name: 'strip.txt', content: colorStrip('P', [{ id: 'a', cat: 'x', color: '#ff0000' }]) }]);
writeFileSync('../build/itol_test.zip', Buffer.from(await blob.arrayBuffer()));
console.log('kept tips', keep.size);
