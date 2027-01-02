// The text of Help, one topic at a time. Every topic is built in the same way: what it is for, what you need, how to do it, how to
// read the result; everything that is not needed at first reading is in `details`, which the page folds.
// The ids are addresses (#help/<id>): never rename one. An id that is given up goes into `was` of the topic that took its text.
// Where a topic stands in the menu is worked out in helpTree.ts: a topic about a page stands where the menu of the app has the page.
// In the text: **bold**, `code`, web addresses, and [[id]] for a link to another topic. In `steps`, bold is kept for the names on
// the buttons, fields and headings of MADAME: src/test/bugs_help.ts looks for each of them in the app.

import { offered, type Feature } from '../../app/postponed';
import { CHECKED, type RefKey } from '../../lib/references';

export interface HelpTopic {
  id: string;
  /** earlier addresses whose text is here now */
  was?: readonly string[];
  /** the category of a topic that is not about a page */
  cat?: 'start' | 'files' | 'special' | 'questions';
  /** the page this topic is about, with the part that its address names, as in public/qiita */
  open?: string;
  /** small heading inside its category; that of a page comes from the menu */
  under?: string;
  /** not given for a topic that has the id of a page: it carries the name of the page */
  title?: string;
  /** the name in the menu of Help, when the title is long */
  menu?: string;
  /** other words that people search for, and earlier names */
  words?: string;
  /** what it is for, in a sentence or two */
  lead: string;
  need?: string[];
  /** what the words or signs of the page mean, before the steps */
  means?: string[];
  steps?: string[];
  /** how to read the result */
  read?: string[];
  /** a list without an order: the topic itself, or what is good to know after the steps */
  points?: string[];
  /** where the file comes from */
  commands?: string;
  /** folded: formulas, limits, validation, rare cases */
  details?: string[];
  /** the whole list of publications follows */
  list?: 'references';
  /** publications, with what each one is about where its title does not say it */
  refs?: Partial<Record<RefKey, string>>;
  /** related topics */
  see: string[];
  /** left out while this feature is postponed */
  feature?: Feature;
  /** tools (logo ids, see ui/ToolMark) */
  tools?: string[];
}

/** text about a postponed feature is left out with it */
const when = (feature: Feature, ...text: string[]) => (offered(feature) ? text : []);

