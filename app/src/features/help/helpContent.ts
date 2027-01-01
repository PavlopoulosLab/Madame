// Help content: getting started, input formats (with examples you can download), every analysis view, FAQ and
// glossary. Topic ids are used in links: #help/<id> (analysis topics use the view's id, e.g. #help/differential).

import { offered, type Feature } from '../../app/postponed';
import { CHECKED, type RefKey } from '../../lib/references';

export const HELP_GROUPS = ['Using MADAME', 'Input formats', 'Pages', 'Questions'] as const;

export interface HelpTopic {
  id: string;
  group: (typeof HELP_GROUPS)[number];
  title: string;
  /** paragraphs; **bold** and `code` are rendered */
  body: string[];
  /** optional numbered list, after the paragraphs */
  steps?: string[];
  /** optional bullet list */
  points?: string[];
  /** example file: name and content, shown and downloadable */
  example?: { name: string; content: string };
  /** where the file comes from (commands) */
  commands?: string;
  /** the whole list of publications follows */
  list?: 'references';
  /** publications, with what each one is about where its title does not say it */
  refs?: Partial<Record<RefKey, string>>;
  /** left out while this feature is postponed */
  feature?: Feature;
  /** view this topic describes */
  open?: string;
  /** tools (logo ids, see ui/ToolMark) */
  tools?: string[];
}

const TSV = (rows: string[][]) => rows.map((r) => r.join('\t')).join('\n') + '\n';

/** text about a postponed feature is left out with it */
const when = (feature: Feature, ...text: string[]) => (offered(feature) ? text : []);

