# What leaves the browser

Checked against the source code on 2026-12-31. The browser test `app/e2e/privacy.spec.ts` covers the first section.

## Without a request from the user, only files of the app are fetched

Files are read, and all analyses are computed, in the browser tab and its Web Workers. There is no account, no analytics, no cookie and no font or script from another site. The server sends a Content Security Policy with `connect-src 'self'` (`app/server/security.ts`), so scripts of the pages cannot call another origin, also not by mistake. This holds when the MADAME server delivers the pages; another web server must set the header itself.

Requests that happen on their own are GET requests without data:

| Request | When | What it carries |
|---|---|---|
| Files of the app: scripts, styles, logos, example studies (`examples/`), taxon sets (`enrichment/`), copy numbers (`data/`) | a page needs them | nothing about the data; the server can see which file was asked for |
| `GET /api/v1/r/status` | "How sure is this? Methods and checks" is opened on Differential abundance | nothing; asks which R packages the server has |
| `GET /api/v1/health` | the API page is opened, or "Full snapshot" is chosen in Share | nothing; asks whether the API runs and how long snapshots are kept |

## Features that can send something

Every one starts with a click of the user. "Consent" is what the user must do beyond choosing the feature.

| Feature (source) | What is sent | Where to | Kept | Consent |
|---|---|---|---|---|
| **Settings link** in Share (`lib/io/share.ts`, `features/share/Share.tsx`) | Nothing. The link itself holds the settings, groups, filters, excluded sample IDs, selected taxa, taxon lists, dataset name and size, after the `#`, which browsers do not send to servers | to whoever receives the link | in the link | None needed; the dialog says that nothing is uploaded and that anyone with the link can read the settings |
| **Full snapshot** in Share (same files; `server/share.ts`) | The whole parsed dataset (counts, taxonomy, metadata, sample names; also the counts before batch correction) and the analysis state | MADAME server | On disk under a random link, 30 days by default (`MADAME_SHARE_DAYS`); a private delete link removes it earlier | Tick box "I am allowed to share these data and want to upload them", after a note with the size, the days and the warning that anyone with the link can see the data |
| **Opening or deleting a snapshot link** (`app/App.tsx`) | The ID in the link; for deletion also the delete token | MADAME server | not kept | Opening the link; deletion asks first |
| **Reference R packages** on Differential abundance (`features/compare/RBackend.tsx`, `server/rbackend.ts`) | Filtered count table of the compared samples, with sample and taxon names, and the model variables (main variable, covariates, block) | MADAME server | Files with replaced names until the job ends; results, with taxon names in memory, for one hour | Tick box that names the table, the variables and the retention time, and says that this leaves the browser |
| **API page**, analysis requests (`features/reproduce/ApiTab.tsx`) | The files that the user chooses on that page, and the settings; by default the built-in example. The open dataset is not sent | MADAME server | not stored; analysed in memory | Files must be chosen and "Send request" pressed; a note says where they go. No tick box |
| **API page**, `POST /share` (`features/reproduce/ApiTab.tsx`) | The JSON in the text field; "Fill in the current data and settings" puts the open dataset there; of a table derived from another one, the detailed table is left out, as in the Share dialog | MADAME server | as for the snapshot | "Send request", below a note that the dataset is stored for 30 days by default and that only data you may share should be sent. No tick box |
| **API page**, public data | Search words or accession | MADAME server, which asks MGnify (EMBL-EBI) or SRAscout | answers are cached for 10 minutes | "Send request" |
| **Search MGnify** and loading a study (`features/data/PublicData.tsx`, `lib/io/remote.ts`) | Search words, biome, order, accessions, as part of the address | MADAME server, which asks MGnify | answers cached for 10 minutes on the server, and in the tab until it is closed | Search button; the page says that only the search words go to MGnify |
| **Opening a settings link of an MGnify study** | The accession and table address in the link | as above | as above | Opening the link |
| **Open in Arena3D** (`features/network/LabExports.tsx`, `server/send.ts`) | Edges with node names (taxa, or the other items of the network), layers and weights | through the MADAME server to arena3d.org | by Arena3D, about 1 hour; not by MADAME | Confirmation that names the host and the number of edges |
| **Open in NORMA** (same files) | Edges with node names, the network name and the node groups | through the MADAME server to normaviz.org | by NORMA, 24 hours; not by MADAME | Confirmation, as above |
| **Upload to iTOL** (`features/explore/ItolExport.tsx`, `server/send.ts`) | Tree with its labels (samples or taxa), annotation files (groups, abundances, diversity), the iTOL API key, project name | through the MADAME server to itol.embl.de | in the iTOL account of the user; MADAME does not store or log the key | The key must be typed (the project name is filled in as "MADAME"), then a confirmation |
| **Look it up** on Taxon explorer (`features/review/Profiles.tsx`) | The name of the taxon, in the address of the link | NCBI Taxonomy, PubMed or BacDive, directly | by that site | The link; a note says that the site receives the name |
| **Other outside links** (BugSigDB, PubMed, NCBI, MGnify, SRAscout, tool home pages) | The identifier of the public study or publication; nothing about the data | that site, directly | by that site | The link; no referrer is sent |

Saving a session, the analysis ZIP, figures, tables, scripts and the methods text are files written by the browser; nothing is sent.

## Kept in the browser

`localStorage`: colours, figure and export style, light or dark, pinned pages, the user's **taxon lists** and the notes of the reporting checklist. `sessionStorage`: answers of MGnify, until the tab is closed. The uploaded tables are kept in memory only. The notes of the checklist are stored under a key that is a short hash of the dataset name, its size and the first three sample names (`lib/io/checklistKeys.ts`). Versions before 31 December 2026 stored these names themselves; all such keys are replaced when MADAME is opened. On a shared computer the taxon lists and the notes stay after the tab is closed.

## The server

The server writes no access log of its own; unexpected errors go to its console. A proxy in front of it (see `deploy/`) may log addresses and paths, which include the search words for MGnify but no uploaded data. Upload and rate limits count by IP address, in memory.

## Limits of the browser test

The test watches one build in Chromium. It opens every page with a table whose sample names, taxa and metadata carry a marker, and starts the main computations offered there. Nine pages need other data than a taxon table (read mapping, contamination, absolute abundance, functions, resistance genes, genomes, strains, viruses, multi-omics): with the marked table they are only opened, and their computations run on built-in examples without the marker. The R service is switched off in the test. It does not press the buttons of the second table above; that they send only what is listed was read from the source code, not measured. It cannot see what a browser extension or the operating system sends.
