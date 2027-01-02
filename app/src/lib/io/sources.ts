// Every outside source of data and every outside service that MADAME uses, with its licence and terms. This one list makes the
// page "Data sources & licences", DATA_LICENSES.md (npm run licences) and the list of addresses that the browser may open
// (Content Security Policy in server/security.ts). Read on 1 January 2027. A permission that was not found is named as not found.

/** 'search': searched and analysed in MADAME. 'link': opened at the provider, files imported. 'reference': read for one analysis.
 *  'example': a published study that can be opened. 'send': receives data when the user asks for it. */
export type SourceKind = 'search' | 'link' | 'example' | 'reference' | 'send';
/** yes: the provider's own text allows it. conditions: it does, with conditions. unclear: no such text was found. no: not for this use. */
export type Permission = 'yes' | 'conditions' | 'unclear' | 'no';

export interface DataSource {
  id: string;
  name: string;
  provider: string;
  kind: SourceKind;
  url: string;
  apiDocs?: string;
  /** what MADAME takes from it, or sends to it */
  what: string;
  /** how: directly by the browser, through the server of MADAME, or as a file that the user downloads */
  retrieval: string;
  /** places that the browser may open, each with a path as narrow as the source allows */
  hosts?: string[];
  storage: string;
  dataLicence: { text: string; url: string };
  terms?: { text: string; url: string };
  softwareLicence?: string;
  /** keys of lib/references.ts */
  refs: string[];
  attribution: string;
  redistribution: Permission;
  redistributionNote: string;
  privacy?: string;
  /** not settled; for the authors of MADAME and for anybody who runs a copy */
  open?: string;
}

const NONE = 'Nothing is stored, unless the user switches on local copies in the Session menu. Otherwise the data stay in the browser until the page is closed or the user saves a file.';
const RAW = 'https://raw.githubusercontent.com/';

