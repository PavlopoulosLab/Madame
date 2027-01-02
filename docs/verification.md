# MADAME verification and release review

## How to interpret a result

Decide the experimental unit, estimand, comparison, filtering policy and primary test before looking at hits. Review the retained sample IDs and missing metadata. A change in the proportion of one organism can reflect a change in other organisms. Relative inputs cannot recover total microbial load. Relative tables keep their proportions as supplied. MADAME creates no counts for them and skips the methods that need read counts.

For independent groups, the CLR contrast is mean log-ratio in B minus mean log-ratio in A, converted to base 2. The uncertainty download uses a pointwise 95% Welch interval and the fraction of single-observation omissions that preserve the estimated sign. A sign can be stable even when an interval includes zero. The calculation does not refit filtering, multiple-testing corrections or the full consensus. It does not apply to a repeated-measures design. Constant groups with zero standard error have undefined tests. In a design with covariates, the PERMANOVA enters the covariates first and the variable of interest last, so only the row of that variable is adjusted for all covariates. A test that cannot be computed, for example because all samples have the same profile, has no p-value. Missing q-values cannot contribute a vote.

A method votes when its adjusted value is below the chosen cutoff, for the direction that its own test supports. A taxon is called when at least half of the active methods, and never fewer than two, vote for one direction, more methods vote for it than for the opposite one, and the median effect has the same direction. How often such calls are wrong was measured on simulated and permuted tables: see the [reliability report](../validation/RELIABILITY.md). The volcano score is the smallest cutoff at which this rule would call the taxon. A taxon that the rule cannot call at any cutoff remains in the table and is not plotted. Robust Rank Aggregation is a separate ranking. Neither the vote nor the plot supplies a calibrated consensus FDR.

## Three questions, three kinds of evidence

