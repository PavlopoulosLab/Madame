# What leaves the browser

Checked against the source code on 1 January 2027. The browser test `app/e2e/privacy.spec.ts` covers the first section, `app/e2e/bugs_shared.spec.ts` the links and snapshots. This page describes what the program does. It is no statement about a law such as the GDPR: whoever runs a server of MADAME decides about the data on it and has to judge that.

Three rules hold for the whole program:

- The user's own tables and metadata never go to a repository or a database.
- Data of repositories and published studies are never stored by the MADAME server. It refuses snapshots of them.
- An outside service is contacted only from a page, a button or a question that names it.

## Without a request from the user, only files of the app are fetched

Files are read, and all analyses are computed, in the browser tab and its Web Workers. There is no account, no analytics, no cookie and no font or script from another site. The server sends a Content Security Policy (`app/server/security.ts`) that lets scripts of the pages ask only the MADAME server and the addresses in `app/src/lib/io/sources.ts`, each as narrow as its source allows. This holds when the MADAME server delivers the pages; another web server must set the header itself.

Requests that happen on their own are GET requests without data:

| Request | When | What it carries |
|---|---|---|
| Files of the app: scripts, styles, logos, the published study that is part of MADAME (`examples/`), lineages (`data/`) | a page needs them | nothing about the data; the server can see which file was asked for |
| `GET /api/v1/r/status` | "How sure is this? Methods and checks" is opened on Differential abundance | nothing; asks which R packages the server has |
| `GET /api/v1/health` | the API page is opened, or "Full snapshot" is chosen in Share for the user's own data | nothing; asks whether the API runs and how long snapshots are kept |

## Services that data come from

"Sees the visitor" says whether the service receives the internet address of the visitor. Where a request passes through the MADAME server, the service sees the address of that server and the name "microbiome-analysis-tool". No request carries a referrer, a cookie or anything about the open data.

| Service | What is sent | Way | Sees the visitor | Kept |
|---|---|---|---|---|
| **MGnify** (EMBL-EBI), search and study records | Search words, biome, kind of sequencing, accessions | through the MADAME server, `/relay/mgnify/` | no | Answers about studies up to 10 minutes in the memory of the server; lists of samples and analyses not at all. In the tab until it is closed |
| **MGnify**, tables of taxa (`ftp.ebi.ac.uk`) | The address of the table | directly | yes | nothing by MADAME |
| **European Nucleotide Archive** (EMBL-EBI), sample metadata of the MGnify studies that a search finds or that are opened | The project accessions | directly; if it does not answer, the metadata come from MGnify through the server | yes | nothing by MADAME |
| **curatedMetagenomicData**, list of studies and sample metadata (GitHub) | The address of the file | directly, when its page is opened | yes | nothing by MADAME |
| **curatedMetagenomicData**, profile of a study (file server of ExperimentHub) | The name of the study | through the MADAME server, `/relay/curated/`; the operator can switch this off | no | not kept |
| **Qiita**, search (redbiom, University of California San Diego) | The stems of the search words | through the MADAME server, `/relay/qiita`. The last part of the way, from the server to redbiom, is **not encrypted** | no | not kept. redbiom answers with names of samples; the server passes on only their number per study |
| **Qiita**, data | Nothing by MADAME: the user downloads the files at Qiita and opens them | link | yes, by visiting Qiita | nothing by MADAME |
| **Published studies** (GitHub): all but Diet swap, which is part of MADAME | The address of the file | directly | yes | nothing by MADAME |
| **BugSigDB** and **traits of species** (GitHub), for the enrichment analysis | The address of the file; no taxa | directly, after a button that names them | yes | nothing by MADAME |
| **Europe PMC** (EMBL-EBI), titles of the publications of chosen studies | The PubMed numbers of these studies | directly | yes | nothing by MADAME |
| **GMrepo, SRAscout, rrnDB** and other links | Nothing by MADAME, except the identifier of a public study or publication in the address | link | yes, by visiting | nothing by MADAME |

What a service keeps about its visitors is stated by that service. The page "Data sources & licences" links to the terms.

**Opening a settings link** of somebody else can ask the services above. MADAME says first what it will load and from where, with Open and Cancel; until then nobody is asked. Studies that are part of MADAME open at once. A link names its source by kind and accession; an address outside the known sources is refused.

## Features that can send the user's data

Every one starts with a click of the user. "Consent" is what the user must do beyond choosing the feature.

