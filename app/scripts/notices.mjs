// Writes THIRD_PARTY_NOTICES.md: the code of others in MADAME, with the licence texts. It is written twice, for the repository and for
// the web server (app/public). Run `npm run notices` after a change of the dependencies; `npm test` fails when the file is out of date.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = [join(APP, '..', 'THIRD_PARTY_NOTICES.md'), join(APP, 'public', 'THIRD_PARTY_NOTICES.md')];

const MIT = (holder) => `${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const BSD3 = (holder) => `${holder}

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

/** Parts of MADAME that were translated from, or closely follow, the source code of another program. All were changed: they are TypeScript. */
const ADAPTED = [
  { file: 'src/lib/methods/batch.ts', from: 'MMUPHin, adjust_batch', by: 'Siyuan Ma and others', licence: 'MIT', url: 'https://bioconductor.org/packages/MMUPHin/', text: MIT('Copyright (c) 2019 Harvard School of Public Health') },
  { file: 'src/lib/stats/ordination.ts (rpca, optspace)', from: 'gemelli, optspace.py and rpca', by: 'Cameron Martino and others', licence: 'BSD-3-Clause', url: 'https://github.com/biocore/gemelli', text: BSD3('Copyright (c) 2019, Cameron Martino') },
  { file: 'src/lib/methods/balances.ts (treatment of zeros, scaling)', from: 'coda4microbiome', by: 'Malu Calle and others', licence: 'MIT', url: 'https://cran.r-project.org/package=coda4microbiome', text: MIT('Copyright (c) 2022 coda4microbiome authors') },
  { file: 'src/lib/methods/lefse.ts (resampling rules)', from: 'LEfSe', by: 'Nicola Segata and Curtis Huttenhower', licence: 'MIT', url: 'https://github.com/SegataLab/lefse', text: MIT('Copyright (c) 2012, Nicola Segata and Curtis Huttenhower') },
  { file: 'src/lib/core/rarefy.ts (rhyper)', from: 'NumPy, hypergeometric sampler', by: 'NumPy Developers', licence: 'BSD-3-Clause', url: 'https://github.com/numpy/numpy', text: BSD3('Copyright (c) 2005-2026, NumPy Developers. All rights reserved.') },
  { file: 'src/lib/methods/dmm.ts', from: 'DirichletMultinomial, dmn', by: 'Martin Morgan; Chris Quince', licence: 'LGPL-3', url: 'https://bioconductor.org/packages/DirichletMultinomial/' },
  { file: 'src/lib/methods/dmm.ts (random numbers)', from: 'GNU Scientific Library, mt19937', by: 'Brian Gough and others', licence: 'GPL-3-or-later', url: 'https://www.gnu.org/software/gsl/' },
  { file: 'src/lib/methods/sparcc.ts', from: 'SpiecEasi, sparcc', by: 'Zachary Kurtz and others', licence: 'GPL-3-or-later', url: 'https://github.com/zdk123/SpiecEasi' },
  { file: 'src/lib/methods/enrichment.ts (exact Kolmogorov-Smirnov test)', from: 'R, psmirnov', by: 'R Core Team', licence: 'GPL-2-or-later', url: 'https://www.r-project.org' },
  { file: 'src/lib/methods/neutral.ts (Wilson interval)', from: 'Hmisc, binconf', by: 'Frank E Harrell Jr and others', licence: 'GPL-2-or-later', url: 'https://cran.r-project.org/package=Hmisc' },
];
/** Programs whose published method or behaviour MADAME follows in code of its own. */
const FOLLOWED = ['ALDEx2', 'ANCOM-BC2', 'bipartite', 'decontam', 'glmnet', 'GUniFrac', 'indicspecies', 'metafor', 'MicrobiomeStat (LinDA)', 'MiRKAT', 'mixOmics', 'phyloseq', 'picante', 'SIAMCAT', 'TaxSEA', 'vegan', 'breakaway', 'FEAST'];

const dirs = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], { cwd: APP, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').slice(1);
const packages = new Map();
for (const dir of dirs) {
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (p.name.startsWith('@types/')) continue; // types only, nothing of them is in the built app
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(-mit)?(\.(md|txt))?$/i.test(f));
  const text = file ? readFileSync(join(dir, file), 'utf8').replace(/\r/g, '').trim() : p.name === 'qrcode-generator' ? MIT('Copyright (c) 2009 Kazuhiko Arase') : '';
  if (!text) throw new Error(`${p.name}: no licence text found; add it to scripts/notices.mjs`);
  packages.set(`${p.name} ${p.version}`, { licence: p.license, text });
}
// the same text is printed once
const byText = new Map();
for (const [name, { licence, text }] of [...packages].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const same = byText.get(text) ?? { licence, names: [] };
  same.names.push(name); byText.set(text, same);
}
const fence = (t) => '```text\n' + t.replace(/```/g, "'''") + '\n```';
const md = `# Third-party notices

Code of others in MADAME. Data and web services are listed in [DATA_LICENSES.md](https://github.com/PavlopoulosLab/Madame/blob/main/DATA_LICENSES.md).
Written by \`app/scripts/notices.mjs\`; do not edit by hand.

## Code that was translated or adapted

The TypeScript files below follow the source code of another program and were changed in the translation.

| Part of MADAME (app/) | Follows | Authors | Licence |
|---|---|---|---|
${ADAPTED.map((a) => `| \`${a.file}\` | [${a.from}](${a.url}) | ${a.by} | ${a.licence} |`).join('\n')}

Parts under the GPL or LGPL can only be passed on under terms that these licences allow. Texts: [GPL-2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.txt), [GPL-3](https://www.gnu.org/licenses/gpl-3.0.txt), [LGPL-3](https://www.gnu.org/licenses/lgpl-3.0.txt).

${ADAPTED.filter((a) => a.text).map((a) => `### ${a.from}\n\n${fence(a.text)}`).join('\n\n')}

## Methods followed in code of our own

MADAME has its own code for methods that these programs made known or that it was compared with. No source code of them is included: ${FOLLOWED.join(', ')}. The publications are in [docs/REFERENCES.md](https://github.com/PavlopoulosLab/Madame/blob/main/docs/REFERENCES.md).

The optional R backend calls installed R packages in a separate process. They are not part of this repository.

## JavaScript libraries

${packages.size} packages from npm are part of the web app or are needed by one of its libraries.

${[...byText].map(([text, { licence, names }]) => `### ${names.join(', ')}\n\nLicence: ${licence}\n\n${fence(text)}`).join('\n\n')}
`;
if (process.argv.includes('--check')) {
  for (const f of OUT) if (!existsSync(f) || readFileSync(f, 'utf8') !== md) { console.error(`${f} is out of date: run npm run notices`); process.exit(1); }
  console.log(`Third-party notices are up to date (${packages.size} packages)`);
} else { for (const f of OUT) writeFileSync(f, md); console.log(`${packages.size} packages, ${ADAPTED.length} adapted parts, ${Math.round(md.length / 1024)} kB`); }
