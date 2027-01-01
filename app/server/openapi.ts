import pkg from '../package.json';
// OpenAPI 3.1 description of the MADAME REST API.
const settingsSchema = {
  type: 'object',
  description: 'All optional. Defaults are chosen from the data, as in the web app.',
  properties: {
    rank: { type: 'string', enum: ['Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'], description: 'Collapse features to this rank (default Genus).' },
    minPrevalence: { type: 'number', description: 'Keep taxa detected in at least this fraction of samples (default 0.1).' },
    minRelAbundance: { type: 'number', description: 'Relative abundance above which a taxon counts as detected (default 0).' },
    minDepth: { type: 'integer', description: 'Drop samples with fewer reads (default: 1000, or lower if that would drop >10% of samples).' },
    normalisation: { type: 'string', enum: ['relative', 'clr', 'rarefy', 'none', 'absolute'] },
    minCount: {type:'integer', minimum:0}, minCountPrev: {type:'number', minimum:0, maximum:1},
    varDrop: {type:'number', minimum:0, maximum:1}, varFilter: {enum:['sd','iqr','cv']},
    excluded: {type:'array',items:{type:'string'}}, removedFeatures:{type:'array',items:{type:'string'}},
    filters: {type:'array',items:{type:'object'},description:'Metadata rules using kind in or range and a field.'},
    absolute: {type:'object',required:['method'],properties:{
      method:{enum:['load','spike']}, loadField:{type:'string'}, massField:{type:'string'},
      spike:{type:'array',items:{type:'string'}}, spikeField:{type:'string'}, spikeAmount:{type:'number',exclusiveMinimum:0},
      unit:{type:'string'}, qmp:{type:'boolean'}
    }},
    design: {type:'object',required:['enabled','main','block','covariates','standardise'],properties:{
      enabled:{type:'boolean'},main:{type:'string'},block:{type:'string'},covariates:{type:'array',items:{type:'string'}},
      standardise:{type:'boolean'}, mainAsFactor:{type:'boolean'}
    },description:'For differential and report. Use an empty block string for independent samples.'},
    groupField: { type: 'string', description: 'Metadata column that defines the groups.' },
    groupA: { type: 'string', description: 'Reference group.' },
    groupB: { type: 'string', description: 'Compared group.' },
    alpha: { type: 'number', description: 'FDR threshold (default 0.05).' },
    topN: { type: 'integer', description: 'Number of taxa returned by /composition (default 15).' },
    distance: { type: 'string', enum: ['braycurtis', 'jaccard', 'aitchison'], description: '/beta only (default braycurtis).' },
    permutations: { type: 'integer', description: 'PERMANOVA permutations, 9–9999 (default 999).' },
  },
};

const analysisBody = {
  required: true,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          example: { type: 'boolean', description: 'Use the built-in simulated IBD vs control dataset.' },
          relativeInput: { type: 'boolean', description: 'Treat whole-number percentages as relative abundances.' },
          measure: { type: 'string', enum: ['counts', 'proportions', 'intensities', 'absolute'], description: 'What the values are. Only read counts allow the methods that model counts. Found from the values when left out.' },
          table: { type: 'string', description: 'Abundance table as text: TSV/CSV, BIOM-TSV, BIOM 1.0 JSON, MetaPhlAn, DADA2 seqtab, MGnify.' },
          taxonomy: { type: 'string', description: 'Optional taxonomy file (QIIME 2 taxonomy.tsv or one column per rank).' },
          metadata: { type: 'string', description: 'Sample metadata; first column = sample ID.' },
          settings: settingsSchema,
        },
      },
    },
    'multipart/form-data': {
      schema: {
        type: 'object',
        properties: {
          relativeInput: { type: 'boolean', description: 'Treat whole-number percentages as relative abundances.' },
          measure: { type: 'string', enum: ['counts', 'proportions', 'intensities', 'absolute'], description: 'What the values are. Only read counts allow the methods that model counts. Found from the values when left out.' },
          table: { type: 'string', format: 'binary' },
          taxonomy: { type: 'string', format: 'binary' },
          metadata: { type: 'string', format: 'binary' },
          example: { type: 'string', enum: ['true'] },
          settings: { type: 'string', description: 'Settings as JSON, or send each setting as its own form field.' },
        },
      },
    },
  },
};

