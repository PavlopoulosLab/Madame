"""Compare the raw output of the tools with the reference values and write the small tables in results/.

Usage: BENCH_TMP=... python3 compare.py      (standard library only; after run_all.sh, run_session.mjs and reference.R)
"""
import csv, hashlib, json, os, re, struct, zlib
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
TMP = Path(os.environ['BENCH_TMP'])
RAW, REF, OUT = TMP / 'raw', TMP / 'reference', HERE / 'results'
SETS = ['smokers', 'twins']
TOOLS = ['madame', 'bioincode', 'mreport', 'amplilearn', 'metatree']
NAME = dict(madame='MADAME', bioincode='BioInCode', mreport='Microbiome Report', amplilearn='AmpliLearn', metatree='MetaTree')
ALPHA = 0.05


def path(tool, dataset, file, run='run1'):
    return RAW / f'{tool}_{dataset}_{run}' / file


def text(*a, **k):
    return path(*a, **k).read_text()


def table(p, sep='\t'):
    with open(p, newline='') as f:
        return list(csv.DictReader(f, delimiter=sep))


def write(name, rows):
    (OUT / name).write_text('\n'.join('\t'.join('' if v is None else f'{v:.6g}' if isinstance(v, float) else str(v) for v in r) for r in rows) + '\n')
    print(f'\n== {name}')
    for r in rows:
        print(' | '.join('' if v is None else f'{v:.6g}' if isinstance(v, float) else str(v) for v in r))


def matrix(p):
    """A square table with names in the first row and column -> {(a, b): distance}"""
    lines = [l.split('\t') for l in Path(p).read_text().rstrip('\n').split('\n')]
    head = lines[0][1:]
    return {(r[0], c): float(v) for r in lines[1:] for c, v in zip(head, r[1:])}


def spearman(x, y):
    def ranks(v):
        order, r, i = sorted(range(len(v)), key=v.__getitem__), [0.0] * len(v), 0
        while i < len(v):
            j = i
            while j + 1 < len(v) and v[order[j + 1]] == v[order[i]]:
                j += 1
            for k in range(i, j + 1):
                r[order[k]] = (i + j) / 2
            i = j + 1
        return r
    a, b = ranks(x), ranks(y)
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    return sum((p - ma) * (q - mb) for p, q in zip(a, b)) / (sum((p - ma) ** 2 for p in a) * sum((q - mb) ** 2 for q in b)) ** 0.5


REFERENCE = {(r['dataset'], r['quantity']): float(r['value']) for r in table(REF / 'values.tsv')}

# 1. Import ------------------------------------------------------------------------------------------------------------
rows = [['dataset', 'tool', 'plain_table_loaded', 'what_the_page_said', 'preparation', 'left_out_by_default']]
for d in SETS:
    def say(tool, file, pattern):
        m = re.search(pattern, text(tool, d, file))
        return ' '.join(m[0].split()) if m else 'not found'
    load = json.loads(text('bioincode', d, 'import.json'))
    plain = 'Taxon × sample counts (' in load['plain']
    rows += [
        [d, NAME['madame'], 'yes', say('madame', 'import_defaults.txt', r'\d+\nsamples, \d+ analysed\n\d+\nfeatures'), 'none', say('madame', 'import_defaults.txt', r'\d+ of \d+ samples left out') + '; taxa seen in fewer than 10% of the samples'],
        [d, NAME['bioincode'], 'yes' if plain else 'no', ' '.join(re.search(r'Taxon × sample counts \([^)]*\)', load['plain' if plain else 'prepared'])[0].split()) + ('' if plain else ' (prepared table); "could not be classified automatically" (plain table)'),
         'none' if plain else 'letters (OTU_) before the numeric identifiers', 'taxa seen in fewer than 10% of the samples, in LinDA only; diversity on rarefied counts'],
        [d, NAME['mreport'], 'yes', say('mreport', 'overview_counts.txt', r'\d+ features × \d+ samples \(counts\)'), 'none (a table of proportions for the distance on proportions)', 'taxa seen in fewer than 10% of the samples, in the tests only'],
        [d, NAME['amplilearn'], 'yes', say('amplilearn', 'import.txt', r'\d+ samples, \d+ OTUs'), 'none', 'nothing seen'],
        [d, NAME['metatree'], 'yes', say('metatree', 'import_counts.txt', r'Total nodes\s+\d+\s+Leaf nodes\s+\d+'), 'a table of proportions for tests on proportions', 'nothing seen'],
    ]
