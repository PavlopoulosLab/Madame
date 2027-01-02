# Data sources and licences

MADAME reads public data from their official source when a user asks for them. Only what may be passed on freely is part of it: the study Diet swap and lineages from NCBI. This file lists every outside source and service. Licences of code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Written from `app/src/lib/io/sources.ts` by `npm run licences`; do not edit by hand. Licences and terms were read on 1 January 2027. This is information, not legal advice. "No statement found" means that permission must be asked for.

## Searched and analysed in MADAME

| Source | Licence of the data | Passing the data on | In MADAME |
|---|---|---|---|
| [MGnify](#mgnify) | No licence of MGnify itself was found. EMBL-EBI adds no restrictions of its own; those of the owners of a study remain. | Allowed with conditions | Tables come directly from the file server of EMBL-EBI. Search and study records pass through the server of MADAME, because the interface of MGnify does not answer other websites. |
| [curatedMetagenomicData](#curated) | Package: Artistic-2.0. No licence statement was found for the profiles on the file server. | No statement found | The list and the metadata come directly from the repository of the package. The profile of a study passes through the server of MADAME, because its file server does not answer other websites. |

## Opened at the provider

| Source | Licence of the data | Passing the data on | In MADAME |
|---|---|---|---|
| [Qiita](#qiita) | The FAQ of Qiita places downloaded data under the BSD 3-Clause licence. Its Terms of Use limit use to personal or organisational purposes. | No statement found | The search goes through the server of MADAME to redbiom, the search service of Qiita, which offers no encrypted connection. Data are downloaded by the user at Qiita and opened as files. |
| [GMrepo](#gmrepo) | No licence or terms were found for the database. | No permission | Link only. Files of GMrepo have to be rearranged before MADAME can read them. |
| [SRAscout](#srascout) | CC BY 4.0 in the footer of the site; it does not say whether this covers the answers of the interface. | Allowed with conditions | Link only. |
| [rrnDB](#rrndb) | No licence was found. The site invites users to download the table for other applications. | No statement found | The user downloads the table from rrnDB and opens it as a file. |

## Featured studies

| Source | Licence of the data | Passing the data on | In MADAME |
|---|---|---|---|
| [GlobalPatterns](#globalpatterns) | Package: AGPL-3.0. No licence was found for the data. | No statement found | Directly by the browser from the repository of the R package. |
| [Smokers’ throat](#smokers) | Package: GPL-3. The study is also public in Qiita (524). No separate licence was found for the data. | No statement found | Directly by the browser from the CRAN mirror on GitHub. |
| [Diet swap](#dietswap) | CC0 1.0, given by the authors on Dryad. | Allowed | Part of MADAME. Dryad does not let browsers read its files. |
| [Colorectal cancer (France)](#crc_zeller) | Package: GPL-3. The authors give related tables of this study under CC BY 4.0 on Zenodo. | Allowed with conditions | Directly by the browser from the repository of the R package. |
| [Colorectal cancer, 5 cohorts](#crc_multistudy) | Package: MIT. The licence does not speak of the clinical data. | No statement found | Directly by the browser from the repository of the R package. |
| [Inflammatory bowel disease (HMP2)](#hmp2_ibd) | iHMP Data Use Policy: free to use. It does not mention redistribution. | No statement found | Directly by the browser from the repository of the R package. |
| [Lean and obese twins](#twins) | Package: LGPL-3. No licence was found for the data. | No statement found | Directly by the browser from the repository of the R package. |
| [Dietary fat and a prebiotic in rats](#hintikka_xo) | CC BY 4.0, as the DOI record of the deposit on figshare states. Package: Artistic-2.0. | Allowed with conditions | Directly by the browser from the repository of the R package. |
| [Colorectal cancer in cells per gram](#tito2024_qmp) | CC BY 4.0: the table and the diagnoses are Supplementary Tables 14 and 1 of the open-access article. Package: Artistic-2.0. The reads are under controlled access and are not used. | Allowed with conditions | Directly by the browser from the repository of the R package. |

## Reference data

| Source | Licence of the data | Passing the data on | In MADAME |
|---|---|---|---|
| [European Nucleotide Archive](#ena) | INSDC policy: free and unrestricted access to the exchanged data. | Allowed with conditions | Directly by the browser. When it does not answer or does not have all samples, the copy of MGnify passes through the server of MADAME. |
| [BugSigDB](#bugsigdb) | CC BY 4.0 | Allowed with conditions | Directly by the browser when the user asks for it on the page of the enrichment analysis. |
| [Bacterial and archaeal traits](#traits) | No licence was found for the data. | No statement found | Directly by the browser when the user asks for it on the page of the enrichment analysis. |
| [NCBI Taxonomy](#ncbi) | NCBI places no restrictions on the use or distribution of its data. | Allowed | Part of MADAME. |
| [Europe PMC](#europepmc) | Terms could not be read automatically. Abstracts may belong to publishers; MADAME does not ask for them. | No statement found | Directly by the browser. |

## Services that receive data of the user

| Source | Licence of the data | Passing the data on | In MADAME |
|---|---|---|---|
| [Arena3D](#arena3d) | Not applicable: the data are those of the user. | Allowed | Sent directly by the browser after a question. |
| [NORMA](#norma) | Not applicable: the data are those of the user. | Allowed | Sent directly by the browser after a question. |
| [iTOL](#itol) | Not applicable: the data are those of the user. | No statement found | Sent through the server of MADAME after a question, because iTOL does not answer other websites. The key is passed on once and not kept. |

## Not settled

- **curatedMetagenomicData:** Ask the maintainers whether the licence covers the profiles and whether passing them on request is welcome.
- **Qiita:** Ask the Qiita team whether studies may be loaded on request, and for an encrypted address that browsers may use.
- **GMrepo:** The service does not offer a whole project through its documented interface at present, and does not answer other websites.
- **Bacterial and archaeal traits:** Ask the authors which licence holds for the merged data.
- **rrnDB:** Ask the laboratory whether a small table of genus means may be part of MADAME.

## Details

### <a id="mgnify"></a>MGnify

- Provider: EMBL-EBI, <https://www.ebi.ac.uk/metagenomics>
- Documentation for programs: <https://docs.mgnify.org/src/docs/api.html>
- Use: Search of studies, tables of taxa, metadata of the samples.
- Retrieval: Tables come directly from the file server of EMBL-EBI. Search and study records pass through the server of MADAME, because the interface of MGnify does not answer other websites.
- Storage: The server keeps answers about studies in memory for up to 10 minutes and writes nothing to disk. Sample metadata are not kept.
- Licence of the data: No licence of MGnify itself was found. EMBL-EBI adds no restrictions of its own; those of the owners of a study remain. <https://www.ebi.ac.uk/about/terms-of-use/>
- Terms of the service: EMBL-EBI Terms of Use <https://www.ebi.ac.uk/about/terms-of-use/>
- Passing the data on: Allowed with conditions. Owners of single studies may have set conditions. MADAME does not redistribute.
- Privacy: EMBL-EBI sees the internet address of the visitor when studies are found, because their sample metadata are read from its archive, and when a table is opened.
- Attribution: Cite MGnify, the study accession and the publication of the study.
  - Richardson L, et al. MGnify analyses in 2027: enhancing the depth and breadth of analyses across metabarcoding, unassembled metagenomes, and assembled datasets. Nucleic Acids Res gkag1235 (2026). https://doi.org/10.1093/nar/gkag1235. PMID 43069503

### <a id="ena"></a>European Nucleotide Archive

- Provider: EMBL-EBI, <https://www.ebi.ac.uk/ena/browser/>
- Documentation for programs: <https://ena-docs.readthedocs.io/en/latest/retrieval/programmatic-access.html>
- Use: Metadata of the samples and runs of the studies that a search of MGnify finds or that are opened.
- Retrieval: Directly by the browser. When it does not answer or does not have all samples, the copy of MGnify passes through the server of MADAME.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: INSDC policy: free and unrestricted access to the exchanged data. <https://www.insdc.org/policy/>
- Terms of the service: EMBL-EBI Terms of Use <https://www.ebi.ac.uk/about/terms-of-use/>
- Passing the data on: Allowed with conditions. Owners of single studies may have set conditions. MADAME does not redistribute.
- Privacy: EMBL-EBI sees the internet address of the visitor.
- Attribution: Name the project accession.

### <a id="curated"></a>curatedMetagenomicData

- Provider: Waldron lab and Bioconductor, <https://bioconductor.org/packages/curatedMetagenomicData/>
- Documentation for programs: <https://experimenthub.bioconductor.org>
- Use: Human shotgun metagenomes: list of studies, metadata of the samples, MetaPhlAn 3 profiles.
- Retrieval: The list and the metadata come directly from the repository of the package. The profile of a study passes through the server of MADAME, because its file server does not answer other websites.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Package: Artistic-2.0. No licence statement was found for the profiles on the file server. <https://opensource.org/license/artistic-2-0>
- Terms of the service: No terms for the use of ExperimentHub were found. <https://experimenthub.bioconductor.org>
- Licence of the software: Artistic-2.0 (package)
- Passing the data on: No statement found. The licence of the package does not name the profiles. MADAME contains no copy.
- Privacy: The metadata describe people without names (age, sex, disease). They go from the repository to the browser, not through MADAME. Fields on genotype, family, population, place of living and travel are left out. GitHub sees the internet address of the visitor.
- Attribution: Cite curatedMetagenomicData and the publication of every study that is used.
  - Pasolli E, et al. Accessible, curated metagenomic data through ExperimentHub. Nat Methods 14:1023–1024 (2017). https://doi.org/10.1038/nmeth.4468. PMID 29088129
  - Beghini F, et al. Integrating taxonomic, functional, and strain-level profiling of diverse microbial communities with bioBakery 3. eLife 10:e65088 (2021). https://doi.org/10.7554/elife.65088. PMID 33944776

### <a id="qiita"></a>Qiita

- Provider: Knight Lab, University of California San Diego, <https://qiita.ucsd.edu>
- Documentation for programs: <https://qiita.ucsd.edu/static/doc/html/downloading.html>
- Use: Search of public studies by a word of their sample metadata; tables and metadata that the user has downloaded from Qiita.
- Retrieval: The search goes through the server of MADAME to redbiom, the search service of Qiita, which offers no encrypted connection. Data are downloaded by the user at Qiita and opened as files.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: The FAQ of Qiita places downloaded data under the BSD 3-Clause licence. Its Terms of Use limit use to personal or organisational purposes. <https://qiita.ucsd.edu/static/doc/html/faq.html>
- Terms of the service: Qiita Terms of Use <https://qiita.ucsd.edu/static/qiita_data_terms_of_use.html>
- Licence of the software: BSD-3-Clause (Qiita, redbiom)
- Passing the data on: No statement found. The FAQ and the Terms of Use do not say the same. MADAME contains no copy and passes no data on.
- Privacy: Only the search words leave MADAME. They travel unencrypted from the server of MADAME to redbiom.
- Attribution: Cite Qiita, redbiom if its search was used, the study number and its publication. Lineages in closed-reference tables come from Greengenes 13_8 (CC BY-SA 3.0).
  - Gonzalez A, et al. Qiita: rapid, web-enabled microbiome meta-analysis. Nat Methods 15:796–798 (2018). https://doi.org/10.1038/s41592-018-0141-9. PMID 30275573
  - McDonald D, et al. redbiom: a rapid sample discovery and feature characterization system. mSystems 4:e00215-19 (2019). https://doi.org/10.1128/mSystems.00215-19. PMID 31239397

### <a id="gmrepo"></a>GMrepo

- Provider: Chen lab, Huazhong University of Science and Technology, <https://gmrepo.humangut.info>
- Documentation for programs: <https://github.com/evolgeniusteam/GMrepoProgrammableAccess>
- Use: Human gut metagenomes by disease.
- Retrieval: Link only. Files of GMrepo have to be rearranged before MADAME can read them.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: No licence or terms were found for the database. <https://gmrepo.humangut.info>
- Licence of the software: GPL-3.0 (example code only)
- Passing the data on: No permission. No permission was found.
- Attribution: Cite GMrepo and the publication of the study.
  - Liu C, et al. GMrepo v3: a curated human gut microbiome database with expanded disease coverage and enhanced cross-dataset biomarker analysis. Nucleic Acids Res 54:D734–D742 (2026). https://doi.org/10.1093/nar/gkaf1190. PMID 41277537

### <a id="srascout"></a>SRAscout

- Provider: Pavlopoulos lab, <https://www.srascout.com>
- Documentation for programs: <https://www.srascout.com/api/v1>
- Use: Search of raw sequencing projects.
- Retrieval: Link only.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: CC BY 4.0 in the footer of the site; it does not say whether this covers the answers of the interface. <https://www.srascout.com>
- Passing the data on: Allowed with conditions. Attribution. MADAME does not redistribute.
- Attribution: Cite SRAscout.
  - Grigoriadis D, et al. SRAscout: semantic discovery of public sequencing data through harmonized SRA and BioProject metadata. bioRxiv (2026). https://doi.org/10.64898/2026.11.15.766670

### <a id="globalpatterns"></a>GlobalPatterns

- Provider: phyloseq package, <https://github.com/joey711/phyloseq>
- Use: Published study: 26 samples of 9 environments with a phylogeny.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Package: AGPL-3.0. No licence was found for the data. <https://github.com/joey711/phyloseq>
- Passing the data on: No statement found. MADAME contains no copy.
- Attribution: Cite Caporaso et al. 2011.
  - Caporaso JG, et al. Global patterns of 16S rRNA diversity at a depth of millions of sequences per sample. Proc Natl Acad Sci U S A 108:4516–4522 (2011). https://doi.org/10.1073/pnas.1000080107. PMID 20534432
  - McMurdie PJ, Holmes S. phyloseq: an R package for reproducible interactive analysis and graphics of microbiome census data. PLoS One 8:e61217 (2013). https://doi.org/10.1371/journal.pone.0061217. PMID 23630581

### <a id="smokers"></a>Smokers’ throat

- Provider: MicrobiomeStat package, <https://cran.r-project.org/package=MicrobiomeStat>
- Use: Published study: 73 people, 16S read counts.
- Retrieval: Directly by the browser from the CRAN mirror on GitHub.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Package: GPL-3. The study is also public in Qiita (524). No separate licence was found for the data. <https://cran.r-project.org/package=MicrobiomeStat>
- Passing the data on: No statement found. MADAME contains no copy.
- Privacy: Smoking status, sex and age without names.
- Attribution: Cite Charlson et al. 2010.
  - Charlson ES, et al. Disordered microbial communities in the upper respiratory tract of cigarette smokers. PLoS One 5:e15216 (2010). https://doi.org/10.1371/journal.pone.0015216. PMID 21188149

### <a id="dietswap"></a>Diet swap

- Provider: Dryad; microbiome package, <https://doi.org/10.5061/dryad.1mn1n>
- Use: Published study: 38 people, repeated sampling, microarray signals.
- Retrieval: Part of MADAME. Dryad does not let browsers read its files.
- Storage: A copy is part of MADAME (app/public/examples/dietswap.json), in the form of the microbiome R package.
- Licence of the data: CC0 1.0, given by the authors on Dryad. <https://creativecommons.org/publicdomain/zero/1.0/>
- Passing the data on: Allowed. Public domain dedication.
- Privacy: Nationality, sex and class of body mass index without names.
- Attribution: Cite O’Keefe et al. 2015.
  - O'Keefe SJD, et al. Fat, fibre and cancer risk in African Americans and rural Africans. Nat Commun 6:6342 (2015). https://doi.org/10.1038/ncomms7342. PMID 25919227

### <a id="crc_zeller"></a>Colorectal cancer (France)

- Provider: SIAMCAT package, <https://github.com/zellerlab/siamcat>
- Use: Published study: 141 metagenomes.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Package: GPL-3. The authors give related tables of this study under CC BY 4.0 on Zenodo. <https://doi.org/10.5281/zenodo.7117162>
- Passing the data on: Allowed with conditions. MADAME contains no copy.
- Privacy: Diagnosis, age, sex and body mass index without names.
- Attribution: Cite Zeller et al. 2014.
  - Zeller G, et al. Potential of fecal microbiota for early-stage detection of colorectal cancer. Mol Syst Biol 10:766 (2014). https://doi.org/10.15252/msb.20145645. PMID 25432777
  - Wirbel J, et al. Microbiome meta-analysis and cross-disease comparison enabled by the SIAMCAT machine learning toolbox. Genome Biol 22:93 (2021). https://doi.org/10.1186/s13059-021-02306-1. PMID 33785070

### <a id="crc_multistudy"></a>Colorectal cancer, 5 cohorts

- Provider: MMUPHin package, <https://github.com/biobakery/MMUPHin>
- Use: Published studies: 551 metagenomes of 5 cohorts.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Package: MIT. The licence does not speak of the clinical data. <https://github.com/biobakery/MMUPHin>
- Passing the data on: No statement found. MADAME contains no copy.
- Privacy: Diagnosis, age, sex and body mass index without names.
- Attribution: Cite curatedMetagenomicData, MMUPHin and the cohorts.
  - Pasolli E, et al. Accessible, curated metagenomic data through ExperimentHub. Nat Methods 14:1023–1024 (2017). https://doi.org/10.1038/nmeth.4468. PMID 29088129
  - Ma S, et al. Population structure discovery in meta-analyzed microbial communities and inflammatory bowel disease using MMUPHin. Genome Biol 23:208 (2022). https://doi.org/10.1186/s13059-022-02753-4. PMID 36192803

### <a id="hmp2_ibd"></a>Inflammatory bowel disease (HMP2)

- Provider: maaslin3 package; iHMP, <https://www.hmpdacc.org/ihmp/>
- Use: Published study: 1,527 metagenomes of 120 people.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: iHMP Data Use Policy: free to use. It does not mention redistribution. <https://www.hmpdacc.org/ihmp/overview/datapolicy/>
- Passing the data on: No statement found. MADAME contains no copy.
- Privacy: Diagnosis, antibiotics, age, sex and clinic without names; some participants are children.
- Attribution: Cite Lloyd-Price et al. 2019 and name the HMP programme and grant 8U54DK102557.
  - Lloyd-Price J, et al. Multi-omics of the gut microbial ecosystem in inflammatory bowel diseases. Nature 569:655–662 (2019). https://doi.org/10.1038/s41586-019-1237-9. PMID 31142855
  - Nickols WA, et al. MaAsLin 3: refining and extending generalized multivariable linear models for meta-omic association discovery. Nat Methods 23:554–564 (2026). https://doi.org/10.1038/s41592-025-02923-9. PMID 41540124

### <a id="twins"></a>Lean and obese twins

- Provider: DirichletMultinomial package, <https://bioconductor.org/packages/DirichletMultinomial/>
- Use: Published study: 278 samples, genera.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Package: LGPL-3. No licence was found for the data. <https://bioconductor.org/packages/DirichletMultinomial/>
- Passing the data on: No statement found. MADAME contains no copy.
- Privacy: Class of body weight without names.
- Attribution: Cite Turnbaugh et al. 2009.
  - Turnbaugh PJ, et al. A core gut microbiome in obese and lean twins. Nature 457:480–484 (2009). https://doi.org/10.1038/nature07540. PMID 19043404
  - Holmes I, Harris K, Quince C. Dirichlet multinomial mixtures: generative models for microbial metagenomics. PLoS One 7:e30126 (2012). https://doi.org/10.1371/journal.pone.0030126. PMID 22319561

### <a id="hintikka_xo"></a>Dietary fat and a prebiotic in rats

- Provider: mia package; figshare, <https://doi.org/10.6084/m9.figshare.14112908.v1>
- Use: Published study: 40 rats, 16S read counts and metabolites.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: CC BY 4.0, as the DOI record of the deposit on figshare states. Package: Artistic-2.0. <https://creativecommons.org/licenses/by/4.0/>
- Passing the data on: Allowed with conditions. Attribution and a note of changes. MADAME contains no copy.
- Attribution: Cite Hintikka et al. 2021.
  - Hintikka J, et al. Xylo-oligosaccharides in prevention of hepatic steatosis and adipose tissue inflammation: associating taxonomic and metabolomic patterns in fecal microbiomes with biclustering. Int J Environ Res Public Health 18:4049 (2021). https://doi.org/10.3390/ijerph18084049. PMID 33921370

### <a id="tito2024_qmp"></a>Colorectal cancer in cells per gram

- Provider: mia package; Nature Medicine, <https://doi.org/10.1038/s41591-024-02963-2>
- Use: Published study: 589 people, cells per gram of stool.
- Retrieval: Directly by the browser from the repository of the R package.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: CC BY 4.0: the table and the diagnoses are Supplementary Tables 14 and 1 of the open-access article. Package: Artistic-2.0. The reads are under controlled access and are not used. <https://creativecommons.org/licenses/by/4.0/>
- Passing the data on: Allowed with conditions. Attribution and a note of changes. MADAME contains no copy.
- Privacy: Diagnosis without names, age or sex. The file also gives the reason for the colonoscopy, which MADAME leaves out.
- Attribution: Cite Tito et al. 2024.
  - Tito RY, et al. Microbiome confounders and quantitative profiling challenge predicted microbial targets in colorectal cancer development. Nat Med 30:1339–1348 (2024). https://doi.org/10.1038/s41591-024-02963-2. PMID 38689063

### <a id="bugsigdb"></a>BugSigDB

- Provider: Waldron lab and contributors, <https://bugsigdb.org>
- Documentation for programs: <https://github.com/waldronlab/BugSigDBExports>
- Use: Published signatures for the enrichment analysis, release 1.4.0.
- Retrieval: Directly by the browser when the user asks for it on the page of the enrichment analysis.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: CC BY 4.0 <https://creativecommons.org/licenses/by/4.0/>
- Passing the data on: Allowed with conditions. Attribution and a note of changes. MADAME contains no copy.
- Attribution: Cite BugSigDB and its release.
  - Geistlinger L, et al. BugSigDB captures patterns of differential abundance across a broad range of host-associated microbial signatures. Nat Biotechnol 42:790–802 (2024). https://doi.org/10.1038/s41587-023-01872-y. PMID 37697152

### <a id="traits"></a>Bacterial and archaeal traits

- Provider: Madin et al., <https://github.com/jmadin/bacteria_archaea_traits>
- Use: Traits of species for the enrichment analysis.
- Retrieval: Directly by the browser when the user asks for it on the page of the enrichment analysis.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: No licence was found for the data. <https://github.com/jmadin/bacteria_archaea_traits>
- Passing the data on: No statement found. MADAME contains no copy.
- Attribution: Cite Madin et al. 2020.
  - Madin JS, et al. A synthesis of bacterial and archaeal phenotypic trait data. Sci Data 7:170 (2020). https://doi.org/10.1038/s41597-020-0497-4. PMID 32503990

### <a id="rrndb"></a>rrnDB

- Provider: Schmidt laboratory, University of Michigan, <https://rrndb.umms.med.umich.edu>
- Use: Number of 16S genes per genome, for the correction of copy numbers.
- Retrieval: The user downloads the table from rrnDB and opens it as a file.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: No licence was found. The site invites users to download the table for other applications. <https://rrndb.umms.med.umich.edu/downloads/>
- Passing the data on: No statement found. MADAME contains no copy.
- Attribution: Cite Stoddard et al. 2015 and the release.
  - Stoddard SF, et al. rrnDB: improved tools for interpreting rRNA gene abundance in bacteria and archaea and a new foundation for future development. Nucleic Acids Res 43:D593–D598 (2015). https://doi.org/10.1093/nar/gku1201. PMID 25414355

### <a id="ncbi"></a>NCBI Taxonomy

- Provider: National Center for Biotechnology Information, <https://www.ncbi.nlm.nih.gov/taxonomy>
- Use: Lineages of the species in four published studies.
- Retrieval: Part of MADAME.
- Storage: A table of 188 names is part of MADAME.
- Licence of the data: NCBI places no restrictions on the use or distribution of its data. <https://www.ncbi.nlm.nih.gov/home/about/policies/>
- Passing the data on: Allowed. Public data of the US government.
- Attribution: Cite Schoch et al. 2020.
  - Schoch CL, et al. NCBI Taxonomy: a comprehensive update on curation, resources and tools. Database (Oxford) 2020:baaa062 (2020). https://doi.org/10.1093/database/baaa062. PMID 32761142

### <a id="europepmc"></a>Europe PMC

- Provider: EMBL-EBI, <https://europepmc.org>
- Documentation for programs: <https://europepmc.org/RestfulWebService>
- Use: Title, year and DOI of the publication of a study that is shown.
- Retrieval: Directly by the browser.
- Storage: Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.
- Licence of the data: Terms could not be read automatically. Abstracts may belong to publishers; MADAME does not ask for them. <https://europepmc.org/Copyright>
- Passing the data on: No statement found. MADAME contains no copy.
- Attribution: Cite the publication itself.

### <a id="arena3d"></a>Arena3D

- Provider: Pavlopoulos lab, <https://arena3d.org>
- Documentation for programs: <https://www.arena3d.org/api/docs>
- Use: Receives a network when the user asks for it.
- Retrieval: Sent directly by the browser after a question.
- Storage: Arena3D keeps the network for about one hour.
- Licence of the data: Not applicable: the data are those of the user. <https://arena3d.org>
- Licence of the software: AGPL-3.0
- Passing the data on: Allowed. Nothing of Arena3D is part of MADAME except its logo.
- Privacy: Names of taxa and links leave the browser.
- Attribution: Cite Arena3D.
  - Karatzas E, et al. Arena3Dweb: interactive 3D visualization of multilayered networks. Nucleic Acids Res 49:W36–W45 (2021). https://doi.org/10.1093/nar/gkab278. PMID 33885790
  - Kokoli M, et al. Arena3Dweb: interactive 3D visualization of multilayered networks supporting multiple directional information channels, clustering analysis and application integration. NAR Genom Bioinform 5:lqad053 (2023). https://doi.org/10.1093/nargab/lqad053. PMID 37260509

### <a id="norma"></a>NORMA

- Provider: Pavlopoulos lab, <https://normaviz.org>
- Documentation for programs: <https://normaviz.org>
- Use: Receives a network when the user asks for it.
- Retrieval: Sent directly by the browser after a question.
- Storage: NORMA keeps the network for the time that it names in its answer.
- Licence of the data: Not applicable: the data are those of the user. <https://normaviz.org>
- Licence of the software: MIT
- Passing the data on: Allowed. Nothing of NORMA is part of MADAME except its logo.
- Privacy: Names of taxa and links leave the browser.
- Attribution: Cite NORMA.
  - Baltoumas FA, et al. NORMA 3.0: aesthetic and group-aware visualization and analysis of annotated biological networks. bioRxiv (2026). https://doi.org/10.64898/2026.11.03.763961

### <a id="itol"></a>iTOL

- Provider: EMBL, <https://itol.embl.de>
- Documentation for programs: <https://itol.embl.de/help.cgi#batch>
- Use: Receives a tree when the user asks for it and gives a key of an iTOL subscription.
- Retrieval: Sent through the server of MADAME after a question, because iTOL does not answer other websites. The key is passed on once and not kept.
- Storage: iTOL keeps the tree in the account of the user.
- Licence of the data: Not applicable: the data are those of the user. <https://itol.embl.de>
- Terms of the service: No terms of use were found; batch upload needs a subscription. <https://itol.embl.de/help.cgi>
- Passing the data on: No statement found. Nothing of iTOL is part of MADAME except its logo.
- Privacy: Names of taxa and samples, groups and abundances leave the browser.
- Attribution: Cite iTOL.
  - Letunic I, Bork P. Interactive Tree of Life (iTOL) v6: recent updates to the phylogenetic tree display and annotation tool. Nucleic Acids Res 52:W78–W82 (2024). https://doi.org/10.1093/nar/gkae268. PMID 38613393