const formatParam = { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'tsv'] }, description: 'tsv returns a flat table (where the endpoint has one). Names that start with = + - or @ get a leading apostrophe, so that a spreadsheet does not run them as formulas.' };
const ok = { 200: { description: 'Results (JSON, or TSV with ?format=tsv)' }, 400: { description: 'Bad settings' }, 413: { description: 'Body larger than 25 MB, or a table too large for this server' }, 422: { description: 'Unreadable input or not enough samples' }, 429: { description: 'Too many requests or simultaneous analyses from this address, or the server is busy' }, 503: { description: 'The analysis took too long and was stopped, or the server is receiving other large uploads' } };

const analysis = (summary: string, description: string, extraParams: object[] = []) => ({
  post: { summary, description, parameters: [formatParam, ...extraParams], requestBody: analysisBody, responses: ok },
});

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'MADAME API',
    version: pkg.version,
    description: 'Microbiome Analysis, Data integration, Annotation, Meta-analysis and Exploration. Stateless: uploaded tables are analysed in memory and never stored. The analysis code is the same as in the web app, so results match it exactly.',
  },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/': { get: { summary: 'Index of endpoints', responses: { 200: { description: 'OK' } } } },
    '/health': { get: { summary: 'Liveness check', description: 'Also names the release that is deployed (version, and revision: its commit) and says how this server handles snapshots: snapshots {enabled, days (how long they are kept), maxMB}.', responses: { 200: { description: '{status, version, uptime, snapshots}' } } } },
    '/r/status': { get: { tags: ['R backend'], summary: 'R backend status', description: 'Whether the optional R backend is available, the R version and the installed reference packages (ANCOM-BC2, MaAsLin 3, LinDA, ALDEx2).', responses: { 200: { description: 'Status' } } } },
    '/r/jobs': { post: { tags: ['R backend'], summary: 'Submit an R job', description: 'Runs reference R packages on a processed table. Body (JSON): taxa[], samples[], counts (taxa × samples, whole read counts), metadata {sample: {field: value}}, main, mainType (categorical|numeric), reference, contrast, covariates[], block, alpha, methods[] (ancombc2, maaslin3, maaslin3_prev, linda, aldex2). Inputs are converted to safe tokens before R sees them. Jobs run one at a time; poll GET /r/jobs/{id}.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } }, responses: { 202: { description: 'Queued: {id, status, position}' }, 400: { description: 'Invalid input' }, 413: { description: 'Table too large' }, 422: { description: 'Too few samples, or a sample without a value' }, 429: { description: 'Queue full, or too many jobs from this address' }, 503: { description: 'R or a package unavailable' } } } },
    '/r/jobs/{id}': { get: { tags: ['R backend'], summary: 'Poll an R job', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'status (queued|running|done|error), log tail, and when done results[method] = [{effect (log2), se, p, q, extra}] aligned with the submitted taxa' }, 404: { description: 'Unknown or expired job' } } } },
    '/openapi.json': { get: { summary: 'This document', responses: { 200: { description: 'OK' } } } },
    '/example/{file}': { get: { summary: 'Download a file of the built-in example', parameters: [{ name: 'file', in: 'path', required: true, schema: { type: 'string', enum: ['table', 'taxonomy', 'metadata'] } }], responses: { 200: { description: 'TSV' } } } },
    '/summary': analysis('Dataset summary', 'Samples and taxa kept, depth, taxonomy coverage per rank, metadata fields, groups and the settings actually used.'),
    '/composition': analysis('Relative abundance', 'The values field and TSV follow the selected scale. Ranking, relAbundance and groupMeans use proportions.', [{ name: 'all', in: 'query', schema: { type: 'boolean' }, description: 'Return every taxon, not only the top N.' }]),
    '/alpha': analysis('Alpha diversity', 'Observed, Shannon, Simpson, Chao1 (counts only), Pielou per sample; Kruskal–Wallis across groups and Wilcoxon for groupB vs groupA. Samples without a value for groupField are left out of the tests and listed in samplesWithoutGroup.'),
    '/beta': analysis('Beta diversity', 'Distance (Bray–Curtis, Jaccard, Aitchison), PCoA (3 axes), PERMANOVA and group dispersion. Samples without a value for groupField are left out of PERMANOVA and listed in samplesWithoutGroup.'),
    '/differential': analysis('Consensus differential abundance', 'Enabled designs use regression with complete observations and an optional fixed subject effect. Independent groups use CLR with Welch t and Wilcoxon, plus ALDEx2 and LinDA approximations for count inputs. Returns exploratory agreement and Robust Rank Aggregation. A taxon is called when at least two and at least half of the methods find it in one direction, more than in the other, and the median effect has that direction. Check designChecks in JSON for study design warnings; unevenFields lists metadata fields that both groups share in different proportions (strength: Cramér’s V, or the correlation of the ranks for numbers; listed from 0.1 with p < 0.01). designChecks.depth compares the reads kept per sample between the two groups, for read counts only (null otherwise): samples, median and mean of each group, ratioOfMeans (larger over smaller), p of a Welch t-test on log10 reads (one mean per subject when subjects repeat) and impact: review when the ratio is above 1.5, or at least 1.1 with p < 0.01 or with no p that can be computed (null), otherwise low. The TSV has no design checks. When a screened metadata field has no shared levels the response includes X-Madame-Design-Warning.'),
    '/heat-tree': analysis('Heat-tree statistics', 'Wilcoxon test and log2 median ratio at every node of the taxonomy, kingdom to the chosen rank.'),
    '/report': analysis('Everything at once', 'Returns summary, alpha, beta and eligible differential results. Enabled design models return summary and adjusted differential results only.'),
    '/public/srascout/projects': { get: { summary: 'Search SRAscout projects (relay)', description: 'Same query parameters as SRAscout /v1/projects (assay_type, tissue, organism, disease_state, tag, accession, limit, offset, sort, …). Spaced to 1 request per 5 s and cached for 10 minutes.', responses: { 200: { description: 'SRAscout response' } } } },
    '/public/mgnify/{accession}': { get: { summary: 'Look a study up in MGnify', description: 'BioProject, SRA study or MGYS accession → MGnify study and its taxonomic abundance tables (URLs you can pass back to this API as tables).', parameters: [{ name: 'accession', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Study' }, 404: { description: 'Not in MGnify' } } } },
    '/share': { post: {
      summary: 'Create a snapshot link (stores data)',
      description: 'Opt-in. Stores the parsed dataset plus the analysis state as JSON on the server under a random 144-bit ID, for MADAME_SHARE_DAYS days (default 30). Returns the link and a delete token, which is shown only once. The size limit (20 MB by default) applies to the JSON as it is stored; GET /health gives the limit and the number of days of this server. One address can store a limited amount per day. Settings-only links need no server: they live in the URL hash (#s=…).',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['dataset', 'state'], properties: { dataset: { type: 'object', description: 'Parsed dataset: name, samples, features, counts, taxonomy, metadata, metaFields, isRelative' }, state: { type: 'object', description: 'MADAME share state (v: 1): settings, tab, selected, lists, palette' } } } } } },
      responses: { 201: { description: '{id, url, path, expiresAt, deleteToken, bytes}' }, 413: { description: 'Larger than the limit, or more than a million objects and lists' }, 422: { description: 'Not a dataset/state' }, 429: { description: 'Too many or too large snapshots from this address' }, 503: { description: 'Snapshots are switched off, or the server is receiving other large uploads' }, 507: { description: 'Snapshot storage is full' } },
    } },
    '/share/{id}': {
      get: { summary: 'Fetch a snapshot', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{id, createdAt, expiresAt, dataset, state}' }, 404: { description: 'Unknown or deleted' }, 410: { description: 'Expired' } } },
      delete: { summary: 'Delete a snapshot', description: 'Send the delete token as Authorization: Bearer <token> (not in the address: addresses end up in logs).', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{deleted: true}' }, 401: { description: 'No token' }, 403: { description: 'Wrong token' }, 404: { description: 'Unknown' } } },
    },
  },
};