write('import.tsv', rows)

# 2. Shannon -----------------------------------------------------------------------------------------------------------
rows = [['dataset', 'tool', 'samples_compared', 'max_abs_difference_from_vegan', 'where_the_value_was_read', 'group_test', 'P_of_tool', 'P_in_R']]
for d in SETS:
    ref = {r['sample']: float(r['shannon']) for r in table(REF / f'{d}_shannon.tsv')}
    api = json.loads(text('madame', d, 'api_alpha.json'))
    shown = re.search(r'Shannon of each sample.*?p = ([\d.]+) \(Wilcoxon\)', text('madame', d, 'alpha.txt'))
    bic = text('bioincode', d, 'alpha.txt')
    mr = re.search(r'Wilcoxon rank-sum: p = ([\d.]+)', text('mreport', d, 'alpha.txt'))
    got = {
        'madame': ({r['sample']: float(r['Shannon']) for r in table(path('madame', d, 'alpha.tsv'))}, 'TSV of the page', float(shown[1])),
        'madame_api': ({r['sample']: float(r['Shannon']) for r in api['samples']}, 'REST API, 6 digits', None),
        'bioincode': ({m[1]: float(m[2]) for m in re.finditer(r'^(\S+)\t(?:nonsmoker|smoker|Lean|Obese)\t([\d.]+)$', bic, re.M)}, 'table on the page, 4 decimals', float(re.search(r'\bp = ([\d.]+)', bic)[1])),
        'mreport': ({r['sampleId']: float(r['value']) for r in table(path('mreport', d, 'alpha.tsv'))}, 'TSV of the page', float(mr[1])),
        'amplilearn': (dict((a, float(b)) for a, b in (l.split('\t') for l in text('amplilearn', d, 'alpha_internal.tsv').split('\n'))), "internal: the page's own function", json.loads(text('amplilearn', d, 'alpha_stats.json'))['Shannon']['p_value']),
    }
    for tool, (values, where, p) in got.items():
        assert set(values) <= set(ref), (tool, d)
        rows.append([d, 'MADAME (REST API)' if tool == 'madame_api' else NAME[tool], len(values), max(abs(values[s] - ref[s]) for s in values), where, 'Wilcoxon rank-sum' if p is not None else '', p, REFERENCE[d, 'shannon_wilcoxon_p'] if p is not None else None])
write('shannon.tsv', rows)