export const HELP: HelpTopic[] = [
  // ---------------- getting started ----------------
  {
    id: 'start', cat: 'start', title: 'The five steps of an analysis', menu: 'The five steps', words: 'begin tutorial overview workflow introduction',
    lead: 'MADAME turns a table of taxa or functions into figures, statistics and a methods text. The five steps run across the top of every page.',
    need: ['A processed table with taxa or functions as rows and samples as columns. [[files]] lists the files. Without data of your own, start with an [[examples|example]].'],
    steps: [
      '**Load data**: your own files, a featured study, a study from a public repository, or a guided example.',
      '**Check data**: which samples are left out and why, reads per sample, metadata and group sizes. Each warning has a button that opens the page or the setting that deals with it.',
      '**Explore**: composition, diversity, single samples and single taxa.',
      '**Compare groups**: which taxa differ between the groups, how sure that is, and whether the microbiome predicts the group.',
      '**Report & export**: the methods text, figures, tables, a ZIP of the whole analysis, scripts and the reporting checklist.',
    ],
    points: ['Follow the steps from left to right, or use **Next** at the end of every page.'],
    details: [
      'A filled number is a step you have visited. It does not say that an analysis or an export is finished.',
      'A small tick beside Check data means that the files and the study design were checked and no issue or concern was found. A small dot means that something needs a look. Without a comparison the design is not assessed, and there is neither.',
    ],
    see: ['files', 'examples', 'around'],
  },
  {
    id: 'around', cat: 'start', title: 'Finding your way', words: 'navigation menu search tabs sections popup shortcut keyboard',
    lead: 'How to move between the pages, and where the explanations are.',
    points: [
      '**Find** (⌘ K or Ctrl K) searches pages, single analyses, samples, taxa and topics of Help. Earlier names of pages work too.',
      '**Pages of a step** are listed on the left. Long pages list their sections there too. On phones and small tablets, one menu above the page holds both lists.',
      '**The highlighted words** under the title of a page say how the analysis is set. Click one to change it ([[settings]]).',
      '**More** opens a longer explanation, and the small **?** beside a label explains one choice. Escape closes both.',
      '**Advanced analyses**, after step 5, holds four topics: community ecology, study design, data integration and specialised profiles.',
      '**Help**, at the top, opens the topic of the page you are on.',
    ],
    details: [
      '**Sections fold.** The arrow beside a title closes or opens that section. **Collapse all** and **Expand all** are in the list of sections. Additional analyses start folded.',
      '**Tabs** inside a page hold its separate analyses, for example on Diversity, Taxon-set enrichment, Multiple groups and Prediction.',
      '**Related** names pages of other topics that answer the same question.',
      '**What an advanced page requires** is said in a grey line, for example viral annotations. The page opens all the same, takes the file, and has an example to try.',
      '**Several forms of one test.** A test such as PERMANOVA is listed in Find once for each form, and opens at its section.',
      '**What a file has to look like.** The question mark beside a file button shows the rule, and an example for each tool that you can download.',
      '**Selected taxa.** Click a taxon in any figure to select it on every page. The selection is listed under Selected taxa in Settings.',
      '**Address.** MADAME is served at https://madame.pavlopouloslab.info/. It is free, with nothing to install and no account.',
    ],
    see: ['start', 'settings', 'share'],
  },
  {
    id: 'settings', was: ['filters'], cat: 'start', title: 'Settings and filters', words: 'feature filter prevalence rank genus species taxonomic level exclude samples FDR threshold cut-off palette parameters rarefy rarefied low variance low count normalisation scale options',
    lead: 'The settings say which samples, groups and taxa are analysed. They hold for every page.',
    steps: [
      'Under the title of a page, click one of the highlighted words, for example the taxonomic level. Settings opens at that part. **All settings** opens the first part.',
      'Change the value. Every page follows, and the methods text says so.',
      'After a change of the prevalence filter, look at the preview. Then press **Apply prevalence** or **Discard**.',
    ],
    points: [
      '**Samples**: filters by metadata, for example only one country, and how many samples you unticked on Check data.',
      '**Compare**: the field that holds the groups (**Group samples by**), the reference group (A) and the compared group (B). **Design formula** adds other fields, such as age or batch, or the subject for paired and repeated samples ([[adjust]]).',
      '**Taxa**: the taxonomic (or functional) level, the filters, and the scale of composition and heatmaps.',
      '**Results**: the FDR threshold (see the [[glossary]]) and the number of taxa shown in summaries.',
      '**Selected taxa**: the taxa you clicked in figures, to copy, clear, explore or save as a list.',
      '**Colours**: the palette of all figures and the heatmap scales.',
    ],
    details: [
      'On a phone the sentence under the title is folded into one line; tap it to open it.',
      '**Prevalence filter.** A taxon must be detected in at least this share of the samples. The detection threshold, **Counts as present**, says above which share of a sample that is the case.',
      '**Minimum reads per sample.** Samples with fewer reads are left out. Samples with zero retained abundance are left out too.',
      '**Low-count filter.** A taxon needs at least N reads in a share of the samples. MicrobiomeAnalyst uses 4 reads in 20%.',
      '**Low-variance filter.** Leaves out the least variable 5 to 30% of the taxa by interquartile range (IQR), standard deviation (SD) or coefficient of variation (CV).',
      '**Scale.** Relative, CLR, rarefied, raw or absolute. The rarefied scale also applies to alpha diversity (except Faith’s PD). Differential methods prepare the data themselves.',
      '**Design formula.** It can hold covariates, a numeric variable of interest and a blocking factor (subject) for paired or repeated samples.',
      '**Filters on numbers.** A filter on a number keeps the samples without a value until you untick “Keep the samples without a value”.',
      'Every filter acts on all pages and is written into the methods text.',
    ],
    see: ['check', 'differential', 'workflow'],
  },
  {
    id: 'figures', cat: 'start', title: 'Figures: style, colours, export', menu: 'Figures', words: 'image picture png svg pdf jpeg tiff dpi resolution publication paper save plot chart 3D full screen colour-blind palette font tables sort hulls ellipse',
    lead: 'Every figure has a toolbar to change its look and to save it in the quality that a journal asks for.',
    steps: [
      'Press **Style** for text size, font, lines, points, legend and width. Press **Colours** for a palette, or a colour of your own for one series.',
      'Press **Export** and answer **Transparent background?**. Choose the format: **PDF** or **SVG** stays sharp at any size, **PNG** is an image for slides. Choose the width, for example one column, and for an image the resolution, for example 300 dpi. Then press **Download**.',
      'Press **Add to ZIP** to keep the figure for the analysis ZIP on Report & export.',
    ],
    points: [
      '**For a paper**, the two buttons at the top of Export give a ZIP with the figure as SVG and PNG, its caption and the methods text.',
      '**TSV** downloads the numbers behind the figure.',
      '**Full screen**, the button with four corners, makes the figure as large as the window. On phones and tablets, turn the device sideways.',
      '**Tables**: click the title of a column to sort. Click again to reverse, and a third time to restore the original order.',
    ],
    details: [
      '**Formats.** PNG, JPEG and WebP with a chosen resolution (dpi), SVG, and PDF as vectors, at the column widths of journals.',
      '**Style** covers label, axis and legend sizes, font, bold text, point size, line width, fill opacity, gridlines, legend position and width. **Colours** also sets the palette and the heatmap scales of the whole app. Both are remembered per figure, can be made the default for all figures, and are included in exports.',
      '**2D and 3D.** Ordinations (PCoA, NMDS, RPCA, db-RDA, trajectories, batch correction, meta-analysis, sample map) and networks can be switched between 2D and 3D. Drag a 3D plot to turn it, or use the arrow buttons; on a touch screen drag sideways. Exports keep the angle on the screen. A 3D plot helps you explore. For print, the 2D plot with its axes is easier to read exactly.',
      '**Group areas** on an ordination. Convex hulls enclose all samples of a group, so one outlier can stretch them. Fog clouds show the kernel density of a group, darker where it has more samples. Both need at least three samples. They are drawings, not tests: use PERMANOVA for the difference between groups ([[beta]]).',
      '**Sorting and ticking.** Numbers are sorted largest first, text from A to Z. Lists of checkboxes (covariates, sources, R packages, protected variables, contaminant flags, filter values) have “all” and “none”.',
    ],
    see: ['code', 'settings', 'session'],
  },
  {
    id: 'data-files', cat: 'start', title: 'See, preview and edit the data', menu: 'See and edit the data', words: 'change values correct typo spreadsheet view table preview add metadata column undo',
    lead: 'Look at the tables behind an analysis, before or after loading, and correct single values by hand.',
    steps: [
      'Before loading: press **Preview** on a featured study, a guided example or your own chosen files. The data that are open stay as they are.',
      'For the open data: open **See and edit what is in the files** on Load data, or **What is in the files** on Check data.',
      'Press **Edit the values**. Type, press Enter for the next row, or paste a block of cells from a spreadsheet.',
      'Press **Apply the changes**. From then on every analysis uses the changed data.',
    ],
    points: ['Report changes by hand when you publish. The methods text says how many values were changed.'],
    details: [
      'The preview and the page show the abundance table, the sample metadata and the taxonomy. Each table can be searched and downloaded as a tab-separated file that MADAME reads again.',
      'A new metadata field can be added. Values that do not fit are refused with a reason: abundances must be 0 or more, and read counts must be whole numbers.',
      'MADAME keeps a list of each changed cell with the value before, which you can download. **Put the original values back** undoes them all.',
    ],
    see: ['metadata', 'format-check', 'session'],
  },
  {
    id: 'session', cat: 'start', title: 'Save, reopen and recover an analysis', menu: 'Save and reopen', words: 'session file store backup load project resume continue tomorrow later next day autosave lost crash local copies switch several analyses',
    lead: 'A session file holds your whole analysis, so that you can continue later or on another computer.',
    steps: [
      'Open the **Session** menu at the top. The word below its name says whether your latest changes are saved.',
      'Press **Save session**. Your browser saves one `.madame.json` file. Nothing is uploaded.',
      'To continue, press **Open session** in the same menu and choose the file.',
    ],
    points: [
      '**When you open other data**, they take the place of the analysis that is open. If it has work that is not saved, MADAME asks first: save and continue, continue without saving, or cancel.',
      '**Local copies**, if you switch them on under **Local recovery settings**, bring your work back after a closed tab. They are off until you choose them.',
    ],
    details: [
      '**What a session file holds.** The data, edits by hand, every setting, the choices on each page, selections, taxon lists, notes and figure styles. Tables of results are left out unless you choose to add them; they are calculated again from the same data and settings. Use the file to share an analysis privately or to attach it to a paper.',
      '**Opening other data is safe.** The new data are read completely before anything is replaced, so a damaged file or a failed download changes nothing. Where the source can be read again, you can also open the data in a new tab.',
      '**Open analyses** in the Session menu lists every analysis that is open in this tab, six at most. One click switches, and each comes back with its own settings, selected taxa, branches, text, saved figures and page. The newest finished calculations stay, too. **Close** takes one out of the tab, and asks first if it has work that is not saved. **Restore** brings back the one that was open last. The list is kept in memory, so closing or reloading the tab ends it. If the tables are too large to be kept together, MADAME asks before an analysis with work that is not saved leaves the list. One without such work leaves it without a question.',
      '**Recent analyses** and **Local recovery settings.** If you switch it on, MADAME saves a copy of your analysis in this browser while you work, and offers it on the home page when you come back. You decide how long copies are kept, and can delete one or all of them. Anyone who uses this browser profile may be able to open them, and the browser may clear them at any time. So save a session file of work that matters.',
    ],
    see: ['share', 'code', 'privacy'],
  },
  {
    id: 'share', cat: 'start', title: 'Share an analysis', words: 'link send colleague snapshot collaborate url QR',
    lead: 'Send your settings, or the whole analysis, to a colleague.',
    steps: [
      'Press **Share** at the top.',
      'Choose **Settings link** to share the settings only. Nothing is uploaded. Press **Copy** and send the link.',
      'Choose **Full snapshot** to share your own data too. Confirm that you are allowed to share them, then press **Create snapshot link**.',
    ],
    points: ['To share privately, without a server, send a session file instead ([[session]]).'],
    details: [
      '**Settings link.** It is for data that were not changed. Public data are loaded again from their source, and the page says whether they are identical to yours. A recipient of a link about your own files must load the same files. After editing data or metadata, save a session to keep those changes. Anyone who has the link can read what is in it: the settings, the name of the dataset, filters, names of lists and the IDs of samples that you left out.',
      '**Full snapshot.** It uploads your own dataset with your permission. It is stored on the MADAME server for a limited time, and anyone with the link can see the data. Data of repositories and featured studies get no snapshot.',
      '**When a source has changed.** A shared link loads public data again and compares the checksum. If the data differ from those of the sender, a warning stays with the dataset.',
    ],
    see: ['session', 'privacy', 'public'],
  },
  {
    id: 'privacy', cat: 'start', title: 'Privacy: what leaves your browser', menu: 'Privacy', words: 'GDPR upload uploaded online safe server confidential patient data security cookies stored cloud',
    lead: 'Files you load are read and analysed in this browser tab. They are not uploaded.',
    points: [
      '**Your data leave the browser only when you ask for it**: with a request to the API, a snapshot link, the optional R packages, or “Open in NORMA”, “Open in Arena3D” and iTOL.',
      '**Your files are not stored**, unless you switch on local copies ([[session]]). These stay in this browser until their time is over or you delete them.',
      '**Public data** come from their source when you ask for them. These services see your internet address and what you ask for, as with any website, but nothing of your own data.',
    ],
    details: [
      '**What each choice sends.** The **API** gets the table you send. A **snapshot** is stored on the MADAME server for a limited time, only for your own data. The optional **R backend** (ANCOM-BC2, MaAsLin 3, LinDA, ALDEx2) gets the table for the calculation. R itself sees replaced names only. The server keeps the table until the job has ended, and the results for one hour. **NORMA, Arena3D and iTOL** get the network or tree that you open there.',
      '**Where public data come from.** MGnify and ENA (EMBL-EBI), GitHub for featured studies, curatedMetagenomicData, BugSigDB and microbial traits, and Europe PMC (EMBL-EBI) for titles of publications.',
      '**What goes through the MADAME server.** Words that you search for at MGnify and Qiita, and requests for a profile of curatedMetagenomicData. So these services do not see your address.',
      'Heavy computations run in Web Workers on your own computer. The page **Data sources & licences** lists every service.',
    ],
    see: ['share', 'session', 'api'],
  },

  // ---------------- your files ----------------
  {
    id: 'files', cat: 'files', title: 'Which files do I need?', words: 'input formats upload accepted required start import',
    lead: 'Only the abundance table is required. Everything else adds more analyses.',
    points: [
      '**To see who is there**: an abundance table ([[format-table]]).',
      '**To compare groups, or to predict one**: also the sample metadata ([[format-metadata]]).',
      '**To work at genus level or above**: also a taxonomy file, unless the table holds the lineages ([[format-taxonomy]]).',
      '**For UniFrac and Faith’s phylogenetic diversity**: also a tree ([[format-tree]]).',
      '**From a program**: see [[format-qiime2]], [[format-dada2]], [[format-metaphlan]] or [[format-kraken]].',
      '**For viruses, genomes, strains, functions or resistance genes**: see the category Files for special analyses.',
    ],
    details: [
      'MADAME starts from processed tables. Raw reads (FASTQ) are not accepted: process them first with QIIME 2, DADA2, MetaPhlAn, Kraken or MGnify.',
      'You can add metadata later without loading the table again.',
    ],
    see: ['data', 'format-check', 'examples'],
  },
  {
    id: 'format-table', cat: 'files', under: 'Basic files', title: 'Abundance table', words: 'OTU ASV feature counts TSV CSV Excel spreadsheet upload mothur shared matrix percentages relative',
    lead: 'The table that every analysis starts from: how much of each taxon is in each sample.',
    need: [
      'Taxa (or ASVs, OTUs, genomes, functions) as rows and samples as columns.',
      'The ID of each row in the first column. A column named `taxonomy` is optional.',
      'In every other cell a number of 0 or more. Write 0 where a taxon was not detected, not a blank or NA.',
      'A file in TSV, CSV or BIOM format. Save an Excel sheet as CSV first.',
    ],
    steps: [
      'On Load data, choose the file under **Abundance table**.',
      'Look at **The values are**: read counts, proportions, signal intensities or absolute abundances. Correct it when MADAME guessed wrong.',
      'If your samples are rows, tick **Samples are in rows**.',
      'Press **Load data**.',
    ],
    details: [
      '**Lineages.** The column with the lineage can be named `taxonomy`, `Taxon`, `lineage` or `Consensus Lineage`. The IDs themselves can also be lineages. Taxonomy can also be given as one column per rank (Kingdom to Species) beside the counts. Taxonomy ID columns, and a row or column named Total that holds the sum of the others, are left out; the dataset note lists them.',
      '**Separators.** Tab, comma or semicolon, with or without quotes around the cells. Use a dot as the decimal separator. Decimal commas are understood only in semicolon separated files, as saved by a spreadsheet in many European countries.',
      '**What the values are.** Signal intensities come from microarrays such as HITChip or from mass spectrometry; absolute abundances are cells, copies or mass per amount of sample. MADAME proposes counts for whole numbers and proportions for fractions. Whole numbers can also be percentages or intensities, so check it. Only read counts allow the methods that model counts (ALDEx2-like, LinDA-like, rarefaction, SparCC, the R packages). See [[faq-counts]].',
      '**Samples as rows.** Tables such as the DADA2 `seqtab` are detected and turned when the column names are sequences or lineages.',
      '**Size.** Up to 200 MB. Tables above 20 million cells (for example 20,000 features × 1,000 samples) are reduced on loading, which is optional: features seen in only one sample, and those beyond the 20,000 most abundant, are removed. The dataset note records how many, and what share of the reads they held.',
      '**mothur.** The `.shared` table is read as it is if it holds one level (label): give the file the extension `.tsv`.',
      '**QIIME 2 bar plots.** In a `level-N.csv` of the taxonomy bar plots, the metadata columns beside the taxa are left out, and the dataset note says so.',
    ],
    see: ['format-metadata', 'format-check', 'faq-size'],
  },
  {
    id: 'format-metadata', cat: 'files', under: 'Basic files', title: 'Sample metadata', words: 'mapping file groups variables clinical data sheet design subject time batch sample names IDs do not match mismatch differ upload message says',
    lead: 'The table that says which group, person or batch each sample belongs to. Every comparison of groups needs it.',
    need: [
      'One row per sample, and one column per variable.',
      'The sample names in the first column, written exactly as in the abundance table, with the same capitals, spaces and signs.',
      'For repeated samples, a column for the subject and one for the time.',
    ],
    steps: ['On Load data, choose the file under **Sample metadata**, together with the table or later.', 'Press **Load data**, or the button that adds the metadata to the current data. The groups can then be chosen under **Compare** in Settings.'],
    points: [
      '**If the sample names do not match**, the message beside the file shows names from both files. Look for capitals (`s1` and `S1`), a dot in place of a hyphen, or something added to the name, such as `_R1`. Correct the names in one of the two files and choose it again.',
      '**If only some names match**, you can load the data, and the message lists the others. Samples without metadata are left out of comparisons.',
    ],
    details: [
      '**Sample names.** The sample ID is the column named `sample-id`, `sampleid`, `#SampleID`, `sample`, `sample_name` or `id`, otherwise the first column.',
      '**Types.** Each column becomes a variable; numeric columns are detected automatically. A QIIME 2 `#q2:types` row is ignored. A row with more cells than the header is reported as an error, because its values would end up under the wrong names.',
      '**Useful columns.** Subject and time for longitudinal analyses, batch or study for batch correction, and the sample type (blank, mock) for contamination checks.',
    ],
    see: ['metadata', 'check', 'format-table'],
  },
  {
    id: 'format-taxonomy', tools: ['silva', 'gtdb', 'unite', 'pr2'], cat: 'files', under: 'Basic files', title: 'Taxonomy file', words: 'lineage classification SILVA Greengenes GTDB RDP SINTAX ranks',
    lead: 'The lineage of each row of the table, from kingdom to species. You need it only when the table does not hold the lineages.',
    need: ['One row per feature, with the IDs of the abundance table.', 'The whole lineage in one column, or one column per rank.'],
    steps: ['On Load data, open **More files (optional)** and choose the file under **Taxonomy**.'],
    details: [
      '**Files that are read.** QIIME 2 `taxonomy.tsv` (Feature ID, Taxon, Confidence), the output of SINTAX or of the RDP classifier, or one column per rank (`Kingdom`/`Domain`, `Phylum`/`Division`, `Class`, `Order`, `Family`, `Genus`, `Species`).',
      '**Lineages that are read.** SILVA (`D_0__` and `d__` prefixes), Greengenes and Greengenes2, GTDB, UNITE (ITS), PR2 (18S), MetaPhlAn, MGnify, mothur and plain semicolon lists are all parsed into seven ranks.',
      '**Names that say nothing** (NA, uncultured, unidentified, metagenome, Incertae sedis placeholders) are treated as missing. The feature is then reported as “unclassified”, followed by the name of the rank above.',
    ],
    see: ['format-table', 'marker', 'format-dada2'],
  },
  {
    id: 'format-tree', cat: 'files', under: 'Basic files', title: 'Phylogenetic tree', words: 'phylogeny Newick nwk UniFrac Faith rooted FastTree IQ-TREE',
    lead: 'A tree of the features. It enables UniFrac distances and Faith’s phylogenetic diversity.',
    need: ['A rooted tree in Newick format. The names at its tips are the feature IDs of the table.'],
    steps: ['On Load data, open **More files (optional)** and choose the file under **Phylogenetic tree**.'],
    details: [
      'The tree can come from the QIIME 2 `rooted-tree`, FastTree or IQ-TREE.',
      'Underscores and spaces in the names are treated alike. Tips without a feature are pruned. Without a tree, a taxonomy-based tree is used where a tree is needed.',
    ],
    see: ['beta', 'format-qiime2', 'diversity'],
  },
  {
    id: 'format-check', cat: 'files', under: 'Basic files', title: 'What happens with a wrong file', menu: 'A wrong file', words: 'error message refused rejected not accepted zip gz xlsx Excel fastq extension problem upload fails',
    lead: 'Every file is checked before it is read. A file that does not fit is not loaded, and the data already open stay as they are.',
    steps: [
      'Read the message beside the button. It names the file, says what is wrong and what to do.',
      'Press the question mark beside the button to see the rule and an example of the right file.',
      'Correct the file and choose it again. Save an Excel sheet as CSV first, and unpack a compressed file.',
    ],
    points: ['If the message says that the sample names do not match, see [[format-metadata]].'],
    details: [
      'The extension, the size and the contents are checked.',
      '**Tables and metadata**: `.tsv`, `.csv`, `.txt` or `.tab`. An abundance table can also be BIOM 1.0 or 2.1 (`.biom`, `.json`), or the ZIP file that Qiita gives for a table. The sample information of Qiita can also be opened as its ZIP file.',
      '**Trees**: Newick (`.nwk`, `.newick`, `.tree`, `.tre`, `.treefile`, `.txt`). **Sequences**: FASTA (`.fasta`, `.fa`, `.fna`, `.fas`, `.txt`). **Sessions**: the `.madame.json` file that Save session writes.',
      '**Not accepted**: spreadsheets, `.qza` and other archives (except those of Qiita and rrnDB), compressed files, raw reads (FASTQ), images, PDF and web pages saved under another name.',
      '**Several files at once**: the correct ones are loaded, and every other one is listed with its own message.',
    ],
    see: ['files', 'format-table', 'format-qiime2'],
  },
  {
    id: 'format-qiime2', was: ['format-biom'], tools: ['qiime2'], cat: 'files', under: 'From a pipeline', title: 'QIIME 2 and BIOM', words: 'qza artifact export biom HDF5 JSON Qiita archive convert',
    lead: 'QIIME 2 keeps its results in archives (`.qza`). Export them once, then load the files. BIOM files are read directly.',
    steps: [
      'Run the commands below. They write `feature-table.biom`, `taxonomy.tsv` and `tree.nwk`.',
      'On Load data, choose the `.biom` file under **Abundance table**, and your metadata under **Sample metadata**.',
      'Open **More files (optional)** for the taxonomy and the tree.',
    ],
    commands: `qiime tools export --input-path table.qza --output-path out          # feature-table.biom
qiime tools export --input-path taxonomy.qza --output-path out             # taxonomy.tsv
qiime tools export --input-path rooted-tree.qza --output-path out          # tree.nwk
biom convert -i table.biom -o table.json --to-json                         # only if a BIOM file is refused`,
    details: [
      'The feature table can be loaded as BIOM or TSV. The Confidence column of `taxonomy.tsv` enables the confidence filter on Marker genes.',
      '**BIOM 1.0** (JSON) is read directly, including taxonomy stored as observation metadata. **BIOM 2.1** (HDF5), as QIIME 2 and Qiita write it, is read as well. If a file is refused, convert it to JSON with the last command.',
    ],
    see: ['format-taxonomy', 'format-tree', 'public-qiita'],
  },
  {
    id: 'format-dada2', tools: ['dada2', 'pr2'], cat: 'files', under: 'From a pipeline', title: 'DADA2', words: 'R seqtab assignTaxonomy ASV sequence table',
    lead: 'Save the sequence table and the taxonomy from R, then load the two files.',
    steps: [
      'Run the two lines below in R.',
      'On Load data, choose `seqtab.tsv` under **Abundance table**. MADAME sees that the samples are rows.',
      'Open **More files (optional)** and choose `taxonomy.tsv`.',
    ],
    commands: `write.table(seqtab.nochim, "seqtab.tsv", sep = "\\t", quote = FALSE, col.names = NA)  # samples × ASVs
write.table(taxa, "taxonomy.tsv", sep = "\\t", quote = FALSE, col.names = NA)  # ASV × ranks`,
    details: [
      'ASVs named by their sequence are renamed to the MD5 of the sequence, as QIIME 2 does. So DADA2 and QIIME 2 tables of the same primers match. The sequences are kept and can be downloaded as FASTA from Marker genes.',
      'The taxonomy from `assignTaxonomy` / `addSpecies` has one column per rank (Kingdom to Species), which MADAME reads directly. PR2 columns (Domain, Supergroup, Division, Subdivision, Class and so on) are mapped to seven ranks.',
    ],
    see: ['format-taxonomy', 'marker', 'format-table'],
  },
  {
    id: 'format-metaphlan', tools: ['metaphlan'], cat: 'files', under: 'From a pipeline', title: 'MetaPhlAn', words: 'shotgun metagenome profile merged bioBakery',
    lead: 'Load the merged table of all samples, not the profile of one sample.',
    steps: ['Join the profiles with the command below.', 'On Load data, choose the merged file under **Abundance table**. The lineages are in the table, so no taxonomy file is needed.'],
    commands: 'merge_metaphlan_tables.py profiles/*.txt > merged_abundance_table.txt',
    details: ['The merged table has `clade_name` lineages such as `k__Bacteria|p__Firmicutes|…|s__Faecalibacterium_prausnitzii`. MADAME keeps the deepest complete level (species, otherwise genus) and treats the values as relative abundances.'],
    see: ['format-functions', 'format-strains', 'faq-counts'],
  },
  {
    id: 'format-kraken', tools: ['kraken2', 'bracken'], cat: 'files', under: 'From a pipeline', title: 'Kraken 2 and Bracken', words: 'shotgun metagenome report mpa KrakenTools',
    lead: 'Combine the reports of your samples into one table, then load it.',
    steps: ['Run one of the commands below. The first one keeps the lineages.', 'On Load data, choose the result under **Abundance table**.', 'A combined Bracken table has no lineages. To work at genus or family level, add a taxonomy file under **More files (optional)**.'],
    commands: `kraken-biom reports/*.bracken.report --fmt json -o kraken.biom.json
combine_bracken_outputs.py --files *.bracken -o bracken_combined.tsv           # no lineages`,
    details: [
      '**Combined Bracken table.** The read counts (`_num` columns) are used as counts. The fractions, taxonomy IDs and level are left out.',
      '**MetaPhlAn style.** A combined table from `combine_mpa.py` of KrakenTools, or from `--use-mpa-style`, is read directly: its species rows are used, as read counts.',
    ],
    see: ['format-table', 'format-taxonomy', 'format-qiime2'],
  },
  {
    id: 'format-marker', cat: 'files', under: 'From a pipeline', title: 'Sequences (FASTA)', words: 'representative sequences dna-sequences fasta ASV rep-seqs',
    lead: 'The sequences of your ASVs or OTUs. They are optional, and are used on the page Marker genes.',
    need: ['A FASTA file, for example `dna-sequences.fasta` of QIIME 2. The name after each `>` is the ID in the loaded table.'],
    steps: ['Load the abundance table first.', 'On Marker genes, press **Attach sequences (FASTA)** and choose the file.'],
    details: ['IDs may be MD5 hashes or the sequences themselves. Sequences are kept with the data and can be downloaded for the features that pass the filters.'],
    see: ['marker', 'format-dada2', 'format-qiime2'],
  },

  // ---------------- files for special analyses ----------------
  {
    id: 'format-functions', tools: ['humann', 'picrust2'], cat: 'special', title: 'Functions: HUMAnN and PICRUSt2', menu: 'Functions', words: 'pathway gene families KEGG KO EC MetaCyc pathabundance functional profile',
    lead: 'A table of pathways or gene families. It is loaded like an abundance table.',
    steps: ['Join the samples with the commands below. PICRUSt2 writes `.gz` files: unpack them first.', 'On Load data, choose the file under **Abundance table**.', 'Open **Functional profiles** under Advanced analyses.'],
    commands: `humann_join_tables -i humann_out -o pathabundance.tsv --file_name pathabundance
humann_renorm_table -i pathabundance.tsv -o pathabundance_relab.tsv -u relab   # optional`,
    details: [
      '**HUMAnN**: a joined `pathabundance` or `genefamilies` table (first header `# Pathway` or `# Gene Family`). Stratified rows such as `PWY-5100|g__Bacteroides.s__Bacteroides_vulgatus` become the contributions of each taxon, shown on Functional profiles.',
      '**PICRUSt2**: `path_abun_unstrat.tsv` or `pred_metagenome_unstrat.tsv` (KO, EC) with a first column `pathway` or `function`, and the long `pred_metagenome_contrib.tsv` (sample, function, taxon, taxon_function_abun) for contributions. EC numbers are grouped into their classes.',
    ],
    see: ['functions', 'format-metaphlan', 'format-table'],
  },
  {
    id: 'format-virome', tools: ['genomad', 'checkv', 'iphop', 'bacphlip', 'vcontact2'], cat: 'special', title: 'Viral annotations', menu: 'Viruses', words: 'virus phage vOTU geNomad CheckV iPHoP BACPHLIP PhaTYP vConTACT2 virome contigs',
    lead: 'Files that say what each viral contig is. They turn a table of vOTUs (viral species) into an analysis of the virome.',
    need: ['A vOTU abundance table, for example from CoverM in `contig` mode.', 'One or more of the annotation files below. Their IDs match the contig names of the table.'],
    steps: ['On Load data, choose the table under **Abundance table**.', 'Open **More files (optional)** and add the annotation files, one or several at a time.', 'Open **Virome** under Advanced analyses.'],
    details: [
      '**geNomad** `*_virus_summary.tsv`: ICTV taxonomy. **CheckV** `quality_summary.tsv`: completeness, contamination, MIUViG quality, provirus. **iPHoP** `Host_prediction_to_genus_*.csv`: hosts. **BACPHLIP** or **PhaTYP**: lifestyle. **vConTACT2**: viral clusters.',
    ],
    see: ['virome', 'format-mapping', 'format-mags'],
  },
  {
    id: 'format-strains', tools: ['strainphlan', 'instrain'], cat: 'special', title: 'Strain comparisons', menu: 'Strains', words: 'StrainPhlAn inStrain popANI nGD transmission distance',
    lead: 'Files that say how similar the strains of a species are in each pair of samples.',
    need: [
      'One of these: StrainPhlAn trees, one per species; an inStrain comparison; or your own table of pairs.',
      'Metadata with the person of each sample, and a family, household or donor pair for people who are related.',
    ],
    steps: ['Load the abundance table and the metadata.', 'Open **Strain sharing** under Advanced analyses and add the files there.'],
    commands: `strainphlan -s consensus_markers/*.json.bz2 --clade s__Bifidobacterium_longum -o out --phylophlan_mode accurate
inStrain compare -i sample1.IS sample2.IS sample3.IS -s genomes.stb -o compare.IS   # output/compare.IS_genomeWide_compare.tsv`,
    details: [
      '**StrainPhlAn**: one Newick tree per species-level genome bin (SGB), for example `RAxML_bestTree.t__SGB17248.StrainPhlAn4.tre`. The tips are sample names. MADAME computes normalised phylogenetic distances from it.',
      '**inStrain**: `genomeWide_compare.tsv`, with the popANI of each genome and pair of samples. Pairs with less than half the genome compared are skipped.',
      '**Your own table**: species, sample1, sample2 and a distance or ANI column.',
      '**Relationships.** A subject field marks samples of the same person. A family, household or donor-pair field marks different people who are related.',
    ],
    see: ['strains', 'format-metadata', 'format-metaphlan'],
  },
  {
    id: 'format-resistome', tools: ['card', 'amrfinder', 'genomad'], cat: 'special', title: 'Resistance genes', menu: 'Resistance genes', words: 'resistome antibiotic antimicrobial AMR ARG RGI CARD AMRFinderPlus plasmid',
    lead: 'Files that say which antibiotic resistance genes were found in each sample or genome.',
    need: ['One file per sample or per genome, with its ID in the file name, for example `S1_rgi.txt`. One table of genes × samples also works.'],
    steps: ['Load the abundance table of the same samples.', 'Open **Resistome** under Advanced analyses and add the files there, several at once.'],
    commands: `rgi main -i contigs.fa -o sample01_rgi -t contig --clean
rgi bwt -1 R1.fq.gz -2 R2.fq.gz -a kma -o sample01   # sample01.gene_mapping_data.txt
amrfinder -n contigs.fa --plus --name sample01 -o sample01_amrfinder.tsv`,
    details: [
      '**RGI** (CARD): main output from contigs, proteins or MAGs. Perfect and Strict hits are used. **RGI bwt**: `gene_mapping_data.txt` from reads, with the read counts per gene.',
      '**AMRFinderPlus**: AMR elements only. With `--name`, one combined file is enough.',
      '**Genes × samples**: any table with a `class` column and an optional `mechanism` column. You can make one from ARGs-OAP or ShortBRED results by adding the class. The sample columns carry the names of the loaded samples; other columns, such as gene length, are left out and listed.',
      '**Plasmids.** Add geNomad `plasmid_summary.tsv` for the same assemblies to flag genes on plasmids.',
      '**Genomes.** First add the files about your genomes on [[mags]]. A resistance file named after a genome then belongs to it, and its genes are weighted by the abundance of that genome in every sample.',
    ],
    see: ['resistome', 'format-mags', 'integration'],
  },
  {
    id: 'format-crispr', feature: 'crispr', tools: ['minced', 'cctyper', 'propagate'], cat: 'special', title: 'CRISPR arrays, spacers and proviruses', menu: 'CRISPR arrays',
    lead: 'Files that say which CRISPR arrays and proviruses were found in the contigs.',
    steps: ['Open **CRISPR & proviruses** under Advanced analyses and add the files there, several at once.'],
    commands: `minced -minNR 3 assembly.fa minced.txt
cctyper assembly.fa cctyper_out            # crisprs_all.tab, cas_operons.tab, spacers/*.fa`,
    details: [
      '**MinCED** text output (arrays, repeats, spacers); **CRISPRCasTyper** `crisprs_all.tab` (arrays with predicted subtype) and `cas_operons.tab` (Cas operons and subtype); spacers as FASTA (headers name the array and the spacer index, e.g. `contig_12_CRISPR1_3`) or as a table with array, contig and spacer columns; a contig-to-genome table (MetaBAT / DAS Tool `contig2bin`) so arrays are assigned to MAGs; a **GTDB-Tk** summary to name the host genomes; a vOTU FASTA for spacer matching; and **PropagAtE** output for prophage activity.',
      'Arrays assembled per sample can carry the sample in a `sample` column or as a `sample|contig` prefix; they then enable the spacer-sharing view.',
    ],
    see: ['crispr', 'format-virome', 'format-mags'],
  },
  {
    id: 'format-mapping', tools: ['coverm', 'quast'], cat: 'special', title: 'Read mapping and assembly', menu: 'Mapping and assembly', words: 'CoverM coverage breadth BAM flagstat MultiQC QUAST N50 RPKM TPM',
    lead: 'Files that say how much of each genome the reads cover, how many reads mapped, and how good the assembly is.',
    steps: ['Load the CoverM table as the abundance table on Load data. It can hold the coverage too.', 'Or load any table first, and add the other files on **Read mapping** under Check data.'],
    commands: 'coverm contig -b mapped/*.bam -m count covered_fraction length -o coverm.tsv',
    details: [
      '**CoverM** output with breadth of coverage enables the detection filter: a feature counts as present only when enough of its length is covered. For read-count tables it also enables length normalisation. Mean coverage, RPKM and TPM are already divided by the length. While the normalisation is on, a feature without a known length is left out.',
      '**Mapping rates**: a table with sample, total and mapped reads, your own or from MultiQC (`multiqc_samtools_flagstat.txt` or the general statistics). **Assembly**: QUAST `report.tsv`.',
    ],
    see: ['mapping', 'format-mags', 'format-virome'],
  },
  {
    id: 'format-mags', tools: ['checkm2', 'gtdb', 'drep', 'dram', 'coptr'], cat: 'special', title: 'Genomes from metagenomes (MAGs)', menu: 'Genomes (MAGs)', words: 'genome-resolved metagenomics bins CheckM2 GTDB-Tk dRep DRAM CoPTR iRep growth',
    lead: 'Files about the genomes that you assembled: quality, taxonomy, functions and growth.',
    need: ['A table of genomes × samples, for example from CoverM in `genome` mode.', 'One or more of the files below. The genome names are those of the table.'],
    steps: ['On Load data, choose the genome table under **Abundance table**.', 'Open **MAGs** under Advanced analyses and add the other files there.'],
    commands: 'coverm genome -b mapped/*.bam --genome-fasta-directory mags/ -m count covered_fraction length --min-covered-fraction 0 -o genomes.tsv',
    details: [
      '**CheckM2** `quality_report.tsv` (or CheckM): quality. **GTDB-Tk** summary: taxonomy and novelty. **dRep** cluster tables: which genomes are the same species. **DRAM** `product.tsv` or any genome × function table: what they can do. **CoPTR** (log2 PTR) or **iRep**: growth rates.',
      'Genome IDs are matched without FASTA extensions. A growth table is recognised by `ptr`, `irep` or `growth` in its file name or first column name.',
    ],
    see: ['mags', 'format-mapping', 'format-resistome'],
  },
  {
    id: 'format-omics', cat: 'special', title: 'A second omics table', menu: 'Second omics table', words: 'multi-omics metabolomics metabolites proteins cytokines host genes transcripts clinical',
    lead: 'Any table of numbers measured on the same samples, such as metabolites, host genes, proteins, cytokines or clinical values.',
    need: ['At least five samples with the same IDs as in the loaded table.', 'Samples as rows or as columns. Leave a cell empty when nothing was measured.'],
    steps: ['Load the abundance table.', 'Open **Multi-omics** under Advanced analyses and add the second table there.'],
    details: ['Only the columns or rows with the ID of a loaded sample are read. A feature with a word in it (ND, <LOD), or with fewer than three values, is left out and listed.'],
    see: ['integration', 'format-metadata', 'format-functions'],
  },

  // ---------------- 1 load data ----------------
  {
    id: 'data', open: 'data', words: 'upload import open files start add metadata later replace CSV Excel TSV',
    lead: 'Choose where your data come from: your own files, a featured study, a public repository or a guided example.',
    need: ['For your own files: an abundance table. Nothing else is required ([[files]]).'],
    steps: [
      'Stay on the tab **Your files**.',
      'Choose a file under **Abundance table**, or drop it there.',
      'Choose a file under **Sample metadata** to compare groups. **More files (optional)** takes the taxonomy, a tree and viral annotations.',
      'Press **Load data**. Then go on with Check data.',
    ],
    points: ['**If a file is refused**, see [[format-check]]. **If the sample names do not match**, see [[format-metadata]].'],
    details: [
      'Files are checked as soon as you choose them, and a problem is shown next to the file.',
      'You can add metadata later without loading the table again. Your settings stay as they are.',
      'Genome, coverage and multi-omics files are added on their own pages: [[mags]], [[mapping]] and [[integration]].',
    ],
    see: ['files', 'format-check', 'examples'],
  },
  {
    id: 'examples', open: 'data/real', title: 'Try MADAME with example data', menu: 'Example data', words: 'example studies tutorials published studies demo sample data test try learn simulated guided featured',
    lead: 'Try MADAME without files of your own. A featured study is a published dataset. A guided example is simulated data, built to show one topic.',
    steps: [
      'On Load data, open the tab **Featured studies** or **Guided examples**.',
      'Press **Preview** to see the tables first, if you like. The data that are open stay as they are.',
      'Press **Load this study**, or the button with the name of a page, such as Open Differential abundance. It loads the data and opens that page.',
    ],
    points: ['Guided examples hold simulated data. Do not report them as results.'],
    details: ['When you report a featured study, cite the original study that is shown on its card ([[faq-cite]]).'],
    see: ['data', 'public', 'data-files'],
  },
  {
    id: 'public', tools: ['mgnify', 'curated', 'qiita'], open: 'public', words: 'published studies repository database download accession search GMrepo SRAscout',
    lead: 'Find published microbiome studies and analyse them as if they were your own files.',
    steps: [
      'On Load data, open the tab **Search repositories**.',
      'Choose a repository: [[public-mgnify]] (all biomes), [[public-curated]] (human shotgun studies) or [[public-qiita]] (amplicon studies with detailed sample information).',
      'Look at the sample metadata before you load a study: a comparison needs a field that defines groups.',
    ],
    details: [
      'MADAME keeps no copies of public data. It reads them from their source when you ask, and records the source, accession, date, version and a checksum with the data.',
      '**MGnify** and **curatedMetagenomicData** can be searched and analysed directly. **Qiita** can be searched here; you download the files there and open them in MADAME. **GMrepo** and **SRAscout** are linked. If one of them does not answer, everything else still works.',
      'A loaded study becomes the working dataset for every page, can be compared with your own data in [[meta]], and is downloaded again when someone opens your share link.',
      '**When a source has changed.** A shared link loads the data again and compares the checksum. If they differ from those of the sender, a warning stays with the dataset ([[share]]).',
    ],
    see: ['meta', 'examples', 'privacy'],
  },
  {
    id: 'public-mgnify', tools: ['mgnify'], open: 'public', title: 'Studies from MGnify', menu: 'MGnify', words: 'EBI ENA EMBL-EBI accession MGYS biome raw reads',
    lead: 'MGnify (EMBL-EBI) has analysed studies of all biomes, from the human gut to the ocean.',
    steps: [
      'Type words or an accession under **Keywords or accession**, or choose a topic. Narrow it by **Biome** and **Sequencing**.',
      'Press **Search MGnify**. For each study, MADAME looks up whether it is ready to analyse.',
      'Open a study to see its metadata and all its tables. Then press **Load this study**.',
    ],
    read: ['**Ready to analyse** means that the study has a table of taxa, and that its sample metadata have a field that can define groups.'],
    details: [
      '**Ready to analyse, exactly.** The field has 2 to 12 values, at least two of them with three or more samples, among the first 100 samples.',
      '**Which table is loaded.** “Load this study” takes the table of the newest pipeline, for 16S/18S unless the title says that fungi were sequenced. Every other table can be loaded too.',
      '**No diagnosis in the metadata.** Many studies do not give the diagnosis to the archives. Load their table and add your own metadata table, with the run accessions as sample names.',
      '**Several kinds of sequencing.** Such a study says so in the field sequencing type. Compare within one kind.',
      '**Samples with a value.** One sentence under Sample metadata says how many of the samples that were read have an age, a sex, a BMI, a country and a disease. Fields with unusual names are not recognised.',
      'Six studies that are known to work are listed on the page. Studies that exist only as raw reads can be found on SRAscout, processed with QIIME 2 or MGnify, and opened as files.',
    ],
    see: ['public-curated', 'public-qiita', 'format-metadata'],
  },
  {
    id: 'public-curated', tools: ['curated'], open: 'public/curated', title: 'Studies from curatedMetagenomicData', menu: 'curatedMetagenomicData', words: 'human shotgun cohort MetaPhlAn Bioconductor rda combine',
    lead: 'Human metagenomes with species profiles from MetaPhlAn, and metadata that were put in order by hand. Several studies can be opened as one dataset.',
    steps: [
      'Open a ready set under **Sets that are known to work**, or filter the list by **Condition**, **Body site** and **Country**.',
      'Tick one study or several. Look at **Samples with a value** before you open them.',
      'Press **Open this study** or **Open together**.',
    ],
    details: [
      'Samples that occur in two studies are used once. Fields on genotype, family, population, place of living and travel are not loaded.',
      'The values are proportions, so methods that model read counts are not used ([[faq-counts]]).',
      '**Samples with a value** shows, for each chosen study, how many samples have an age, a sex, a BMI, a country and a disease, before anything is opened. A comparison that is adjusted for a field uses only the samples with a value for it.',
      'If the profiles cannot be passed on, download the official file (`.relative_abundance.rda`) and open it on the same page under “Open a file that you downloaded”.',
    ],
    see: ['ml-studies', 'meta', 'public-mgnify'],
  },
  {
    id: 'public-qiita', tools: ['qiita'], open: 'public/qiita', title: 'Studies from Qiita', menu: 'Qiita', words: 'amplicon 16S closed-reference BIOM sample information zip',
    lead: 'Amplicon studies with detailed sample information. You search here, download at Qiita, and open the files in MADAME.',
    steps: [
      'Type a word from the sample metadata, for example a disease, and press **Search Qiita**.',
      'Press **Open this study**. At Qiita, download the BIOM file of a closed-reference 16S table and the sample information.',
      'Drop both files on the page under **Download and open this study**. The ZIP files of Qiita are read as they are.',
    ],
    read: ['The number beside a study is the number of samples that mention your word.'],
    see: ['format-qiime2', 'public-mgnify', 'public-curated'],
  },

  // ---------------- 2 check data ----------------
  {
    id: 'check', open: 'check', words: 'data check quality control depth reads group sizes problems warnings rarefaction curves taxonomy browser missing NA outlier exclude sample',
    lead: 'See whether your data can be analysed, and what needs a look before you trust a result.',
    steps: [
      'Read the four values at the top: **Input quality**, **Study design**, **Samples retained** and **Metadata coverage**. A tick means that no issue or concern was found. Click one to see more.',
      'Read **Findings**: what could distort your comparison, the most important first. The button beside each one opens the page or the setting that deals with it ([[diagnostics]]).',
      'Look at **Reads per sample** and **Samples per group**.',
      'To leave out a sample, untick it under **Samples and metadata**.',
      'Use **Checks that depend on your experiment** if you have blanks, batches, marker genes, mapped reads or a measured load.',
    ],
    details: [
      '**What counts as “no value” in metadata.** Blank, NA, N/A, NaN, null, unknown, missing, not applicable, not collected, not provided, not available, not recorded and restricted access. Samples without a value stay in plots (in grey) and are left out of tests that use the field. “none” counts as a value, except for numbers and for the IDs of subjects.',
      '**Rarefaction curves** show whether the sequencing was deep enough to find most taxa. The **taxonomy browser** shows which taxa were found. **What is in the files** shows the tables before any filter ([[data-files]]).',
    ],
    see: ['diagnostics', 'complete-samples', 'metadata'],
  },
  {
    id: 'diagnostics', open: 'check', title: 'Warnings about the study design', menu: 'Warnings', words: 'study design checks and uncertainty confounding confounder caution batch depth imbalance orange unequal repeated subjects independence',
    lead: 'MADAME warns when something other than your groups could explain a difference. A warning is a reason to look, not an error.',
    means: [
      '**The groups share no value of a field**: for example, all patients come from one hospital and all controls from another. No test can then tell the hospital from the condition. This is the most serious warning.',
      '**The groups differ in a field**: for example, one batch holds most of one group. The batch may then cause the difference (a confounder).',
      '**Mean read depth differs**: one group was sequenced deeper. This alone can make taxa look different.',
      '**Few or uneven samples**: a group has fewer than six samples, or one group is more than three times larger.',
      '**Repeated IDs**: several samples come from one person, so they are not independent.',
    ],
    steps: [
      'Decide what the named field is: a possible cause, such as batch, centre or age, or a consequence of the condition.',
      'For a possible cause, put the field in the model beside the groups: [[adjust]] shows how. Or see what it changes on **Robustness**.',
      'For repeated samples, choose the field of the person under **Paired or repeated samples** in the same place.',
      'Do not adjust for a consequence of the condition, such as a symptom or a test result.',
    ],
    details: [
      '**The experimental unit.** For repeated subject IDs check the pairing, then choose a suitable block under Compare in Settings. A column name cannot establish independence.',
      '**When a concern is raised.** A smaller group below six samples, more than threefold size imbalance, a difference in read depth between the groups, and metadata with few values that do not overlap between the groups. Sparsity above 80% prompts a check of the filters. These thresholds guide review.',
      '**Read depth of the groups.** For read counts, Check data always shows the median and mean reads of the two groups that are compared, the ratio of the means, and whether depth goes along with the group (Welch t-test on log10 reads, one mean per subject when subjects repeat). MADAME asks for a review when the means differ by more than 1.5-fold, or by at least 1.1-fold with P below 0.01.',
      '**How much unequal depth matters.** In simulations of a sparse 16S table without any true difference and with 100 samples per group, a 1.35-fold difference in depth gave at least one call in 16% of the tables, and a twofold difference in 99%. In deeply sequenced tables, and with 10 samples per group, the effect was small, so many of these warnings will turn out to be harmless. The reverse also happens: when depth varies widely within the groups, a harmful difference can stay without a warning, so look at the depths as well.',
      '**What to do about unequal depth.** The scale “rarefied counts” changes the plots, not the test. Rarefy the table before loading it and compare the results. Tables of proportions have no read depth to compare.',
      '**When a field is named.** Its association with the groups has a strength of at least 0.1 (Cramér’s V for categories, the correlation of the ranks for numbers) and P is below 0.01. Repeated samples count once per subject. Each field is checked by itself, so with many fields one or two can be named by chance. Weaker imbalances can matter too.',
      '**What is not checked.** IDs, fields with more than 20 different words or dates (group dates into months or batches first), and fields that are missing in more than half of a group. Batches numbered 1, 2, 3 are treated as groups.',
    ],
    see: ['adjust', 'robustness', 'complete-samples'],
  },
  {
    id: 'complete-samples', open: 'check', title: 'How many samples can be analysed?', menu: 'Samples a model can use', words: 'missing values complete cases covariates coverage completeness left out',
    lead: 'A model can only use samples that have a value for each of its fields. This section shows how many are left before you adjust for a field.',
    steps: [
      'On Check data, go to **How many samples can be analysed?**',
      'Choose the fields that you want to adjust for. The page counts the samples that are left in each study or group.',
      'Press **Use in the comparison** to take the fields over. Nothing changes until then.',
    ],
    read: ['Every sample is counted once: left out by your filters, in a group that is not compared, without a value for a field, or used.'],
    see: ['diagnostics', 'metadata', 'differential'],
  },
  {
    id: 'metadata', open: 'metadata', words: 'harmonise rename groups missing values typo clean columns metadata quality',
    lead: 'Find missing values and different spellings of the same group, and correct them in a new field.',
    steps: [
      'Choose the field under **Choose a field to clean** and look at its blanks and its distinct values.',
      'Type a value that means “missing” under **Treat this value as missing**, and tick **Write every value in lower case** if only capitals differ.',
      'Correct single values in the table below. Then press the button that adds the new field. The original field stays.',
      'Choose the new field under **Compare** in Settings.',
    ],
    details: ['Review blanks and distinct values before filtering. Single cells can also be changed in the tables themselves ([[data-files]]).'],
    see: ['format-metadata', 'check', 'settings'],
  },
  {
    id: 'marker', tools: ['silva', 'unite', 'pr2', 'rrndb'], open: 'marker', words: '16S 18S ITS amplicon chloroplast mitochondria copy number rrnDB primers ASV fungi eukaryotes host DNA',
    lead: 'Clean up a table of 16S, 18S or ITS sequences, before you compare anything.',
    need: ['A table with taxonomy. MADAME recognises the marker from it.'],
    steps: [
      'Remove off-target reads: chloroplasts, mitochondria and unassigned features.',
      'If you have the Confidence column of QIIME 2, press **Add taxonomy.tsv** and set the lowest confidence that you accept.',
      'To correct for the number of 16S copies per genome, download the table of rrnDB and open it under **Correct for 16S copy number**.',
      'To find the same ASVs in another study with the same primers, use **Compare ASVs with another study**.',
    ],
    details: [
      '**Copy-number correction** uses the means of rrnDB. It is approximate: report results with and without it.',
      '**ITS and 18S tables** get a guidance card: the unidentified share at phylum, genus and species, ITS length variation (from attached sequences), UNITE species-hypothesis codes, and why no copy-number correction applies.',
      'ASVs are matched by their identifiers, which must be the sequences or their MD5 codes ([[format-dada2]]).',
    ],
    refs: { rrndb: 'rrnDB', copynumber: 'limits of copy-number correction', silva: 'SILVA', unite: 'UNITE', pr2: 'PR2' },
    see: ['format-marker', 'format-taxonomy', 'qc'],
  },
  {
    id: 'mapping', open: 'mapping', words: 'coverage breadth detection CoverM QUAST mapping rate assembly length normalisation',
    lead: 'For tables made by mapping reads to genomes or contigs: keep only what the reads really cover.',
    need: ['The covered fraction of each genome, or mapping and assembly statistics ([[format-mapping]]).'],
    steps: ['If the coverage is not in your table, press **Add a table**.', 'Above the figure, set how much of a genome must be covered before it counts as present. At first any coverage counts.', 'Look at the samples with few mapped reads.'],
    read: ['A few reads on a conserved region are not a detection. A genome that is really there is covered over much of its length.'],
    details: [
      'Common thresholds are 70 to 75% for viruses (vOTUs) and 50% for genomes. A feature whose coverage is unknown is kept.',
      'The page also offers reads per kb of length, mapping rates per sample and assembly statistics.',
    ],
    see: ['format-mapping', 'mags', 'virome'],
  },
  {
    id: 'qc', open: 'qc', words: 'decontam contaminant blank negative control mock DNA concentration low biomass kit',
    lead: 'Find taxa that probably come from the reagents or the laboratory, with the help of your blanks or DNA concentrations.',
    need: ['A metadata column that marks the blanks (negative controls), or one with the DNA concentration of each sample.'],
    steps: [
      'Choose the column under **Sample type** and say which samples are blanks and which are mock communities.',
      'Choose the column under **DNA concentration**, if it was measured.',
      'Look at the flagged taxa one by one under **Decide taxon by taxon**.',
      'Press the button that removes the flagged taxa. They then leave every analysis.',
    ],
    details: ['The scores follow decontam: the frequency method uses the DNA concentration, the prevalence method the blanks. With both, the two scores are combined (Fisher). A taxon is flagged below a score of 0.1, the default of decontam; you can change method and threshold.', 'Mock communities are compared with what they should hold. They are not used to find contaminants.'],
    refs: { decontam: 'decontam', fierer: 'low-biomass samples' },
    see: ['sources', 'batch', 'format-metadata'],
  },
  {
    id: 'batch', open: 'batch', words: 'batch effect MMUPHin ComBat run centre kit correction confounding technical',
    lead: 'Reduce differences that come from sequencing runs, kits, centres or studies, and keep the biology.',
    need: ['A metadata column that names the batch. Never use the variable that you want to test.'],
    steps: [
      'Choose the column under **Batch**.',
      'Tick the biological variables to protect, such as the group.',
      'Press **Estimate the correction** and compare the ordinations before and after.',
    ],
    read: ['The correction worked when the batches lie closer together and your groups are still apart.'],
    details: [
      'The method is that of MMUPHin: a correction of the mean and the spread of log relative abundances, in the style of ComBat. Zeros stay zeros, and a taxon that occurs in one batch only is not corrected.',
      '**Protect the groups or not?** If you protect them and they are unevenly spread over the batches, a later test can find too much. If you do not protect them, the correction can also remove a part of their difference.',
      'Corrected values are estimates, not read counts. A model with the batch beside the groups is the safer test. [[robustness]] shows what either does to your findings.',
    ],
    refs: { batchcaution: 'caution', mmuphin: 'MMUPHin', combat: 'ComBat' },
    see: ['diagnostics', 'robustness', 'meta'],
  },
  {
    id: 'absolute', open: 'absolute', words: 'quantitative load flow cytometry qPCR spike-in cells per gram QMP',
    lead: 'Turn proportions into amounts, when you know how many microbes each sample holds.',
    need: ['A numeric metadata column with the microbial load (cells or 16S copies per gram or mL, for example from flow cytometry or qPCR), or a spike-in of known amount.'],
    steps: [
      'Choose **Measured load** or **Spike-in**, then the column.',
      'Under **Divide by mass or volume**, choose a column if the load is per sample.',
      'Press **Use absolute abundances**.',
    ],
    read: ['The page shows the load of each group. A taxon can rise in proportion only because others fall. The comparison of the two scales (Wilcoxon tests, FDR) marks taxa that change only in proportion, only in amount, or in opposite directions.'],
    details: [
      '**Spike-in.** Load = (reads − spike reads) / spike reads × amount added. It is divided by the mass or volume if you give one. The spike is then removed from every page.',
      '**QMP rarefaction** is optional and needs read counts: every sample keeps the same number of reads per unit of load.',
      'The amount of a taxon is its proportion × the load of the sample. Composition then shows amounts. The tests on other pages still compare proportions.',
    ],
    refs: { qmp: 'quantitative microbiome profiling', spikein: 'spike-ins', flow: 'flow cytometry' },
    see: ['composition', 'faq-zeros', 'differential'],
  },

  // ---------------- 3 explore ----------------
  {
    id: 'composition', tools: ['krona'], open: 'composition', words: 'stacked bar plot heatmap Krona sunburst relative abundance top taxa',
    lead: 'See which taxa make up each sample, as bars, a heatmap or a wheel.',
    steps: [
      'Switch between **Samples** and **Group means** above the bars.',
      'Choose the scale: relative abundance, raw counts, rarefied counts or absolute abundance.',
      'Click a taxon to select it on every page.',
      'Open the tab **Krona sunburst** to walk through the taxonomy, from phylum to species.',
    ],
    read: ['Bars show shares. A taxon that looks larger may only have grown because another shrank. To test a difference, use [[differential]].'],
    details: [
      'CLR applies only to the heatmap, because signed values cannot be stacked. TSV downloads use the displayed values.',
      'Sample clustering uses Euclidean distance across retained taxa on the chosen heatmap scale.',
    ],
    refs: { krona: 'Krona' },
    see: ['core', 'differential', 'figures'],
  },
  {
    id: 'core', open: 'core', words: 'core microbiome prevalence neutral model Sloan UpSet shared taxa',
    lead: 'Find the taxa that most samples share, in all samples and in each group.',
    steps: ['On Composition, open the tab **Core microbiome**.', 'Choose in which share of the samples a taxon must occur, and above which abundance.', 'Look at the core of each group, and at the taxa that the groups share.'],
    read: ['The core depends on the thresholds and on sequencing depth, so report both. A taxon that is not in the core of a group can still be present there, in fewer samples or at a lower abundance.'],
    details: [
      '**Core by group.** Every group has its own core, worked out from its own samples. The UpSet view shows which core taxa the groups share.',
      '**Neutral community model** (Sloan et al. 2006, fitted as Burns et al. 2016): how often each taxon occurs compared with random dispersal from a common pool. Taxa above the prediction are more widespread than chance (selected or well dispersed). Taxa below are more restricted.',
    ],
    refs: { core: 'core microbiome' },
    see: ['composition', 'lists', 'taxon'],
  },
  {
    id: 'diversity', open: 'diversity', words: 'alpha diversity richness evenness Shannon Simpson Chao1 Pielou Faith observed breakaway rarefaction',
    lead: 'Alpha diversity says how rich and how even the community of one sample is. The other two tabs of the page compare samples with each other ([[beta]]) and with the metadata ([[drivers]]).',
    steps: [
      'Choose a measure above the plot, for example Shannon.',
      'Read the test between your groups, given with the plot.',
      'If the samples were sequenced to different depths, set the scale to “Rarefy to min. depth” under **Taxa** in Settings, or press **Estimate richness**.',
    ],
    read: [
      '**Observed** and **Chao1** count taxa. **Pielou** says how even they are. **Shannon** and **Simpson** mix both. **Faith’s PD** counts the branches of the tree.',
      'Richness depends on depth: more reads find more taxa.',
    ],
    details: [
      'Rarefied counts bring every sample to the same number of reads for alpha diversity. Faith’s PD uses all reads.',
      '**Estimates of total richness** include taxa that were not seen, with a test between groups. They follow the published method of breakaway but are computed by MADAME’s own code and can differ from the R package. In simulations their 95% intervals held the true value in about 80% of samples.',
    ],
    refs: { breakaway: 'breakaway' },
    see: ['beta', 'settings', 'glossary'],
  },
  {
    id: 'beta', open: 'beta', words: 'ordination PCoA NMDS PERMANOVA adonis PERMDISP Bray-Curtis Jaccard Aitchison UniFrac distance permutations p value RPCA biplot clustering community difference',
    lead: 'Beta diversity says how different two samples are. This page shows which samples are alike, and tests whether your groups separate.',
    steps: [
      'On Diversity, open the tab **Beta diversity**.',
      'Choose a distance. Bray–Curtis is a common start. UniFrac also uses the tree.',
      'Look at the map: samples that lie close together have similar communities.',
      'Read the result of PERMANOVA, given with the map, then the **Dispersion test (PERMDISP)**.',
    ],
    read: [
      '**PERMANOVA** tests whether the groups differ as whole communities. R² is the share of the variation that the groups explain.',
      '**PERMDISP** tests whether one group is more spread out than the other. If both tests are significant, the difference may reflect the spread rather than a shift.',
      'The map itself is not a test.',
    ],
    details: [
      '**Distances**: Bray–Curtis, Jaccard, Aitchison, UniFrac. **Maps**: PCoA or NMDS, with the Kruskal stress (below 0.1 good, above 0.2 poor). The 3D view computes a separate NMDS in three dimensions. Robust Aitchison PCA gives a biplot with the taxa behind the map. PERMANOVA can hold several terms and strata.',
      '**Number of permutations** (199, 999, 4999 or 9999). “Automatic” takes 999 permutations for the comparison of the groups and for a design formula (199 above 300 samples), and 499, 199 or 99 when every metadata field is tested, depending on the number of samples. The page always shows the number that was used.',
      '**The p-value** is (b + 1)/(m + 1), where b of the m permutations reach the observed F. So 999 permutations cannot give a p-value below 0.001. With few samples the number of different arrangements sets the limit instead: two groups of three samples can be divided in only 10 ways, so p can hardly fall below 0.1, however many permutations you choose. The page says so when this applies.',
      '**Repeating a result.** “Distance matrix (TSV)” saves all distances with full precision. “PERMANOVA table (TSV)” saves the degrees of freedom, sums of squares, R², F and p with the distance, permutations, seed, samples and blocks. The session keeps your choices. Other programs draw other permutations, so F and R² should agree with vegan, while p can differ slightly.',
    ],
    refs: { permanova: 'PERMANOVA', permdisp: 'PERMDISP', rpca: 'robust Aitchison PCA', unifrac: 'UniFrac' },
    see: ['drivers', 'groups', 'format-tree'],
  },
  {
    id: 'drivers', open: 'drivers', words: 'metadata association variance explained covariates ANOSIM MiRKAT dbRDA envfit confounders',
    lead: 'Find out which variables, such as age, batch or diet, go with the differences between the samples.',
    need: ['Sample metadata with more than the groups.'],
    steps: ['On Diversity, open the tab **Metadata associations**.', 'Look at **Variance explained by metadata**: each field is tested on its own.', 'To test the groups beside other fields, press **add a design formula**.'],
    read: ['A field with a large R² goes along with much of the variation. It can also be a confounder of your comparison ([[diagnostics]]).'],
    details: [
      '**ANOSIM** tests the groups on the ranks of the distances.',
      '**MiRKAT** (kernel association tests) tests an outcome against several distances at once, with covariates and an omnibus p.',
      '**Distance-based RDA** (db-RDA) is an ordination constrained by metadata.',
    ],
    refs: { anosim: 'ANOSIM', mirkat: 'MiRKAT', dbrda: 'distance-based RDA' },
    see: ['beta', 'diagnostics', 'metadata'],
  },
  {
    id: 'types', open: 'types', words: 'enterotype community state types clusters Dirichlet multinomial DMM',
    lead: 'Ask whether your samples fall into a few typical communities, such as enterotypes.',
    need: ['Read counts. Proportions do not work here.'],
    steps: ['Press **Fit community types** if the page does not start by itself.', 'Look at how many types fit best, and at the taxa that mark each one.', 'Press **Add the types to the metadata** to use them as groups.'],
    details: ['Dirichlet-multinomial mixtures group the samples. The page tries up to 5 types (you can choose 3 to 8) and takes the number with the lowest Laplace approximation. Click a point of the chart **How many community types?** to see another number.'],
    refs: { dmm: '' },
    see: ['beta', 'groups', 'faq-counts'],
  },
  {
    id: 'samples', open: 'samples', words: 'sample report compare two samples similar single patient',
    lead: 'Look at one sample in detail, and compare it with another or with all the rest.',
    steps: ['Choose **Sample A** and **Sample B**.', 'Look at the most abundant taxa of the first, and at what differs in the second.', 'See where both lie among all other samples.'],
    read: ['Differences are in percentage points of relative abundance. Bray–Curtis says how unlike the two samples are. The map cannot show that a difference is significant.'],
    see: ['taxon', 'composition', 'check'],
  },
  {
    id: 'taxon', open: 'taxon', words: 'single taxon genus species profile prevalence neighbours correlation',
    lead: 'Everything about one taxon: where it occurs, how much, whether it differs between the groups, and with whom it goes.',
    steps: ['Type a part of its name under **Search** and choose it.', 'Look at its abundance in every sample, and at the verdict of the methods.', 'Press **How robust is this finding?** to check it with other settings.'],
    details: ['The page also shows the lineage and the associations. External searches send the selected name to the chosen service.'],
    see: ['differential', 'network', 'robustness'],
  },

  // ---------------- 4 compare groups ----------------
  {
    id: 'differential', open: 'differential', words: 'DA significant taxa biomarkers volcano fold change p value adjusted FDR q value ALDEx2 LinDA Wilcoxon ANCOM-BC2 MaAsLin consensus votes DESeq2 what differs',
    lead: 'Find the taxa that are more or less abundant in one group than in the other.',
    need: ['Two groups in your metadata. With fewer than six samples in a group, MADAME warns you.'],
    steps: [
      'Check in the sentence under the title that the right groups are compared. Click them to change them.',
      'Read **Study design checks**. If it names a concern, press **Review concerns** to see what could mislead you.',
      'Look at the two lists: the taxa that are higher, and those that are lower. Click a taxon to select it. The bar at the foot of the page then leads to its details.',
      'Look at **How robust is each finding?** before you report one.',
      'To adjust for age or batch, or for paired samples, follow [[adjust]].',
    ],
    read: [
      'Four methods test every taxon. A taxon is listed when at least half of them, and at least two, agree on the direction. This vote is the **consensus** of the methods ([[faq-methods]]).',
      '**log2FC** is the size of the change: 1 means twice as much, −1 half as much.',
      '**Adjusted P** (FDR) below 0.05 means that at most about 5% of the taxa that a method lists are expected to be false.',
      'The list shows changes relative to the rest of the community. It does not show a cause.',
    ],
    details: [
      '**The methods.** CLR + Welch t, Wilcoxon, ALDEx2-like and LinDA-like run side by side, each validated against its R reference. Optional server runs of ANCOM-BC2, MaAsLin 3, LinDA and ALDEx2 join the consensus.',
      '**The voting rule.** A method votes “more” or “less” for a taxon when its adjusted P is below the FDR threshold. The direction is the one its test supports (for Wilcoxon the ranks, for ALDEx2 the mean CLR), which can differ from the sign of the ratio in its column. A taxon is a **finding** (a consensus hit) when three things hold: (1) enough votes: at least two methods and at least half of them; (2) more votes for this direction than against it; (3) the median log2 fold change of the methods points the same way.',
      '**Missing and conflicting votes.** A method without an estimate does not vote but still counts, so missing tests make a hit harder, not easier. Proportions allow two methods (CLR + Welch t and Wilcoxon), and both must agree. When enough methods find a taxon but contradict each other or the median, the table says “methods disagree” and the taxon is not a hit.',
      '**How good the rule is.** It was tested on its own: it is cautious when groups are comparable, but it does not correct for a batch, and it shows changes relative to the rest of the community. Consensus votes have no guaranteed FDR.',
      '**Columns.** **log2FC** is the median of the methods’ estimates. **Methods** counts the votes. **RRA q** is Robust Rank Aggregation: whether the taxon ranks near the top in every method (taxa with equal p-values share the largest rank of their tie, and a missing p-value ranks last). They answer different questions and are not combined into one p-value.',
      '**Agreement between methods** (under Figures, **Overlap**) counts which methods find the same taxa. Choose Higher or Lower to count only methods that see the change in that direction, or Conflicting for taxa that one method finds higher and another finds lower. A method without an estimate is marked with a dashed ring and is not counted as a no. Click a bar to select its taxa, then open them in the results table, in the prevalence chart, across studies or on the Robustness page.',
      '**Compare prevalence and abundance** shows, for each taxon, the share of samples of each group in which it is found, or its mean or median abundance. The distance between the two marks is not a test; names in bold are results of the test.',
      '**The consensus volcano** places each taxon at the smallest per-method FDR at which the voting rule would call it. This is a vote threshold, not a combined p-value. Taxa that the rule cannot call at any threshold are left out. Use a prespecified method for formal inference.',
      '**Download CLR uncertainty** gives pointwise 95% Welch intervals in log2 units and the fraction of single-sample omissions that preserve the direction. These intervals assume independent observations and do not adjust for multiple testing. They describe the CLR method only. Undefined Welch tests cannot vote.',
    ],
    refs: { aldex2: 'ALDEx2', linda: 'LinDA', rra: 'Robust Rank Aggregation', ancombc2: 'ANCOM-BC2', maaslin3: 'MaAsLin 3', nearing: 'method disagreement', upset: 'UpSet charts', wilson: 'intervals of a prevalence' },
    see: ['adjust', 'robustness', 'diagnostics'],
  },
  {
    id: 'adjust', open: 'differential', title: 'Adjust for age, batch or another field', menu: 'Adjust for other fields', words: 'compare two groups adjusted covariate covariates age sex BMI confounder control correct for design formula linear model paired repeated samples subject block centre hospital',
    lead: 'When your groups also differ in age, sex or batch, that difference can look like an effect of the condition. A model can take such fields into account.',
    need: ['Two groups, and a metadata column for each field. Samples without a value for a field are left out.'],
    steps: [
      'Under the title of the page, click the names of the groups. Settings opens at **Compare**.',
      'Under **Model**, choose **Design formula**.',
      'Tick the fields under **Adjust for**, for example age.',
      'If samples are paired, or one person gave several, choose the field of the pair or person under **Paired or repeated samples**.',
      'Look at the number of samples that are left. Then close Settings and read the results as before.',
    ],
    read: [
      'A taxon in the list now differs between the groups when the other fields are held equal.',
      'A taxon that has left the list may have followed the other field. Or fewer samples are left, and the evidence is weaker.',
    ],
    points: [
      'Adjust for a possible cause, such as age, batch or centre. Do not adjust for a consequence of the condition, such as a symptom.',
      'If all patients come from one batch and all controls from another, no model can separate the two.',
      'To see what each field changes, one at a time, use [[robustness]].',
    ],
    details: [
      '**The methods.** With read counts, four methods that can hold other fields test every taxon and vote: a CLR linear model, ALDEx2-glm-like, LinDA and a logistic model of whether the taxon is present. The last one is left out when you choose pairs or persons. With proportions, the CLR linear model decides alone, without a consensus.',
      '**A number instead of groups.** Under **Variable of interest** you can choose a number, such as BMI. The results then show the change per standard deviation.',
      '**Whole communities.** With a design formula, [[drivers]] also shows PERMANOVA for the groups beside the other fields.',
    ],
    see: ['complete-samples', 'diagnostics', 'faq-studies'],
  },
  {
    id: 'heattree', open: 'heattree', words: 'cladogram LEfSe LDA metacoder iTOL tree',
    lead: 'See the differences between two groups on the taxonomic tree, from phylum to genus.',
    steps: ['On Differential abundance, open the tab **Heat tree and cladogram**.', 'Choose **Heat tree**, **Cladogram** or **LEfSe scores**.', 'Press the export at the end of the page to open the tree in iTOL.'],
    read: ['A whole branch in one colour means that related taxa change together.', 'LEfSe does not correct for multiple testing. Treat its scores as exploratory.'],
    details: ['**LEfSe LDA scores**: Kruskal–Wallis on clades at every rank, then LDA effect sizes (abundances scaled to 10^6, 30 bootstraps).'],
    refs: { lefse: 'LEfSe' },
    see: ['differential', 'enrichment', 'groups'],
  },
  {
    id: 'groups', open: 'groups', words: 'three or more groups Kruskal-Wallis ANOVA pairwise post hoc indicator species IndVal interaction time',
    lead: 'Compare three or more groups, or the change of groups over time.',
    need: ['A metadata field with at least two groups of two or more samples.'],
    steps: [
      'Choose the field under **Groups from**.',
      '**Which taxa differ** tests every taxon across all groups and between each pair.',
      '**Indicator taxa** finds the taxa that mark each group.',
      '**Whole communities** tests which pairs of groups differ as a whole.',
      '**Over time** asks whether the groups change differently. Choose the subject and the time field.',
    ],
    details: [
      '**Which taxa differ**: Kruskal–Wallis per taxon on CLR values with BH correction, every pairwise Wilcoxon contrast, and a heatmap of group means. **Whole communities**: global plus pairwise PERMANOVA (BH-adjusted).',
      '**Group × time** compares per-subject CLR slopes against time between groups, which respects repeated measures without a mixed model. Subjects with samples in more than one group take no part.',
      '**Indicator species (IndVal.g)**: taxa specific to a group (A) and present in most of its samples (B), with permutation p and FDR; optionally for combinations of groups.',
    ],
    refs: { summary: 'summary measures', indval: 'indicator species', indicspecies: 'indicator species, permutation test' },
    see: ['differential', 'beta', 'longitudinal'],
  },
  {
    id: 'robustness', open: 'robustness', words: 'robustness analysis sensitivity covariates adjust confounders leave one study out filters refit trust reliable replicate',
    lead: 'Check whether each finding still holds with other methods, filters, metadata and studies.',
    need: ['A comparison of two groups with at least one finding.'],
    steps: [
      'Look at the list at the top. It says what can be checked with your data.',
      'To choose yourself, open **Advanced settings**. Tick the fields under **Adjust for, one at a time**, but not those that are a result of the condition. If your data hold several studies, choose the field under **What identifies the study?**',
      'Press **Run robustness analysis**.',
      'Read each column of the **Evidence matrix** by itself. Click a taxon to see why it is supported and what is missing.',
      'Go on to **Covariate sensitivity** (other fields in the model), **Study consistency** (each study on its own) and **Predictive evidence** (what the models say).',
    ],
    read: [
      'There is no overall score, because the columns answer different questions.',
      '**Not assessed** means that nothing was available to check, not that the finding failed.',
      'A finding that is lost may only have lost power, for example through fewer samples.',
    ],
    details: [
      '**The eight columns**: agreement of the methods, direction, other filters, other metadata in the model, possible confounders, other studies, leaving one study out, and heterogeneity between studies. Columns 1 to 5 use the same samples, and studies split from your data contain them too. They are not independent confirmations.',
      '**Studies** can also come from the Meta-analysis page. Whole numbers in a field named like a batch, plate, centre or study are taken as groups. When one study is left out, P is not corrected for the number of taxa. Read it together with the FDR of all studies in the same column.',
      '**How does the result change?** Every line is a taxon, before and after one decision: another field in the model, or another filter. A line that crosses the dashed threshold is a finding on one side only. A small step across the threshold is a small change in evidence, not the difference between an effect and none. Taxa that one side did not test are listed below the chart. To see the result before and after a batch correction, tick the field that names the batch or study in Advanced settings.',
      '**Before and after a batch correction.** When the open table was corrected on the Batch correction page, How does the result change? also shows the result before and after that correction, with the same samples, filters and method. Corrected values are estimates, not read counts, and the test does not know about the correction. A model with the batch beside the groups is the safer test.',
      '**Other thresholds.** The last part repeats the tests at every threshold of one filter.',
      '**Predictive evidence** (in the numbers of a taxon) shows what the models of this visit say about it: how often a model selected it, in how many training sets it was among the most important taxa, and how many models trained without one study selected it. It reads results that you have already calculated on the Prediction page and trains nothing. “Tested without support”, “not selected”, “filtered” and “not calculated” are different things, and none of them shows that the finding is wrong. The models saw the same samples, so this is not independent evidence, and there is no total score.',
      '**The TSV** holds the machine-learning results of this visit in columns of their own, which start with “machine learning”. They are empty when nothing was calculated, and a status column says so.',
    ],
    see: ['diagnostics', 'workflow', 'meta'],
  },
  {
    id: 'workflow', open: 'workflow', words: 'recipe branches history save settings compare versions manuscript draft parameters',
    lead: 'Keep several versions of your settings side by side, and see what each one changes.',
    steps: [
      'On Robustness, open the tab **Compare settings**.',
      'Type a name under **Name for these settings** and press **Save settings**.',
      'Change something under **Change the main settings**, save again, and compare the two.',
    ],
    details: [
      'Save a session or analysis ZIP to keep up to 20 saved settings. Reopen the session to restore them.',
      '**Save recipe** exports five settings for use with another dataset. A recipe holds no data.',
      '**Manuscript draft**: check it against the full methods and results.',
    ],
    see: ['robustness', 'settings', 'session'],
  },
  {
    id: 'ml', tools: ['siamcat'], open: 'ml', words: 'machine learning classifier classification random forest LASSO logistic regression ROC AUC AUROC predict diagnosis biomarker balance SIAMCAT coda4microbiome',
    lead: 'Ask whether a computer can tell your two groups apart by their microbiome. Models learn from some of your samples and are tested on others.',
    need: ['Two groups. Small groups give uncertain numbers.'],
    steps: [
      'Stay on the tab **Classification** and choose a method under **Algorithm**.',
      'If one person gave several samples, open **Advanced settings** and choose the field of the person under **Keep samples together by**.',
      'Press **Train and evaluate**.',
      'Check which metadata fields differ between the groups: the model may have learned them instead.',
    ],
    read: [
      '**AUROC** (also called AUC) says how well the model ranks the samples: 0.5 is guessing, 1 is perfect. With 0.7, take one sample of each group: the model ranks the two correctly in about 7 of 10 such pairs.',
      'No single value counts as good for every question. Look at the interval beside the AUROC too: it is wide when the groups are small.',
      'A high AUROC does not prove a cause. Check confounders, and test the model on new samples.',
      'The results are for research. They are not a validated clinical diagnostic system.',
    ],
    details: [
      '**LASSO, elastic net and ridge**, for two groups: penalised logistic regression in the style of SIAMCAT, with ROC and precision–recall curves, feature weights and a confounder screen. The fitted model can predict a new cohort.',
      '**Random forest for two or more groups**: out-of-bag error with the confusion matrix, and importance as the mean decrease in out-of-bag accuracy when a taxon is permuted.',
      '**Log-ratio signature** (coda4microbiome): the smallest balance of numerator against denominator taxa that predicts the outcome.',
    ],
    refs: { siamcat: 'SIAMCAT', glmnet: 'penalised regression', breiman: 'random forests', coda: 'log-ratio signature', dome: 'reporting' },
    see: ['ml-models', 'ml-studies', 'diagnostics'],
  },
  {
    id: 'ml-models', open: 'ml', title: 'Compare models and find biomarkers', menu: 'Models and biomarkers', words: 'SVM support vector machine gradient boosting elastic net ridge hyperparameter tuning calibration Brier feature importance selection added value metadata',
    lead: 'Test several models on the same samples, and see which taxa they rely on.',
    steps: [
      'On Prediction, open the tab **Compare models** and tick the models. The automatic parameters are a good start.',
      'If one person gave several samples, open **Advanced settings** and choose the field of the person under **Keep samples together by**.',
      'Press **Compare selected models**.',
      'Open the tab **Candidate biomarkers** to see which taxa several models use, under a rule stated in words.',
      'To compare metadata alone, microbiome alone and both, go back to Compare models and choose **Microbiome versus metadata** under **What would you like to compare?**',
    ],
    read: [
      'Look at the interval of the difference before you call one model better.',
      'Do not report only the best row. The samples that gave the numbers also chose the row, so it is too favourable.',
      'The models saw the same samples, so their agreement is not independent evidence. Test a reduced panel of taxa on new samples.',
    ],
    details: [
      '**What is compared.** LASSO, elastic net, ridge, random forest, support vector machines (linear and RBF) and gradient boosted trees get the same samples, the same test sets and the same inner folds. Filters, scales, settings, probabilities and thresholds are fitted on training samples only. A dash means that a value cannot be calculated, for example the precision of a model that calls nobody a case.',
      '**The models in short.** LASSO, elastic net and ridge add up weighted taxa. A random forest and gradient boosted trees combine many small decision trees and can find thresholds and combinations. A support vector machine looks for the border with the widest gap between the groups. Its RBF version can follow a curved border and has no weight per taxon, so taxa are ranked by shuffling them. Probabilities of the support vector machines and the forest are fitted afterwards on training samples (Platt scaling).',
      '**Parameters.** **Search** takes a list of values, and the best one is chosen inside the training samples. **Fixed** takes one value from you. The page shows which values every training set chose. If you try many values and keep the best result, the result looks better than it is, so the page counts how many different choices you have evaluated on the same samples.',
      '**Candidate biomarkers.** Values of different models have no common scale, so only ranks are compared. Correlated taxa share their importance.',
      '**Added information.** The three models use the samples that have a value for every field you choose.',
    ],
    refs: { svm: 'support vector machines', platt: 'Platt scaling', boosting: 'gradient boosting', stability: 'stability of the selected taxa' },
    see: ['ml', 'ml-studies', 'robustness'],
  },
  {
    id: 'ml-studies', open: 'ml', title: 'Cross-study validation', words: 'leave one study out external validation transfer cohort generalise domain subgroup LOSO',
    lead: 'Train a model on some studies and test it on another. This shows whether a prediction holds outside the study that it came from.',
    need: ['Two or more independent studies in one dataset, or loaded on [[meta]]. Each needs samples of both groups.'],
    steps: [
      'On Prediction, open the tab **Cross-study validation**.',
      'Choose the field under **What identifies the study?** and say under **What is it?** whether its values are independent studies. If your data hold one study only, press **Load additional studies**.',
      'Press **Test across studies**.',
    ],
    read: [
      'Each row is a training study and each column a test study. Dashed squares are cross-validation inside one study, not a test on another.',
      '**Studies, domains and subgroups.** Independent studies have their own participants, laboratory work and protocol. Centres, countries and batches are domains. Sex, age classes and disease subtypes are subgroups. Only a test between studies shows that a prediction travels, so the results are named after what you chose.',
    ],
    details: [
      'By default, taxa are chosen on the training samples alone.',
      'In five public colorectal cancer cohorts, all seven models reached a mean AUROC of 0.77 to 0.79 in the cohort left out.',
      'The choice of the study field holds for these data on every page.',
    ],
    see: ['ml', 'meta', 'public-curated'],
  },
  {
    id: 'enrichment', tools: ['bugsigdb'], open: 'enrichment', words: 'GSEA signatures BugSigDB traits gram oxygen literature published hits TaxSEA',
    lead: 'Ask whether known sets of microbes, from published studies or with a shared trait, shift together between your groups.',
    need: [
      'A comparison of two groups. Use the healthy group as the reference, otherwise your hits point the other way.',
      'Phylum, family, genus or species as the taxonomic level. Traits exist for genera only.',
    ],
    steps: [
      'Tick the collections: **BugSigDB condition signatures**, **Traits (genus level)**, or both.',
      'Press the button that reads them. They come from their public release on GitHub.',
      'Open **Published studies** to see which of your hits were reported before, and **Community traits** to compare the traits of the two groups.',
    ],
    details: [
      'Taxa are ranked by their differential effect. A two-sided Kolmogorov–Smirnov (KS) test asks whether the members of a set lie elsewhere in the ranking than all taxa that the collection knows. A one-sided Fisher test asks whether your hits hold more of the set than expected. The FDR is controlled within each collection.',
      '**Which sets are tested?** Those with at least 5 taxa in your data. A set of a condition holds the taxa that at least 2 of its signatures report in the same direction. At first only studies of humans count. You can change all of this.',
      'A signature says what is higher or lower in the condition, compared with its controls.',
    ],
    refs: { bugsigdb: 'BugSigDB', taxsea: 'enrichment along a ranking', madin: 'microbial traits' },
    see: ['differential', 'lists', 'heattree'],
  },
  {
    id: 'lists', open: 'lists', words: 'UpSet Venn overlap intersection shared taxa compare lists paste',
    lead: 'Keep lists of taxa, from your results or from a paper, and see what they have in common.',
    steps: [
      'Press **Add** beside a list from this analysis, or open **Paste a list from a paper or another tool**.',
      'Choose the lists to compare. Two or more are drawn as an UpSet or a Venn diagram.',
      'Click a part of the diagram to see its taxa, and press **Save as new list** to keep them.',
    ],
    details: ['The UpSet view counts taxa in exactly the lists marked below a bar or, with Inclusive, in at least those lists.', 'Selections can be saved as named lists, too.'],
    refs: { upset: 'UpSet charts' },
    see: ['differential', 'enrichment', 'core'],
  },

  // ---------------- 5 report & export ----------------
  {
    id: 'code', tools: ['r', 'bioconductor', 'phyloseq'], open: 'code', words: 'methods and exports download zip archive R script Python methods text manuscript tables figures reproducibility paper',
    lead: 'Take everything home: the methods text, figures, tables and code for your paper.',
    steps: [
      'On other pages, press **Add to ZIP** above each figure that you want to keep.',
      'Press **Copy the methods text** and add the study design and the laboratory work yourself.',
      'Press **Download analysis ZIP** for the whole analysis in one file.',
      'Take single tables from **Single tables**, and a script in R or Python from the section below.',
    ],
    points: ['Saved figures are not part of a session file. They are gone when you close the analysis or reload the page. MADAME asks first while a figure is in no ZIP yet.', 'The ZIP may contain sensitive metadata and saved lists. Check it before you share it.'],
    details: [
      '**What the ZIP holds.** The imported dataset, processed tables, settings, up to 100 recent settings states, diagnostics, checksums and any current differential results. It also holds the matrix of distances between the samples (up to 500 samples). `manifest.json` names the distance, permutations and seeds of the diversity tests.',
      '**To open it again**, extract it on your computer and open `analysis.madame.json` with **Open session** in the Session menu.',
      '**The methods text** describes the diversity tests only after their pages have shown a result for the current settings.',
      '**The scripts** reproduce selected steps only. Check the R and Python examples before use, especially for complex designs.',
    ],
    see: ['figures', 'storms', 'faq-cite'],
  },
  {
    id: 'storms', open: 'storms', words: 'STORMS checklist reviewer journal supplement',
    lead: 'The STORMS checklist for microbiome papers, filled in as far as MADAME knows the answers.',
    steps: ['Read what is filled in: data type, filters, normalisation, methods, controls and batch correction.', 'Type the rest, such as the laboratory work and the study design.', 'Press **Download checklist (Markdown)** or **Download as TSV** for the supplement of your paper.'],
    details: ['Your notes are kept in this browser for each dataset.'],
    refs: { storms: 'STORMS' },
    see: ['code', 'faq-cite', 'session'],
  },
  {
    id: 'api', open: 'api', words: 'programming endpoint curl Python R JavaScript OpenAPI script automation',
    lead: 'For programmers: run the main analyses from a script or a notebook.',
    steps: ['Open an operation in the list and set its inputs.', 'Press **Send request** to try it with the example dataset.', 'Press **Copy code** for the same request in curl, Python, R or JavaScript.'],
    details: [
      'Send a table and get diversity, differential abundance, tests of several groups, associations with the metadata and the data checks as JSON or TSV.',
      'Tables are analysed in memory and not stored. Snapshots and jobs in R are the exception: they are kept for a limited time. The API passes on no public data: ask the repositories themselves. The description for programs (OpenAPI) is at /api/v1/openapi.json.',
    ],
    see: ['code', 'privacy', 'faq-size'],
  },

  // ---------------- advanced analyses ----------------
  {
    id: 'network', tools: ['norma', 'arena3d', 'cytoscape'], open: 'network', words: 'co-occurrence correlation SparCC modules hubs edges NORMA Arena3D Cytoscape pattern search differential network',
    lead: 'See which taxa rise and fall together across your samples.',
    need: ['Many samples. With few, many links arise by chance, and below 10 the page warns you.'],
    steps: [
      'Choose the **Samples**, for example one group only, and the **Association**. SparCC needs read counts.',
      'Set how strong a link must be, and in how many samples a taxon must occur.',
      'Look at **Hubs**, the taxa with the most links. Press **Test the edges** to see how often a link comes back when the samples are drawn again.',
      'Open the network in NORMA or Arena3D, or download it for Cytoscape, under **Export the network**.',
    ],
    read: ['A link means that two taxa go together. It does not mean that they interact. Treat networks as hypotheses.'],
    details: [
      'Links come from Pearson or Spearman correlations of CLR values, SparCC or proportionality. At first a link needs an association of at least 0.5 and an FDR below 0.05, and a taxon must occur in 30% of the samples. Proportionality has no test, and SparCC has one only after its permutation test; without a test the strength alone decides. The page has modules, hubs, twelve layouts, a 3D view and differential networks between groups (experimental).',
      '**Pattern search** (a tab of this page): the taxa that correlate (Spearman or Pearson, on CLR or relative values, BH across taxa) with a chosen taxon, a numeric variable, or a trend across the groups in an order you set.',
    ],
    refs: { sparcc: 'SparCC', norma: 'NORMA', arena3d: 'Arena3D', cytoscape: 'Cytoscape' },
    see: ['taxon', 'integration', 'figures'],
  },
  {
    id: 'sources', open: 'sources', words: 'FEAST SourceTracker mother infant origin contamination mixing sink',
    lead: 'Estimate which share of a sample comes from each possible source, for example the mother, the environment or a blank.',
    need: ['Read counts.', 'A metadata field that marks the sources and the samples to explain (the sinks).'],
    steps: ['Choose the field under **Metadata field**, then click the sources.', 'Choose the **Sinks**.', 'Press **Estimate source contributions**.'],
    read: ['The unknown share is a cautious estimate: it is too low when a source that you did not list resembles one that you listed.'],
    details: ['The model is that of FEAST, in MADAME’s own code, so results can differ from the R package. It uses the read counts of the features, not of the taxonomic level. Samples with more than 10,000 reads are scaled down to that depth.'],
    refs: { feast: 'FEAST' },
    see: ['qc', 'strains', 'faq-validation'],
  },
  {
    id: 'longitudinal', open: 'longitudinal', words: 'time series repeated measures trajectory volatility baseline recovery antibiotic paired mixed',
    lead: 'Follow the same people or animals over time.',
    need: ['A metadata field for the subject and one for the time point.', 'At least two subjects with two or more samples each.'],
    steps: [
      'Choose the fields under **Subject or individual** and **Time**, and a **Group (between subjects)** if there is one.',
      'Look at taxa, alpha diversity and the distance from baseline over time.',
      'Under **Which taxa change over time?**, test the trend (when the times are numbers), or compare each time point with the baseline.',
    ],
    read: ['**Volatility** is how much a community moves from one time point to the next. **Distance from baseline** is how far it is from where it began.'],
    details: [
      '**Individuality** is the share of the variance of a taxon (CLR) that lies between subjects, an intraclass correlation. The two test buttons set a design formula with the subject as block and open Differential abundance.',
      '**Community dynamics**: subjects clustered by their distance-from-baseline curves (k-means, 2 to 5 clusters, chosen by the silhouette; at least four subjects and three time points), and stability after a disturbance window (recovery = 1 − distance at the last time ÷ largest distance in the window; 1 is back at the baseline). Both use Bray–Curtis distances.',
      ...when('glv', '**Interactions**: a generalised Lotka–Volterra model fitted by ridge regression to consecutive samples, whose coefficients are hypotheses about who affects whom.'),
    ],
    refs: { qiime2long: 'q2-longitudinal', resilience: 'resistance and resilience', glv: 'gLV' },
    see: ['groups', 'format-metadata', 'settings'],
  },
  {
    id: 'power', open: 'power', words: 'sample size calculation how many samples pilot plan study experimental power analysis',
    lead: 'Use your loaded data as a pilot to estimate how many samples the next study needs.',
    need: ['A comparison of two groups, with one sample per subject.'],
    steps: [
      'On the tab **Single taxa**, choose the fold change to detect, the share of taxa that truly differ, and the target power.',
      'On the tab **Whole community**, see how many samples show a difference between whole communities.',
    ],
    read: ['**Experimental**: use the numbers to compare designs, not as a guarantee, and add a margin.', '**Power** is the chance that a study finds a difference that is really there. 80% is a common target.'],
    details: [
      '**Single taxa.** Power per taxon to detect a chosen fold change at each sample size: two-sample t test on CLR values with Benjamini–Hochberg correction, using the variability of each taxon and the share of samples that contain it.',
      '**Whole community.** Smaller studies are drawn from your samples, without replacement, and each is tested with PERMANOVA. The power is the share of them with p of at most 0.05. A small pilot gives an uncertain estimate, so the page names a sufficient size only up to half of the smaller group.',
      '**How good the numbers are.** The sample size holds when about as many taxa rise as fall. In our tests it gave the median taxon a power of 0.86 to 0.94 then, but only 0.64 to 0.82 when all changed taxa rose. Samples are treated as independent.',
    ],
    refs: { jung: 'sample size under FDR control', micropower: 'PERMANOVA power' },
    see: ['differential', 'beta', 'diagnostics'],
  },
  {
    id: 'meta', open: 'meta', words: 'several studies combine cohorts pooled effect forest plot random effects heterogeneity I2 REML Hartung-Knapp cross-study',
    lead: 'Combine the results of several studies that compare the same two groups.',
    need: ['Two or more studies: loaded one after the other, or one file with a field that names the study.'],
    steps: [
      'Load the first study, set its comparison, and press **Add the current dataset**. Do the same for each further study.',
      'If one file holds several studies, open **Split the current data**, choose the field that identifies the study and press the button that splits them. Each study then counts once, with its own samples.',
      'Read the pooled effects. Click a taxon for its forest plot, which shows every study.',
    ],
    read: [
      '**Pooled effect**: the change over all studies. **I²** says how much the studies disagree: 0% is agreement.',
      'Centres, countries, batches, sex or disease subtypes can be compared in the same way. But they are not independent studies, and the page calls them domains or subgroups.',
      'Being found in several studies is not a replication.',
    ],
    details: [
      'Effects per taxon are combined with random-effects meta-analysis (REML or DerSimonian–Laird), with I², forest plots and leave-one-out.',
      '**Shared and study-specific taxa** shows which taxa the studies have in common. Choose when a taxon belongs to a study: when it is found in any sample, or in at least a share of the samples. Press **Test each study** to also see which taxa differ between the groups within each study. A taxon that is not in the table of a study, has no reads there, or was removed by a filter before the test is marked as such and never counted as “no difference”. This view does not replace the pooled result. Click a taxon to see it in every study.',
      '**How does the pooled result change?** compares the z-test with the Hartung–Knapp test, or all studies with one study left out. Between the two tests only the P value, FDR and rank change; the pooled effect is the same.',
    ],
    refs: { metafor: 'metafor', hartungknapp: 'Hartung-Knapp test', inthout: 'error rates with few studies' },
    see: ['ml-studies', 'robustness', 'public'],
  },
  {
    id: 'integration', open: 'integration', words: 'metabolomics proteomics host genes correlation Mantel Procrustes sPLS second table cytokines',
    lead: 'Link the taxa to a second table of the same samples, for example metabolites or host genes.',
    need: ['A second table of numbers ([[format-omics]]).'],
    steps: [
      'Add the table on the page, with **Load a second table**.',
      'Look at **Taxon–feature correlations**: which taxon goes with which measurement.',
      'Look at **Do the two tables tell the same story?** for the agreement of the tables as a whole.',
    ],
    read: ['A correlation does not show that the microbe makes the metabolite. It is a hypothesis.'],
    details: ['**Correlations** (Spearman or Pearson) use the CLR values of the 30 most abundant taxa; you can take more. The second table is put on a log10 scale first, unless it holds negative values. FDR is controlled over all pairs.', '**Agreement** is tested with Mantel and Procrustes, 999 permutations each. Sparse PLS finds taxa and features that vary together.'],
    refs: { spls: 'sparse PLS', mixomics: 'mixOmics' },
    see: ['format-omics', 'network', 'resistome'],
  },
  {
    id: 'functions', tools: ['humann', 'picrust2'], open: 'functions', words: 'pathway gene family KEGG MetaCyc contribution metabolic potential',
    lead: 'Ask what the community can do, whether that differs between your groups, and which taxa carry it.',
    need: ['A table of pathways or gene families ([[format-functions]]). To see the taxa behind a function, it must hold stratified rows or contributions.'],
    steps: ['See which functions differ between the groups.', 'Click a function to see which taxa contribute to it.', 'Under **Function–taxon network**, open the links between the two in NORMA or Arena3D, or download them.'],
    read: ['These are abilities in the genes, not activity. PICRUSt2 profiles are predictions from marker genes, not measurements.'],
    details: [
      'Functions take the place of the taxa on the other pages. Their values count as proportions, so methods that need read counts are off.',
      ...when('activity', '**Activity**: add an RNA table of the same samples (metatranscriptome, or rRNA next to rDNA) to get log2 RNA/DNA ratios per feature and sample, and compare them between groups. A high ratio means more transcription per gene copy, not faster growth.'),
    ],
    refs: { humann3: 'HUMAnN 3', picrust2: 'PICRUSt2', picrust2sc: 'reference database of PICRUSt2', franzosa: '', abuali: '' },
    see: ['format-functions', 'differential', 'mags'],
  },
  {
    id: 'resistome', open: 'resistome', tools: ['card', 'amrfinder'], words: 'antibiotic resistance AMR ARG drug class plasmid CARD',
    lead: 'See which antibiotic resistance genes your samples hold, and whether the groups differ.',
    need: ['Files with resistance genes ([[format-resistome]]).'],
    steps: [
      'Look at the resistance genes by drug class, and at the load of the two groups.',
      'Press **Analyse the resistome in every view** to use genes instead of taxa on all pages.',
      'Press **Link to taxa (Multi-omics)** to correlate genes with taxa.',
    ],
    read: ['A resistance gene in a sample does not show that an infection would resist treatment.'],
    details: [
      'Resistance genes are shown per sample by drug class (load or share). The load of the two groups is compared with a Wilcoxon test, and so is each drug class, with FDR control. The page also shows the share of genes on plasmids, and which genomes carry which classes.',
      '**As the working dataset**, genes are the features, with the levels drug class, mechanism, gene family and gene. Differential abundance, diversity, networks and prediction then run on it.',
    ],
    refs: { card: 'CARD and RGI', amrfinder: 'AMRFinderPlus' },
    see: ['format-resistome', 'integration', 'mags'],
  },
  {
    id: 'mags', tools: ['checkm2', 'gtdb', 'dram'], open: 'mags', words: 'genomes bins completeness contamination MIMAG novelty growth rate replication',
    lead: 'Judge the genomes that you assembled: how complete they are, which are new, what they can do and how fast they grow.',
    need: ['A table of genomes × samples and files about the genomes ([[format-mags]]).'],
    steps: ['Look at **Genome quality (MIMAG)** and filter out poor genomes.', 'Look at **What the community can do**.', 'Look at **Which genomes replicate fastest**, if you have growth rates.'],
    details: [
      '**Quality** comes from CheckM2 or CheckM. As in MIMAG, high is more than 90% complete with less than 5% contamination, medium at least 50% with less than 10%. The rRNA and tRNA genes that MIMAG also asks for are not checked. The filter keeps genomes without a quality.',
      '**New** genomes are those to which GTDB-Tk gives no known species: perhaps a new species or genus. What the community can do is the sum over its genomes of abundance × completeness of a module. Growth rates are shown for genomes with values in at least four samples.',
      ...when('exchange', '**Metabolic complementarity**: for each pair of abundant genomes, the share of modules one lacks (< 50% complete) that the other has (≥ 75%), with their co-abundance across samples: candidates for cross-feeding, not proof of exchange.'),
      ...when('bgc', '**Biosynthetic gene clusters**: add antiSMASH JSON (one file per genome, named after it), GECCO clusters.tsv or any genome/product table. Clusters are grouped into classes (NRPS, PKS, RiPP, terpene, siderophore…) and weighted by genome abundance per sample; clusters on contig edges are flagged as possibly incomplete.'),
    ],
    refs: { mimag: 'MIMAG', checkm2: 'CheckM2', gtdbtk: 'GTDB-Tk', dram: 'DRAM', coptr: 'CoPTR', complementarity: 'complementarity', antismash: 'antiSMASH', gecco: 'GECCO' },
    see: ['format-mags', 'mapping', 'functions'],
  },
  {
    id: 'strains', open: 'strains', tools: ['strainphlan', 'instrain'], words: 'strain transmission mother infant household donor recipient FMT persistence popANI',
    lead: 'See who carries the same strain as whom, for example mother and infant, or donor and recipient.',
    need: ['Strain comparisons ([[format-strains]]), and metadata that say who belongs to whom.'],
    steps: [
      'Choose the field under **Same person (subject)** and the one under **Related people (family, pair)**.',
      'Compare the sharing rates of the same person, of related and of unrelated people.',
      'See which species are shared, and where the threshold lies.',
    ],
    read: ['Sharing fits transmission, but does not prove it or show its direction.'],
    details: [
      '**Same strain.** Two samples share a strain when their distance is below a threshold of the species, or their popANI reaches a cut-off (99.999% unless you change it). By default the threshold is the 3rd percentile of distances between unrelated people, or between all pairs of different people where fewer than ten unrelated pairs exist. The figure says which.',
      '**Sharing rate** = species with a shared strain ÷ species profiled in both samples. The page shows it for samples of the same person, of related and of unrelated people. A Wilcoxon test compares related with unrelated people. Each species has its distance distribution with its threshold.',
      ...when('transmission', 'A network links the people who share strains.'),
    ],
    refs: { strains: 'strain sharing', ferretti: 'mother–infant strains', metaphlan4: 'StrainPhlAn 4', instrain: 'inStrain' },
    see: ['format-strains', 'longitudinal', 'sources'],
  },
  {
    id: 'virome', tools: ['genomad', 'checkv', 'iphop'], open: 'virome', words: 'virus phage bacteriophage vOTU host prophage provirus lifestyle temperate',
    lead: 'See which viruses are there, how complete they are, and which bacteria they infect.',
    need: ['A table of vOTUs (viral species) and annotations ([[format-virome]]).'],
    steps: [
      'Under **Quality of the viruses**, choose the lowest quality and length that you accept.',
      'Look at **Viral abundance by predicted host**.',
      'Look at **Virus–host coupling**: do viruses go with their hosts across the samples? This needs a table of the bacteria (genera) in the same samples, which you add on **Multi-omics**.',
    ],
    read: ['Hosts are predicted by a program. They were not observed.'],
    details: ['The page shows vOTU quality (CheckV), ICTV taxonomy (geNomad), predicted hosts (iPHoP) and lifestyles, viral abundance by host, virus–host coupling against the bacteriome, virus–host network structure (nestedness, modularity), and the share of the virome that is integrated in host genomes (proviruses, from CheckV or geNomad).'],
    refs: { genomad: 'geNomad', checkv: 'CheckV', iphop: 'iPHoP', miuvig: 'MIUViG' },
    see: ['format-virome', 'network', 'mags'],
  },
  {
    id: 'crispr', feature: 'crispr', open: 'crispr', tools: ['minced', 'cctyper', 'propagate'],
    lead: 'See which hosts met which viruses before, from the spacers in their CRISPR arrays.',
    need: ['Files with CRISPR arrays ([[format-crispr]]).'],
    read: ['A spacer match shows past infection and immunity, not current infection.'],
    details: ['Cas subtypes of the hosts; spacers matched to the vOTU sequences (up to two mismatches, both strands) as a host–virus immunity network that can be added to the virome as CRISPR host evidence; spacer sharing between samples; and the share of the virome that is integrated (proviruses) or induced (PropagAtE).'],
    refs: { shmakov: 'spacer–protospacer matching', makarova: 'Cas classification', cctyper: 'CRISPRCasTyper', propagate: 'PropagAtE' },
    see: ['virome', 'format-crispr', 'strains'],
  },

  // ---------------- questions and reference ----------------
  {
    id: 'faq-methods', cat: 'questions', under: 'Questions', title: 'Why several differential-abundance methods?', menu: 'Why several methods?', words: 'consensus best method choose test',
    lead: 'Different methods give different answers on the same data, and no single method is best everywhere.',
    points: ['MADAME shows four methods side by side, and lists a taxon only when at least half of them, and at least two, agree. This is the **consensus** of the methods. So a result depends less on the choice of method.', 'It does not guarantee a false discovery rate.'],
    refs: { nearing: '' },
    see: ['differential', 'robustness', 'faq-validation'],
  },
  {
    id: 'faq-studies', cat: 'questions', under: 'Questions', title: 'Is it one study or several?', menu: 'One study or several?', words: 'hospital hospitals several hospitals several studies multicentre multicenter centres centers sites countries cohorts independent domain domains subgroups',
    lead: 'Samples from several hospitals that were collected for one project are one study with several centres. They are not several studies.',
    points: [
      '**Independent studies** have their own participants, laboratory work and protocol. Only they can show that a finding appears again elsewhere.',
      '**Hospitals, countries and batches** are parts of a study. MADAME calls them domains. **Sex, age classes and disease subtypes** are subgroups.',
      '**To compare the groups** in such data, put the hospital in the model beside the groups ([[adjust]]). A hospital with only one of the groups cannot help to tell them apart.',
      '**To see whether the hospitals agree**, choose their field under What identifies the study? on [[robustness]] or [[ml-studies]], and say that they are centres. The results are then named after domains, not after studies.',
    ],
    see: ['adjust', 'ml-studies', 'meta'],
  },
  {
    id: 'faq-validation', cat: 'questions', under: 'Questions', title: 'Are the results the same as in R?', menu: 'Same results as in R?', words: 'validation accuracy correct trust reference benchmark vegan phyloseq reliable',
    lead: 'Yes for the modules that follow a published package: each was run on the same inputs in R and compared. Richness estimates and source tracking differ.',
    details: [
      '**Compared with R**: UniFrac, SparCC, PERMANOVA, ALDEx2, LinDA, decontam, metafor, glmnet/SIAMCAT, MMUPHin, gemelli, DirichletMultinomial and others. The stored SELEX comparison differs on three ALDEx2-like calls. The validation reports are in the source repository.',
      '**Own code.** Richness estimates and source tracking follow published models in MADAME’s own code and do not give the same numbers as breakaway and FEAST. The reports show how far they differ.',
      '**Three kinds of evidence** answer three questions, and one does not replace another. **Numerical agreement**: does MADAME compute the same as the reference software? **Calibration**: does a method keep its error rate on realistic data, with uneven depth, many zeros and correlated taxa? **Generalisation**: does a finding hold in other studies?',
      '**What was shown.** The first for most modules, the second by simulation for differential abundance, meta-analysis and power, and the third by predicting colorectal cancer in cohorts that were not used for training. The consensus kept its false calls low in tables with similar depth and independent samples, but not with unequal depth, an ignored batch or repeated samples of one subject.',
    ],
    see: ['faq-methods', 'references', 'ml-studies'],
  },
  {
    id: 'faq-zeros', cat: 'questions', under: 'Questions', title: 'How are zeros and compositionality handled?', menu: 'Zeros and proportions', words: 'pseudocount CLR log-ratio compositional relative abundance sparse',
    lead: 'Sequencing gives relative, not absolute, abundances: when one taxon rises, the shares of the others fall. MADAME uses methods made for such data.',
    points: [
      'Log-ratio methods (CLR, Aitchison distance) are the default.',
      'A small value (pseudocount) is added where a log is needed.',
      'Statistics run on taxa that are detected in enough samples: the prevalence filter under Taxa in Settings.',
    ],
    see: ['absolute', 'settings', 'glossary'],
  },
  {
    id: 'faq-counts', cat: 'questions', under: 'Questions', title: 'What if my values are not read counts?', menu: 'Values that are not counts', words: 'proportions percentages intensities relative abundance MetaPhlAn methods off disabled greyed',
    lead: 'Proportions, signal intensities and absolute abundances are not read counts, so methods that model counts are off. The other analyses work as usual.',
    points: ['SparCC, neutral fitting and Dirichlet multinomial mixtures (community types) need read counts.', 'Differential abundance uses two methods, CLR Welch and Wilcoxon, and both must agree.'],
    details: [
      'Design models use CLR regression alone, without consensus.',
      'Relative tables retain positive proportions for observed richness. Networks use positive proportions for prevalence and a proportional CLR offset.',
    ],
    see: ['format-table', 'differential', 'format-metaphlan'],
  },
  {
    id: 'faq-size', cat: 'questions', under: 'Questions', title: 'How large can my data be?', menu: 'How large can my data be?', words: 'limit maximum MB memory slow big file number of samples features',
    lead: 'Up to 200 MB per file. Tables up to about 20,000 features × 1,000 samples load as they are.',
    points: ['Larger tables are reduced on loading. You can switch this off.', 'Long calculations show their progress and can be cancelled.', 'Raw reads (FASTQ) are not accepted: process them with QIIME 2, DADA2, MetaPhlAn, Kraken or MGnify first.'],
    details: ['Above that size, features seen in one sample and those beyond the 20,000 most abundant are removed before analysis. The dataset note says how many and what share of the reads they held. Heavy steps run in Web Workers.'],
    see: ['format-table', 'faq-browsers', 'format-check'],
  },
  {
    id: 'faq-browsers', cat: 'questions', under: 'Questions', title: 'Which browsers and devices?', menu: 'Browsers and devices', words: 'Chrome Safari Firefox Edge phone tablet mobile iPad install',
    lead: 'Current Chrome, Edge, Firefox and Safari, on desktop computers, tablets and phones.',
    points: ['On phones, figures scroll sideways or open full screen.'],
    see: ['figures', 'faq-size', 'around'],
  },
  {
    id: 'glossary', cat: 'questions', under: 'Reference', title: 'Glossary', words: 'p value terms meaning definition abbreviation AUC what is statistics',
    lead: 'The words that you meet in MADAME, in alphabetical order.',
    points: [
      '**Alpha diversity**: how rich and even one sample is. **Beta diversity**: how different two samples are.',
      '**ASV / OTU**: amplicon sequence variant (exact sequence) / operational taxonomic unit (cluster of similar sequences).',
      '**AUROC** (AUC): how well a model ranks the samples of two groups. 0.5 is guessing, 1 is perfect. With 0.7, the model ranks one sample of each group correctly in about 7 of 10 pairs.',
      '**Batch**: samples that were processed together, such as one sequencing run.',
      '**CLR**: centred log-ratio, log of each abundance divided by the geometric mean of the sample.',
      '**Confounder**: something else that differs between the groups, such as age, and could explain the result.',
      '**Consensus**: the vote of several methods. A taxon is listed when at least half of them, and at least two, find the same change.',
      '**Covariate**: a field that a model takes into account beside the groups.',
      '**Cross-validation**: a model is trained on some samples and tested on the others, in turn.',
      '**FDR**: false discovery rate, the expected share of false findings among those listed (Benjamini–Hochberg adjusted p-value).',
      '**Fold change**: how many times more abundant a taxon is. log2FC 1 is twice as much, −1 half as much.',
      '**Ordination**: a map on which similar samples lie close together. **PCoA** (principal coordinates analysis) and **NMDS** are two kinds.',
      '**p-value**: how often a difference at least this large would appear by chance if the groups did not differ.',
      '**PERMANOVA**: permutation test of group differences in a distance matrix; R² is the share of variation explained.',
      '**Prevalence**: share of samples in which a taxon is detected.',
      '**Rarefaction**: drawing the same number of reads from every sample, so that they can be compared.',
      '**vOTU / MAG**: viral OTU (species-level viral contig cluster) / metagenome-assembled genome.',
    ],
    see: ['differential', 'beta', 'references'],
  },
  {
    id: 'references', cat: 'questions', under: 'Reference', title: 'References', words: 'publications literature papers DOI bibliography', list: 'references',
    lead: 'The publications behind the methods, input formats and example data, each with its DOI or PubMed record.',
    points: [`The list was checked against Crossref and PubMed on ${CHECKED}.`],
    see: ['faq-cite', 'faq-validation', 'glossary'],
  },
  {
    id: 'faq-cite', cat: 'questions', under: 'Reference', title: 'How to cite', words: 'citation cite MADAME publication acknowledge',
    lead: 'Cite MADAME and the methods that you used.',
    points: [
      'The methods text under Report & export lists references for the filters, the differential tests and the figures you saved to the ZIP. Add those of any other analysis you report.',
      'For the featured studies on Load data, cite the original studies shown on their cards.',
      'The page **About MADAME** has the citation to copy.',
    ],
    see: ['code', 'references', 'storms'],
  },
];
