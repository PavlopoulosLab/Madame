"""Compare the result tables of MADAME, R and, when its files exist, MicrobiomeAnalyst. Measures as fixed in PROTOCOL.md.

Usage: python3 scripts/compare.py [--ma FOLDER] [--out FOLDER]
Reads results/madame, results/r and results/microbiomeanalyst. Writes results/summary.tsv, agreement.tsv, values_all.tsv and
checklist_all.tsv. A value that no file holds is written as 'not run yet' or 'not given'; nothing is filled in.
"""
import argparse, csv, re
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
RES = HERE / 'results'
opt = argparse.ArgumentParser()
opt.add_argument('--ma', type=Path, default=RES / 'microbiomeanalyst')
opt.add_argument('--out', type=Path, default=RES)
opt = opt.parse_args()
ARMS, SETS, TESTS = ['common', 'closest', 'default'], ['smokers', 'twins'], ['mannwhitney', 'ttest_clr', 'linda']
NOT_RUN, NOT_GIVEN, ALPHA = 'not run yet', 'not given', 0.05
MA = 'MicrobiomeAnalyst'
REFUSED = {('closest', 'smokers', 'ttest_clr'): 'refused by the server'}  # "Negative counts not allowed": no genera from CLR values
# column names that its downloads may have, compared without case and punctuation; the first that fits is used
P_NAMES = ['pvalues', 'pvalue', 'pval', 'pvals', 'rawp', 'p', 'pvalueraw']
Q_NAMES = ['fdr', 'qvalue', 'qvalues', 'padj', 'adjp', 'adjpval', 'adjpvalue', 'adjustedp', 'adjustedpvalue', 'pvaluefdr', 'q', 'qval', 'pvalfdr']
# the same test in R with the other common setting, to explain a difference and to show that the main reference uses MADAME's settings
VARIANTS = {'mannwhitney': ('mannwhitney_exact', 'R, exact'), 'ttest_clr': ('ttest_clr_equal_var', 'R, equal variances'), 'linda': ('linda_no_winsor', 'R, without winsorising')}
EFFECT_NAMES = ['log2fc', 'log2foldchange', 'logfc', 'lfc', 'coefficient', 'coef', 'estimate', 'effect', 'effectsize']


def clean(name):
    return re.sub(r'[^A-Za-z0-9]+', '_', name).strip('_')


def plain(name):
    return re.sub(r'[^a-z0-9]', '', name.lower())


def rows_of(path):
    """Header and rows of a tab- or comma-separated file; R may leave out the name of the first column."""
    text = path.read_text(encoding='utf-8-sig')
    rows = [r for r in csv.reader(text.splitlines(), delimiter='\t' if '\t' in text.split('\n', 1)[0] else ',') if r]
    head = rows[0]
    if len(rows) > 1 and len(rows[1]) == len(head) + 1:
        head = ['', *head]
    return head, rows[1:]


def number(text):
    try:
        v = float(text)
        return v if v == v else None
    except (TypeError, ValueError):
        return None


def rounding(texts):
    """Largest error that rounding can have made in each printed number. Zeros at the end are often not printed (0.1 for 0.1000), so the
    last printed digit alone would allow too much; the digits of the whole column set a second limit."""
    values = [Decimal(t) for t in texts]
    places = min((v.as_tuple().exponent for v in values), default=0)
    digits = max((len(v.normalize().as_tuple().digits) for v in values), default=1)
    return [0.5 * min(10.0 ** v.as_tuple().exponent, max(10.0 ** places, 10.0 ** (v.adjusted() - digits + 1) if v else 0)) for v in values]


def own(folder, arm, dataset, test, way='direction', column=None):
    """taxon -> (direction, p, q, rounding) from our own tables. way: 'direction' (Mann-Whitney: the side with the higher ranks) or 'effect'
    (Mann-Whitney: the side with the higher mean proportion); column: the P values of a variant of the test"""
    path = RES / folder / f'{arm}_{dataset}_tests.tsv'
    if not path.exists():
        return None
    head, rows = rows_of(path)
    at = {h: i for i, h in enumerate(head)}
    way = at.get(f'{test}_{way}', at[f'{test}_effect'])
    column = column or test
    return {r[0]: (number(r[way]), number(r[at[f'{column}_p']]), number(r[at[f'{column}_q']]), 0) for r in rows}