# 3. Bray-Curtis -------------------------------------------------------------------------------------------------------
rows = [['dataset', 'tool', 'input_of_the_distance', 'what_was_compared', 'values_compared', 'max_abs_difference_from_vegan', 'max_abs_difference_if_the_other_scale_is_assumed']]
SCALES = ['counts', 'proportions']
for d in SETS:
    ref = {s: matrix(REF / f'{d}_bray_{s}.tsv') for s in SCALES}
    names = [r['sample'] for r in table(REF / f'{d}_shannon.tsv')]
    n = len(names)
    square = next(m['result'] for m in json.loads(text('madame', d, 'beta_workers.json')) if isinstance(m, dict) and isinstance(m.get('result'), list) and len(m['result']) == n and isinstance(m['result'][0], list) and len(m['result'][0]) == n)
    found = {
        'madame': ('proportions', {(a, b): square[i][j] for i, a in enumerate(names) for j, b in enumerate(names)}, 'distance matrix (from the page\'s Web Worker; no export found)'),
        'bioincode': ('proportions', matrix(path('bioincode', d, 'bray.tsv')), 'distance matrix (TSV of the page, option "Proportions")'),
        'amplilearn': ('counts', matrix(path('amplilearn', d, 'bray_internal.tsv')), "distance matrix (internal: the page's own function)"),
    }
    for tool, (scale, m, what) in found.items():
        pairs = [(a, b) for i, a in enumerate(names) for b in names[i + 1:]]
        other = SCALES[1 - SCALES.index(scale)]
        rows.append([d, NAME[tool], scale, what, len(pairs), *[max(abs(m[p] - ref[s][p]) for p in pairs) for s in (scale, other)]])
    for scale in SCALES:
        pc = {s: {r['sample']: r for r in table(REF / f'{d}_pcoa_{s}.tsv')} for s in SCALES}
        got = table(path('mreport', d, f'pcoa_{scale}.tsv'))
        other = SCALES[1 - SCALES.index(scale)]
        diff = [max(abs(abs(float(r[k])) - abs(float(pc[s][r['sampleId']][c]))) for r in got for k, c in (('pc1', 'X1'), ('pc2', 'X2'))) for s in (scale, other)]  # the sign of an axis is arbitrary
        rows.append([d, NAME['mreport'], scale, f'coordinates of PCoA axes 1 and 2 (table of {scale} loaded; no export of distances found)', 2 * len(got), *diff])
write('bray_curtis.tsv', rows)

# 4. PERMANOVA ---------------------------------------------------------------------------------------------------------
rows = [['dataset', 'tool', 'distance_from', 'pseudo_F', 'R2', 'P', 'permutations', 'F_vegan', 'R2_vegan', 'P_vegan_99999', 'choice_of_permutations', 'restriction_of_permutations', 'digits']]
for d in SETS:
    def add(tool, scale, f, r2, p, perms, choice, block, digits):
        rows.append([d, tool, scale, f, r2, p, perms, *[REFERENCE[d, f'permanova_{scale}_{q}'] for q in ('F', 'R2', 'p_99999')], choice, block, digits])
    w = next(m['result'] for m in json.loads(text('madame', d, 'beta_workers.json')) if isinstance(m, dict) and isinstance(m.get('result'), dict) and {'F', 'R2', 'p'} <= set(m['result']) and m['result'].get('n') == len(table(REF / f'{d}_shannon.tsv')))
    shown = re.search(r'pseudo-F = ([\d.]+), R² = ([\d.]+)%, p = ([\d.]+)', text('madame', d, 'beta.txt'))
    assert abs(float(shown[1]) - w['F']) < 0.006 and abs(float(shown[2]) / 100 - w['R2']) < 0.0006
    a = json.loads(text('madame', d, 'api_beta.json'))['permanova']
    add('MADAME', 'proportions', w['F'], w['R2'], w['p'], 999, 'fixed at 999 on this page', 'only in the PERMANOVA for a design (not used)', 'full (Web Worker)')
    add('MADAME (REST API)', 'proportions', a['pseudoF'], a['R2'], a['p'], a['permutations'], '9 to 9999', 'not found', '6 digits')
    t = text('bioincode', d, 'beta.txt')
    m = re.search(r'^group\t1\t[\d.]+\t([\d.]+)\t([\d.]+)\t([\d.]+)', t, re.M)
    add('BioInCode', 'proportions', float(m[2]), float(m[1]), float(m[3]), int(re.search(r'\((\d+) permutations\)', t)[1]), '99 to 9999', 'block column offered', 'as shown on the page')
    for scale in SCALES:
        r = [x['result']['test'] for x in json.loads(text('mreport', d, f'beta_{scale}.json')) if x.get('type') == 'result' or 'result' in x][-1]
        add('Microbiome Report', scale, r['f'], r['r2'], r['p'], r['permutations'], 'not found', 'not found', 'full (Web Worker)')
write('permanova.tsv', rows)

