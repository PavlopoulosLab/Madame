# Rank aggregation of the consensus

The table of differential abundance has a second ranking next to the votes: robust rank aggregation (Kolde *et al.* 2012, *Bioinformatics* 28:573-580, doi:10.1093/bioinformatics/btr709).

**Reference.** `reference.R` computes the score from the definition in the paper, in base R. The package RobustRankAggreg was not installed, so it was not run.

**Test.** 60 random tables with 4 to 150 taxa and 2 to 6 methods. A third of them has many tied p-values, a fifth has missing ones, and in one all taxa have the same evidence. `npm run test:reference` in `app/` compares MADAME with the stored result.

**Result.** Scores and adjusted scores agree within 1e-9 in all 60 tables.

**Ties.** Taxa with the same p-value share the largest rank of the tie, and a missing p-value gets the last rank. So a taxon cannot profit from the order in which tied taxa happen to be listed.

**Limits.** The score supposes that the rankings are independent. Three of the four methods use CLR values, so they are not. Read it as a ranking, not as a test of the consensus.

To repeat: `Rscript reference.R` in this folder, then `npm run test:reference` in `app/`.
