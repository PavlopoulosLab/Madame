# Phylogenetic diversity: validation

MADAME computes UniFrac and Faith's phylogenetic diversity (PD) in the browser (`app/src/lib/stats/phylo.ts`), using a Newick parser (`app/src/lib/core/newick.ts`). It matches the tree to the table as phyloseq does: the tree is pruned to the features in the table and re-rooted at their most recent common ancestor, so branches above that ancestor never count.

## Data

`phyloseq::GlobalPatterns`: 26 samples, 19,216 OTUs, a rooted tree with 19,216 tips and 38,431 nodes. Two runs:

1. **All taxa**: full table, full tree.
2. **Bacteroidetes only**: the 2,382 Bacteroidetes OTUs. MADAME gets the *full* tree with only these rows, which exercises the pruning and re-rooting. R gets `prune_taxa(...)` (ape `drop.tip`).

## References

| Measure | R reference |
|---|---|
| Unweighted UniFrac | `phyloseq::UniFrac(weighted = FALSE)` |
| Weighted UniFrac (normalised) | `phyloseq::UniFrac(weighted = TRUE, normalized = TRUE)` |
| Generalised UniFrac, α = 0.5 | `GUniFrac::GUniFrac(alpha = 0.5)$unifracs[, , "d_0.5"]` |
| Faith's PD | `picante::pd(include.root = TRUE)` |

## Results

```
all taxa: 19216 tips matched, 26 samples, 334 ms
  unweighted UniFrac  max |diff| vs phyloseq: 5.77e-15
  weighted UniFrac    max |diff| vs phyloseq: 7.55e-15
  generalised (a=0.5) max |diff| vs GUniFrac: 1.11e-14
  Faith PD            max |diff| vs picante:  1.56e-12  (PD range 111.71 – 262.26)

Bacteroidetes only: 2382 tips matched, 26 samples, 53 ms
  unweighted UniFrac  max |diff| vs phyloseq: 2.44e-15
  weighted UniFrac    max |diff| vs phyloseq: 3.77e-15
  generalised (a=0.5) max |diff| vs GUniFrac: 3.89e-15
  Faith PD            max |diff| vs picante:  6.75e-14  (PD range 14.16 – 35.04)
```

All four measures are identical to the R packages to machine precision, including on the pruned tree.

## Tree export (iTOL)

`prunedNewick` (`app/src/lib/io/itol.ts`) writes the tree pruned to the table's features, collapsing single-child nodes. On the Bacteroidetes subset, `ape::read.tree` reads it and its cophenetic distances equal those of `ape::drop.tip` on the original tree: max |difference| = 0, with identical total branch length. The iTOL zip passes `unzip -t`. (`itol_check.ts`)

## Taxonomy tree

Without an uploaded phylogeny, MADAME builds a tree from the taxonomy: 7 ranks, one unit of branch length per rank. UniFrac and PD on this tree are labelled "taxonomy tree" in the app because they are taxonomic, not phylogenetic, measures. The algorithm is the same as above.

## Reproduce

```
Rscript reference.R        # writes gp_otu.tsv, gp_tree.nwk, gp_bacteroidetes_ids.txt, reference.json
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/phylo_compare.mjs && node ../build/phylo_compare.mjs
npx --prefix ../../app esbuild itol_check.ts --bundle --platform=node --format=esm --outfile=../build/itol_check.mjs && node ../build/itol_check.mjs
```