# 5. Differential abundance --------------------------------------------------------------------------------------------
rows = [['dataset', 'test', 'tool', 'reference', 'features', 'max_abs_difference_P', 'max_abs_difference_effect', 'effect', 'direction_agrees', 'spearman_of_P', 'hits_tool', 'hits_reference', 'hits_shared', 'note']]
wide = [['dataset', 'feature', 'method', 'tool', 'effect', 'P', 'q']]
for d in SETS:
    ref = {r['feature']: {k: float(v) for k, v in r.items() if k != 'feature' and v != 'NA'} for r in table(REF / f'{d}_da.tsv')}

    def compare(test, tool, got, p, q, effect=None, effect_name='', note='', reference='R', sign=None):
        """got: feature -> (effect or None, P, q)"""
        both = [f for f in got if f in ref]
        assert len(both) == len(ref) == len(got), (test, tool, len(both), len(ref), len(got))
        for f in both:
            wide.append([d, f, test, tool, *got[f]])
        hits, truth = {f for f in both if got[f][2] < ALPHA}, {f for f in both if ref[f][q] < ALPHA}
        key = sign or effect
        turn = [f for f in both if abs(ref[f][key]) > 1e-9 and got[f][0] is not None]
        same = sum((got[f][0] > 0) == (ref[f][key] > 0) for f in turn)
        rows.append([d, test, tool, reference, len(both), max(abs(got[f][1] - ref[f][p]) for f in both), max(abs(got[f][0] - ref[f][effect]) for f in both) if effect else None,
                     effect_name, f'{same}/{len(turn)}', spearman([got[f][1] for f in both], [ref[f][p] for f in both]), len(hits), len(truth), len(hits & truth), note])

    mad = {r['taxon']: r for r in table(path('madame', d, 'differential.tsv'))}
    take = lambda m: {f: tuple(float(r[f'{m}_{k}']) for k in ('log2FC', 'p', 'q')) for f, r in mad.items()}
    compare('Wilcoxon on proportions', 'MADAME', take('Wilcoxon'), 'wilcox_rel_p', 'wilcox_rel_q', 'wilcox_rel_log2mean', 'log2 ratio of mean proportions', reference='R wilcox.test')
    mt = {}
    for test, key in (('wilcoxon', 'wilcox_rel'), ('t', 'welch_rel')):
        got = {r['taxon_id'].split('|')[-1]: r for r in table(path('metatree', d, f'{test}.csv'), ',') if r['taxon_id'] != 'Root'}
        mt[test] = {f: (float(r['mean_difference']), float(r['p_value']), float(r['FDR_q_value'])) for f, r in got.items()}
        compare({'wilcoxon': 'Wilcoxon on proportions', 't': 'Welch t on proportions'}[test], 'MetaTree', mt[test], f'{key}_p', f'{key}_q', 'mean_rel_diff', 'difference of mean proportions',
                'The root of the tree is one more test in the correction for multiple testing', reference={'wilcoxon': 'R wilcox.test', 't': 'R t.test'}[test])
    compare('CLR (+0.5) and Welch t', 'MADAME', {f: (e * 0.6931471805599453, p, q) for f, (e, p, q) in take('CLR-t').items()}, 'clr_welch_p', 'clr_welch_q', 'clr_diff', 'difference of mean CLR (natural logarithm)', reference='R t.test')
    mr = {r['feature']: (float(r['meanDifference']), float(r['p']), float(r['q'])) for r in table(path('mreport', d, 'clr_wilcoxon.tsv'))}
    compare('CLR (+0.5) and Wilcoxon', 'Microbiome Report', mr, 'clr_wilcox_p', 'clr_wilcox_q', 'clr_diff', 'difference of mean CLR (natural logarithm)', reference='R wilcox.test')
    linda = take('LinDA')
    compare('LinDA', 'MADAME', linda, 'linda_default_p', 'linda_default_q', 'linda_default_lfc', 'log2 fold change', 'winsorised at 3%, zeros + 0.5', reference='MicrobiomeStat, default settings')
    bic = {re.sub('^OTU_(?=\\d)', '', r['taxon']): (float(r['log2FoldChange']), float(r['pvalue']), float(r['padj'])) for r in table(path('bioincode', d, 'linda.csv'), ',')}
    mode = 'impute' if 'proportional to the depth' in text('bioincode', d, 'linda.txt') else 'pseudo'
    k = f'linda_nowinsor_{mode}'
    compare('LinDA', 'BioInCode', bic, f'{k}_p', f'{k}_q', f'{k}_lfc', 'log2 fold change', 'not winsorised, zeros ' + ('imputed from the depth (chosen by the tool)' if mode == 'impute' else '+ 0.5 (chosen by the tool)'), reference='MicrobiomeStat, same settings')
    ald = take('ALDEx')
    compare('ALDEx2', 'MADAME', ald, 'aldex_p', 'aldex_q', 'aldex_diff', 'diff.btw (median log2 difference)', '128 Monte Carlo draws; random', reference='ALDEx2 1.44.0, seed 1')
    compare('ALDEx2', 'ALDEx2 itself, seed 2', {f: (r['aldex2_diff'], r['aldex2_p'], r['aldex2_q']) for f, r in ref.items()}, 'aldex_p', 'aldex_q', 'aldex_diff', 'diff.btw (median log2 difference)', 'shows the random part', reference='ALDEx2 1.44.0, seed 1')

    # tool against tool, and how the calls of the methods relate to MADAME's agreement rule
    call = {f for f, r in mad.items() if r['call'] != 'ns'}
    lists = {'MADAME agreement rule (at least 2 of 4)': call, 'MADAME LinDA': {f for f in linda if linda[f][2] < ALPHA}, 'BioInCode LinDA': {f for f in bic if bic[f][2] < ALPHA},
             'Microbiome Report CLR + Wilcoxon': {f for f in mr if mr[f][2] < ALPHA}, 'MADAME Wilcoxon': {f for f, v in take('Wilcoxon').items() if v[2] < ALPHA}, 'MetaTree Wilcoxon': {f for f, v in mt['wilcoxon'].items() if v[2] < ALPHA}, 'MetaTree Welch t': {f for f, v in mt['t'].items() if v[2] < ALPHA}}
    if d == SETS[0]:
        overlap = [['dataset', 'list_A', 'list_B', 'hits_A', 'hits_B', 'shared']]
    keys = list(lists)
    for i, x in enumerate(keys):
        for y in keys[i + 1:]:
            overlap.append([d, x, y, len(lists[x]), len(lists[y]), len(lists[x] & lists[y])])
    both = list(linda)
    signs = sum((linda[f][0] > 0) == (bic[f][0] > 0) for f in both)
    print(f'{d}: LinDA of MADAME against BioInCode: same sign {signs}/{len(both)}, Spearman of the effects {spearman([linda[f][0] for f in both], [bic[f][0] for f in both]):.4f}, largest difference of the effect {max(abs(linda[f][0] - bic[f][0]) for f in both):.4f}')
    print(f'{d}: hits in R: MicrobiomeStat default {sum(r["linda_default_q"] < ALPHA for r in ref.values())}, winsorised + imputed {sum(r["linda_winsor_impute_q"] < ALPHA for r in ref.values())}, not winsorised + 0.5 {sum(r["linda_nowinsor_pseudo_q"] < ALPHA for r in ref.values())}, not winsorised + imputed {sum(r["linda_nowinsor_impute_q"] < ALPHA for r in ref.values())}')
