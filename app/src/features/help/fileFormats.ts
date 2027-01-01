// What a file looks like, for every place that takes one: the rule, and a small example of each kind of file it reads. The same
// examples stand in the tooltips beside the file buttons and in Help. src/test/bugs_formats.ts reads each one with the parser of
// its place, so an example can never show something that MADAME refuses. Sample and feature IDs agree within a place.
import { offered, type Feature } from '../../app/postponed';
import type { FileKind } from '../../lib/core/files';

/** Every place with a file button or a drop box. */
export type Place = 'table' | 'meta' | 'taxonomy' | 'tree' | 'viral' | 'mags' | 'mapping' | 'resistome' | 'strains' | 'omics' | 'confidence' | 'asvs' | 'fasta'
  | 'copynumbers' | 'curated' | 'recipe' | 'crispr' | 'bgc' | 'rna';

export interface Format {
  /** the tool or the kind of table, as the choice is called */
  tool: string;
  /** a typical file name */
  file: string;
  /** the first lines of such a file; '' when it cannot be shown as text */
  text: string;
  /** what this file is used for, or what to watch */
  note?: string;
}
export interface PlaceInfo { title: string; rule: string; kind: FileKind; formats: Format[]; also?: string; /** Help topic */ topic?: string; feature?: Feature }

const TSV = (...rows: string[]) => rows.map((r) => r.split(' | ').join('\t')).join('\n') + '\n';
const BLAUTIA = 'd__Bacteria; p__Bacillota; c__Clostridia; o__Lachnospirales; f__Lachnospiraceae; g__Blautia';
const BACTEROIDES = 'd__Bacteria; p__Bacteroidota; c__Bacteroidia; o__Bacteroidales; f__Bacteroidaceae; g__Bacteroides';
const ESCHERICHIA = 'd__Bacteria; p__Pseudomonadota; c__Gammaproteobacteria; o__Enterobacterales; f__Enterobacteriaceae; g__Escherichia-Shigella';
// three ASVs of the V4 region (the first 100 bases)
export const SEQ = [
  'TACGTAGGGGGCAAGCGTTATCCGGATTTACTGGGTGTAAAGGGAGCGTAGACGGCATGGCAAGTCTGAAGTGAAAGGCCGGGGCTCAACCCCGGGACTG',
  'TACGGAGGATCCGAGCGTTATCCGGATTTATTGGGTTTAAAGGGAGCGTAGGTGGACTGGTAAGTCAGTTGTGAAAGTTTGCGGCTCAACCGTAAAATTG',
  'TACGGAGGGTGCAAGCGTTAATCGGAATTACTGGGCGTAAAGCGCACGCAGGCGGTTTGTTAAGTCAGATGTGAAATCCCCGGGCTCAACCTGGGAACTG',
];
const TAXONOMY = TSV('Feature ID | Taxon | Confidence', `ASV1 | ${BLAUTIA} | 0.98`, `ASV2 | ${BACTEROIDES} | 0.99`, `ASV3 | ${ESCHERICHIA} | 0.91`);

