"""Stores metrics.tsv and seeds_training.tsv and prints the tables of sections 6 and 7. python cross_cohort/tables_metrics.py OUTDIR (from validation/)"""
import glob
import sys
import pandas as pd

out, here = sys.argv[1], "cross_cohort"
m = pd.read_csv(f"{out}/metrics.tsv", sep="\t")
same = m[m.panel == "shared"].merge(pd.read_csv(f"{here}/auroc.tsv", sep="\t").rename(columns={"test": "cohort"}), on=["rank", "model", "scheme", "train", "cohort"])
print("shared panel, largest difference to auroc.tsv:", (same.auroc - same.auc).abs().max(), "over", len(same), "values")
m.to_csv(f"{here}/metrics.tsv", sep="\t", index=False, na_rep="NA")
s = pd.concat([pd.read_csv(f, sep="\t", header=None, names=["model", "cohort", "seed", "auc"]).assign(code="app") for f in sorted(glob.glob(f"{out}/tseeds_*.tsv"))]
    + [pd.read_csv(f"{out}/ref_t{n}.tsv", sep="\t", header=None, names=["code", "model", "cohort", "seed", "auc"]) for n in ("glmnet", "forest")])[["code", "model", "cohort", "seed", "auc"]]
s.to_csv(f"{here}/seeds_training.tsv", sep="\t", index=False)

pd.set_option("display.width", 250, "display.max_columns", 30)
names = {"lasso": "LASSO", "enet": "Elastic net", "ridge": "Ridge", "forest": "Random forest"}
panels = {"training": "Training-derived", "shared": "Shared"}
short = lambda c: c.split("_")[0]
cohorts = sorted(m.cohort.unique())
def table(d, cell, mean=None):
    print("| Panel | Model | " + " | ".join(map(short, cohorts)) + (" | Mean |" if mean else " |") + "\n|" + "---|" * (len(cohorts) + 2 + bool(mean)))
    for p in panels:
        for k in names:
            g = d[(d.panel == p) & (d.model == k)].set_index("cohort")
            if len(g): print(f"| {panels[p]} | {names[k]} | " + " | ".join(cell(g.loc[c]) for c in cohorts) + (f" | {mean(g)} |" if mean else " |"))
for rank in ("Species", "Genus"):
    d = m[(m["rank"] == rank) & (m.scheme == "loso")]
    print(f"\n{rank}, LOSO: AUROC"); table(d, lambda r: f"{r.auroc:.3f} [{r.auroc_lo:.2f}, {r.auroc_hi:.2f}]", lambda g: f"{g.auroc.mean():.3f}")
    print("\naverage precision; chance", " ".join(f"{short(c)} {d[d.cohort == c].ap_chance.iloc[0]:.3f}" for c in cohorts)); table(d, lambda r: f"{r.ap:.3f} [{r.ap_lo:.2f}, {r.ap_hi:.2f}]")
    print("\nsensitivity / specificity"); table(d, lambda r: f"{r.sensitivity:.2f} / {r.specificity:.2f}", lambda g: f"{g.sensitivity.mean():.2f} / {g.specificity.mean():.2f}")
    print("\nbalanced accuracy; MCC"); table(d, lambda r: f"{r.balanced_accuracy:.3f}; {r.mcc:.2f}", lambda g: f"{g.balanced_accuracy.mean():.3f}; {g.mcc.mean():.2f}")
    print("\nBrier score; constant", " ".join(f"{short(c)} {d[d.cohort == c].brier_constant.iloc[0]:.3f}" for c in cohorts)); table(d, lambda r: f"{r.brier:.3f}", lambda g: f"{g.brier.mean():.3f}")
    print("\ncalibration-in-the-large"); table(d, lambda r: f"{r.citl:+.2f} [{r.citl_lo:.2f}, {r.citl_hi:.2f}]")
    print("\ncalibration slope"); table(d, lambda r: f"{r.slope:.2f} [{r.slope_lo:.2f}, {r.slope_hi:.2f}]")
t = m[m.scheme == "transfer"]
print("\ntransfer, 20 pairs: mean (lowest to highest); pairs with a lower DeLong limit above 0.5; balanced accuracy; Brier score")
print(t.groupby(["rank", "panel", "model"]).apply(lambda g: pd.Series({"auroc": f"{g.auroc.mean():.3f} ({g.auroc.min():.3f} to {g.auroc.max():.3f})", "above 0.5": (g.auroc_lo > 0.5).sum(),
    "bal. acc.": f"{g.balanced_accuracy.mean():.3f}", "Brier": f"{g.brier.mean():.3f}", "features": f"{g.features.min()} to {g.features.max()}", "constant prediction": g.slope.isna().sum()}), include_groups=False).to_string())
g = t[(t["rank"] == "Species") & (t.panel == "training")].assign(cell=lambda d: d.auroc.map("{:.3f}".format) + " [" + d.auroc_lo.map("{:.2f}".format) + ", " + d.auroc_hi.map("{:.2f}".format) + "]")
for k in names: print("\n" + names[k] + ", training-derived, train (row) to test (column)\n", g[g.model == k].pivot(index="train", columns="cohort", values="cell").to_string())
print("\npanel sizes\n", m[(m.panel == "training") & (m.model == "lasso")].groupby(["scheme", "train", "cohort"]).features.first().loc["loso"].to_string(), "\n", t[(t.panel == "training")].groupby("train").features.first().to_string())
print("\nfive seeds, training-derived panel: mean (min to max)")
print(s.groupby(["code", "model", "cohort"]).auc.agg(lambda v: f"{v.mean():.3f} ({v.min():.3f} to {v.max():.3f})").unstack("cohort").to_string())
print(s.groupby(["code", "model", "seed"]).auc.mean().unstack("seed").round(3).to_string(), "\n", s.groupby(["code", "model"]).auc.mean().round(3).to_string())
print("\nsource filter repeated on the training samples: model, cohort, species kept, panel, AUROC as reported, AUROC again, largest change of a prediction")
print(pd.concat([pd.read_csv(f, sep="\t", header=None) for f in sorted(glob.glob(f"{out}/source_*.tsv"))]).to_string(index=False, header=False))