write('differential_summary.tsv', rows)
write('differential_overlap.tsv', overlap)

# 5b. LinDA in R with other choices for zeros and outliers, against the default of MicrobiomeStat 1.4 (which MADAME follows)
CHOICES = [('winsorised at 3%, zeros + 0.5 (default output of MicrobiomeStat 1.4; MADAME)', 'linda_default_q'), ('not winsorised, zeros + 0.5', 'linda_nowinsor_pseudo_q'),
           ('winsorised at 3%, zeros imputed from the depth', 'linda_winsor_impute_q'), ('not winsorised, zeros imputed from the depth (BioInCode in the twins)', 'linda_nowinsor_impute_q')]
rows = [['dataset', 'LinDA_in_R', 'hits', 'shared_with_default']]
for d in SETS:
    ref = {r['feature']: r for r in table(REF / f'{d}_da.tsv')}
    calls = {k: {f for f, r in ref.items() if float(r[k]) < ALPHA} for _, k in CHOICES}
    rows += [[d, name, len(calls[k]), len(calls[k] & calls['linda_default_q'])] for name, k in CHOICES]
write('linda_choices.tsv', rows)
(OUT / 'differential_all.tsv').write_text('\n'.join('\t'.join(f'{v:.6g}' if isinstance(v, float) else str(v) for v in r) for r in wide) + '\n')

