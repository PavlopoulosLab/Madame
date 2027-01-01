"""Write the input files that both tools receive: unfiltered, filtered once by the common rules, and a small probe table.

Usage: python3 scripts/prepare_inputs.py   (reads the published studies through ../examples.py, writes inputs/ and results/inputs*.tsv)
Formats follow MicrobiomeAnalyst: '#NAME' and '#TAXONOMY' in the first cell; names of letters, digits and underscores only.
"""
import json, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE.parent))
from examples import example_path  # noqa: E402
MIN_READS, MIN_PREVALENCE = 1000, 0.10
SETS = {'smokers': ('smoker', ['nonsmoker', 'smoker']), 'twins': ('phenotype', ['Lean', 'Obese'])}
RANKS = ['Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species']


def write(path, rows):
    path.write_text('\n'.join('\t'.join(map(str, r)) for r in rows) + '\n')


def clean(name):
    return re.sub(r'[^A-Za-z0-9]+', '_', str(name)).strip('_')


def unique(names):
    assert len(set(names)) == len(names) and all(re.fullmatch(r'\w+', n, re.ASCII) for n in names), 'names must stay different and plain'
    return names


def save(stem, samples, meta, table, lineages):
    """meta: field -> values in sample order; table: taxon -> counts; lineages: taxon -> seven ranks"""
    unique(samples), unique(list(table))
    write(HERE / 'inputs' / f'{stem}_counts.txt', [['#NAME', *samples]] + [[f, *r] for f, r in table.items()])
    write(HERE / 'inputs' / f'{stem}_metadata.txt', [['#NAME', *meta]] + [[s, *(v[j] for v in meta.values())] for j, s in enumerate(samples)])
    write(HERE / 'inputs' / f'{stem}_taxonomy.txt', [['#TAXONOMY', *RANKS]] + [[f, *(clean(x) or 'NA' for x in lineages[f])] for f in table])
    group = list(meta.values())[0]
    depth = [sum(r[j] for r in table.values()) for j in range(len(samples))]
    zeros = sum(v == 0 for r in table.values() for v in r) / (len(table) * len(samples))
    levels = list(dict.fromkeys(sorted(group)))
    summary.append([stem, len(samples), *(f'{g} {group.count(g)}' for g in levels), len(table), min(depth), max(depth), f'{100 * zeros:.1f}'])


def pick(values, keep):
    return [values[j] for j in keep]


(HERE / 'inputs').mkdir(exist_ok=True)
summary, removed = [['table', 'samples', 'group_1', 'group_2', 'taxa', 'reads_min', 'reads_max', 'zero_cells_percent']], [['dataset', 'sample', 'group', 'reads']]
for name, (field, levels) in SETS.items():
    d = json.loads(example_path(name).read_text())
    use = [j for j, s in enumerate(d['samples']) if d['metadata'][s].get(field) in levels]
    old = pick(d['samples'], use)
    samples = [clean(s) for s in old]
    meta = {f: [clean(d['metadata'][s][f]) for s in old] for f in d['metaFields']}
    if name == 'twins':  # TS100 and TS100.2 are two samples of one person
        meta['subject'] = [s.split('.')[0] for s in old]
    table, lineages = {}, {}
    for f, row in zip(d['features'], d['counts']):
        row = pick(row, use)
        if sum(row):
            key = f'OTU_{f}' if f.isdigit() else clean(f)
            assert key not in table and all(float(v).is_integer() and v >= 0 for v in row)
            table[key], lineages[key] = [int(v) for v in row], d['taxonomy'][f]
    save(f'{name}_unfiltered', samples, meta, table, lineages)

    # the common rules: 1. depth, 2. genus (by lineage; without a genus: the lowest known rank), 3. prevalence
    depth = [sum(r[j] for r in table.values()) for j in range(len(samples))]
    keep = [j for j, n in enumerate(depth) if n >= MIN_READS]
    removed += [[name, samples[j], meta[field][j], depth[j]] for j in range(len(samples)) if j not in keep]
    genera = {}
    for f, row in table.items():
        path = tuple(lineages[f][:6])
        have = genera.setdefault(path, [0] * len(keep))
        for k, j in enumerate(keep):
            have[k] += row[j]
    genera = {p: r for p, r in genera.items() if sum(v > 0 for v in r) >= MIN_PREVALENCE * len(keep) and sum(r)}
    label = lambda p: clean(p[5]) if p[5] else 'unclassified_' + clean(next((x for x in reversed(p) if x), 'root'))
    names = [label(p) for p in genera]
    names = [n if names.count(n) == 1 else f'{n}_{clean(p[4])}' for n, p in zip(names, genera)]  # a genus name used in two families
    unique(names)
    lineage = {n: [*p[:5], n, ''] for n, p in zip(names, genera)}
    save(f'{name}_common', pick(samples, keep), {f: pick(v, keep) for f, v in meta.items()}, dict(zip(names, genera.values())), lineage)

    if name == 'smokers':  # for the diagnostics only: five nonsmokers, an invented run that equals the group and an uneven centre
        few = [j for j, g in enumerate(meta[field]) if g == levels[0]][:5] + [j for j, g in enumerate(meta[field]) if g == levels[1]]
        small = {f: pick(r, few) for f, r in table.items()}
        small = {f: r for f, r in small.items() if sum(r)}
        m = {f: pick(v, few) for f, v in meta.items()}
        m['run'] = ['run_1' if g == levels[0] else 'run_2' for g in m[field]]
        m['centre'] = ['centre_1' if k < 10 else 'centre_2' for k in range(len(few))]  # all nonsmokers and the first five smokers
        save('probe', pick(samples, few), m, small, lineages)
write(HERE / 'results' / 'inputs.tsv', summary)
write(HERE / 'results' / 'inputs_removed_samples.tsv', removed)
print((HERE / 'results' / 'inputs.tsv').read_text())