export const HELP: HelpTopic[] = [
  // ---------------- start ----------------
  {
    id: 'start', group: 'Using MADAME', title: 'The five steps of an analysis',
    body: [
      'MADAME analyses processed microbiome tables (taxa or functions × samples) in your browser. Read **Privacy** below before you use a service that sends data.',
      'The steps run across the top. Follow them from left to right, or use **Next** at the end of every page. A filled number is a step you have visited. A small tick beside Check data means that the files and the study design were checked and no problem was found; a small dot means that something needs a look. Without a comparison the design is not assessed, and there is neither. Neither says that an analysis or an export is finished.',
    ],
    steps: [
      '**Load data**: your own files, a published study, a tutorial, or a study found on MGnify.',
      '**Check data**: which samples are left out and why, reads per sample, metadata and group sizes. Each warning has a button that opens the page or the setting that deals with it.',
      '**Explore**: composition, diversity, single samples and single taxa.',
      '**Compare groups**: the taxa that differ between two or more groups, and how sure that is.',
      '**Report & export**: the methods text, figures, tables, a ZIP of the whole analysis, scripts and the reporting checklist.',
    ],
  },
  {
    id: 'around', group: 'Using MADAME', title: 'Finding your way',
    body: ['MADAME is served at https://madame.pavlopouloslab.info/. It is free, with nothing to install and no account.'],
    points: [
      '**Pages of a step** are listed on the left, and long pages list their sections there too. On phones and small tablets one menu above the page holds both lists.',
      '**i buttons** hold the longer explanations: point at one, tap it, or reach it with Tab. Escape closes it.',
      '**Sections fold**: the arrow beside a title closes or opens that section. **Collapse all** and **Expand all** are in the list of sections. Additional analyses start folded.',
      '**Tabs** inside a page (for example on Diversity, Taxon-set enrichment, Multiple groups and Machine learning) hold its separate analyses',
      '**Yellow words** under the title of a page say how the analysis is set: which samples, which groups, which taxonomic level and which cut-offs. Each one is a choice you can change: click it, and Settings opens at that part. A change updates every page. On a phone the sentence is folded into one yellow line; tap it to open it.',
      '**Advanced analyses**, after step 5, holds four topics: community ecology, statistical modelling, data integration and specialised profiles. The menu says what a page still needs, for example another file. You can open it all the same: the page takes the file, and has an example to try.',
      '**Find** (⌘ K or Ctrl K) searches pages, single analyses, samples and taxa. A test that exists in several forms, such as PERMANOVA, is listed once for each form, and opens at its section.',
      '**Selected taxa**: click a taxon in any figure to select it on every page. The selection is listed under Selected taxa in Settings.',
      '**Share** copies a link with your settings for an unchanged dataset. After editing data or metadata, save a local session to preserve those changes. A full snapshot uploads the dataset with your permission.',
    ],
  },
  {
    id: 'privacy', group: 'Using MADAME', title: 'Privacy: what leaves your browser',
    body: [
      'Files you load are parsed and analysed in this browser tab; they are not uploaded. Heavy computations run in Web Workers on your own computer.',
      'Features that can transfer data include **API** requests, a **snapshot** share link (stored on the MADAME server for a limited time), the optional **R backend** (ANCOM-BC2, MaAsLin 3, LinDA, ALDEx2), and **Open in NORMA / Arena3D / iTOL** (the network or tree is sent to that tool). Public-study searches send only your search words to MGnify.',
    ],
  },
  {
    id: 'settings', group: 'Using MADAME', title: 'Analysis settings',
    body: [
      'The yellow words under each page title open Settings at the part they belong to; **All settings** opens the first part. Settings has six parts.',
    ],
    points: [
      '**Samples**: filters by metadata (e.g. keep only one country), and how many samples you unticked on the Data check page.',
      '**Compare**: the grouping variable and the two groups (reference A and compared B), or a **design formula** with covariates, a numeric variable of interest and a blocking factor (subject) for paired or repeated samples.',
      '**Taxa**: the taxonomic level (or functional level), the prevalence filter (a taxon must be detected in at least this share of samples), the detection threshold, the minimum reads per sample, the low-count and low-variance filters, and the scale used for composition and heatmaps (relative, CLR, rarefied, raw, absolute). Preview prevalence changes, then Apply or Discard. Samples with zero retained abundance are excluded. The rarefied scale also applies to alpha diversity (except Faith’s PD). Differential methods prepare the data themselves.',
      '**Results**: the FDR threshold and the number of taxa shown in summaries.',
      '**Selected taxa**: the taxa you clicked in figures, to copy, clear, explore or save as a list.',
      '**Colours**: the palette of all figures and the heatmap scales.',
    ],
  },
  {
    id: 'figures', group: 'Using MADAME', title: 'Figures: style, colours, export',
    body: [
      'Each figure has a toolbar. **Style** changes label, axis and legend sizes, font, bold text, point size, line width, fill opacity, gridlines, legend position and width. **Colours** gives the figure its own palette or any series its own colour, and sets the app-wide palette and heatmap scales. Both are remembered per figure, can be made the default for all figures, and are included in exports.',
      '**Export** saves PNG (with DPI), SVG, vector PDF, JPEG or WebP at journal column widths. **TSV** downloads the numbers behind the figure. **Add to ZIP** keeps the figure for the analysis ZIP on Report & export. The button with four corners opens the figure full screen (useful on phones and tablets: turn the device sideways).',
      '**2D and 3D**: ordinations (PCoA, NMDS, RPCA, db-RDA, trajectories, batch correction, meta-analysis, sample map) and networks have a 2D/3D switch. Drag a 3D plot to turn it, or use the arrow buttons; on a touch screen drag sideways. Exports keep the angle on the screen. A 3D plot helps you explore; for print, the 2D plot with its axes is easier to read exactly.',
      '**Group areas** on an ordination: convex hulls enclose all samples of a group, so one outlier can stretch them. Fog clouds show the kernel density of a group, darker where it has more samples. Both need at least three samples and are drawings, not tests: use PERMANOVA for the difference between groups.',
      'Tables: click a column header to sort (numbers largest first, text A–Z); click again to reverse and a third time to restore the original order. Lists of checkboxes (covariates, sources, R packages, protected variables, contaminant flags, filter values) have “all” and “none” shortcuts.',
    ],
  },

  // ---------------- input formats ----------------
  {
    id: 'format-check', group: 'Input formats', title: 'What happens with a wrong file',
    body: [
      'Every file is checked before it is read: its extension, its size and its contents. A file that does not fit is not loaded. A message beside the button names the file, says what is wrong and what to do, and the data already open stay as they are.',
    ],
    points: [
      '**Tables and metadata**: `.tsv`, `.csv`, `.txt` or `.tab`; an abundance table can also be BIOM 1.0 (`.biom`, `.json`). Save an Excel sheet as CSV first.',
      '**Trees**: Newick (`.nwk`, `.newick`, `.tree`, `.tre`, `.treefile`, `.txt`). **Sequences**: FASTA (`.fasta`, `.fa`, `.fna`). **Sessions**: the `.madame.json` file that Save session writes.',
      '**Not accepted**: spreadsheets, `.qza` and other archives, compressed files, raw reads (FASTQ), images, PDF and web pages saved under another name.',
      '**Several files at once**: the correct ones are loaded, and every other one is listed with its own message.',
    ],
  },
  {
    id: 'format-table', group: 'Input formats', title: 'Abundance table (TSV / CSV)',
    body: [
      'Features (ASVs, OTUs, taxa, genomes, functions) as rows and samples as columns. The first column holds the feature ID. An optional column named `taxonomy`, `Taxon`, `lineage` or `Consensus Lineage` holds the lineage; the IDs themselves can also be lineages. Tab, comma or semicolon separated, with or without quotes around the cells; up to 200 MB. Tables above 20 million cells (e.g. 20,000 features × 1,000 samples) are reduced on loading (optional): features seen in only one sample, and those beyond the 20,000 most abundant, are removed, and the dataset note records how many and what share of the reads they held.',
      '**What the values are** is a choice in the upload form: read counts, proportions or percentages, signal intensities (microarrays such as HITChip, mass spectrometry) or absolute abundances (cells, copies or mass per amount of sample). MADAME proposes counts for whole numbers and proportions for fractions; correct it when that is wrong, because whole numbers can also be percentages or intensities. Only read counts allow the methods that model counts (ALDEx2-like, LinDA-like, rarefaction, SparCC, the R packages). Tables with samples as rows (DADA2 `seqtab`) are detected and transposed when the column names are sequences or lineages; for other tables choose “Samples are in rows” when you load the file.',
      'Every cell in a sample column must be a number of 0 or more: write 0 where a taxon was not detected, not a blank or NA. Use a dot as the decimal separator. Decimal commas are understood only in semicolon separated files, as saved by a spreadsheet in many European countries.',
      'Taxonomy can also be given as one column per rank (Kingdom … Species) beside the counts. Taxonomy ID columns, and a row or column named Total that holds the sum of the others, are left out; the dataset note lists them.',
    ],
    example: { name: 'example_feature-table.tsv', content: TSV([['#OTU ID', 'S1', 'S2', 'S3', 'taxonomy'], ['ASV1', '1203', '88', '450', 'd__Bacteria; p__Bacillota; c__Clostridia; o__Lachnospirales; f__Lachnospiraceae; g__Blautia'], ['ASV2', '15', '930', '312', 'd__Bacteria; p__Bacteroidota; c__Bacteroidia; o__Bacteroidales; f__Bacteroidaceae; g__Bacteroides'], ['ASV3', '0', '41', '7', 'd__Bacteria; p__Pseudomonadota; c__Gammaproteobacteria; o__Enterobacterales; f__Enterobacteriaceae; g__Escherichia-Shigella']]) },
  },
  {
    id: 'format-qiime2', tools: ['qiime2'], group: 'Input formats', title: 'QIIME 2 artifacts',
    body: ['`.qza` archives are not read directly: export them once with QIIME 2, then load the files. The feature table can be loaded as BIOM-JSON or TSV, the taxonomy as `taxonomy.tsv` (its Confidence column enables the confidence filter on Marker genes), and the rooted tree as Newick.'],
    commands: `qiime tools export --input-path table.qza --output-path out          # feature-table.biom (HDF5)
biom convert -i out/feature-table.biom -o table.json --to-json             # or --to-tsv
qiime tools export --input-path taxonomy.qza --output-path out             # taxonomy.tsv
qiime tools export --input-path rooted-tree.qza --output-path out          # tree.nwk`,
  },
  {
    id: 'format-biom', tools: ['qiime2'], group: 'Input formats', title: 'BIOM',
    body: ['BIOM 1.0 (JSON) is read directly, including taxonomy stored as observation metadata. BIOM 2 (HDF5) cannot be read in the browser: convert it to JSON or TSV with the `biom` command (shown below).'],
    commands: 'biom convert -i table.biom -o table.json --to-json',
  },
  {
    id: 'format-dada2', tools: ['dada2', 'pr2'], group: 'Input formats', title: 'DADA2',
    body: [
      'Save the sequence table and the taxonomy from R. ASVs named by their sequence are renamed to the MD5 of the sequence (as QIIME 2 does), so DADA2 and QIIME 2 tables of the same primers match; the sequences are kept and can be downloaded as FASTA from Marker genes.',
      'The taxonomy from `assignTaxonomy` / `addSpecies` has one column per rank (Kingdom … Species), which MADAME reads directly; PR2 columns (Domain, Supergroup, Division, Subdivision, Class …) are mapped to seven ranks.',
    ],
    commands: `write.table(seqtab.nochim, "seqtab.tsv", sep = "\\t", quote = FALSE, col.names = NA)  # samples × ASVs
write.table(taxa, "taxonomy.tsv", sep = "\\t", quote = FALSE, col.names = NA)  # ASV × ranks`,
  },
  {
    id: 'format-metaphlan', tools: ['metaphlan'], group: 'Input formats', title: 'MetaPhlAn',
    body: ['A merged MetaPhlAn table (`merge_metaphlan_tables.py`), with `clade_name` lineages such as `k__Bacteria|p__Firmicutes|…|s__Faecalibacterium_prausnitzii`. MADAME keeps the deepest complete level (species, otherwise genus) and treats the values as relative abundances.'],
    commands: 'merge_metaphlan_tables.py profiles/*.txt > merged_abundance_table.txt',
  },
  {
    id: 'format-kraken', tools: ['kraken2', 'bracken'], group: 'Input formats', title: 'Kraken 2 / Bracken',
    body: ['Combine the per-sample reports into one table with lineages, for example as BIOM with `kraken-biom` (then convert to JSON) or join the Bracken outputs with `combine_bracken_outputs.py`. In a combined Bracken table the read counts (`_num` columns) are used as counts, and the fractions, taxonomy IDs and level are left out. It has no lineages, so add a taxonomy file to work at genus or family level. A combined table in MetaPhlAn style (`combine_mpa.py` of KrakenTools, or `--use-mpa-style`) is read directly: its species rows are used, as read counts.'],
    commands: `kraken-biom reports/*.bracken.report --fmt json -o kraken.biom.json
combine_bracken_outputs.py --files *.bracken -o bracken_combined.tsv           # no lineages`,
  },
  {
    id: 'format-functions', tools: ['humann', 'picrust2'], group: 'Input formats', title: 'Functional profiles: HUMAnN and PICRUSt2',
    body: [
      '**HUMAnN**: a joined `pathabundance` or `genefamilies` table (first header `# Pathway` or `# Gene Family`). Stratified rows such as `PWY-5100|g__Bacteroides.s__Bacteroides_vulgatus` become per-taxon contributions shown on Advanced analyses › Functional profiles.',
      '**PICRUSt2**: `path_abun_unstrat.tsv`, `pred_metagenome_unstrat.tsv` (KO, EC) with a first column `pathway` or `function`, and the long `pred_metagenome_contrib.tsv` (sample, function, taxon, taxon_function_abun) for contributions. EC numbers are grouped into their classes.',
    ],
    commands: `humann_join_tables -i humann_out -o pathabundance.tsv --file_name pathabundance
humann_renorm_table -i pathabundance.tsv -o pathabundance_relab.tsv -u relab   # optional`,
  },
  {
    id: 'format-taxonomy', tools: ['silva', 'gtdb', 'unite', 'pr2'], group: 'Input formats', title: 'Taxonomy file and lineage formats',
    body: [
      'A separate taxonomy file is matched to the table by feature ID: QIIME 2 `taxonomy.tsv` (Feature ID, Taxon, Confidence), or one column per rank (`Kingdom`/`Domain`, `Phylum`/`Division`, `Class`, `Order`, `Family`, `Genus`, `Species`).',
      'Lineage strings from SILVA (`D_0__` and `d__` prefixes), Greengenes and Greengenes2, GTDB, UNITE (ITS), PR2 (18S), MetaPhlAn, MGnify, mothur and plain semicolon lists are all parsed into seven ranks. Uninformative names (NA, uncultured, unidentified, metagenome, Incertae sedis placeholders) are treated as missing, so the feature is reported as "unclassified <parent>".',
    ],
    example: { name: 'example_taxonomy.tsv', content: TSV([['Feature ID', 'Taxon', 'Confidence'], ['ASV1', 'd__Bacteria; p__Bacillota; c__Clostridia; o__Lachnospirales; f__Lachnospiraceae; g__Blautia', '0.98'], ['ASV2', 'd__Bacteria; p__Bacteroidota; c__Bacteroidia; o__Bacteroidales; f__Bacteroidaceae; g__Bacteroides', '0.99'], ['ASV3', 'd__Bacteria; p__Cyanobacteria; c__Cyanobacteriia; o__Chloroplast', '0.91']]) },
  },
  {
    id: 'format-metadata', group: 'Input formats', title: 'Sample metadata',
    body: [
      'One row per sample. The sample ID is the column named `sample-id`, `sampleid`, `#SampleID`, `sample`, `sample_name` or `id` (otherwise the first column), and must match the table\'s sample names. A QIIME 2 `#q2:types` row is ignored. Each column becomes a variable; numeric columns are detected automatically. A row with more cells than the header is reported as an error, because its values would end up under the wrong names.',
      'Metadata are needed for any group comparison. Include subject and time columns for longitudinal analyses, batch or study columns for batch correction, and sample-type columns (blank, mock) for contamination checks.',
    ],
    example: { name: 'example_metadata.tsv', content: TSV([['sample-id', 'group', 'subject', 'day', 'batch', 'sample_type'], ['S1', 'Control', 'P01', '0', 'run1', 'stool'], ['S2', 'IBD', 'P02', '0', 'run1', 'stool'], ['S3', 'IBD', 'P02', '14', 'run2', 'stool']]) },
  },
  {
    id: 'format-tree', group: 'Input formats', title: 'Phylogeny (Newick)',
    body: ['A rooted Newick tree whose tip labels are the feature IDs of the table (QIIME 2 `rooted-tree`, FastTree, IQ-TREE). It enables UniFrac distances and Faith\'s phylogenetic diversity. Underscores and spaces in the names are treated alike. Tips without a feature are pruned; without a tree, a taxonomy-based tree is used where a tree is needed.'],
    example: { name: 'example_tree.nwk', content: '((ASV1:0.12,ASV2:0.30):0.05,ASV3:0.41);\n' },
  },
  {
    id: 'format-marker', group: 'Input formats', title: 'Representative sequences (FASTA)',
    body: ['A FASTA file of ASV or OTU sequences (QIIME 2 `dna-sequences.fasta`) can be attached on Marker genes. IDs may be MD5 hashes or the sequences themselves. Sequences are kept with the data and can be downloaded for the features that pass the filters.'],
    example: { name: 'example_dna-sequences.fasta', content: '>ASV1\nTACGTAGGGGGCAAGCGTTATCCGGATTTACTGGGTGTAAAGGGAGCGTAGACGGCATGGCAAGTCTGAAGTGAAAGGCCGGGGCTCAACCCCGG\n' },
  },
  {
    id: 'format-virome', tools: ['genomad', 'checkv', 'iphop', 'bacphlip', 'vcontact2'], group: 'Input formats', title: 'Viral annotations',
    body: [
      'A vOTU abundance table (e.g. CoverM `contig` mode) plus any of the usual annotation tables, added on the Load data page, one or several at a time: **geNomad** `*_virus_summary.tsv` (ICTV taxonomy), **CheckV** `quality_summary.tsv` (completeness, contamination, MIUViG quality, provirus), **iPHoP** `Host_prediction_to_genus_*.csv` (hosts), **BACPHLIP** or **PhaTYP** (lifestyle) and **vConTACT2** (viral clusters). IDs must match the table\'s contig names.',
    ],
  },
  {
    id: 'format-strains', tools: ['strainphlan', 'instrain'], group: 'Input formats', title: 'Strain comparisons',
    body: [
      'Added on Advanced analyses › Strain sharing: **StrainPhlAn** trees, one Newick file per species (e.g. `RAxML_bestTree.s__Bifidobacterium_longum.StrainPhlAn4.tre`; tips = sample names), from which MADAME computes normalised phylogenetic distances; **inStrain** `genomeWide_compare.tsv` (popANI per genome and sample pair; pairs with less than half the genome compared are skipped); or any table with species, sample1, sample2 and a distance or ANI column.',
      'Metadata define the relationships: a subject field (samples of the same person) and a family, household or donor-pair field (different people who are related).',
    ],
    commands: `strainphlan -s consensus_markers/*.json.bz2 --clade s__Bifidobacterium_longum -o out --phylophlan_mode accurate
inStrain compare -i sample1.IS sample2.IS sample3.IS -s genomes.stb -o compare.IS   # output/compare.IS_genomeWide_compare.tsv`,
  },
  {
    id: 'format-resistome', tools: ['card', 'amrfinder', 'genomad'], group: 'Input formats', title: 'Resistance genes (resistome)',
    body: [
      'Added on Advanced analyses › Resistome, several files at once, one per sample or per MAG; the sample or genome ID must appear in the file name. **RGI** (CARD) main output from contigs, proteins or MAGs (Perfect and Strict hits are used), **RGI bwt** `gene_mapping_data.txt` from reads (read counts per gene), **AMRFinderPlus** output (AMR elements only; with `--name`, one combined file is enough), or any genes × samples table with a `class` (and optional `mechanism`) column, such as ARGs-OAP or ShortBRED output. In such a table the sample columns carry the names of the loaded samples; other columns, such as gene length, are left out and listed.',
      'Add geNomad `plasmid_summary.tsv` for the same assemblies to flag genes on plasmids. With MAG files, each genome\'s genes are weighted by its abundance in every sample.',
    ],
    commands: `rgi main -i contigs.fa -o sample01_rgi -t contig --clean
rgi bwt -1 R1.fq.gz -2 R2.fq.gz -a kma -o sample01   # sample01.gene_mapping_data.txt
amrfinder -n contigs.fa --plus --name sample01 -o sample01_amrfinder.tsv`,
  },
  {
    id: 'format-crispr', feature: 'crispr', tools: ['minced', 'cctyper', 'propagate'], group: 'Input formats', title: 'CRISPR arrays, spacers and proviruses',
    body: [
      'Added on Advanced analyses › CRISPR & proviruses, several files at once: **MinCED** text output (arrays, repeats, spacers); **CRISPRCasTyper** `crisprs_all.tab` (arrays with predicted subtype) and `cas_operons.tab` (Cas operons and subtype); spacers as FASTA (headers name the array and the spacer index, e.g. `contig_12_CRISPR1_3`) or as a table with array, contig and spacer columns; a contig → genome table (MetaBAT / DAS Tool `contig2bin`) so arrays are assigned to MAGs; a **GTDB-Tk** summary to name the host genomes; a vOTU FASTA for spacer matching; and **PropagAtE** output for prophage activity.',
      'Arrays assembled per sample can carry the sample in a `sample` column or as a `sample|contig` prefix; they then enable the spacer-sharing view.',
    ],
    commands: `minced -minNR 3 assembly.fa minced.txt
cctyper assembly.fa cctyper_out            # crisprs_all.tab, cas_operons.tab, spacers/*.fa`,
  },
  {
    id: 'format-mapping', tools: ['coverm', 'quast'], group: 'Input formats', title: 'Read mapping and assembly',
    body: [
      '**CoverM** output with breadth of coverage enables the detection filter (a feature counts as present only when enough of its length is covered) and length normalisation. Load it as the abundance table, or add a covered-fraction table on Check data › Read mapping.',
      '**Mapping rates**: a table with sample, total and mapped reads (samtools flagstat summaries, MultiQC general statistics). **Assembly**: QUAST `report.tsv`.',
    ],
    commands: 'coverm contig -b mapped/*.bam -m count covered_fraction length -o coverm.tsv',
  },
  {
    id: 'format-mags', tools: ['checkm2', 'gtdb', 'drep', 'dram', 'coptr'], group: 'Input formats', title: 'Genome-resolved metagenomics (MAGs)',
    body: [
      'Load the genome abundance table (CoverM `genome` mode, or any genome × sample table), then add on Advanced analyses › MAGs: **CheckM2** `quality_report.tsv` (or CheckM), **GTDB-Tk** summary (taxonomy, novelty), **dRep** cluster tables, **DRAM** `product.tsv` or any genome × function table, and growth rates from **CoPTR** (log2 PTR) or **iRep**. Genome IDs are matched without FASTA extensions.',
    ],
    commands: 'coverm genome -b mapped/*.bam --genome-fasta-directory mags/ -m count covered_fraction length -o genomes.tsv',
  },
  {
    id: 'format-omics', group: 'Input formats', title: 'A second omics table (multi-omics)',
    body: ['Any numeric table measured on the same samples: metabolites, host transcripts, proteins, cytokines, clinical chemistry. Samples can be rows or columns; only the columns or rows with the ID of a loaded sample are read. Leave a cell empty when nothing was measured: a feature with a word in it (ND, <LOD) is left out and listed. Add it on the Multi-omics page.'],
    example: { name: 'example_metabolites.tsv', content: TSV([['metabolite', 'S1', 'S2', 'S3'], ['butyrate', '12.1', '4.3', '5.0'], ['deoxycholate', '0.82', '0.15', '0.20']]) },
  },

  // ---------------- analyses ----------------
  { id: 'data', open: 'data', group: 'Pages', title: 'Load data', body: ['Choose where the data come from: your files, a published study, a tutorial (simulated data, each built to show one topic; not for reporting) or a public repository (MGnify). Only the abundance table is required. Files are checked as soon as you choose them, and a problem is shown next to the file. You can add metadata later without loading the table again.'] },
  { id: 'check', open: 'check', group: 'Pages', title: 'Data check', body: ['Look here right after loading. The page says whether the data can be analysed, which samples were left out and why, how many reads each sample has, whether the metadata match and how large the groups are. The button beside a warning opens the page or the setting that deals with it. Further down are the sample table, where you can untick samples to leave them out, rarefaction curves and a taxonomy browser.', 'These words count as “no value” in metadata: blank, NA, N/A, NaN, null, unknown, missing, not applicable, not collected, not provided, not available, not recorded and restricted access. Samples without a value stay in plots (in grey) and are left out of tests that use the field. “none” counts as a value.'] },
  { id: 'public', tools: ['mgnify'], open: 'public', group: 'Pages', title: 'Public repositories (MGnify)', body: ['Search the studies that MGnify (EMBL-EBI) has analysed by keywords, accession, biome and sequencing type, or choose a topic. For each study found, MADAME looks up whether it is **ready to analyse**: it has a table of taxa, and its sample metadata have a field that can define groups (2 to 12 values, at least two of them with three or more samples, among the first 100 samples). Open a study to see its metadata and all its tables before you load it.', 'Load this study takes the table of the newest pipeline, for 16S/18S unless the title says that fungi were sequenced; every other table can be loaded too. Many studies do not give the diagnosis to the archives: load their table and add your own metadata table, with the run accessions as sample names. A study that holds several kinds of sequencing says so in the field sequencing type; compare within one kind.', 'The study becomes the working dataset for every view, can be compared with your own data in Meta-analysis, and is downloaded again when someone opens your share link. Six studies that are known to work are listed on the page. Studies that exist only as raw reads can be found on SRAscout (linked), processed with QIIME 2 or MGnify, and uploaded.'] },
  { id: 'marker', tools: ['silva', 'unite', 'pr2', 'rrndb'], open: 'marker', group: 'Pages', title: 'Marker genes (16S, 18S, ITS)', body: ['Detects the marker from the taxonomy and offers amplicon-specific clean-up: removal of chloroplast, mitochondrial, unassigned and off-target features; a classification-confidence filter; 16S copy-number correction with rrnDB 5.10 means (approximate: report results with and without it); ASV identifiers and matching ASVs with another study that used the same primers. ITS and 18S tables get a guidance card: the unidentified share at phylum, genus and species, ITS length variation (from attached sequences), UNITE species-hypothesis codes, and why no copy-number correction applies.'], refs: { rrndb: 'rrnDB', copynumber: 'limits of copy-number correction', silva: 'SILVA', unite: 'UNITE', pr2: 'PR2' } },
  { id: 'mapping', open: 'mapping', group: 'Pages', title: 'Read mapping', body: ['For read-mapping based tables: breadth-of-coverage detection filter (a few reads on a conserved region are not a detection), length normalisation, mapping rates per sample and assembly statistics.'] },
  { id: 'qc', open: 'qc', group: 'Pages', title: 'Contamination', body: ['decontam-style contaminant scores from DNA concentration (frequency method) and from blanks (prevalence method), and mock-community checks. Flagged features can be removed from every analysis.'], refs: { decontam: 'decontam', fierer: 'low-biomass samples' } },
  { id: 'absolute', open: 'absolute', group: 'Pages', title: 'Absolute abundance', body: ['Turns proportions into amounts with the total microbial load of each sample: a numeric metadata column (flow-cytometry cells or qPCR 16S copies per gram or mL, optionally divided by a sample mass column), or a spike-in of known amount (load = (reads − spike reads) / spike reads × amount added / mass; the spike is removed afterwards). Optional QMP rarefaction keeps reads in proportion to load. Shows the load by group and a relative-vs-absolute comparison that flags taxa changing only in proportion, only in amount, or in opposite directions. Composition and heatmaps use absolute values when the scale under Taxa in Settings is “absolute”; compositional methods (CLR, ALDEx2, LinDA) are unaffected by design.'], refs: { qmp: 'quantitative microbiome profiling', spikein: 'spike-ins', flow: 'flow cytometry' } },
  { id: 'batch', open: 'batch', group: 'Pages', title: 'Batch correction', body: ['MMUPHin-style location–scale correction of log relative abundances for technical batches (runs, kits, centres or studies), protecting the biological variables you name. Never use the variable you want to test as the batch. Ordinations before and after show the effect.'], refs: { mmuphin: 'MMUPHin', combat: 'ComBat' } },
  { id: 'composition', tools: ['krona'], open: 'composition', group: 'Pages', title: 'Composition and Krona', body: ['Choose relative abundance, raw counts, rarefied counts or configured absolute abundance for the bars and heatmap. CLR applies only to the heatmap because signed values cannot be stacked. TSV downloads use the displayed values. Sample clustering uses Euclidean distance across retained taxa on the chosen heatmap scale. Use Differential abundance to test differences.', '**Core microbiome** (a tab of this page): the share of samples in which each taxon is above a detection threshold, across thresholds, with the core of each group and the taxa all groups share. The core depends on the thresholds and on sequencing depth, so report both.', '**Neutral community model** (same tab; Sloan et al. 2006, fitted as Burns et al. 2016): how often each taxon occurs compared with random dispersal from a common pool; taxa above the prediction are more widespread than chance (selected or well dispersed), taxa below are more restricted.'], refs: { core: 'core microbiome', krona: 'Krona' } },
  { id: 'diversity', open: 'diversity', group: 'Pages', title: 'Diversity and ordination', body: ['Alpha diversity (observed, Shannon, Simpson, Chao1, Pielou, Faith\'s PD) with group tests; breakaway richness estimates with betta tests; beta diversity (Bray–Curtis, Jaccard, Aitchison, UniFrac) with PCoA or NMDS (Kruskal stress reported; < 0.1 good, > 0.2 poor; the 3D view computes a separate NMDS in three dimensions) and PERMANOVA (multi-term, strata), PERMDISP (do groups differ in spread? a significant PERMANOVA with a significant PERMDISP may reflect variability rather than a shift), ANOSIM, MiRKAT kernel association tests (an outcome against several distances at once, with covariates and an omnibus p), robust Aitchison PCA biplots, db-RDA and variance explained by metadata. Richness depends on depth: when depths differ, choose rarefied counts as the scale under Taxa in Settings, which brings every sample to the same number of reads for alpha diversity (Faith\'s PD uses all reads), or use breakaway.', '**Repeating a result.** On the Beta diversity page choose the distance and the number of permutations (199, 999, 4999 or 9999). “Automatic” takes 999 permutations for the comparison of the groups, and fewer for large tables where several terms or fields are tested; the page always shows the number that was used. The p-value is (b + 1)/(m + 1), where b of the m permutations reach the observed F, so 999 permutations cannot give a p-value below 0.001. With few samples the number of different arrangements sets the limit instead: two groups of three samples can be divided in only 10 ways, so p can hardly fall below 0.1, however many permutations you choose. The page says so when this applies. “Distance matrix (TSV)” saves all distances with full precision, and “PERMANOVA table (TSV)” saves the degrees of freedom, sums of squares, R², F and p with the distance, permutations, seed, samples and blocks. The session keeps your choices. Other programs draw other permutations, so F and R² should agree with vegan, while p can differ slightly.'], refs: { permanova: 'PERMANOVA', permdisp: 'PERMDISP', anosim: 'ANOSIM', mirkat: 'MiRKAT', dbrda: 'distance-based RDA', breakaway: 'breakaway', rpca: 'robust Aitchison PCA', unifrac: 'UniFrac' } },
  { id: 'metadata', group: 'Pages', open: 'metadata', title: 'Metadata quality', body: ['Review blanks and distinct values before filtering. Add cleaned values as a new field and choose it under Compare in Settings.'] },
  { id: 'workflow', group: 'Pages', open: 'workflow', title: 'Compare settings', body: ['Save a session or analysis ZIP to keep up to 20 saved settings. Reopen the session to restore them. Export a five-setting recipe for another dataset. Check the draft against the full methods and results.'] },
  { id: 'samples', group: 'Pages', open: 'samples', title: 'Sample explorer', body: ['Compare retained relative abundances in percentage points. Bray–Curtis describes dissimilarity. Ordination summarizes distances and cannot establish significance.'] },
  { id: 'taxon', group: 'Pages', open: 'taxon', title: 'Taxon explorer', body: ['Select a feature to inspect its lineage and associations. External searches send the selected name to the chosen service.'] },
  { id: 'robustness', group: 'Pages', open: 'robustness', title: 'Robustness analysis', body: ['Look at every taxon found by your comparison in eight ways, side by side: agreement of the methods, direction, other filters, other metadata in the model, possible confounders, other studies, leaving one study out, and heterogeneity between studies. There is no overall score, because the columns answer different questions.', 'Choose which metadata fields to adjust for and which field names the study, then start. "Not assessed" means that nothing was available to check, not that the finding failed. Studies can also come from the Meta-analysis page. Whole numbers in a field named like a batch, plate, centre or study are taken as groups.', 'When one study is left out, P is not corrected for the number of taxa. Read it together with the FDR of all studies in the same column.', 'Columns 1 to 5 use the same samples, and studies split from your data contain them too. They are not independent confirmations. A finding that is lost may only have lost power, for example through fewer samples.', 'The second part repeats the tests at every threshold of one filter.'] },
  { id: 'diagnostics', group: 'Pages', open: 'differential', title: 'Study design checks and uncertainty', body: [
    'Start with the experimental unit. For repeated subject IDs check the pairing, then choose a suitable block under Compare in Settings. A column name cannot establish independence.',
    'MADAME flags a smaller group below six samples, more than threefold size imbalance, a difference in read depth between the groups and non-overlapping low-cardinality metadata. Sparsity above 80% prompts a filter sensitivity check. These thresholds guide review.',
    '**Read depth of the groups.** For read counts, Check data always shows the median and mean reads of the two groups that are compared, the ratio of the means, and whether depth goes along with the group (Welch t-test on log10 reads, one mean per subject when subjects repeat). MADAME asks for a review when the means differ by more than 1.5-fold, or by at least 1.1-fold with P below 0.01. Take unequal depth seriously: in simulations of a sparse 16S table without any true difference and with 100 samples per group, a 1.35-fold difference in depth gave at least one call in 16% of the tables, and a twofold difference in 99%. In deeply sequenced tables, and with 10 samples per group, the effect was small, so many of these warnings will turn out to be harmless. The reverse also happens: when depth varies widely within the groups, a harmful difference can stay without a warning, so look at the depths as well. The scale “rarefied counts” changes the plots, not this test; rarefy the table before loading it and compare the results. Tables of proportions have no read depth to compare.',
    'MADAME also names metadata fields that both groups share, but in different proportions. Such a field, for example a batch that holds most of one group, can produce differences by itself. First decide what the field is. Compare again with a possible cause (batch, centre, age) in a design formula, or look at the Robustness page. Do not adjust for a consequence of the condition, such as a symptom or a test result. Batches numbered 1, 2, 3 are treated as groups.',
    'A field is named when its association with the groups has a strength of at least 0.1 (Cramér’s V for categories, the correlation of the ranks for numbers) and P is below 0.01. Repeated samples count once per subject. Each field is checked by itself, so with many fields one or two can be named by chance. Not checked are IDs, fields with more than 20 different words or dates (group dates into months or batches first), and fields that are missing in more than half of a group. Weaker imbalances can matter too.',
    'Download CLR uncertainty gives pointwise 95% Welch intervals in log2 units and the fraction of single-sample omissions preserving effect direction. These intervals assume independent observations and do not adjust for multiple testing. They describe the CLR method only. Undefined Welch tests cannot vote.',
    'The consensus volcano places each taxon at the smallest per-method FDR at which the voting rule would call it (see Differential abundance). This is a vote threshold, not a combined p-value. Taxa that the rule cannot call at any threshold are left out. Use a prespecified method for formal inference.',
    'Proportions, signal intensities and absolute abundances are not read counts, so methods that model counts are off. Relative tables retain positive proportions for observed richness. Two-group differential analysis of such tables requires agreement between CLR Welch and Wilcoxon, and design models use CLR regression alone without consensus. Networks use positive proportions for prevalence and a proportional CLR offset. SparCC, neutral fitting and Dirichlet multinomial mixtures require count data.',
  ] },
  { id: 'differential', open: 'differential', group: 'Pages', title: 'Differential abundance', body: ['Four methods run side by side (CLR + Welch t, Wilcoxon, ALDEx2-like, LinDA-like), each validated against its R reference; their votes give the consensus. Use a design formula for covariates, numeric variables or paired samples. Optional server runs of ANCOM-BC2, MaAsLin 3, LinDA and ALDEx2 join the consensus. Heat trees and cladograms show the changes on the taxonomy.', '**The voting rule.** A method votes “more” or “less” for a taxon when its adjusted P is below the FDR threshold; the direction is the one its test supports (for Wilcoxon the ranks, for ALDEx2 the mean CLR), which can differ from the sign of the ratio in its column. A taxon is a **consensus hit** when three things hold: (1) enough votes: at least two methods and at least half of them; (2) more votes for this direction than against it; (3) the median log2 fold change of the methods points the same way. A method without an estimate does not vote but still counts, so missing tests make a hit harder, not easier. Proportions allow two methods (CLR + Welch t and Wilcoxon), and both must agree. This rule was tested on its own: it is cautious when groups are comparable, but it does not correct for a batch, and it shows changes relative to the rest of the community. When enough methods find a taxon but contradict each other or the median, the table says “methods disagree” and the taxon is not a hit.', '**What the columns mean.** *log2FC* is the median of the methods\' estimates: the size of the change. *Methods* counts the votes: how many methods agree. *RRA q* is Robust Rank Aggregation: whether the taxon ranks near the top in every method (taxa with equal p-values share the largest rank of their tie, and a missing p-value ranks last). They answer different questions and are not combined into one p-value.', '**Heat tree and cladogram** (a tab of this page) also shows LEfSe LDA scores: Kruskal–Wallis on clades at every rank, then LDA effect sizes (abundances scaled to 10^6, 30 bootstraps). LEfSe does not correct for multiple testing; treat these scores as exploratory. Consensus votes also have no guaranteed FDR.'], refs: { aldex2: 'ALDEx2', linda: 'LinDA', rra: 'Robust Rank Aggregation', ancombc2: 'ANCOM-BC2', maaslin3: 'MaAsLin 3', nearing: 'method disagreement', lefse: 'LEfSe' } },
  { id: 'enrichment', tools: ['bugsigdb'], open: 'enrichment', group: 'Pages', title: 'Taxon-set enrichment', body: ['Ranks taxa by their differential effect and tests whether published signatures (BugSigDB) or microbial traits are enriched among them (KS test, Fisher). Interprets a list of hits against prior studies. Published signatures describe what is higher in the condition, so use the healthy group as the reference; otherwise your hits point the other way.'], refs: { bugsigdb: 'BugSigDB', taxsea: 'enrichment along a ranking', madin: 'microbial traits' } },
  { id: 'ml', tools: ['siamcat'], open: 'ml', group: 'Pages', title: 'Machine learning (prediction)', body: ['SIAMCAT-style penalised logistic regression with nested cross-validation (normalisation fitted on training folds only), ROC and precision–recall curves, feature weights and a confounder screen. A high AUROC does not prove causation; check confounders and validate on another cohort. A cross-validated AUROC describes the study it comes from. In five public colorectal cancer cohorts, a model trained on one cohort reached 0.73 on average within that cohort and 0.64 in the others; a model trained on four cohorts reached 0.77 in the fifth. With several studies loaded, this page can test the same for your data.', 'Random forest (same page): two or more groups, out-of-bag error with the confusion matrix, and importance as the mean decrease in out-of-bag accuracy when a taxon is permuted.', 'Log-ratio signature (same page; coda4microbiome): the smallest balance of numerator against denominator taxa that predicts the outcome, from an elastic net on all pairwise log-ratios, with cross-validated AUC or correlation.'], refs: { siamcat: 'SIAMCAT', glmnet: 'penalised regression', breiman: 'random forests', coda: 'log-ratio signature', dome: 'reporting' } },
  { id: 'network', tools: ['norma', 'arena3d', 'cytoscape'], open: 'network', group: 'Pages', title: 'Networks', body: ['Co-occurrence networks from SparCC, CLR correlations or proportionality, with FDR control, modules, hubs, twelve layouts, a 3D view and differential networks between groups (experimental). Networks are hypotheses: correlation is not interaction. Open any network in NORMA, Arena3D or Cytoscape.', '**Pattern search** (a tab of this page): the taxa that correlate (Spearman or Pearson, on CLR or relative values, BH across taxa) with a chosen taxon, a numeric variable, or a trend across the groups in an order you set.'], refs: { sparcc: 'SparCC', norma: 'NORMA', arena3d: 'Arena3D', cytoscape: 'Cytoscape' } },
  { id: 'types', open: 'types', group: 'Pages', title: 'Community types', body: ['Dirichlet-multinomial mixtures group samples into community types (enterotypes, community state types) and choose their number by the Laplace approximation.'], refs: { dmm: '' } },
  { id: 'sources', open: 'sources', group: 'Pages', title: 'Source tracking', body: ['FEAST estimates which share of each sink sample comes from each source (e.g. mother, environment, blanks) and how much is unknown.'], refs: { feast: 'FEAST' } },
  { id: 'longitudinal', open: 'longitudinal', group: 'Pages', title: 'Longitudinal analysis', body: ['Trajectories per subject, volatility, distance to baseline and intraclass correlation. Set the subject and time fields; use a design formula with the subject as block for tests.', 'Community dynamics: subjects clustered by their distance-from-baseline curves (k-means, k chosen by silhouette), and stability after a disturbance window (displacement, final distance, recovery = 1 − final/displacement).', ...when('glv', 'Interactions: a generalised Lotka–Volterra model fitted by ridge regression to consecutive samples, whose coefficients are hypotheses about who affects whom.')], refs: { qiime2long: 'q2-longitudinal', resilience: 'resistance and resilience', glv: 'gLV' } },
  { id: 'groups', open: 'groups', group: 'Pages', title: 'Multiple groups and group × time', body: ['For three or more groups: Kruskal–Wallis per taxon on CLR values with BH correction, every pairwise Wilcoxon contrast, a heatmap of group means, and global plus pairwise PERMANOVA (BH-adjusted). Group × time compares per-subject CLR slopes against time between groups, which respects repeated measures without a mixed model. Subjects with samples in more than one group take no part.', 'Indicator species (IndVal.g): taxa specific to a group (A) and present in most of its samples (B), with permutation p and FDR; optionally for combinations of groups.'], refs: { summary: 'summary measures', indval: 'indicator species', indicspecies: 'indicator species, permutation test' } },
  { id: 'power', open: 'power', group: 'Pages', title: 'Power and sample size', body: ['**Experimental**: use the numbers to compare designs, not as a guarantee. Uses the loaded data as a pilot: per-taxon power to detect a chosen fold change at each sample size (two-sample t test on CLR values with Benjamini–Hochberg correction, using the variability of each taxon and the share of samples that contain it), the sample size for 80% power, and PERMANOVA power by resampling the observed community difference.', 'A small pilot gives an uncertain estimate, so the page names a sufficient size for PERMANOVA only up to half of the smaller group. The sample size holds when about as many taxa rise as fall. In our tests it gave the median taxon a power of 0.86 to 0.94 then, but only 0.64 to 0.82 when all changed taxa rose. Samples are treated as independent, so keep one sample per subject.'], refs: { jung: 'sample size under FDR control', micropower: 'PERMANOVA power' } },
  { id: 'storms', open: 'storms', group: 'Pages', title: 'STORMS reporting checklist', body: ['The STORMS checklist for microbiome papers, with every item MADAME knows (data type, filters, normalisation, methods, controls, batch correction) filled in from your session; type the rest (laboratory work, study design). Notes are kept in this browser per dataset; export as Markdown or TSV for the supplement.'], refs: { storms: 'STORMS' } },
  { id: 'filters', group: 'Using MADAME', title: 'Feature filters', body: ['**Taxa** in Settings sets the rank, the prevalence filter (present above a detection threshold in a share of samples), the minimum reads per sample, a low-count filter (at least N reads in a share of samples; MicrobiomeAnalyst uses 4 reads in 20%) and a low-variance filter (drop the least variable 5–30% of taxa by IQR, SD or CV). Every filter acts on all pages and is written into the methods text.'] },
  { id: 'session', group: 'Using MADAME', title: 'Save and reopen a session', body: ['**Save session** (at the top) writes one .madame.json file with the data, every setting, selections, taxon lists and figure styles. **Open session** restores it, also on another computer. On tablets and phones both are in the **Session** menu. The file stays on your disk: nothing is uploaded. Use it to share an analysis privately or to attach it to a paper.'] },
  { id: 'meta', open: 'meta', group: 'Pages', title: 'Meta-analysis', body: ['Load each cohort in turn, set its comparison and add it; MADAME combines per-taxon effects with random-effects meta-analysis (REML or DerSimonian–Laird), with I², forest plots and leave-one-out.'], refs: { metafor: 'metafor', hartungknapp: 'Hartung-Knapp test', inthout: 'error rates with few studies' } },
  { id: 'functions', tools: ['humann', 'picrust2'], open: 'functions', group: 'Pages', title: 'Functional profiles', body: ['Pathway and gene-family profiles (HUMAnN, PICRUSt2) analysed like taxa, plus which taxa contribute to each function. PICRUSt2 profiles are predictions from marker genes, not measurements.', ...when('activity', 'Activity: add an RNA table of the same samples (metatranscriptome, or rRNA next to rDNA) to get log2 RNA/DNA ratios per feature and sample, and compare them between groups. A high ratio means more transcription per gene copy, not faster growth.')], refs: { humann3: 'HUMAnN 3', picrust2: 'PICRUSt2', picrust2sc: 'reference database of PICRUSt2', franzosa: '', abuali: '' } },
  { id: 'mags', tools: ['checkm2', 'gtdb', 'dram'], open: 'mags', group: 'Pages', title: 'MAGs', body: ['Genome quality (CheckM2, MIMAG classes and a quality filter), novelty (GTDB-Tk), metabolic potential (DRAM) of the community, and growth rates (CoPTR, iRep).', ...when('exchange', 'Metabolic complementarity: for each pair of abundant genomes, the share of modules one lacks (< 50% complete) that the other has (≥ 75%), with their co-abundance across samples: candidates for cross-feeding, not proof of exchange.'), ...when('bgc', 'Biosynthetic gene clusters: add antiSMASH JSON (one file per genome, named after it), GECCO clusters.tsv or any genome/product table. Clusters are grouped into classes (NRPS, PKS, RiPP, terpene, siderophore…) and weighted by genome abundance per sample; clusters on contig edges are flagged as possibly incomplete.')], refs: { mimag: 'MIMAG', checkm2: 'CheckM2', gtdbtk: 'GTDB-Tk', dram: 'DRAM', coptr: 'CoPTR', complementarity: 'complementarity', antismash: 'antiSMASH', gecco: 'GECCO' } },
  { id: 'virome', tools: ['genomad', 'checkv', 'iphop'], open: 'virome', group: 'Pages', title: 'Virome', body: ['vOTU quality (CheckV), ICTV taxonomy (geNomad), predicted hosts (iPHoP) and lifestyles, viral abundance by host, virus–host coupling against the bacteriome, virus–host network structure (nestedness, modularity), and the share of the virome that is integrated in host genomes (proviruses, from CheckV or geNomad).'], refs: { genomad: 'geNomad', checkv: 'CheckV', iphop: 'iPHoP', miuvig: 'MIUViG' } },
  { id: 'strains', open: 'strains', tools: ['strainphlan', 'instrain'], group: 'Pages', title: 'Strain sharing', body: ['Calls the same strain in two samples when their distance is below a per-species threshold (by default the 3rd percentile of distances between unrelated people) or their popANI is above a cut-off. Shows strain-sharing rates (shared ÷ species profiled in both) for the same person, related and unrelated people with a Wilcoxon test, which species are shared, and each species\' distance distribution with its threshold. Sharing fits transmission, but does not prove it or show its direction.', ...when('transmission', 'A network links the people who share strains.')], refs: { strains: 'strain sharing', ferretti: 'mother–infant strains', metaphlan4: 'StrainPhlAn 4', instrain: 'inStrain' } },
  { id: 'resistome', open: 'resistome', tools: ['card', 'amrfinder'], group: 'Pages', title: 'Resistome', body: ['Resistance genes per sample by drug class (load or share), resistance load and each drug class compared between the two groups (Wilcoxon, FDR), the share of genes on plasmids, and which genomes carry which classes. The resistome can become the working dataset (genes as features, drug class → mechanism → gene family → gene), so differential abundance, diversity, networks and prediction run on it, or a second table to correlate genes with taxa in Multi-omics.'], refs: { card: 'CARD and RGI', amrfinder: 'AMRFinderPlus' } },
  { id: 'crispr', feature: 'crispr', open: 'crispr', tools: ['minced', 'cctyper', 'propagate'], group: 'Pages', title: 'CRISPR & proviruses', body: ['Cas subtypes of the hosts; spacers matched to the vOTU sequences (up to two mismatches, both strands) as a host–virus immunity network that can be added to the virome as CRISPR host evidence; spacer sharing between samples; and the share of the virome that is integrated (proviruses) or induced (PropagAtE). A spacer match shows past infection and immunity, not current infection.'], refs: { shmakov: 'spacer–protospacer matching', makarova: 'Cas classification', cctyper: 'CRISPRCasTyper', propagate: 'PropagAtE' } },
  { id: 'integration', open: 'integration', group: 'Pages', title: 'Multi-omics', body: ['Links taxa to a second table on the same samples: Mantel and Procrustes agreement, taxon–feature correlations (heatmap and bipartite network) and sparse PLS.'], refs: { spls: 'sparse PLS', mixomics: 'mixOmics' } },
  { id: 'lists', open: 'lists', group: 'Pages', title: 'Taxon lists', body: ['Save selections and results as named lists and compare them with UpSet and Venn diagrams.'] },
  { id: 'code', tools: ['r', 'bioconductor', 'phyloseq'], open: 'code', group: 'Pages', title: 'R / Python code and methods text', body: ['Download analysis ZIP saves the imported dataset, processed tables, settings, up to 100 recent settings states, diagnostics, checksums and any current differential results. It also holds the matrix of distances between the samples (up to 500 samples), and manifest.json names the distance, permutations and seeds of the diversity tests. The methods text describes the diversity tests only after their pages have shown a result for the current settings. Use Add to ZIP on SVG figures and select the snapshots for inclusion before downloading. Snapshots are cleared on dataset changes or reload. The file may contain sensitive metadata and saved lists. Extract it locally. Open analysis.madame.json with **Open** at the top. Check the R and Python examples before use, especially for complex designs. They reproduce selected steps only.'] },
  { id: 'api', open: 'api', group: 'Pages', title: 'REST API', body: ['A stateless API (OpenAPI description at /api/v1/openapi.json) to process a table and get diversity, differential abundance and the consensus as JSON, for pipelines and notebooks. Try every endpoint on the API page.'] },

  // ---------------- questions ----------------
  { id: 'faq-methods', group: 'Questions', title: 'Why several differential-abundance methods?', body: ['Different methods give different answers on the same data, and no single method is best everywhere. Showing them side by side, and calling a taxon only when at least half agree, makes results depend less on the choice of method. It does not guarantee a false discovery rate.'], refs: { nearing: '' } },
  { id: 'faq-validation', group: 'Questions', title: 'Are the results the same as in R?', body: ['Each module that follows a published package was run on the same inputs in R and compared (UniFrac, SparCC, PERMANOVA, ALDEx2, LinDA, decontam, metafor, glmnet/SIAMCAT, breakaway, MMUPHin, gemelli, DirichletMultinomial, FEAST and others). The stored SELEX comparison differs on three ALDEx2-like calls. The validation reports are in the source repository.', '**Three kinds of evidence** answer three questions, and one does not replace another. *Numerical agreement*: does MADAME compute the same as the reference software? *Calibration*: does a method keep its error rate on realistic data, with uneven depth, many zeros and correlated taxa? *Generalisation*: does a finding hold in other studies? The first is shown for most modules, the second by simulation for differential abundance, meta-analysis and power, and the third by predicting colorectal cancer in cohorts that were not used for training. The consensus kept its false calls low in tables with similar depth and independent samples, but not with unequal depth, an ignored batch or repeated samples of one subject.'] },
  { id: 'faq-zeros', group: 'Questions', title: 'How are zeros and compositionality handled?', body: ['Sequencing gives relative, not absolute, abundances. MADAME uses log-ratio methods (CLR, Aitchison distance) by default, adds a pseudocount where a log is needed, and runs statistics on taxa detected in enough samples (the prevalence filter under Taxa in Settings).'] },
  { id: 'faq-size', group: 'Questions', title: 'How large can my data be?', body: ['Up to 200 MB per file. Tables up to about 20,000 features × 1,000 samples load as they are; above that, features seen in one sample and those beyond the 20,000 most abundant are removed before analysis (you can switch this off); the dataset note says how many and what share of the reads they held. Heavy steps run in Web Workers with progress bars and can be cancelled. Raw reads (FASTQ) are not accepted: process them with QIIME 2, DADA2, MetaPhlAn, Kraken or MGnify first.'] },
  { id: 'faq-browsers', group: 'Questions', title: 'Which browsers and devices?', body: ['Current Chrome, Edge, Firefox and Safari on desktop, tablets and phones. On phones, figures scroll sideways or open full screen.'] },
  { id: 'faq-cite', group: 'Questions', title: 'How to cite', body: ['Cite MADAME and the methods you used: the methods paragraph under Report & export lists references for the filters, the differential tests and the figures you saved to the ZIP. Add those of any other analysis you report. For the published studies on Load data, cite the original studies shown on their cards.'] },
  { id: 'references', group: 'Questions', title: 'References', list: 'references', body: [`The publications behind the methods, input formats and example data, each with its DOI or PubMed record. Checked against Crossref and PubMed on ${CHECKED}.`] },
  { id: 'glossary', group: 'Questions', title: 'Glossary', body: [], points: [
    '**ASV / OTU**: amplicon sequence variant (exact sequence) / operational taxonomic unit (cluster of similar sequences).',
    '**CLR**: centred log-ratio, log of each abundance divided by the geometric mean of the sample.',
    '**FDR**: false discovery rate (Benjamini–Hochberg adjusted p-value).',
    '**PERMANOVA**: permutation test of group differences in a distance matrix; R² is the share of variation explained.',
    '**PCoA**: principal coordinates analysis, a 2-D map of sample distances.',
    '**Prevalence**: share of samples in which a taxon is detected.',
    '**vOTU / MAG**: viral OTU (species-level viral contig cluster) / metagenome-assembled genome.',
  ] },
];