| Feature (source) | What is sent | Where to, and who sees the visitor | Kept | Consent |
|---|---|---|---|---|
| **Settings link** in Share (`lib/io/share.ts`, `features/share/Share.tsx`) | Nothing. The link itself holds the name and size of the dataset, the settings, groups, filters, excluded sample IDs, selected taxa and taxon lists, and for data of a repository the accession, the date and the checksum. All this stands after the `#`, which browsers do not send to servers. Lists without a taxon of the open data are left out unless the user includes them | to whoever receives the link | in the link | None needed; the dialog says that nothing is uploaded and what anyone with the link can read |
| **Full snapshot** in Share (same files; `server/share.ts`), only for the user's own and for simulated data | The whole parsed dataset (counts, taxonomy, metadata, sample names; also the counts before batch correction) and the analysis state | MADAME server | On disk, not encrypted by MADAME, readable for the account of the server only, under a random link. 30 days by default (`MADAME_SHARE_DAYS`, 1 to 365); expired files are removed every hour; a private delete link removes it earlier. A backup of the operator can keep it longer | Tick box "I am allowed to share these data and want to upload them", after a note with the size, the days and the warning that anyone with the link can see the data |
| **Opening or deleting a snapshot link** (`app/App.tsx`) | The ID in the link; for deletion also the delete token | MADAME server | not kept | Opening the link; deletion asks first |
| **Reference R packages** on Differential abundance (`features/compare/RBackend.tsx`, `server/rbackend.ts`) | Filtered count table of the compared samples, with sample and taxon names, and the model variables (main variable, covariates, block) | MADAME server | Files with replaced names until the job ends; results, with taxon names, in memory for one hour | Tick box that names the table, the variables and the retention time, and says that this leaves the browser |
| **API page**, analysis requests (`features/reproduce/ApiTab.tsx`) | The files that the user chooses on that page, and the settings; by default the built-in example. The open dataset is not sent | MADAME server | not stored; analysed in memory | Files must be chosen and "Send request" pressed; a note says where they go. No tick box |
| **API page**, `POST /share` (`features/reproduce/ApiTab.tsx`) | The JSON in the text field; "Fill in the current data and settings" puts the open dataset there | MADAME server, which refuses data of repositories and published studies | as for the snapshot | The same tick box as for the snapshot, below a note that the data are stored and for how long |
| **Open in Arena3D** (`features/network/LabExports.tsx`, `lib/io/sendTo.ts`) | Edges with node names (taxa, or the other items of the network), layers and weights | directly to arena3d.org, which sees the visitor | by Arena3D, about 1 hour; not by MADAME | Confirmation that names the tool, the number of edges, and that it sees the internet address |
| **Open in NORMA** (same files) | Edges with node names, the name of the network and the node groups | directly to normaviz.org, which sees the visitor | by NORMA, for the time in its answer (24 hours when this was written); not by MADAME | Confirmation, as above |
| **Open in iTOL** (`features/explore/ItolExport.tsx`, `server/send.ts`) | Tree with its labels (samples or taxa), annotation files (groups, abundances, diversity), the iTOL API key, project name | through the MADAME server to itol.embl.de, which does not see the visitor | in the iTOL account of the user; MADAME does not store or log the key | The key must be typed (the project name is filled in as "MADAME"), then a confirmation |
| **Look it up** on Taxon explorer (`features/review/Profiles.tsx`) | The name of the taxon, in the address of the link | NCBI Taxonomy, PubMed or BacDive, directly | by that site | The link; a note says that the site receives the name |

Saving a session, the analysis ZIP, figures, tables, scripts and the methods text are files written by the browser; nothing is sent. Files with data of a repository name their source, terms and publications. The manifest of the ZIP names the browser and its main version, not the whole user agent.

## Kept in the browser

`localStorage`: colours, figure and export style, light or dark, pinned pages, whether local copies are switched on, the user's **taxon lists** and the notes of the reporting checklist. `sessionStorage`, until the tab is closed: answers of MGnify, and which local copy belongs to the tab. The uploaded tables are kept in memory only, unless the user switches on local copies in the Session menu; then analyses are stored in IndexedDB (`madame-analyses`) until their time is over or the user deletes them. The notes of the checklist are stored under a key that is a short hash of the dataset name, its size and the first three sample names (`lib/io/checklistKeys.ts`). Versions before 31 December 2026 stored these names themselves; all such keys are replaced when MADAME is opened. On a shared computer the taxon lists and the notes stay after the tab is closed.

## The server

The server writes no access log of its own; unexpected errors go to its console. The relays write nothing to disk or to a log. Upload and rate limits count by internet address, in memory. They count for a minute, an hour or a day, depending on the limit.

A proxy in front of the server may write a log. The examples in `deploy/` are made so that it holds no search words, group names, ids of snapshots and R jobs, or addresses of visitors. Another proxy has to be set up in the same way, or this page does not hold for that server.

## Limits of the browser test

The test watches one build in Chromium. It opens every page with a table whose sample names, taxa and metadata carry a marker, and starts the main computations offered there. Nine pages need other data than a taxon table (read mapping, contamination, absolute abundance, functions, resistance genes, genomes, strains, viruses, multi-omics): with the marked table they are only opened, and their computations run on built-in examples without the marker. The R service is switched off in the test. It does not press the buttons of the second table above; that they send only what is listed was read from the source code, not measured. It cannot see what a browser extension or the operating system sends.
