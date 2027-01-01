"""Write the two public tables of the benchmark in one plain form and in the forms that single tools need.

Usage: python3 scripts/prepare_inputs.py   (run from any folder; reads the published studies through ../examples.py, writes inputs/)
No filter, no rarefaction, no change of a count. Samples are only selected by group (twins: Lean and Obese).
"""
import json, hashlib, sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE.parent))
from examples import example_path  # noqa: E402
OUT = HERE / 'inputs'
SETS = {'smokers': ('smoker', ['nonsmoker', 'smoker']), 'twins': ('phenotype', ['Lean', 'Obese'])}
RANKS = 'kpcofgs'


def write(name, rows):
    path = OUT / name
    path.write_text('\n'.join('\t'.join(map(str, r)) for r in rows) + '\n')
    return path


OUT.mkdir(exist_ok=True)
summary = [['dataset', 'samples', 'group_1', 'group_2', 'features', 'zero_cells_percent', 'reads_min', 'reads_max', 'sha256_counts_table']]
for name, (field, levels) in SETS.items():
    d = json.loads(example_path(name).read_text())
    keep = [j for j, s in enumerate(d['samples']) if d['metadata'][s].get(field) in levels]
    samples = [d['samples'][j] for j in keep]
    group = [d['metadata'][s][field] for s in samples]
    table = [(f, [row[j] for j in keep]) for f, row in zip(d['features'], d['counts'])]
    table = [(f, r) for f, r in table if sum(r) > 0]  # a feature that no kept sample has cannot be tested
    assert all(float(v).is_integer() and v >= 0 for _, r in table for v in r)
    table = [(f, [int(v) for v in r]) for f, r in table]

    # 1. the plain form that every tool gets first
    counts = write(f'{name}_counts.tsv', [['feature', *samples]] + [[f, *r] for f, r in table])
    write(f'{name}_metadata.tsv', [['sample', 'group']] + [[s, g] for s, g in zip(samples, group)])
    # 1b. BioInCode does not take a first column of plain numbers for names of taxa, so OTU numbers get a prefix
    if any(f.isdigit() for f, _ in table):
        write(f'{name}_counts_prefixed.tsv', [['feature', *samples]] + [[f'OTU_{f}', *r] for f, r in table])
    # 2. lineages: optional file of QIIME 2 form, used by the server protocol only
    lineage = lambda f: '; '.join(f'{r}__{x}' for r, x in zip(RANKS, d['taxonomy'].get(f, [''] * 7)))
    write(f'{name}_taxonomy.tsv', [['Feature ID', 'Taxon']] + [[f, lineage(f)] for f, _ in table])
    # 3. MicrobiomeAnalyst: "#NAME" in the first cell of every file, one column per rank in the taxonomy
    write(f'{name}_microbiomeanalyst_counts.txt', [['#NAME', *samples]] + [[f, *r] for f, r in table])
    write(f'{name}_microbiomeanalyst_metadata.txt', [['#NAME', 'group']] + [[s, g] for s, g in zip(samples, group)])
    write(f'{name}_microbiomeanalyst_taxonomy.txt', [['#TAXONOMY', 'Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species']]
          + [[f, *[x or 'NA' for x in d['taxonomy'].get(f, [''] * 7)]] for f, _ in table])
    # 4. proportions, for tools that test the numbers as they are
    total = [sum(r[j] for _, r in table) for j in range(len(samples))]
    write(f'{name}_proportions.tsv', [['feature', *samples]] + [[f, *[repr(v / t) for v, t in zip(r, total)]] for f, r in table])

    cells = len(table) * len(samples)
    zeros = sum(v == 0 for _, r in table for v in r)
    summary.append([name, len(samples), f'{levels[0]} {group.count(levels[0])}', f'{levels[1]} {group.count(levels[1])}', len(table),
                    f'{100 * zeros / cells:.1f}', min(total), max(total), hashlib.sha256(counts.read_bytes()).hexdigest()])
(HERE / 'results').mkdir(exist_ok=True)
(HERE / 'results' / 'datasets.tsv').write_text('\n'.join('\t'.join(map(str, r)) for r in summary) + '\n')
print((HERE / 'results' / 'datasets.tsv').read_text())
