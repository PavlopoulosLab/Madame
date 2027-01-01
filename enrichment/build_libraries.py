#!/usr/bin/env python3
"""Build MADAME's taxon-set libraries outside the browser, to check the ones that the browser builds.

MADAME holds no copy of these data. The browser reads the same two files from GitHub and applies the same rules
(app/src/lib/io/referenceRules.ts); validation/enrichment/libraries_check.ts compares the two results.

Inputs (raw/, not part of the repository):
  full_dump.csv                 BugSigDB export v1.4.0 (CC BY 4.0, https://bugsigdb.org; Geistlinger et al. 2024 Nat Biotechnol)
                                https://raw.githubusercontent.com/waldronlab/BugSigDBExports/v1.4.0/full_dump.csv
  madin_condensed_species.csv   Madin et al. 2020 Sci Data trait synthesis (no licence was found for the data)
                                https://raw.githubusercontent.com/jmadin/bacteria_archaea_traits/96fb61689de98e877f11f42f6a270b64d1973463/output/condensed_species.csv
Outputs (built/, not part of the repository):
  bugsigdb.json   signatures with metadata and genus / family / species / phylum members
  traits.json     genus-level trait sets (oxygen use, Gram stain, sporulation, motility)
"""
import csv, json, re, sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).parent
RAW = HERE / "raw"
OUT = HERE / "built"
OUT.mkdir(parents=True, exist_ok=True)

# ---------------- BugSigDB ----------------
with open(RAW / "full_dump.csv", newline="", encoding="utf-8") as f:
    header_line = f.readline().strip()  # "# BugSigDB <date>, License: ..., URL: ..."
    rows = list(csv.DictReader(f))

release = re.search(r"BugSigDB ([^,\s]+)", header_line).group(1)
ranks = {"phylum": "p__", "family": "f__", "genus": "g__", "species": "s__"}
names = {r: {} for r in ranks}          # rank -> name -> index
lists = {r: [] for r in ranks}
cond_idx, site_idx, host_idx = {}, {}, {}
conds, sites, hosts = [], [], []

def idx(table, store, key):
    if key not in table:
        table[key] = len(store); store.append(key)
    return table[key]

def add_name(rank, name):
    t = names[rank]
    if name not in t:
        t[name] = len(lists[rank]); lists[rank].append(name)
    return t[name]

def clean(n):
    return n.replace("_", " ").strip()

sigs = []
skipped = Counter()
for r in rows:
    direction = {"increased": 1, "decreased": -1}.get(r["Abundance in Group 1"])
    if direction is None:
        skipped["no direction"] += 1; continue
    if r.get("Review state") not in ("Reviewed", None) and r.get("State") != "Complete":
        skipped["not reviewed/complete"] += 1; continue
    members = {k: set() for k in ranks}
    for lineage in (r["MetaPhlAn taxon names"] or "").split(","):
        lineage = lineage.strip()
        if not lineage or lineage == "NA":
            continue
        for part in lineage.split("|"):
            for rank, pre in ranks.items():
                if part.startswith(pre) and len(part) > len(pre):
                    members[rank].add(add_name(rank, clean(part[len(pre):])))
    if not any(members.values()):
        skipped["no taxa"] += 1; continue
    m = re.match(r"bsdb:(\d+)/(\d+)/(\d+)", r["BSDB ID"])
    study = int(m.group(1)) if m else None
    sigs.append([
        r["BSDB ID"].replace("bsdb:", ""),
        idx(cond_idx, conds, r["Condition"] or "NA"),
        idx(site_idx, sites, r["Body site"] or "NA"),
        idx(host_idx, hosts, r["Host species"] or "NA"),
        direction,
        r["PMID"] if r["PMID"] not in ("", "NA") else "",
        (r["Group 0 name"] or "")[:70],
        (r["Group 1 name"] or "")[:70],
        int(r["Year"]) if (r["Year"] or "").isdigit() else 0,
        sorted(members["genus"]), sorted(members["family"]), sorted(members["species"]), sorted(members["phylum"]),
    ])

lib = {
    "source": "BugSigDB", "release": release, "license": "CC BY 4.0", "url": "https://bugsigdb.org",
    "citation": "Geistlinger L. et al. BugSigDB captures patterns of differential abundance across a broad range of host-associated microbial signatures. Nat Biotechnol 42, 790–802 (2024). doi:10.1038/s41587-023-01872-y",
    "fields": ["id", "condition", "site", "host", "direction", "pmid", "group0", "group1", "year", "genus", "family", "species", "phylum"],
    "conditions": conds, "sites": sites, "hosts": hosts,
    "names": lists, "signatures": sigs,
}
(OUT / "bugsigdb.json").write_text(json.dumps(lib, separators=(",", ":"), ensure_ascii=False))
print(f"BugSigDB {release}: {len(sigs)} signatures kept, skipped {dict(skipped)}; "
      f"{len(lists['genus'])} genera, {len(lists['species'])} species, {len(conds)} conditions")

# ---------------- Madin et al. 2020 traits (genus level) ----------------
OXY = {"obligate anaerobic": "anaerobe", "anaerobic": "anaerobe", "obligate aerobic": "aerobe", "aerobic": "aerobe",
       "facultative": "facultative anaerobe", "microaerophilic": "microaerophile"}
by_genus = defaultdict(lambda: defaultdict(Counter))
with open(RAW / "madin_condensed_species.csv", newline="", encoding="utf-8") as f:
    for r in csv.DictReader(f):
        g = (r["genus"] or "").strip()
        if not g or g == "NA":
            continue
        if r["metabolism"] in OXY: by_genus[g]["oxygen"][OXY[r["metabolism"]]] += 1
        if r["gram_stain"] in ("positive", "negative"): by_genus[g]["gram"][f"Gram-{r['gram_stain']}"] += 1
        if r["sporulation"] in ("yes", "no"): by_genus[g]["spore"]["spore-forming" if r["sporulation"] == "yes" else "non-spore-forming"] += 1
        if r["motility"] in ("yes", "flagella", "gliding", "axial filament", "no"): by_genus[g]["motility"]["motile" if r["motility"] != "no" else "non-motile"] += 1

sets = defaultdict(list)
for g, traits in by_genus.items():
    for trait, counts in traits.items():
        value, n = counts.most_common(1)[0]
        total = sum(counts.values())
        if n / total >= 0.7:  # genus-level call only when >= 70% of its typed species agree
            sets[(trait, value)].append(g)
trait_lib = {
    "source": "Madin et al. 2020 trait synthesis", "license": "no licence was found for the data, see github.com/jmadin/bacteria_archaea_traits",
    "citation": "Madin J.S. et al. A synthesis of bacterial and archaeal phenotypic trait data. Sci Data 7, 170 (2020). doi:10.1038/s41597-020-0497-4",
    "rule": "genus assigned a trait value when >= 70% of its species with data share it",
    "sets": [{"trait": t, "value": v, "genera": sorted(gs)} for (t, v), gs in sorted(sets.items())],
}
(OUT / "traits.json").write_text(json.dumps(trait_lib, separators=(",", ":")))
print("Traits:", ", ".join(f"{t}:{v}={len(g)}" for (t, v), g in sorted(sets.items())))
for p in ("bugsigdb.json", "traits.json"):
    print(p, round((OUT / p).stat().st_size / 1e6, 2), "MB")
