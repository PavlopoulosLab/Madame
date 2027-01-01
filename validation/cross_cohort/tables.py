"""Collects the outputs into the committed tables and prints the tables of REPORT.md. python cross_cohort/tables.py OUTDIR (from validation/)"""
import glob
import json
import sys
import pandas as pd
from sklearn.metrics import roc_auc_score
sys.path.insert(0, ".")
from examples import example_path

out, here = sys.argv[1], "cross_cohort"
cat = lambda pattern, names: pd.concat([pd.read_csv(f, sep="\t", header=None, names=names) for f in sorted(glob.glob(f"{out}/{pattern}"))])
main = cat("main_*.tsv", ["rank", "model", "scheme", "train", "test", "auc", "lo", "hi", "se"]).drop(columns="se")
panels = cat("panels_*.tsv", ["model", "panel", "cohort", "features", "auc", "lo", "hi"])
seeds = cat("seeds_*.tsv", ["model", "cohort", "seed", "auc"])
null = cat("null_*.tsv", ["model", "cohort", "permutation", "auc"])
glm = pd.read_csv(f"{out}/ref_glmnet.tsv", sep="\t")
rf = pd.read_csv(f"{out}/ref_forest.tsv", sep="\t")
for name, t in dict(auroc=main, panels=panels, seeds=seeds, null=null, ref_glmnet=glm, ref_forest=rf).items():
    t.to_csv(f"{here}/{name}.tsv", sep="\t", index=False)

pd.set_option("display.width", 220)
f = lambda r: f"{r.auc:.3f} [{r.lo:.2f}, {r.hi:.2f}]"
main["cell"] = main.apply(f, axis=1)
for scheme in ("loso", "within"):
    t = main[main.scheme == scheme]
    print(f"\n{scheme}\n", t.pivot(index=["rank", "model"], columns="test", values="cell").to_string())
    print(t.groupby(["rank", "model"]).auc.agg(["mean", "min", "max"]).round(3).to_string())
t = main[main.scheme == "transfer"]
print("\ntransfer\n", t.groupby(["rank", "model"]).auc.agg(["mean", "min", "max"]).round(3).to_string())
for m in ("lasso", "forest"):
    print(m, "\n", main[(main["rank"] == "Species") & (main.model == m) & (main.scheme != "loso")].pivot(index="train", columns="test", values="cell").to_string())
panels["cell"] = panels.apply(f, axis=1)
print("\npanels\n", panels.pivot(index=["model", "panel"], columns="cohort", values="cell").to_string())
print(panels.pivot(index=["model", "panel"], columns="cohort", values="features").to_string())
print(panels.groupby(["model", "panel"]).auc.mean().round(4).to_string())
one = main[(main.scheme == "loso")].set_index(["rank", "model", "test"]).auc
print("\nglmnet, seed 1, against the app")
g = glm[glm.seed == 1].copy()
g["diff_app_minus_glmnet"] = (g.app_auc - g.auc).round(3)
print(g[["rank", "model", "cohort", "app_auc", "auc", "lo", "hi", "diff_app_minus_glmnet", "p_paired", "app_lambda", "lambda", "app_gap"]].to_string(index=False))
print("largest prediction gap at the same lambda:", g.app_gap.max(), "| largest AUROC gap between table and pROC:", max(abs(g.app_auc - [one[k] for k in zip(g["rank"], g.model, g.cohort)])))
print(g.groupby(["rank", "model"]).diff_app_minus_glmnet.agg(["mean", "min", "max"]).round(3).to_string())
print("\nfive seeds: mean (min to max)")
s = lambda d: d.groupby("cohort").auc.agg(lambda v: f"{v.mean():.3f} ({v.min():.3f} to {v.max():.3f})")
print(pd.DataFrame({"app lasso": s(seeds[seeds.model == "lasso"]), "glmnet lasso": s(glm[(glm["rank"] == "Species") & (glm.model == "lasso")]),
    "app forest": s(seeds[seeds.model == "forest"]), "scikit-learn forest": s(rf[rf["rank"] == "Species"])}).to_string())
print("\nnull\n", null.groupby(["model", "cohort"]).auc.agg(["count", "mean", "std", "min", "max"]).round(3).to_string())
print(null.groupby("model").auc.agg(["count", "mean", "std"]).round(3).to_string())

meta = json.load(open(example_path("crc_multistudy")))["metadata"]
pred = cat("pred_*.tsv", ["rank", "model", "cohort", "sample", "y", "p"])
fr = pred[(pred.cohort == "ZellerG_2014") & (pred["sample"].map(lambda x: meta[x]["country"]) == "FRA")]
print("\nLOSO for ZellerG_2014, French samples only")
for k, g in fr.groupby(["rank", "model"]):
    print(*k, len(g), f"{roc_auc_score(g.y, g.p):.3f}")
