# Validation of the random forest

Generated 2026-12-31. Reference: scikit-learn 1.9.1 (`RandomForestClassifier`, `DecisionTreeClassifier`). R's randomForest was not available. Code: `app/src/lib/methods/rf.ts`.

The page reports the out-of-bag (OOB) error, the confusion matrix, Gini importance and permutation importance. It does not report an AUROC. The AUROCs below come from the votes of the same forests; `growForest` and `forestVotes` were split off from `randomForest` for this, and the script checks that both give the same votes. Settings in both programs: 500 trees, floor(√p) taxa tried per split, bootstrap samples of size n, trees grown out (minimum leaf 1), relative abundances with the default filters of the app.

1. **Single trees, no randomness.** One tree per data set on all samples, with all features tried at every node: the six data sets below and five simulated three-class tables (150 samples, 20 normal features). At all 260 internal nodes the Gini decrease of the split equals the best one found by a scikit-learn stump on the same samples (largest difference 0). At the 225 nodes where only one partition reaches the best value, both choose that partition. The other 35 nodes are ties. All leaves are pure.

2. **Whole forests**, 20 seeds each, same stratified 5 folds in both programs. Mean (SD over seeds); SE is the Monte Carlo standard error of the difference.

   | Data | n × taxa | 5-fold AUROC MADAME | scikit-learn | difference (SE) | OOB AUROC MADAME | scikit-learn | OOB error MADAME | scikit-learn |
   |---|---|---|---|---|---|---|---|---|
   | CRC France, species | 141 × 263 | 0.834 (0.005) | 0.835 (0.004) | -0.0011 (0.0014) | 0.845 (0.005) | 0.845 (0.008) | 0.170 (0.010) | 0.163 (0.011) |
   | CRC France, genera | 141 × 105 | 0.836 (0.003) | 0.836 (0.003) | +0.0007 (0.0011) | 0.831 (0.006) | 0.831 (0.006) | 0.179 (0.015) | 0.178 (0.010) |
   | CRC cohort YuJ_2015, species | 128 × 213 | 0.852 (0.004) | 0.857 (0.004) | -0.0045 (0.0013) | 0.854 (0.005) | 0.852 (0.007) | 0.227 (0.011) | 0.228 (0.017) |
   | Smokers counts, genera | 68 × 85 | 0.776 (0.011) | 0.773 (0.009) | +0.0032 (0.0032) | 0.753 (0.014) | 0.746 (0.012) | 0.279 (0.028) | 0.285 (0.017) |
   | Smokers counts, species | 68 × 133 | 0.753 (0.014) | 0.749 (0.008) | +0.0038 (0.0037) | 0.753 (0.011) | 0.751 (0.014) | 0.270 (0.022) | 0.273 (0.015) |
   | Simulated, 10 of 200 informative | 100 × 200 | 0.835 (0.014) | 0.839 (0.016) | -0.0039 (0.0047) | 0.832 (0.023) | 0.846 (0.021) | 0.261 (0.032) | 0.251 (0.031) |

   Of the 18 differences (three measures, six data sets), 16 are below 2.0 SE. The largest is the 5-fold AUROC of YuJ_2015 (-0.0045, 3.4 SE). It was repeated with 100 new seeds: 0.8545 (SE 0.0005) in MADAME and 0.8545 (SE 0.0004) in scikit-learn. The first difference was chance.

3. **Votes and importance.** Pearson correlation of the votes, Spearman correlation of the importance. Two seeds of the same program differ as much as the two programs do.

   | Data | votes (5-fold): between programs | within scikit-learn | Gini ranks, one seed: between | within scikit-learn | Gini ranks, mean of 20 seeds | same taxa in both top 20 | permutation importance ranks, mean of 5 seeds |
   |---|---|---|---|---|---|---|---|
   | CRC France, species | 0.989 | 0.989 | 0.917 | 0.917 | 0.995 | 19 | 0.965 (23 taxa) |
   | CRC France, genera | 0.991 | 0.991 | 0.970 | 0.969 | 0.998 | 20 | 0.960 (25 taxa) |
   | CRC cohort YuJ_2015, species | 0.987 | 0.988 | 0.907 | 0.904 | 0.994 | 20 | 0.918 (22 taxa) |
   | Smokers counts, genera | 0.984 | 0.985 | 0.963 | 0.963 | 0.997 | 19 | 0.927 (21 taxa) |
   | Smokers counts, species | 0.978 | 0.977 | 0.945 | 0.947 | 0.996 | 19 | 0.940 (22 taxa) |
   | Simulated, 10 of 200 informative | 0.922 | 0.927 | 0.733 | 0.735 | 0.981 | 18 | 0.946 (17 taxa) |

   Gini importance is the decrease summed over all trees and scaled to 1 (scikit-learn scales each tree first; the ranks correlate at 0.9998 or more). Permutation importance is the mean drop in OOB accuracy per tree, computed for the 30 taxa with the highest Gini importance; the comparison uses the taxa in this list for all five seeds. In the simulated data 8 of the 10 informative features are among the top 10 in both programs.

