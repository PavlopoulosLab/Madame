"""Read the network log that Chrome itself wrote (all traffic of the browser, not only what the guard in common.mjs sees).

Usage: BENCH_TMP=... python3 network_log.py    after, for each tool: BENCH_NETLOG=1 node run_<tool>.mjs twins net
It looks for the names of samples and features in every address, request header and unencrypted copy of the bytes sent.
A positive control is part of the log: the body of a network report of AmpliLearn's CDN is found and listed.
"""
import base64, json, os, re
from collections import Counter
from pathlib import Path
from urllib.parse import unquote, urlsplit

HERE, RAW = Path(__file__).resolve().parents[1], Path(os.environ['BENCH_TMP']) / 'raw'
NAME = dict(madame='MADAME', bioincode='BioInCode', mreport='Microbiome Report', amplilearn='AmpliLearn', metatree='MetaTree')
CHROME = ('googleapis.com', 'gstatic.com', 'google.com', 'nel.cloudflare.com')  # called by the browser, not by the code of a page
first = lambda f: [l.split('\t')[0] for l in (HERE / 'inputs' / f).read_text().strip().split('\n')[1:]]
words = first('twins_metadata.tsv') + [f for f in first('twins_counts.tsv') if len(f) > 7]
found = re.compile(r'(?<![A-Za-z0-9])(' + '|'.join(map(re.escape, sorted(words, key=len, reverse=True))) + r')(?![A-Za-z0-9])')
rows = [['tool', 'dataset', 'requests_of_the_page', 'not_GET_of_the_page', 'hosts_of_the_page', 'requests_of_Chrome_itself', 'not_GET_of_Chrome_itself', 'with_a_name_of_a_sample_or_taxon']]
for tool in NAME:
    text = (RAW / f'{tool}_twins_net' / 'netlog.json').read_text()
    try:
        log = json.loads(text)
    except json.JSONDecodeError:  # the browser was closed before the last line
        log = json.loads(text.rstrip().rstrip(',') + ']}')
    kind = {v: k for k, v in log['constants']['logEventTypes'].items()}
    page, chrome, named = [], [], set()
    for e in log['events']:
        k, p = kind[e['type']], e.get('params') or {}
        if k == 'URL_REQUEST_START_JOB' and p.get('url', '').startswith(('http', 'ws')):
            host = urlsplit(p['url']).netloc
            (chrome if host.endswith(CHROME) else page).append((p.get('method', '?'), 'local copy' if host.startswith('127.') else host))
            if found.search(unquote(p['url'])):
                named.add(p['url'])
        if 'SEND_REQUEST_HEADERS' in k and found.search(unquote(json.dumps(p))):
            named.add(k)
        if k in ('SOCKET_BYTES_SENT', 'SSL_SOCKET_BYTES_SENT') and 'bytes' in p and found.search(base64.b64decode(p['bytes']).decode('latin1')):
            named.add(k)
    other = Counter(f'{m} {h}' for m, h in chrome if m != 'GET')
    rows.append([NAME[tool], 'twins', len(page), sum(m != 'GET' for m, _ in page), ', '.join(sorted({h for _, h in page})),
                 '; '.join(f'{n} {h}' for h, n in sorted(Counter(h for _, h in chrome).items())), '; '.join(f'{n} {h}' for h, n in other.items()) or 0, len(named)])
(HERE / 'results' / 'network_log.tsv').write_text('\n'.join('\t'.join(map(str, r)) for r in rows) + '\n')
print((HERE / 'results' / 'network_log.tsv').read_text())