# 6. Figures -----------------------------------------------------------------------------------------------------------
def describe(p):
    b = p.read_bytes()
    kind = p.suffix[1:]
    if kind == 'svg':
        s = b.decode()
        head = re.search(r'<svg[^>]*>', s)[0]
        size = re.search(r'viewBox="([^"]+)"', head)
        return dict(text_elements=len(re.findall(r'<text[\s>]', s)), embedded_images=len(re.findall(r'<image[\s>]', s)), size='viewBox ' + size[1] if size else '')
    if kind == 'png':
        w, h = struct.unpack('>II', b[16:24])
        i = b.find(b'pHYs')
        ppm = struct.unpack('>I', b[i + 4:i + 8])[0] if i > 0 else None
        return dict(size=f'{w} x {h} px', dpi=round(ppm * 0.0254) if ppm else 'not stored')
    if kind == 'pdf':
        streams = b
        for m in re.finditer(rb'stream\r?\n(.*?)\r?\nendstream', b, re.S):
            try:
                streams += zlib.decompress(m[1])
            except zlib.error:
                pass
        return dict(text_elements=len(re.findall(rb'\bT[jJ]\b', streams)), embedded_images=len(re.findall(rb'/Subtype\s*/Image', b)), size='')
    if kind == 'tiff':
        e = '<' if b[:2] == b'II' else '>'
        o = struct.unpack(e + 'I', b[4:8])[0]
        tags = {}
        for k in range(struct.unpack(e + 'H', b[o:o + 2])[0]):
            tag, typ, count, value = struct.unpack(e + 'HHII', b[o + 2 + 12 * k:o + 14 + 12 * k])
            tags[tag] = value if typ != 3 or e == '<' else value >> 16
        num, den = struct.unpack(e + 'II', b[tags[282]:tags[282] + 8]) if 282 in tags else (0, 1)
        return dict(size=f'{tags[256]} x {tags[257]} px', dpi=round(num / den) if num else 'not stored')
    return dict(size='')


rows = [['tool', 'format', 'file_bytes', 'pixels_or_viewBox', 'dpi_in_file', 'text_elements', 'embedded_images', 'same_file_in_run2']]
FIGURES = dict(madame=['svg', 'pdf', 'png', 'jpeg', 'webp'], bioincode=['svg', 'png', 'tiff', 'pdf'], mreport=['svg'], metatree=['svg', 'png'])


def comparable(p):
    """The date inside a PDF and the time in the name of a colour gradient (MetaTree) are not part of the picture."""
    b = p.read_bytes()
    if p.suffix == '.svg':
        return re.sub(rb'(cmp-legend-grad)-\d+-\w+', rb'\1', b)
    return re.sub(rb'/(CreationDate|ID|ModDate)[^\n]*', b'', b) if p.suffix == '.pdf' else b


for tool, kinds in FIGURES.items():
    for f in kinds:
        a, b = (path(tool, 'smokers', f'figure.{f}', run=r) for r in ('run1', 'run2'))
        x = describe(a)
        rows.append([NAME[tool], f.upper(), a.stat().st_size, x.get('size', ''), x.get('dpi', ''), x.get('text_elements', ''), x.get('embedded_images', ''), 'yes' if comparable(a) == comparable(b) else 'no'])