4. **Pure noise.** 200 simulated tables without any difference (60 samples, 100 features) and 200 shuffles of the smokers' labels.

   | Data | OOB AUROC MADAME (SE) | scikit-learn (SE) | difference (SE) |
   |---|---|---|---|
   | Simulated noise | 0.454 (0.007) | 0.451 (0.007) | +0.003 (0.004) |
   | Shuffled labels | 0.457 (0.006) | 0.457 (0.006) | -0.000 (0.002) |

   The OOB value lies below 0.5 in both programs. This is a known property of OOB estimates in balanced groups: when a sample is left out, its own class is slightly rarer among the samples in the bag. On new samples the same forests give 0.502 (SE 0.005), as any classifier must when labels are unrelated to the data; this only shows that the votes themselves are not biased. So the OOB error is slightly pessimistic when there is no signal. No class is favoured (49.6% and 50.0% of the samples are called the second class).

5. **Repeated samples of one subject.** With a block set, whole subjects are drawn. In 50 simulated tables (40 subjects, 4 similar samples each, random label per subject; 15,000 trees) and in dietswap (222 samples, 38 subjects, 500 trees) no tree has a subject both in and out of the bag; without a block every tree has one.

   | Data | with block, MADAME | bagged scikit-learn trees | no block, MADAME | no block, scikit-learn |
   |---|---|---|---|---|
   | Simulated, nothing to learn: OOB AUROC (SE) | 0.455 (0.015) | 0.439 (0.015) | 1.000 | 1.000 |
   | dietswap, nationality: OOB error | 8.2% | 8.2% | 4.9% | 4.5% |

   Without a block the forest recognises the subject and the result looks perfect. The block must be set for repeated samples; the page takes it from the block field.

**Error found and fixed.** The threshold of a split was the midpoint of two neighbouring values. If the two values are neighbouring floating-point numbers (0.005 and 0.005000000000000001), the midpoint can round to the upper one. The split then separated nothing and the function called itself until the stack overflowed. This happened for 95 of 199 constructed pairs. No such pair occurs in the seven public examples, at genus or species rank, in proportions or CLR. The lower value is now used in that case; `tree_block_run.ts` checks it. The votes for fixed seeds in the app's own tests did not change.

**Difference that remains.** If all taxa drawn at a node are constant there, MADAME makes a leaf by majority; scikit-learn draws further taxa. This did not occur in the first forest of any of the six data sets, where 9 to 16 taxa are tried per split. With few, rare taxa it does. In 20 random sets of 12 smokers' genera (3 tried per split, 5 seeds each) 2.5% of the leaves were mixed (0.4 to 7.2%), none in scikit-learn. The OOB AUROC was 0.633 in MADAME and 0.625 in scikit-learn (difference +0.008, SE 0.001, at most 0.018 in one set), and the OOB error 39.2% and 40.0%. The difference is real but small, and not to the disadvantage of MADAME.

Limits: two classes in all whole-forest comparisons, up to 263 taxa, one setting of the forest (the page offers 100 to 1,000 trees).

Files: `results.json` (points 2 to 4), `results_yu_more_seeds.json`, `results_noise_new.json`, `results_trees_blocks.json` (points 1 and 5), `results_mixed_leaves.json` (difference that remains). Reproduce (from `validation/random_forest/`):

```bash
b() { ../../app/node_modules/.bin/esbuild $1.ts --bundle --platform=node --format=esm --outfile=work/$1.mjs && node work/$1.mjs; }
b rf_run && ../pyenv/bin/python rf_reference.py
b tree_block_run && ../pyenv/bin/python tree_block_reference.py
b noise_new_run
b yu_more_seeds && ../pyenv/bin/python yu_more_seeds.py
b mixed_run && ../pyenv/bin/python mixed_reference.py
```