def theirs(name):
    """The same from a download of MicrobiomeAnalyst; the direction and the adjusted P are None when it has no such column."""
    path = opt.ma / f'{name}.csv'
    if not path.exists():
        return None
    head, rows = rows_of(path)
    names = [plain(h) for h in head]
    col = lambda wanted: next((names.index(w) for w in wanted if w in names), None)
    p, q, effect = col(P_NAMES), col(Q_NAMES), col(EFFECT_NAMES)
    if p is None:
        raise SystemExit(f'{path.name}: no column of P values among {head}. Add its name to P_NAMES.')
    get = lambda r, i: None if i is None else number(r[i])
    if q is None:
        print(f'{path.name}: no column of adjusted P values among {head}; its number of significant taxa is "{NOT_GIVEN}"')
    given = [r for r in rows if get(r, p) is not None]
    error = {id(r): e for r, e in zip(given, rounding([r[p].strip() for r in given]))}
    out = {clean(r[0]): (get(r, effect), get(r, p), get(r, q), error.get(id(r), 0)) for r in rows}
    if len(out) != len(rows):
        raise SystemExit(f'{path.name}: a taxon is listed twice')
    return out


def hits(table):
    if all(v[2] is None for v in table.values()):
        return None
    return {t for t, v in table.items() if v[2] is not None and v[2] < ALPHA}


def sign(x):
    return (x > 0) - (x < 0)


def agreement(a, b):
    shared = [t for t in a if t in b]
    way = [(sign(a[t][0]), sign(b[t][0])) for t in shared if a[t][0] is not None and b[t][0] is not None]
    way = [w for w in way if all(w)]
    with_p = [t for t in shared if a[t][1] is not None and b[t][1] is not None]
    diff = {t: abs(a[t][1] - b[t][1]) for t in with_p}
    worst = max(diff, key=diff.get) if diff else None
    equal = sum(d <= max(1e-6, a[t][3] * 1.000001, b[t][3] * 1.000001) for t, d in diff.items())
    ha, hb = hits(a), hits(b)
    known = ha is not None and hb is not None
    return [len(shared), f'{sum(x == y for x, y in way)}/{len(way)}' if way else NOT_GIVEN,
            len(ha & hb) if known else NOT_GIVEN, len(ha - hb) if known else NOT_GIVEN, len(hb - ha) if known else NOT_GIVEN,
            f'{diff[worst]:.2g}' if worst else NOT_GIVEN, worst or '', f'{equal}/{len(diff)}']


def write(name, rows):
    opt.out.mkdir(parents=True, exist_ok=True)
    (opt.out / name).write_text('\n'.join('\t'.join(map(str, r)) for r in rows) + '\n')


summary = [['arm', 'dataset', 'test', 'tool', 'taxa_tested', 'significant', 'significant_taxa']]
pairs = [['arm', 'dataset', 'test', 'tool_1', 'tool_2', 'shared_taxa', 'same_direction', 'significant_in_both', 'only_tool_1', 'only_tool_2', 'largest_P_difference', 'its_taxon', 'equal_P']]
for arm in ARMS:
    for dataset in SETS:
        for test in TESTS:
            column, variant = VARIANTS[test]
            tables = {'MADAME': own('madame', arm, dataset, test), 'R': own('r', arm, dataset, test), variant: own('r', arm, dataset, test, column=column),
                      MA: theirs(f'{arm}_{dataset}_{test}')}
            # a download gives a fold change, not the side of the ranks, so it is compared with the fold changes of the others
            effects = {'MADAME': own('madame', arm, dataset, test, 'effect'), 'R': own('r', arm, dataset, test, 'effect'), variant: own('r', arm, dataset, test, 'effect', column)}
            for tool, t in tables.items():
                if t is None:
                    if tool == MA:
                        summary.append([arm, dataset, test, tool, *[REFUSED.get((arm, dataset, test), NOT_RUN)] * 2, ''])
                    continue
                h = hits(t)
                summary.append([arm, dataset, test, tool, sum(v[1] is not None for v in t.values()), NOT_GIVEN if h is None else len(h), ', '.join(sorted(h or []))])
            for x, y in [('MADAME', 'R'), ('MADAME', variant), (MA, 'R'), (MA, variant), (MA, 'MADAME')]:
                if tables[x] is not None and tables[y] is not None:
                    pairs.append([arm, dataset, test, x, y, *agreement(tables[x], effects[y] if x == MA else tables[y])])
                elif tables[x] is None and tables[y] is not None:
                    pairs.append([arm, dataset, test, x, y, *[REFUSED.get((arm, dataset, test), NOT_RUN)] * 8])