export const SOURCES: DataSource[] = [
  {
    id: 'mgnify', name: 'MGnify', provider: 'EMBL-EBI', kind: 'search', url: 'https://www.ebi.ac.uk/metagenomics', apiDocs: 'https://docs.mgnify.org/src/docs/api.html',
    what: 'Search of studies, tables of taxa, metadata of the samples.',
    retrieval: 'Tables come directly from the file server of EMBL-EBI. Search and study records pass through the server of MADAME, because the interface of MGnify does not answer other websites.',
    hosts: ['https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/'],
    storage: 'The server keeps answers about studies in memory for up to 10 minutes and writes nothing to disk. Sample metadata are not kept.',
    dataLicence: { text: 'No licence of MGnify itself was found. EMBL-EBI adds no restrictions of its own; those of the owners of a study remain.', url: 'https://www.ebi.ac.uk/about/terms-of-use/' },
    terms: { text: 'EMBL-EBI Terms of Use', url: 'https://www.ebi.ac.uk/about/terms-of-use/' },
    refs: ['mgnify'], attribution: 'Cite MGnify, the study accession and the publication of the study.',
    redistribution: 'conditions', redistributionNote: 'Owners of single studies may have set conditions. MADAME does not redistribute.',
    privacy: 'EMBL-EBI sees the internet address of the visitor when studies are found, because their sample metadata are read from its archive, and when a table is opened.',
  },
  {
    id: 'ena', name: 'European Nucleotide Archive', provider: 'EMBL-EBI', kind: 'reference', url: 'https://www.ebi.ac.uk/ena/browser/', apiDocs: 'https://ena-docs.readthedocs.io/en/latest/retrieval/programmatic-access.html',
    what: 'Metadata of the samples and runs of the studies that a search of MGnify finds or that are opened.', retrieval: 'Directly by the browser. When it does not answer or does not have all samples, the copy of MGnify passes through the server of MADAME.', hosts: ['https://www.ebi.ac.uk/ena/portal/api/'], storage: NONE,
    dataLicence: { text: 'INSDC policy: free and unrestricted access to the exchanged data.', url: 'https://www.insdc.org/policy/' }, terms: { text: 'EMBL-EBI Terms of Use', url: 'https://www.ebi.ac.uk/about/terms-of-use/' },
    refs: [], attribution: 'Name the project accession.', redistribution: 'conditions', redistributionNote: 'Owners of single studies may have set conditions. MADAME does not redistribute.',
    privacy: 'EMBL-EBI sees the internet address of the visitor.',
  },
  {
    id: 'curated', name: 'curatedMetagenomicData', provider: 'Waldron lab and Bioconductor', kind: 'search', url: 'https://bioconductor.org/packages/curatedMetagenomicData/', apiDocs: 'https://experimenthub.bioconductor.org',
    what: 'Human shotgun metagenomes: list of studies, metadata of the samples, MetaPhlAn 3 profiles.',
    retrieval: 'The list and the metadata come directly from the repository of the package. The profile of a study passes through the server of MADAME, because its file server does not answer other websites.',
    hosts: [`${RAW}waldronlab/curatedMetagenomicData/`], storage: NONE,
    dataLicence: { text: 'Package: Artistic-2.0. No licence statement was found for the profiles on the file server.', url: 'https://opensource.org/license/artistic-2-0' },
    terms: { text: 'No terms for the use of ExperimentHub were found.', url: 'https://experimenthub.bioconductor.org' }, softwareLicence: 'Artistic-2.0 (package)',
    refs: ['cmd', 'humann3'], attribution: 'Cite curatedMetagenomicData and the publication of every study that is used.',
    redistribution: 'unclear', redistributionNote: 'The licence of the package does not name the profiles. MADAME contains no copy.',
    privacy: 'The metadata describe people without names (age, sex, disease). They go from the repository to the browser, not through MADAME. Fields on genotype, family, population, place of living and travel are left out. GitHub sees the internet address of the visitor.',
    open: 'Ask the maintainers whether the licence covers the profiles and whether passing them on request is welcome.',
  },
  {
    id: 'qiita', name: 'Qiita', provider: 'Knight Lab, University of California San Diego', kind: 'link', url: 'https://qiita.ucsd.edu', apiDocs: 'https://qiita.ucsd.edu/static/doc/html/downloading.html',
    what: 'Search of public studies by a word of their sample metadata; tables and metadata that the user has downloaded from Qiita.',
    retrieval: 'The search goes through the server of MADAME to redbiom, the search service of Qiita, which offers no encrypted connection. Data are downloaded by the user at Qiita and opened as files.',
    storage: NONE,
    dataLicence: { text: 'The FAQ of Qiita places downloaded data under the BSD 3-Clause licence. Its Terms of Use limit use to personal or organisational purposes.', url: 'https://qiita.ucsd.edu/static/doc/html/faq.html' },
    terms: { text: 'Qiita Terms of Use', url: 'https://qiita.ucsd.edu/static/qiita_data_terms_of_use.html' }, softwareLicence: 'BSD-3-Clause (Qiita, redbiom)',
    refs: ['qiita', 'redbiom'], attribution: 'Cite Qiita, redbiom if its search was used, the study number and its publication. Lineages in closed-reference tables come from Greengenes 13_8 (CC BY-SA 3.0).',
    redistribution: 'unclear', redistributionNote: 'The FAQ and the Terms of Use do not say the same. MADAME contains no copy and passes no data on.',
    privacy: 'Only the search words leave MADAME. They travel unencrypted from the server of MADAME to redbiom.',
    open: 'Ask the Qiita team whether studies may be loaded on request, and for an encrypted address that browsers may use.',
  },
  {
    id: 'gmrepo', name: 'GMrepo', provider: 'Chen lab, Huazhong University of Science and Technology', kind: 'link', url: 'https://gmrepo.humangut.info', apiDocs: 'https://github.com/evolgeniusteam/GMrepoProgrammableAccess',
    what: 'Human gut metagenomes by disease.', retrieval: 'Link only. Files of GMrepo have to be rearranged before MADAME can read them.', storage: NONE,
    dataLicence: { text: 'No licence or terms were found for the database.', url: 'https://gmrepo.humangut.info' }, softwareLicence: 'GPL-3.0 (example code only)',
    refs: ['gmrepo'], attribution: 'Cite GMrepo and the publication of the study.', redistribution: 'no', redistributionNote: 'No permission was found.',
    open: 'The service does not offer a whole project through its documented interface at present, and does not answer other websites.',
  },
  {
    id: 'srascout', name: 'SRAscout', provider: 'Pavlopoulos lab', kind: 'link', url: 'https://www.srascout.com', apiDocs: 'https://www.srascout.com/api/v1',
    what: 'Search of raw sequencing projects.', retrieval: 'Link only.', storage: NONE,
    dataLicence: { text: 'CC BY 4.0 in the footer of the site; it does not say whether this covers the answers of the interface.', url: 'https://www.srascout.com' },
    refs: ['srascout'], attribution: 'Cite SRAscout.', redistribution: 'conditions', redistributionNote: 'Attribution. MADAME does not redistribute.',
  },
  {
    id: 'globalpatterns', name: 'GlobalPatterns', provider: 'phyloseq package', kind: 'example', url: 'https://github.com/joey711/phyloseq', what: 'Published study: 26 samples of 9 environments with a phylogeny.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}joey711/phyloseq/`], storage: NONE,
    dataLicence: { text: 'Package: AGPL-3.0. No licence was found for the data.', url: 'https://github.com/joey711/phyloseq' }, refs: ['globalpatterns', 'phyloseq'], attribution: 'Cite Caporaso et al. 2011.',
    redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.',
  },
  {
    id: 'smokers', name: 'Smokers’ throat', provider: 'MicrobiomeStat package', kind: 'example', url: 'https://cran.r-project.org/package=MicrobiomeStat', what: 'Published study: 73 people, 16S read counts.',
    retrieval: 'Directly by the browser from the CRAN mirror on GitHub.', hosts: [`${RAW}cran/MicrobiomeStat/`], storage: NONE,
    dataLicence: { text: 'Package: GPL-3. The study is also public in Qiita (524). No separate licence was found for the data.', url: 'https://cran.r-project.org/package=MicrobiomeStat' }, refs: ['charlson'], attribution: 'Cite Charlson et al. 2010.',
    redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.', privacy: 'Smoking status, sex and age without names.',
  },
  {
    id: 'dietswap', name: 'Diet swap', provider: 'Dryad; microbiome package', kind: 'example', url: 'https://doi.org/10.5061/dryad.1mn1n', what: 'Published study: 38 people, repeated sampling, microarray signals.',
    retrieval: 'Part of MADAME. Dryad does not let browsers read its files.', storage: 'A copy is part of MADAME (app/public/examples/dietswap.json), in the form of the microbiome R package.',
    dataLicence: { text: 'CC0 1.0, given by the authors on Dryad.', url: 'https://creativecommons.org/publicdomain/zero/1.0/' }, refs: ['dietswap'], attribution: 'Cite O’Keefe et al. 2015.',
    redistribution: 'yes', redistributionNote: 'Public domain dedication.', privacy: 'Nationality, sex and class of body mass index without names.',
  },
  {
    id: 'crc_zeller', name: 'Colorectal cancer (France)', provider: 'SIAMCAT package', kind: 'example', url: 'https://github.com/zellerlab/siamcat', what: 'Published study: 141 metagenomes.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}zellerlab/siamcat/`], storage: NONE,
    dataLicence: { text: 'Package: GPL-3. The authors give related tables of this study under CC BY 4.0 on Zenodo.', url: 'https://doi.org/10.5281/zenodo.7117162' }, refs: ['zeller', 'siamcat'], attribution: 'Cite Zeller et al. 2014.',
    redistribution: 'conditions', redistributionNote: 'MADAME contains no copy.', privacy: 'Diagnosis, age, sex and body mass index without names.',
  },
  {
    id: 'crc_multistudy', name: 'Colorectal cancer, 5 cohorts', provider: 'MMUPHin package', kind: 'example', url: 'https://github.com/biobakery/MMUPHin', what: 'Published studies: 551 metagenomes of 5 cohorts.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}biobakery/MMUPHin/`], storage: NONE,
    dataLicence: { text: 'Package: MIT. The licence does not speak of the clinical data.', url: 'https://github.com/biobakery/MMUPHin' }, refs: ['cmd', 'mmuphin'], attribution: 'Cite curatedMetagenomicData, MMUPHin and the cohorts.',
    redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.', privacy: 'Diagnosis, age, sex and body mass index without names.',
  },
  {
    id: 'hmp2_ibd', name: 'Inflammatory bowel disease (HMP2)', provider: 'maaslin3 package; iHMP', kind: 'example', url: 'https://www.hmpdacc.org/ihmp/', what: 'Published study: 1,527 metagenomes of 120 people.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}biobakery/maaslin3/`], storage: NONE,
    dataLicence: { text: 'iHMP Data Use Policy: free to use. It does not mention redistribution.', url: 'https://www.hmpdacc.org/ihmp/overview/datapolicy/' }, refs: ['hmp2', 'maaslin3'],
    attribution: 'Cite Lloyd-Price et al. 2019 and name the HMP programme and grant 8U54DK102557.', redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.', privacy: 'Diagnosis, antibiotics, age, sex and clinic without names; some participants are children.',
  },
  {
    id: 'twins', name: 'Lean and obese twins', provider: 'DirichletMultinomial package', kind: 'example', url: 'https://bioconductor.org/packages/DirichletMultinomial/', what: 'Published study: 278 samples, genera.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}mtmorgan/DirichletMultinomial/`], storage: NONE,
    dataLicence: { text: 'Package: LGPL-3. No licence was found for the data.', url: 'https://bioconductor.org/packages/DirichletMultinomial/' }, refs: ['twins', 'dmm'], attribution: 'Cite Turnbaugh et al. 2009.',
    redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.', privacy: 'Class of body weight without names.',
  },
  {
    id: 'hintikka_xo', name: 'Dietary fat and a prebiotic in rats', provider: 'mia package; figshare', kind: 'example', url: 'https://doi.org/10.6084/m9.figshare.14112908.v1', what: 'Published study: 40 rats, 16S read counts and metabolites.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}microbiome/mia/`], storage: NONE,
    dataLicence: { text: 'CC BY 4.0, as the DOI record of the deposit on figshare states. Package: Artistic-2.0.', url: 'https://creativecommons.org/licenses/by/4.0/' }, refs: ['hintikka'], attribution: 'Cite Hintikka et al. 2021.',
    redistribution: 'conditions', redistributionNote: 'Attribution and a note of changes. MADAME contains no copy.',
  },
  {
    id: 'tito2024_qmp', name: 'Colorectal cancer in cells per gram', provider: 'mia package; Nature Medicine', kind: 'example', url: 'https://doi.org/10.1038/s41591-024-02963-2', what: 'Published study: 589 people, cells per gram of stool.',
    retrieval: 'Directly by the browser from the repository of the R package.', hosts: [`${RAW}microbiome/mia/`], storage: NONE,
    dataLicence: { text: 'CC BY 4.0: the table and the diagnoses are Supplementary Tables 14 and 1 of the open-access article. Package: Artistic-2.0. The reads are under controlled access and are not used.', url: 'https://creativecommons.org/licenses/by/4.0/' }, refs: ['tito'], attribution: 'Cite Tito et al. 2024.',
    redistribution: 'conditions', redistributionNote: 'Attribution and a note of changes. MADAME contains no copy.', privacy: 'Diagnosis without names, age or sex. The file also gives the reason for the colonoscopy, which MADAME leaves out.',
  },
  {
    id: 'bugsigdb', name: 'BugSigDB', provider: 'Waldron lab and contributors', kind: 'reference', url: 'https://bugsigdb.org', apiDocs: 'https://github.com/waldronlab/BugSigDBExports',
    what: 'Published signatures for the enrichment analysis, release 1.4.0.', retrieval: 'Directly by the browser when the user asks for it on the page of the enrichment analysis.', hosts: [`${RAW}waldronlab/BugSigDBExports/`], storage: NONE,
    dataLicence: { text: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }, refs: ['bugsigdb'], attribution: 'Cite BugSigDB and its release.', redistribution: 'conditions', redistributionNote: 'Attribution and a note of changes. MADAME contains no copy.',
  },
  {
    id: 'traits', name: 'Bacterial and archaeal traits', provider: 'Madin et al.', kind: 'reference', url: 'https://github.com/jmadin/bacteria_archaea_traits', what: 'Traits of species for the enrichment analysis.',
    retrieval: 'Directly by the browser when the user asks for it on the page of the enrichment analysis.', hosts: [`${RAW}jmadin/bacteria_archaea_traits/`], storage: NONE,
    dataLicence: { text: 'No licence was found for the data.', url: 'https://github.com/jmadin/bacteria_archaea_traits' }, refs: ['madin'], attribution: 'Cite Madin et al. 2020.', redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.',
    open: 'Ask the authors which licence holds for the merged data.',
  },
  {
    id: 'rrndb', name: 'rrnDB', provider: 'Schmidt laboratory, University of Michigan', kind: 'link', url: 'https://rrndb.umms.med.umich.edu', what: 'Number of 16S genes per genome, for the correction of copy numbers.',
    retrieval: 'The user downloads the table from rrnDB and opens it as a file.', storage: NONE,
    dataLicence: { text: 'No licence was found. The site invites users to download the table for other applications.', url: 'https://rrndb.umms.med.umich.edu/downloads/' }, refs: ['rrndb'], attribution: 'Cite Stoddard et al. 2015 and the release.',
    redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.', open: 'Ask the laboratory whether a small table of genus means may be part of MADAME.',
  },
  {
    id: 'ncbi', name: 'NCBI Taxonomy', provider: 'National Center for Biotechnology Information', kind: 'reference', url: 'https://www.ncbi.nlm.nih.gov/taxonomy', what: 'Lineages of the species in four published studies.',
    retrieval: 'Part of MADAME.', storage: 'A table of 188 names is part of MADAME.', dataLicence: { text: 'NCBI places no restrictions on the use or distribution of its data.', url: 'https://www.ncbi.nlm.nih.gov/home/about/policies/' },
    refs: ['schoch'], attribution: 'Cite Schoch et al. 2020.', redistribution: 'yes', redistributionNote: 'Public data of the US government.',
  },
  {
    id: 'europepmc', name: 'Europe PMC', provider: 'EMBL-EBI', kind: 'reference', url: 'https://europepmc.org', apiDocs: 'https://europepmc.org/RestfulWebService', what: 'Title, year and DOI of the publication of a study that is shown.',
    retrieval: 'Directly by the browser.', hosts: ['https://www.ebi.ac.uk/europepmc/webservices/rest/search'], storage: NONE, dataLicence: { text: 'Terms could not be read automatically. Abstracts may belong to publishers; MADAME does not ask for them.', url: 'https://europepmc.org/Copyright' },
    refs: [], attribution: 'Cite the publication itself.', redistribution: 'unclear', redistributionNote: 'MADAME contains no copy.',
  },
  {
    id: 'arena3d', name: 'Arena3D', provider: 'Pavlopoulos lab', kind: 'send', url: 'https://arena3d.org', apiDocs: 'https://www.arena3d.org/api/docs', what: 'Receives a network when the user asks for it.', retrieval: 'Sent directly by the browser after a question.', hosts: ['https://www.arena3d.org/api/'],
    storage: 'Arena3D keeps the network for about one hour.', dataLicence: { text: 'Not applicable: the data are those of the user.', url: 'https://arena3d.org' }, softwareLicence: 'AGPL-3.0', refs: ['arena3d', 'arena3dapi'], attribution: 'Cite Arena3D.', redistribution: 'yes', redistributionNote: 'Nothing of Arena3D is part of MADAME except its logo.', privacy: 'Names of taxa and links leave the browser.',
  },
  {
    id: 'norma', name: 'NORMA', provider: 'Pavlopoulos lab', kind: 'send', url: 'https://normaviz.org', apiDocs: 'https://normaviz.org', what: 'Receives a network when the user asks for it.', retrieval: 'Sent directly by the browser after a question.', hosts: ['https://normaviz.org/api/'],
    storage: 'NORMA keeps the network for the time that it names in its answer.', dataLicence: { text: 'Not applicable: the data are those of the user.', url: 'https://normaviz.org' }, softwareLicence: 'MIT', refs: ['norma'], attribution: 'Cite NORMA.', redistribution: 'yes', redistributionNote: 'Nothing of NORMA is part of MADAME except its logo.', privacy: 'Names of taxa and links leave the browser.',
  },
  {
    id: 'itol', name: 'iTOL', provider: 'EMBL', kind: 'send', url: 'https://itol.embl.de', apiDocs: 'https://itol.embl.de/help.cgi#batch', what: 'Receives a tree when the user asks for it and gives a key of an iTOL subscription.', retrieval: 'Sent through the server of MADAME after a question, because iTOL does not answer other websites. The key is passed on once and not kept.',
    storage: 'iTOL keeps the tree in the account of the user.', dataLicence: { text: 'Not applicable: the data are those of the user.', url: 'https://itol.embl.de' }, terms: { text: 'No terms of use were found; batch upload needs a subscription.', url: 'https://itol.embl.de/help.cgi' }, refs: ['itol'], attribution: 'Cite iTOL.', redistribution: 'unclear', redistributionNote: 'Nothing of iTOL is part of MADAME except its logo.', privacy: 'Names of taxa and samples, groups and abundances leave the browser.',
  },
];

/** The only places outside MADAME that the browser may ask. */
export const BROWSER_HOSTS: string[] = [...new Set(SOURCES.flatMap((s) => s.hosts ?? []))];
export const sourceById = (id: string) => SOURCES.find((s) => s.id === id);
/** the short form of the terms for the record of an imported dataset */
export const termsOf = (id: string) => { const s = sourceById(id)!; return s.terms ?? s.dataLicence; };