| Question | Evidence |
| --- | --- |
| Does MADAME compute the same as the reference software? | Numerical agreement: this page and the reports listed in the [README](../README.md#how-reliable-is-it) |
| Do the calls keep their error rates on realistic data? | Statistical calibration: [reliability report](../validation/RELIABILITY.md) |
| Does a finding hold in other people? | Biological generalisation: [cross-cohort prediction of colorectal cancer](../validation/cross_cohort/REPORT.md) |

An answer to one does not answer another. What leaves the browser is described in the [privacy report](../validation/PRIVACY.md).

## Evidence from this checkout

The browser method implementations were rerun in Node against the four checked-in two-group fixtures. At a cutoff of 0.05, differences in individual significance decisions versus the **stored R outputs** were as follows.

| Dataset | Features | CLR Welch | Wilcoxon | ALDEx2-like | LinDA-like |
| --- | ---: | ---: | ---: | ---: | ---: |
| Smokers | 200 | 0 | 0 | 0 | 0 |
| Diet swap | 113 | 0 | 0 | 0 | 0 |
| SELEX | 1,600 | 0 | 0 | 3 | 0 |
| Simulated IBD | 61 | 0 | 0 | 0 | 0 |

All 1,974 consensus labels agreed with the stored MADAME labels. Matching a previous implementation detects regressions but cannot establish biological validity. See [R reference methods and versions](../validation/REPORT.md). The optional R server and a fresh R comparison were outside this local run.

Under the simulated IBD definition of truth (absolute log-shift magnitude at least 0.5 before closure), 20 of 47 shifted genera were identified in the correct direction. Six of 26 calls fell below that threshold. Observed sensitivity was 42.6% and the false discovery proportion was 23.1%. These describe one fixture. Some small absolute shifts can accompany large relative changes.

The seeded smoke simulations use 20 features and two independent groups of 12. Background counts use a Poisson mean of 20. The alternative raises one feature to a mean of 90 using the generator's rounded normal approximation. The null produced at least one call in 1 of 20 runs. The alternative recovered the planted increase in 20 of 20 runs with a mean false discovery proportion of 16.7% against the planted count change. These small simulations exercise the code. Their assumptions and sample sizes preclude general calibration claims.

The rarefaction stress case draws 1,000 reads for each of ten samples with 10,000 features and a billion reads per sample. The test verifies column sums and reports wall time and process high-water memory. This measures a narrow operation. Browser input parsing, figure rendering, ZIP creation and worker copies have separate memory costs. Seeded results can differ from older MADAME versions because the sampler changed.

## Repeating the checks

From the repository root with Node 24, run

```sh
cd app
npm ci
npm run typecheck
npm test
npm run validate
npm run benchmark:table
npm run benchmark:large
npm run benchmark:da
npm run build
npm run build:server
npx playwright install chromium
npx playwright test
npm audit --omit=dev
```

The table benchmark starts with 10,000 synthetic features and 250 samples, of which 9,901 features and 247 samples have positive totals. It times processing and alpha diversity together. Peak process memory also covers distance calculation and ordination. The digest covers CLR values, alpha metrics, Bray–Curtis distances and PCoA results. Compare repeated runs in fresh processes on the same host and Node version. This benchmark excludes file parsing, rendering, worker copies and export.

The Diversity page asks before starting beta diversity and clustering above 500 retained samples or 5 million retained table entries. These are interface thresholds. A dense distance matrix still requires space proportional to the square of the sample count, with additional copies for downstream tasks.

The browser tests cover data sources, keyboard navigation, mobile figure controls, session and tutorial restoration, study design warnings, unavailable distances, metadata edits, figure capture and archive hashes. Run the existing R workflow from a disposable checkout with its documented dependencies using `validation/run_all.sh`. Compare the regenerated files with the committed reports. Use the other validation directories for module-specific checks. Review numerical changes before updating fixtures.

## Large synthetic tables

The large benchmark uses fixed seed 20261220 and separate Node processes. Approximately 5% of the entries are nonzero. The input and working matrices are dense. One run under Node 24.24.0 produced these measurements.

| Samples | Features | Processing with CLR | Alpha diversity | Peak process memory |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 25,000 | 965 ms | 87 ms | 953 MiB |
| 2,000 | 25,000 | 2,199 ms | 190 ms | 1,732 MiB |

Timing excludes generation and hashing. Memory includes input generation. The test checks retained dimensions, relative column sums and centred log ratios. SHA256 digests of CLR and alpha outputs matched those before the change that made the column sums faster. The results describe synthetic inputs on this host. Browser rendering, differential fits, pairwise distances and ordination require separate measurements.

## Reproducibility and privacy

Open Report & export and download the analysis ZIP. This local file includes sensitive data by design, including the full loaded session, exclusions, stored lists and recent settings. Review before sharing. Manifests use SHA-256 on the extracted file bytes. A matching hash checks file integrity against the supplied manifest and does not authenticate its sender. The build records MADAME_REVISION or GITHUB_SHA where supplied, otherwise the commit of the repository, with the ending -modified when files were changed. A build that knows none of them is labelled unknown.

Use the JSON matrices for full numeric fidelity. Example scripts cover selected steps. Some designs and relative inputs only receive loading code. External package versions, random generators and treatment of ties can change results. Keep a separate environment lockfile and execution log for a publication. Optional server jobs and studies held in the meta-analysis workspace are not restored by the archive. Figure snapshots can reflect earlier settings. Confirm captions and source settings before using the printable sheet.

## Where data came from, and whether they have changed

Data of a repository or a published study carry a record: repository, accession, publication, date, release or commit, choices of the import, addresses that were read, and two SHA-256 checksums. "Data loaded" shows it. It is also in the session file, the methods text, items 5.1 and 9.1 of the STORMS checklist, the head of the scripts, and `provenance.json` and `README.txt` of the analysis ZIP.

The checksums cover the table and the metadata as MADAME has read them, not the file, because several sources are put together in the browser. The order of samples, taxa and fields does not matter. They are computed before anything is changed. A change in a later version of MADAME that reads a file in another way therefore gives another checksum, and the message says so.

A settings link carries the date and the checksums. When it is opened, the data are loaded again from their source and compared:

| Message | Meaning |
| --- | --- |
| The data are identical to those of the sender | Both checksums agree |
| The table has changed | The values, samples or taxa differ. The sender's settings are applied; the warning stays with the notes of the data |
| The table is identical, but the sample metadata have changed | Check the groups before you compare results |
| The data are not the same, with both sizes | The sender's settings are not applied. The data can be opened with default settings |
| Made before checksums were recorded | Nothing is known about changes; the sizes agree |

To check by hand, compare `sha256` in two `provenance.json` files. An identical checksum says that the data are the same. It does not say that they are right, or who made the link. A session file whose data differ from its own record, although it does not say that they were edited, opens with a warning.

`app/src/test/bugs_provenance.ts` holds the tests of the record and of the comparison, with pinned checksums. `app/e2e/bugs_shared.spec.ts` holds those of the links in a browser.

## Independent review before publication

- Have analysts blinded to the planted effects rerun independent datasets, recording filtering, dropout, reference definitions and method versions. Include imbalance, overdispersion, correlated samples, batch, zero inflation and differing library sizes. Estimate error rates with uncertainty over many replicates and record non-convergence.
- Compare tools on the same input and scientific question. Record supported transformations, assumptions, failures, elapsed time, memory, environment, seed and output portability. Publish discrepancies as well as agreements. No platform superiority is established here.
- Observe first-time and experienced users loading metadata, finding a paired design, explaining the vote, reviewing exclusions and reproducing a saved result. Record completion, incorrect interpretations, assistance, time and user feedback. Use synthetic data. Obtain consent before recording.
- Verify navigation without a pointer, screen reader labels, focus return, zoom, contrast, colour-independent cues and long tables across device sizes. Repeat in Firefox and WebKit. Document unresolved barriers before making any conformance statement.
- Review dependencies, server configuration, retention and authorisation with a deployment owner. Check the release commit, changelog, licence, attribution, citation metadata and archive contents. Publish or tag only after maintainer review.