export const PLACES: Record<Place, PlaceInfo> = {
  table: {
    title: 'Abundance table', topic: 'format-table', kind: 'table',
    rule: 'Features (ASVs, OTUs, taxa, genomes, functions) are rows and samples are columns. The first column holds the feature IDs. Every value is a number of 0 or more. A taxonomy column is optional. Tables of DADA2, with samples as rows, are turned automatically.',
    formats: [
      { tool: 'Any table', file: 'example_feature-table.tsv', text: TSV('#OTU ID | S1 | S2 | S3 | taxonomy', `ASV1 | 1203 | 88 | 450 | ${BLAUTIA}`, `ASV2 | 15 | 930 | 312 | ${BACTEROIDES}`, `ASV3 | 0 | 41 | 7 | ${ESCHERICHIA}`) },
      { tool: 'DADA2', file: 'seqtab.tsv', text: TSV(` | ${SEQ.join(' | ')}`, 'S1 | 1203 | 15 | 0', 'S2 | 88 | 930 | 41', 'S3 | 450 | 312 | 7'), note: 'Samples are rows here, and the names of the columns are the sequences.' },
      { tool: 'MetaPhlAn', file: 'merged_abundance_table.txt', text: TSV('#mpa_vJun23_CHOCOPhlAnSGB_202403', 'clade_name | S1 | S2 | S3', 'k__Bacteria | 100.0 | 100.0 | 100.0', 'k__Bacteria|p__Firmicutes|c__Clostridia|o__Eubacteriales|f__Lachnospiraceae|g__Blautia|s__Blautia_wexlerae | 61.2 | 8.4 | 40.1', 'k__Bacteria|p__Bacteroidota|c__Bacteroidia|o__Bacteroidales|f__Bacteroidaceae|g__Bacteroides|s__Bacteroides_uniformis | 38.8 | 91.6 | 59.9'), note: 'The merged table of all samples, not the profile of one.' },
      { tool: 'Bracken', file: 'bracken_combined.tsv', text: TSV('name | taxonomy_id | taxonomy_lvl | S1.bracken_num | S1.bracken_frac | S2.bracken_num | S2.bracken_frac', 'Blautia wexlerae | 418240 | S | 1203 | 0.98768 | 88 | 0.08644', 'Bacteroides uniformis | 820 | S | 15 | 0.01232 | 930 | 0.91356'), note: 'From combine_bracken_outputs.py. It holds no lineages: to analyse genera or higher ranks, also load a taxonomy file.' },
      { tool: 'CoverM', file: 'genomes.tsv', text: TSV('Genome | S1 Read Count | S1 Covered Fraction | S1 Length | S2 Read Count | S2 Covered Fraction | S2 Length', 'bin.1 | 10234 | 0.92 | 4512300 | 402 | 0.31 | 4512300', 'bin.2 | 881 | 0.44 | 3420334 | 20411 | 0.97 | 3420334'), note: 'CoverM takes the sample names from the file names, so name the BAM files after your samples (S1.bam). The covered fraction switches on the detection filter.' },
      { tool: 'HUMAnN', file: 'pathabundance.tsv', text: TSV('# Pathway | S1_Abundance | S2_Abundance | S3_Abundance', 'PWY-5100: pyruvate fermentation to acetate and lactate II | 812.4 | 640.1 | 701.9', 'PWY-5100: pyruvate fermentation to acetate and lactate II|g__Blautia.s__Blautia_wexlerae | 512.4 | 40.1 | 301.9'), note: 'Samples joined with humann_join_tables. Rows with a | show which species contribute.' },
      { tool: 'PICRUSt2', file: 'pred_metagenome_unstrat.tsv', text: TSV('function | S1 | S2 | S3', 'ko:K00001 | 1290.5 | 874.0 | 1022.3', 'ko:K00626 | 310.0 | 522.8 | 498.1'), note: 'PICRUSt2 writes this file as .tsv.gz. Unpack it first.' },
    ],
    also: 'Also read: BIOM 1.0 (JSON) and BIOM 2.1 (HDF5), the .zip file that Qiita gives for a table, MGnify tables, and mpa-style tables of Kraken 2.',
  },
  meta: {
    title: 'Sample metadata', topic: 'format-metadata', kind: 'metadata',
    rule: 'One row per sample. The first column holds the sample names, written exactly as in the abundance table. Every other column is a variable.',
    formats: [
      { tool: 'Any table', file: 'example_metadata.tsv', text: TSV('sample-id | group | subject | day | batch | sample_type', 'S1 | Control | P01 | 0 | run1 | stool', 'S2 | IBD | P02 | 0 | run1 | stool', 'S3 | IBD | P02 | 14 | run2 | stool') },
      { tool: 'QIIME 2', file: 'sample-metadata.tsv', text: TSV('sample-id | group | age', '#q2:types | categorical | numeric', 'S1 | Control | 34', 'S2 | IBD | 41', 'S3 | IBD | 41') },
    ],
    also: 'Tabs or commas separate the columns.',
  },
  taxonomy: {
    title: 'Taxonomy', topic: 'format-taxonomy', kind: 'taxonomy',
    rule: 'One row per feature, with the IDs of the abundance table: either the whole lineage in one column, or one column per rank.',
    formats: [
      { tool: 'QIIME 2', file: 'example_taxonomy.tsv', text: TAXONOMY },
      { tool: 'DADA2', file: 'taxonomy.tsv', text: TSV(' | Kingdom | Phylum | Class | Order | Family | Genus', 'ASV1 | Bacteria | Bacillota | Clostridia | Lachnospirales | Lachnospiraceae | Blautia', 'ASV2 | Bacteria | Bacteroidota | Bacteroidia | Bacteroidales | Bacteroidaceae | Bacteroides'), note: 'DADA2 names the rows by their sequences. They must be the names of the abundance table.' },
    ],
    also: 'Lineages from SILVA, Greengenes2, GTDB, UNITE, PR2 and MetaPhlAn are recognised.',
  },
  tree: {
    title: 'Phylogeny', topic: 'format-tree', kind: 'tree',
    rule: 'A rooted tree in Newick format. The names at its tips are the feature IDs of the abundance table.',
    formats: [{ tool: 'Newick', file: 'example_tree.nwk', text: '((ASV1:0.12,ASV2:0.30):0.05,ASV3:0.41);\n' }],
    also: 'From the QIIME 2 rooted tree, FastTree or IQ-TREE. It enables UniFrac and Faith’s PD.',
  },
  viral: {
    title: 'Viral annotations', topic: 'format-virome', kind: 'viral',
    rule: 'The first column holds the vOTU or contig IDs, the same as in the abundance table. You can add several files.',
    formats: [
      { tool: 'geNomad', file: 'contigs_virus_summary.tsv', text: TSV('seq_name | length | topology | coordinates | n_genes | genetic_code | virus_score | fdr | n_hallmarks | marker_enrichment | taxonomy',
        'vOTU_1 | 41230 | No terminal repeats | NA | 58 | 11 | 0.9712 | NA | 9 | 61.2000 | Viruses;Duplodnaviria;Heunggongvirae;Uroviricota;Caudoviricetes;;', 'vOTU_2 | 5386 | DTR | NA | 9 | 11 | 0.9345 | NA | 3 | 11.8000 | Viruses;Monodnaviria;Sangervirae;Phixviricota;Malgrandaviricetes;Petitvirales;Microviridae'), note: 'Taxonomy (down to the family), length and topology.' },
      { tool: 'CheckV', file: 'quality_summary.tsv', text: TSV('contig_id | contig_length | provirus | proviral_length | gene_count | viral_genes | host_genes | checkv_quality | miuvig_quality | completeness | completeness_method | contamination | kmer_freq | warnings',
        'vOTU_1 | 41230 | No | NA | 58 | 31 | 0 | High-quality | High-quality | 96.4 | AAI-based (high-confidence) | 0.0 | 1.0 | ', 'vOTU_2 | 5386 | No | NA | 9 | 8 | 0 | Complete | High-quality | 100.0 | DTR (high-confidence) | 0.0 | 1.0 | '), note: 'Completeness and quality.' },
      { tool: 'iPHoP', file: 'Host_prediction_to_genus_m90.csv', text: 'Virus,AAI to closest RaFAH reference,Host genus,Confidence score,List of methods\nvOTU_1,62.10,d__Bacteria;p__Bacteroidota;c__Bacteroidia;o__Bacteroidales;f__Bacteroidaceae;g__Bacteroides,95.20,CRISPR;97.10 blast;93.40\nvOTU_2,88.40,d__Bacteria;p__Pseudomonadota;c__Gammaproteobacteria;o__Enterobacterales;f__Enterobacteriaceae;g__Escherichia,97.70,blast;98.20\n', note: 'Predicted host genus. A virus can have several rows; the host with the highest score counts as its main host.' },
      { tool: 'BACPHLIP', file: 'contigs.fasta.bacphlip', text: TSV(' | Virulent | Temperate', 'vOTU_1 | 0.0375 | 0.9625', 'vOTU_2 | 0.9881 | 0.0119'), note: 'Lifestyle: virulent or temperate. Reliable only for complete or nearly complete genomes.' },
      { tool: 'vConTACT2', file: 'genome_by_genome_overview.csv', text: 'Genome,Kingdom,Phylum,Class,Order,Family,Genus,preVC,VC Status,VC,VC Size\nvOTU_1,Unassigned,Unassigned,Unassigned,Unassigned,Unassigned,Unassigned,preVC_12,Clustered,VC_12_0,4\nvOTU_2,Unassigned,Unassigned,Unassigned,Unassigned,Unassigned,Unassigned,preVC_40,Clustered,VC_40_1,7\n', note: 'Viruses in the same cluster (VC) probably belong to the same genus. The real file has more columns.' },
    ],
    also: 'Also read: PhaTYP, and any table with columns such as taxonomy, host, lifestyle or completeness.',
  },
  mags: {
    title: 'Genome files', topic: 'format-mags', kind: 'grid',
    rule: 'Each file has one row per genome. Use the genome names of the loaded abundance table; endings such as .fa are ignored. You can add several files at once.',
    formats: [
      { tool: 'CheckM2', file: 'quality_report.tsv', text: TSV('Name | Completeness | Contamination | Completeness_Model_Used | Translation_Table_Used | Coding_Density | Contig_N50 | Average_Gene_Length | Genome_Size | GC_Content | Total_Coding_Sequences | Total_Contigs | Max_Contig_Length | Additional_Notes', 'bin.1 | 97.3 | 1.2 | Neural Network (Specific Model) | 11 | 0.882 | 84512 | 318.4 | 4512300 | 0.42 | 4190 | 96 | 262140 | None', 'bin.2 | 71.8 | 3.9 | Gradient Boost (General Model) | 11 | 0.901 | 15230 | 301.7 | 3420334 | 0.46 | 3430 | 342 | 61240 | None', 'bin.3 | 48.0 | 6.4 | Gradient Boost (General Model) | 11 | 0.874 | 6120 | 288.1 | 1590221 | 0.58 | 1620 | 310 | 21904 | None'), note: 'Completeness and contamination of each genome, in percent. A table of CheckM is read too, if it was written with --tab_table.' },
      { tool: 'GTDB-Tk', file: 'gtdbtk.bac120.summary.tsv', text: TSV('user_genome | classification | closest_genome_reference', 'bin.1 | d__Bacteria;p__Bacillota;c__Clostridia;o__Lachnospirales;f__Lachnospiraceae;g__Blautia_A;s__Blautia_A wexlerae | GCF_025148125.1', 'bin.2 | d__Bacteria;p__Bacteroidota;c__Bacteroidia;o__Bacteroidales;f__Bacteroidaceae;g__Bacteroides;s__Bacteroides uniformis | GCF_025147485.1', 'bin.3 | d__Bacteria;p__Bacillota;c__Clostridia;o__Oscillospirales;f__Ruminococcaceae;g__Gemmiger;s__ | N/A'), note: 'Taxonomy. A genome without a species (s__) is marked as a possible new species, and one without a genus as a possible new genus. The real file has more columns. Archaea are in a second file, gtdbtk.ar53.summary.tsv: add both.' },
      { tool: 'dRep', file: 'Cdb.csv', text: 'genome,secondary_cluster,threshold,cluster_method,comparison_algorithm,primary_cluster\nbin.1.fa,1_0,0.050000000000000044,average,skani,1\nbin.2.fa,2_0,0.050000000000000044,average,skani,2\nbin.3.fa,3_0,0.050000000000000044,average,skani,3\n', note: 'Genomes with the same secondary_cluster are the same species, at the usual limit of dRep (95% ANI, threshold 0.05).' },
      { tool: 'DRAM', file: 'product.tsv', text: TSV('genome | Citrate cycle (TCA cycle, Krebs cycle) | Glycolysis (Embden-Meyerhof pathway), glucose => pyruvate | Methanogenesis, CO2 => methane | SCFA and alcohol conversions: Butyrate, pt 1', 'bin.1 | 0.25 | 1.0 | 0.0 | True', 'bin.2 | 0.875 | 1.0 | 0.0 | False', 'bin.3 | 0.125 | 0.8888888888888888 | 0.0 | True'), note: 'What each genome can do. Pathways have a completeness from 0 to 1, single functions are True or False. The real file has many more columns. Any table of genomes × functions works.' },
      { tool: 'CoPTR', file: 'coptr_growth.csv', text: 'log2(PTR):genome_id/sample_id,S1,S2,S3\nbin.1,0.81,0.42,0.77\nbin.2,,1.1,0.95\nbin.3,0.33,,0.29\n', note: 'Peak-to-trough ratio (log2) of each genome in each sample: a higher value means faster replication. A cell is empty where it could not be estimated. For iRep values, make a table of genomes × samples with irep or growth in its file name.' },
    ],
  },
  mapping: {
    title: 'Coverage, mapping and assembly', topic: 'format-mapping', kind: 'grid',
    rule: 'MADAME recognises each kind of table by itself. Use the sample names of the loaded table; in a coverage table the genome names must match too.',
    formats: [
      { tool: 'Coverage', file: 'covered_fraction.tsv', text: TSV('Genome | S1 Covered Fraction | S2 Covered Fraction | S3 Covered Fraction', 'bin.1 | 0.92 | 0.31 | 0.88', 'bin.2 | 0.44 | 0.97 | 0.95', 'bin.3 | 0 | 0.62 | 0.12'), note: 'From CoverM with -m covered_fraction: the part of each genome that reads cover, from 0 to 1. CoverM writes 0 for genomes below 10%, unless you add --min-covered-fraction 0.' },
      { tool: 'MultiQC', file: 'multiqc_samtools_flagstat.txt', text: TSV('Sample | total_passed | mapped_passed | mapped_passed_pct | flagstat_total', 'S1 | 20145332 | 16920110 | 83.99 | 20145332', 'S2 | 18220871 | 9110435 | 50.0 | 18220871', 'S3 | 22810220 | 18704380 | 82.0 | 22810220'), note: 'Mapped reads of samtools flagstat, collected by MultiQC; the real file has more columns. You can also make a small table yourself: sample, total_reads, mapped_reads.' },
      { tool: 'QUAST', file: 'report.tsv', text: TSV('Assembly | S1 | S2 | S3', '# contigs | 18240 | 25110 | 17002', 'Largest contig | 210455 | 150220 | 231870', 'Total length | 84120331 | 92011870 | 80233411', 'GC (%) | 45.10 | 47.32 | 44.87', 'N50 | 9120 | 6032 | 10411'), note: 'Assembly quality. Each assembly must have the name of its sample, which you can set with --labels. transposed_report.tsv is read too.' },
    ],
  },
  resistome: {
    title: 'Resistance genes', topic: 'format-resistome', kind: 'resistome',
    rule: 'Add one file per sample or per genome, with its ID in the file name, for example S1_rgi.txt. You can add several files at once. One table of genes × samples also works.',
    formats: [
      { tool: 'RGI', file: 'S1_rgi.txt', text: TSV('ORF_ID | Contig | Start | Stop | Orientation | Cut_Off | Pass_Bitscore | Best_Hit_Bitscore | Best_Hit_ARO | Best_Identities | ARO | Model_type | SNPs_in_Best_Hit_ARO | Other_SNPs | Drug Class | Resistance Mechanism | AMR Gene Family | Percentage Length of Reference Sequence', 'k141_12_3 # 2110 # 4029 # 1 # ID=12_3;partial=00 | k141_12_3 | 2110 | 4029 | + | Strict | 300 | 1298.5 | tet(W) | 98.9 | 3000194 | protein homolog model | n/a | n/a | tetracycline antibiotic | antibiotic target protection | tetracycline-resistant ribosomal protection protein | 100.00', 'k141_88_1 # 310 # 1047 # -1 # ID=88_1;partial=00 | k141_88_1 | 310 | 1047 | - | Perfect | 400 | 496.5 | ErmB | 100.0 | 3000375 | protein homolog model | n/a | n/a | lincosamide antibiotic; macrolide antibiotic; streptogramin antibiotic | antibiotic target alteration | Erm-like 23S rRNA methyltransferase | 100.00'), note: 'From contigs, genomes or proteins. Perfect and Strict hits are used, Loose hits are left out. The real file has more columns.' },
      { tool: 'RGI bwt', file: 'S1.gene_mapping_data.txt', text: TSV('ARO Term | ARO Accession | Completely Mapped Reads | Mapped Reads with Flanking Sequence | All Mapped Reads | Average Percent Coverage | AMR Gene Family | Drug Class | Resistance Mechanism', 'tet(W) | 3000194 | 410.00 | 22.00 | 432.00 | 99.10 | tetracycline-resistant ribosomal protection protein | tetracycline antibiotic | antibiotic target protection', 'ErmB | 3000375 | 96.00 | 8.00 | 104.00 | 87.40 | Erm-like 23S rRNA methyltransferase | lincosamide antibiotic; macrolide antibiotic; streptogramin antibiotic | antibiotic target alteration'), note: 'From reads: raw read counts per gene. Use gene_mapping_data.txt, not allele_mapping_data.txt. The real file has more columns.' },
      { tool: 'AMRFinderPlus', file: 'S1_amrfinder.tsv', text: TSV('Protein id | Contig id | Start | Stop | Strand | Element symbol | Element name | Scope | Type | Subtype | Class | Subclass | Method | Target length | Reference sequence length | % Coverage of reference | % Identity to reference', 'NA | k141_12 | 2110 | 4026 | + | tet(W) | tetracycline resistance ribosomal protection protein Tet(W) | core | AMR | AMR | TETRACYCLINE | TETRACYCLINE | BLASTX | 639 | 639 | 100.00 | 98.90', 'NA | k141_88 | 313 | 1047 | - | erm(B) | 23S rRNA (adenine(2058)-N(6))-methyltransferase Erm(B) | core | AMR | AMR | LINCOSAMIDE/MACROLIDE/STREPTOGRAMIN | CLINDAMYCIN/ERYTHROMYCIN/STREPTOGRAMIN B | EXACTX | 245 | 245 | 100.00 | 100.00'), note: 'Resistance genes and resistance mutations are used; stress and virulence genes are left out.' },
      { tool: 'Genes × samples', file: 'arg_table.tsv', text: TSV('gene | class | mechanism | S1 | S2 | S3', 'tet(W) | tetracycline | target protection | 432 | 120 | 88', 'ErmB | macrolide | target alteration | 104 | 0 | 310'), note: 'One table for all samples. You can make it from the results of ARGs-OAP or ShortBRED, but you must add the class column.' },
      { tool: 'geNomad', file: 'S1_plasmid_summary.tsv', text: TSV('seq_name | length | topology | n_genes | genetic_code | plasmid_score | fdr | n_hallmarks | marker_enrichment | conjugation_genes | amr_genes', 'k141_88 | 48210 | No terminal repeats | 51 | 11 | 0.9821 | NA | 4 | 38.2000 | MOBP1 | NF012220'), note: 'Optional: marks the genes that lie on plasmids. It needs results from contigs. With the sample ID in the file name, it marks the contigs of that sample only.' },
    ],
  },
  strains: {
    title: 'Strain comparisons', topic: 'format-strains', kind: 'strains',
    rule: 'How similar the strains of a species are in each pair of samples. Load either distances (trees or tables) or ANI values, not both. Use the sample names of the loaded table.',
    formats: [
      { tool: 'StrainPhlAn', file: 'RAxML_bestTree.t__SGB17248.StrainPhlAn4.tre', text: '(S1:0.00004,S2:0.00006,(S3:0.0098,S4:0.0112):0.0031):0.0;\n', note: 'One tree per species-level genome bin (SGB). Its name is taken from the file name, here SGB17248. You can add several files at once.' },
      { tool: 'inStrain', file: 'compare.IS_genomeWide_compare.tsv', text: TSV('genome | name1 | name2 | coverage_overlap | compared_bases_count | consensus_SNPs | population_SNPs | popANI | conANI | percent_compared', 'bin.1.fa | S1.sorted.bam | S2.sorted.bam | 0.9312 | 4199146 | 14 | 3 | 0.9999993 | 0.9999967 | 0.9306', 'bin.1.fa | S1.sorted.bam | S3.sorted.bam | 0.8104 | 3654512 | 20114 | 15230 | 0.9958325 | 0.9944961 | 0.8099'), note: 'Pairs with less than half of the genome compared are left out.' },
      { tool: 'Table of pairs', file: 'strain_distances.tsv', text: TSV('species | sample1 | sample2 | distance', 'Bifidobacterium longum | S1 | S2 | 0.004', 'Bifidobacterium longum | S1 | S3 | 0.998', 'Bacteroides uniformis | S2 | S3 | 0.412'), note: 'Name the column with the values distance, nGD or ANI.' },
    ],
  },
  omics: {
    title: 'A second table', topic: 'format-omics', kind: 'grid',
    rule: 'Numbers measured on the same samples. At least three samples must have the same IDs as in the loaded table. Samples can be in columns or in rows. Leave a cell empty when nothing was measured.',
    formats: [
      { tool: 'Samples in columns', file: 'example_metabolites.tsv', text: TSV('metabolite | S1 | S2 | S3', 'butyrate | 12.1 | 4.3 | 5.0', 'deoxycholate | 0.82 | 0.15 | 0.20') },
      { tool: 'Samples in rows', file: 'example_cytokines.tsv', text: TSV('sample | IL-6 | TNF-alpha | CRP', 'S1 | 2.1 | 8.4 | 0.9', 'S2 | 14.8 | 21.0 | 12.2', 'S3 | 11.3 | 17.9 | '), note: 'Cytokines, clinical values, host genes, proteins.' },
    ],
  },
  confidence: {
    title: 'Taxonomy with confidence', topic: 'format-taxonomy', kind: 'taxonomy',
    rule: 'The taxonomy.tsv of QIIME 2, with its Confidence column (0 to 1). The feature IDs are those of the loaded table.',
    formats: [{ tool: 'QIIME 2', file: 'taxonomy.tsv', text: TAXONOMY }],
  },
  asvs: {
    title: 'The other ASV table', topic: 'format-dada2', kind: 'table',
    rule: 'The ASV table of another study that used the same region and primers. ASVs are matched by their sequence, so their IDs must be the sequences themselves or the MD5 codes of QIIME 2. Names such as ASV1 cannot be matched.',
    formats: [
      { tool: 'DADA2', file: 'other_study_seqtab.tsv', text: TSV(` | ${SEQ[0]} | ${SEQ[2]}`, 'B1 | 530 | 12', 'B2 | 71 | 204') },
      { tool: 'QIIME 2', file: 'other_study_feature-table.tsv', text: '# Constructed from biom file\n' + TSV('#OTU ID | B1 | B2', '81427a08ee1d07db65d18aa647419ce1 | 530.0 | 71.0', 'efff83850806ec2d1f98bdc32c9b5032 | 12.0 | 204.0') },
    ],
  },
  fasta: {
    title: 'Sequences', topic: 'format-marker', kind: 'fasta',
    rule: 'The sequences of the features. The name after each > is the feature ID of the loaded table.',
    formats: [{ tool: 'FASTA', file: 'example_dna-sequences.fasta', text: `>ASV1\n${SEQ[0]}\n>ASV2\n${SEQ[1]}\n` }],
  },
  copynumbers: {
    title: '16S copy numbers of rrnDB', kind: 'copynumbers',
    rule: 'The pan-taxa statistics of rrnDB with NCBI names (not RDP). Choose the .zip file as you downloaded it, or the .tsv file inside it.',
    formats: [{ tool: 'rrnDB', file: 'rrnDB-5.10_pantaxa_stats_NCBI.tsv', text: '', note: 'Its columns include rank, name, childcount and mean.' }],
  },
  curated: {
    title: 'A study of curatedMetagenomicData', kind: 'rda',
    rule: 'The official profile of a study, as downloaded: an R data file whose name ends in .relative_abundance.rda. You can add several studies at once.',
    formats: [{ tool: 'R data', file: '2021-03-31.ZellerG_2014.relative_abundance.rda', text: '', note: 'This is not a text file, so its contents are not shown here.' }],
  },
  recipe: {
    title: 'A recipe', kind: 'recipe',
    rule: 'The small file that Save recipe writes on this page. It holds five settings and no data.',
    formats: [{ tool: 'Recipe', file: 'recipe.json', text: '{"rank":"Genus","minDepth":1000,"minPrevalence":0.1,"minRelAbundance":0.0001,"alpha":0.05}\n' }],
  },
  crispr: {
    title: 'CRISPR arrays and proviruses', topic: 'format-crispr', kind: 'crispr', feature: 'crispr',
    rule: 'MADAME recognises each file by its contents. Use the same contig names in all files. You can add several files at once.',
    formats: [
      { tool: 'MinCED', file: 'minced.txt', text: "Sequence 'contig_12' (48210 bp)\n\nCRISPR 1   Range: 1201 - 1368\nPOSITION\tREPEAT\t\t\t\tSPACER\n--------\t------------------------------------\t------------------------------\n1201\t\tGTTTTAGAGCTATGCTGTTTTGAATGGTCCCAAAAC\tTTGACGCTAACCGGTACATTCAGGATCCAA\t[ 36, 30 ]\n1267\t\tGTTTTAGAGCTATGCTGTTTTGAATGGTCCCAAAAC\tACCGTTGCAAGGTTCATCGATCCAGTTAAC\t[ 36, 30 ]\n1333\t\tGTTTTAGAGCTATGCTGTTTTGAATGGTCCCAAAAC\n--------\t------------------------------------\t------------------------------\nRepeats: 3\tAverage Length: 36\t\tAverage Length: 30\n" },
      { tool: 'CRISPRCasTyper', file: 'crisprs_all.tab', text: TSV('Contig | CRISPR | Start | End | Consensus_repeat | N_repeats | Repeat_len | Spacer_len_avg | Repeat_identity | Spacer_identity | Spacer_len_sem | Trusted | Prediction | Subtype | Subtype_probability', 'contig_12 | contig_12_1 | 1201 | 1368 | GTTTTAGAGCTATGCTGTTTTGAATGGTCCCAAAAC | 3 | 36 | 30.0 | 100.0 | 66.7 | 0.0 | True | II-A | II-A | 0.998') },
      { tool: 'Spacers', file: 'contig_12_1.fa', text: '>contig_12_1:1\nTTGACGCTAACCGGTACATTCAGGATCCAA\n>contig_12_1:2\nACCGTTGCAAGGTTCATCGATCCAGTTAAC\n' },
      { tool: 'Contigs to genomes', file: 'contig2bin.tsv', text: TSV('contig_12 | bin.1', 'contig_13 | bin.1', 'contig_40 | bin.2', 'contig_41 | bin.2') },
    ],
  },
  bgc: {
    title: 'Biosynthetic gene clusters', kind: 'bgc', feature: 'bgc',
    rule: 'Load one antiSMASH file per genome, named after the genome (bin.1.json), or one table with a genome and a product column.',
    formats: [
      { tool: 'Table', file: 'clusters.tsv', text: TSV('genome | bgc_id | product', 'bin.1 | bin.1_region001 | NRPS', 'bin.2 | bin.2_region001 | terpene') },
      { tool: 'antiSMASH', file: 'bin.1.json', text: '{"version": "8.0.4", "input_file": "bin.1.gbk", "records": [{"id": "contig_12", "areas": [{"start": 2110, "end": 48011, "products": ["NRPS"]}]}]}\n' },
    ],
  },
  rna: {
    title: 'RNA table', topic: 'format-table', kind: 'table', feature: 'activity',
    rule: 'The same kind of table as the abundance table, counted from RNA. Sample names and feature IDs are those of the loaded table.',
    formats: [{ tool: 'Any table', file: 'rna_counts.tsv', text: TSV('feature | S1 | S2 | S3', 'ASV1 | 310 | 42 | 120', 'ASV2 | 8 | 1204 | 410') }],
  },
};

/** Examples for a Help topic: the files of all places it describes, each once. */
export const formatsOf = (topic: string): Format[] => {
  const all = Object.values(PLACES).filter((p) => p.topic === topic && (!p.feature || offered(p.feature))).flatMap((p) => p.formats).filter((f) => f.text);
  return all.filter((f, i) => all.findIndex((x) => x.text === f.text || x.file === f.file) === i);
};