import base64
png = base64.b64decode(text('amplilearn', 'smokers', 'alpha_figure.txt').split(',')[1])
(TMP / 'amplilearn.png').write_bytes(png)
x = describe(TMP / 'amplilearn.png')
rows.append([NAME['amplilearn'], 'PNG (picture in the page; no export button found)', len(png), x['size'], x['dpi'], '', '', 'yes' if text('amplilearn', 'smokers', 'alpha_figure.txt') == text('amplilearn', 'smokers', 'alpha_figure.txt', run='run2') else 'no'])
write('figures.tsv', rows)

# 7. Repeat ------------------------------------------------------------------------------------------------------------
NUMBERS = dict(madame=['alpha.tsv', 'pcoa.tsv', 'differential.tsv', 'beta.txt'], bioincode=['alpha.txt', 'bray.tsv', 'beta.txt', 'linda.csv', 'linda.txt'], mreport=['alpha.tsv', 'pcoa_counts.tsv', 'beta_counts.txt', 'pcoa_proportions.tsv', 'clr_wilcoxon.tsv'],
               amplilearn=['alpha_internal.tsv', 'bray_internal.tsv', 'alpha_figure.txt', 'beta_PCoA.txt'], metatree=['wilcoxon.csv', 't.csv'])
rows = [['tool', 'dataset', 'file', 'identical_in_both_runs', 'sha256_run1']]
for tool, files in NUMBERS.items():
    for d in SETS:
        for f in files:
            a, b = (path(tool, d, f, run=r).read_bytes() for r in ('run1', 'run2'))
            rows.append([NAME[tool], d, f, 'yes' if a == b else 'no', hashlib.sha256(a).hexdigest()[:16]])
write('repeat.tsv', rows)
rows = [['tool', 'dataset', 'tables_restored', 'result_before', 'result_after_loading_the_session', 'same']]
for d in SETS:
    m, b = (json.loads(text(tool, d, 'session_check.json', run='session')) for tool in ('madame', 'bioincode'))
    old = re.search(r'.*PERMANOVA \(.*', text('madame', d, 'beta.txt'))[0]
    rows.append([NAME['madame'], d, 'yes', old, m['line'], 'yes, also the file of the differential abundance' if m['samePermanovaLine'] and m['sameDifferentialTable'] else 'no'])
    rows.append([NAME['bioincode'], d, 'yes' if b['tablesRestored'] else 'no', *[' '.join(b[k].split()) for k in ('permanovaBefore', 'permanovaAfter')], 'yes' if b['permanovaBefore'] == b['permanovaAfter'] else f'no; the normalisation went back to "{b["normalisationAfterwards"]}"'])
write('session.tsv', rows)

# 8. Requests ----------------------------------------------------------------------------------------------------------
rows = [['tool', 'dataset', 'run', 'requests', 'not_GET', 'with_body', 'with_query', 'with_a_sample_name', 'after_loading_data', 'hosts', 'kinds_after_loading_data']]
for tool in TOOLS:
    for d in SETS:
        for run in ('run1', 'run2'):
            q = json.loads(text(tool, d, 'requests.json', run=run))
            q = [r for r in q if not r['url'].startswith(('blob:', 'data:'))]
            host = lambda r: re.sub(r'^\w+://([^/]+).*', r'\1', r['url'])
            later = [r for r in q if r['phase'] != 'open']
            rows.append([NAME[tool], d, run, len(q), sum(r['method'] != 'GET' for r in q), sum(r['bodyBytes'] > 0 for r in q), sum('?' in r['url'] for r in q), sum(r['sampleNames'] > 0 for r in q), len(later),
                         ', '.join(sorted({'local copy' if host(r).startswith('127.') else host(r) for r in q})), ', '.join(sorted({re.sub(r'.*/', '', r['url'].split('?')[0].split('#')[0]).rsplit('.', 1)[-1] or 'page' for r in later}))])
write('requests.tsv', rows)