for test in TESTS:  # a second, separate run on the server
    a, b = theirs(f'common_smokers_{test}'), theirs(f'run2_smokers_{test}')
    pairs.append(['run 2', 'smokers', test, MA, f'{MA}, run 2', *(agreement(a, b) if a and b else [NOT_RUN] * 8)])
write('summary.tsv', summary)
write('agreement.tsv', pairs)


def values_of(path):
    if not path.exists():
        return {}
    head, rows = rows_of(path)
    return {tuple(r[:3]): r[3] for r in rows if len(r) > 3 and r[3].strip()}


WANTED = ['samples_kept', 'taxa_tested', 'permanova_F', 'permanova_R2', 'permanova_p', 'permutations', 'shannon_p']
m, r, t = (values_of(p) for p in [RES / 'madame' / 'values.tsv', RES / 'r' / 'values.tsv', opt.ma / 'values.tsv'])
write('values_all.tsv', [['arm', 'dataset', 'quantity', 'MADAME', 'R', MA]] + [[a, d, q, m.get((a, d, q), ''), r.get((a, d, q), 'no reference'), t.get((a, d, q), NOT_RUN)]
                                                                               for a in ARMS for d in SETS for q in WANTED])


def shannon(path):
    if not path.exists():
        return None
    head, rows = rows_of(path)
    names = [plain(h) for h in head]
    col = names.index('shannon') if 'shannon' in names else names.index('value') if 'value' in names else None
    if col is None:
        raise SystemExit(f'{path.name}: no column "Shannon" or "value" among {head}')
    name = names.index('sampleid') if 'sampleid' in names else names.index('sample_id') if 'sample_id' in names else 0  # their first column is a row number
    return {clean(x[name]): number(x[col]) for x in rows if len(x) > col}


lines = [['arm', 'dataset', 'tool_1', 'tool_2', 'shared_samples', 'largest_difference']]
for arm in ARMS:
    for dataset in SETS:
        ours, ref, ma = shannon(RES / 'madame' / f'{arm}_{dataset}_shannon.tsv'), shannon(RES / 'r' / f'{arm}_{dataset}_shannon.tsv'), shannon(opt.ma / f'{arm}_{dataset}_shannon.csv')
        for x, a, y, b in [('MADAME', ours, 'R', ref), (MA, ma, 'R', ref), (MA, ma, 'MADAME', ours)]:
            if b is None:
                continue
            both = [s for s in a if s in b and a[s] is not None and b[s] is not None] if a else []
            lines.append([arm, dataset, x, y, len(both), f'{max(abs(a[s] - b[s]) for s in both):.2g}' if both else NOT_GIVEN] if a else [arm, dataset, x, y, NOT_RUN, NOT_RUN])
write('shannon_agreement.tsv', lines)

# MADAME's answers were read from its output and its pages by hand (results/madame/checklist.tsv); theirs are typed by the person who ran it
def answers(path):
    return {row[0]: row[1:] for row in rows_of(path)[1]} if path.exists() else {}


mine, other = answers(RES / 'madame' / 'checklist.tsv'), answers(opt.ma / 'checklist.tsv')
write('checklist_all.tsv', [['item', 'what', 'MADAME', 'MADAME_note', MA, f'{MA}_note']] + [[k, v[0], v[1], v[2] if len(v) > 2 else '', *(other[k] + ['', ''])[:2]] if k in other and other[k][0].strip()
                                                                               else [k, v[0], v[1], v[2] if len(v) > 2 else '', NOT_RUN, ''] for k, v in mine.items()])
print(f'{MA}:', f'{len(list(opt.ma.glob("*.csv")))} result tables found' if opt.ma.exists() else NOT_RUN)
for row in pairs:
    if row[3] == 'MADAME' or row[5] != NOT_RUN:
        print(*row, sep='\t')
