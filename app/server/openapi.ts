// OpenAPI 3.1 description of the MADAME REST API: the one place that says what the API takes and returns. The server checks
// settings against it, the API page is built from it, and src/test/bugs_api.ts sends every example to a running server.
// The example answers in examples.json are real and shortened; that test writes them again with the argument --write.
import pkg from '../package.json';
import answers from './examples.json';

/** Version of the contract, apart from the version of the app. Fields can be added within version 1; what exists keeps its
 * meaning, and every change is listed in app/README.md. */
export const API_VERSION = '1.1.0';
export const PRIVACY = 'Data sent for an analysis stay in the memory of the server until the answer is ready and are not stored. Two operations keep data for a limited time. POST /share stores a snapshot until its last day or until you delete it. POST /r/jobs writes the table, with sample, taxon and field names replaced, to a temporary folder until the job has ended, and keeps its results in memory for one hour.';

// ---------- short forms for schemas ----------
export interface Schema {
  $ref?: string; type?: string | string[]; description?: string; enum?: string[]; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean | Schema; items?: Schema; oneOf?: Schema[];
  minimum?: number; maximum?: number; exclusiveMinimum?: number; exclusiveMaximum?: number; pattern?: string; format?: string;
}
const of = (type: string | string[]) => (description?: string, more: Schema = {}): Schema => ({ type, ...(description ? { description } : {}), ...more });
const text = of('string'), int = of('integer'), num = of('number'), yes = of('boolean'), maybe = of(['number', 'null']), names = (d?: string) => of('array')(d, { items: { type: 'string' } });
const list = (items: Schema, d?: string) => of('array')(d, { items });
const record = (values: Schema, d?: string) => of('object')(d, { additionalProperties: values });
/** `optional`: fields that are not in every answer */
const fields = (properties: Record<string, Schema>, d?: string, optional: string[] = [], type: string | string[] = 'object') => of(type)(d, { required: Object.keys(properties).filter((k) => !optional.includes(k)), properties });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

// ---------- what goes in ----------
const DISTANCES = ['braycurtis', 'jaccard', 'aitchison'], fraction = { minimum: 0, maximum: 1 };
const Settings = {
  type: 'object', additionalProperties: false,
  description: 'All optional. Defaults are chosen from the data, as in the web app. Each of them can also be a query parameter, which then counts more than the body; lists and objects are written as JSON there.',
  properties: {
    rank: text('Taxa are added up to this rank (default Genus).', { enum: ['Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'] }),
    groupField: text('Metadata field that sorts the samples into groups. Without it, the variable of the design formula, or a field that looks like the groups of the study.'),
    groupA: text('Reference group. Without it, the group whose name says so (such as control or healthy), or the first one.'),
    groupB: text('Group compared with it.'),
    alpha: num('False discovery rate for a finding (default 0.05).', { exclusiveMinimum: 0, exclusiveMaximum: 1 }),
    minPrevalence: num('Keep taxa found in at least this share of the samples (default 0.1).', fraction),
    minRelAbundance: num('Share of a sample above which a taxon counts as found (default 0).', fraction),
    minDepth: int('Leave out samples with fewer reads (default 1000, or less if that would lose more than 10% of the samples).', { minimum: 0 }),
    normalisation: text('Scale of the values that /composition returns (default relative). absolute needs the setting absolute.', { enum: ['relative', 'clr', 'rarefy', 'none', 'absolute'] }),
    topN: int('Number of taxa that /composition returns (default 15).', { minimum: 1 }),
    distance: text('Distance between samples, for /beta, /associations, /groups and /report (default braycurtis).', { enum: DISTANCES }),
    permutations: int('Permutations of PERMANOVA and PERMDISP (default 999; /associations takes 499, 199 above 120 samples and 99 above 300).', { minimum: 9, maximum: 9999 }),
    minCount: int('Keep taxa with at least this many reads in the share of samples given by minCountPrev (default off).', { minimum: 0 }),
    minCountPrev: num('See minCount.', fraction),
    varFilter: text('Measure of variation for varDrop.', { enum: ['iqr', 'sd', 'cv'] }),
    varDrop: num('Leave out this share of the taxa that vary least (default 0).', fraction),
    filters: list({ type: 'object' }, 'Rules that choose samples by their metadata; all must hold. {"kind": "in", "field": "sex", "values": ["F"]} or {"kind": "range", "field": "age", "min": 18, "max": 65}.'),
    excluded: names('List of sample names to leave out.'),
    removedFeatures: names('List of rows of the table to leave out, such as contaminants.'),
    design: fields({ enabled: yes(), main: text(), covariates: names(), block: text(), standardise: yes(), mainAsFactor: yes() },
      'Design formula, for /differential, /checks and /report: {"enabled": true, "main": "diagnosis", "covariates": ["age"], "block": "", "standardise": true}. block is the field of the subject for repeated samples; mainAsFactor treats a number as groups.', ['mainAsFactor']),
    absolute: fields({ method: text('', { enum: ['load', 'spike'] }), loadField: text(), massField: text(), spike: names(), spikeField: text(), spikeAmount: num('', { minimum: 0 }), unit: text(), qmp: yes() },
      'Microbial load, for normalisation absolute: {"method": "load", "loadField": "cells_per_g"}, or a spike-in with spike and spikeAmount or spikeField.', ['loadField', 'massField', 'spike', 'spikeField', 'spikeAmount', 'unit', 'qmp']),
    marker: fields({ organelles: yes(), unassigned: yes(), offTarget: yes(), minConfidence: num('', fraction) },
      'Filters for marker genes. {"organelles": true} removes chloroplasts and mitochondria, unassigned and offTarget remove other reads, minConfidence needs confidence values in the taxonomy file.', ['organelles', 'unassigned', 'offTarget', 'minConfidence']),
    minBreadth: num('A taxon counts as found when this share of its genome is covered; for CoverM tables with breadth.', fraction),
    lengthNorm: yes('Divide reads by the length of the genome; for CoverM tables with lengths.'),
    tree: text('Only the tree of the taxonomy is available here.', { enum: ['taxonomy'] }),
  },
};
const Measure = text('What the values are. Found from the values when left out. Only read counts allow the methods that model counts.', { enum: ['counts', 'proportions', 'intensities', 'absolute'] });
const relativeInput = yes('true: whole numbers are percentages, not read counts.');
const AnalysisRequest = {
  type: 'object', additionalProperties: false, description: 'A table with its optional files, or "example": true. Both together are refused.',
  properties: {
    table: text('Abundance table as text: TSV or CSV with taxa in rows, BIOM 1.0 JSON, MetaPhlAn, DADA2 sequence table, MGnify.'),
    tableName: text('Name of the table, for the answer.'),
    taxonomy: text('Taxonomy file as text: taxonomy.tsv of QIIME 2, or one column per rank.'),
    metadata: text('Sample metadata as text; the first column has the sample names of the table.'),
    measure: Measure, relativeInput, example: yes('true: analyse the built-in simulated study of 50 samples.'),
    settings: ref('Settings'),
  },
};
const Form = {
  type: 'object', additionalProperties: false, description: 'The same as the JSON request, with files. Every setting can also be a field of its own.',
  properties: {
    table: text('File (TSV, CSV, BIOM 1.0 JSON).', { format: 'binary' }), tableName: text(), taxonomy: text('File.', { format: 'binary' }), metadata: text('File.', { format: 'binary' }), measure: Measure,
    relativeInput: text('', { enum: ['true', 'false'] }), example: text('', { enum: ['true', 'false'] }), settings: text('Settings as JSON.'), ...Settings.properties,
  },
};
const Biom = of('object')('A BIOM 1.0 file itself. Its columns can carry sample metadata.', { required: ['rows', 'columns', 'data'], additionalProperties: true, properties: { rows: { type: 'array' }, columns: { type: 'array' }, data: { type: 'array' } } });

// eight samples in two groups, to try each way of sending data
const TAXA = ['Bacteroides', 'Blautia', 'Roseburia', 'Escherichia', 'Dorea'], GROUPS = ['healthy', 'healthy', 'healthy', 'healthy', 'ill', 'ill', 'ill', 'ill'];
const COUNTS = [[520, 610, 480, 555, 130, 195, 160, 120], [210, 190, 250, 230, 260, 215, 240, 205], [300, 280, 330, 310, 90, 120, 105, 75], [12, 30, 8, 21, 350, 290, 410, 330], [80, 95, 70, 88, 110, 74, 98, 85]];
const SAMPLES = GROUPS.map((_, j) => `s${j + 1}`);
const sheet = (sep: string) => [['taxon', ...SAMPLES], ...TAXA.map((t, i) => [t, ...COUNTS[i]])].map((r) => r.join(sep)).join('\n') + '\n';
const METADATA = ['sample\tgroup\tage', ...SAMPLES.map((s, j) => `${s}\t${GROUPS[j]}\t${31 + ((j * 7) % 20)}`)].join('\n') + '\n';
const OWN = { groupField: 'group', groupA: 'healthy', groupB: 'ill', permutations: 199 };
const EXAMPLES = {
  ownTable: { summary: 'Your own table and metadata as text', value: { table: sheet('\t'), metadata: METADATA, settings: OWN } },
  form: { summary: 'The same as files', value: { table: sheet('\t'), metadata: METADATA, settings: JSON.stringify(OWN) } },
  biom: { summary: 'A BIOM 1.0 file', value: { format: 'Biological Observation Matrix 1.0.0', type: 'Taxon table', matrix_type: 'dense', matrix_element_type: 'int', shape: [TAXA.length, SAMPLES.length], data: COUNTS, rows: TAXA.map((id) => ({ id, metadata: null })), columns: SAMPLES.map((id, j) => ({ id, metadata: { group: GROUPS[j] } })) } },
  tsv: { summary: 'A table without metadata', value: sheet('\t') },
  csv: { summary: 'The same, with commas', value: sheet(',') },
};
const example = (name: keyof typeof EXAMPLES) => ({ [name]: { $ref: `#/components/examples/${name}` } });

/** `raw`: the operation has something to say about a table without metadata */
const analysisBody = (value: object, raw: boolean) => ({
  required: true,
  description: `JSON, a form with files, or the table itself as the body.${raw ? '' : ' A TSV or CSV table alone has no metadata, which this operation needs; a BIOM file can carry them.'}`,
  content: {
    'application/json': { schema: { oneOf: [ref('AnalysisRequest'), ref('Biom')] }, examples: { example: { summary: 'The built-in example', value: { example: true, ...value } }, ...example('ownTable'), ...example('biom') } },
    'multipart/form-data': { schema: ref('AnalysisForm'), examples: example('form') },
    ...(raw ? { 'text/tab-separated-values': { schema: text('Abundance table, also with the type text/plain.'), examples: example('tsv') }, 'text/csv': { schema: text(), examples: example('csv') } } : {}),
  },
});

const setting = (k: string, s: Schema) => ({ name: k, in: 'query', description: `Setting ${k}, see Settings.`, ...(['array', 'object'].includes(s.type as string) ? { content: { 'application/json': { schema: { type: s.type } } } } : { schema: { ...s, description: undefined } }) });
const parameters = {
  ...Object.fromEntries(Object.entries(Settings.properties).map(([k, s]) => [k, setting(k, s)])),
  measure: { name: 'measure', in: 'query', description: 'As in the body.', schema: Measure },
  relativeInput: { name: 'relativeInput', in: 'query', description: 'As in the body.', schema: { type: 'boolean' } },
  example: { name: 'example', in: 'query', description: 'As in the body.', schema: { type: 'boolean' } },
  format: { name: 'format', in: 'query', description: 'tsv returns a flat table. Names that start with = + - or @ get a leading apostrophe there, so that a spreadsheet does not run them as formulas.', schema: { type: 'string', enum: ['json', 'tsv'] } },
  jsonOnly: { name: 'format', in: 'query', description: 'This operation answers in JSON only.', schema: { type: 'string', enum: ['json'] } },
};
const parameter = (name: string) => ({ $ref: `#/components/parameters/${name}` });
const inPath = (name: string, description: string, schema: Schema, value: string) => ({ name, in: 'path', required: true, description, schema, example: value });

// ---------- what comes out ----------
const error = (description: string, message: string, status: number, headers?: object) => ({ description, ...(headers ? { headers } : {}), content: { 'application/json': { schema: ref('Error'), example: { error: message, status } } } });
const retry = { 'Retry-After': { description: 'Seconds to wait before the next try.', schema: { type: 'integer' } } };
const responses = {
  badRequest: error('The request is not understood: an unknown name, a setting or group that does not exist, or a wrong value. The text names what is allowed.', 'rank must be one of Phylum, Class, Order, Family, Genus, Species.', 400),
  tooLarge: error('The body is larger than 25 MB, the table has more than 5 million cells, or the analysis needs more memory than the server allows.', 'Body larger than 25 MB. MADAME takes processed tables only.', 413),
  notAnalysable: error('The files cannot be read, no sample name of the metadata occurs in the table, or too few samples are left.', 'No sample name of the metadata occurs in the table. The table has "s1", the metadata have "S_1" in their first column. Use the same names in both.', 422),
  tooMany: error('Too many requests from this address, or the server is busy.', 'Too many API requests from this address; try again in 1 min.', 429, retry),
  unavailable: error('The analysis took too long and was stopped, or the server is receiving other large uploads.', 'The server is receiving other large uploads; try again in a minute.', 503),
};
const failures = Object.fromEntries(Object.entries({ 400: 'badRequest', 413: 'tooLarge', 422: 'notAnalysable', 429: 'tooMany', 503: 'unavailable' }).map(([code, name]) => [code, { $ref: `#/components/responses/${name}` }]));
const real = answers as Record<string, { json?: unknown; tsv?: string }>;
const json = (description: string, schema: Schema, id: string, more: object = {}) => ({ description, ...more, content: { 'application/json': { schema, example: real[id]?.json } } });

const notes = names('What MADAME has to say about the files it has read. /report gives them once, at its end.'), withoutGroup = names('Samples without a value for groupField. They take no part in the tests.');
const pair = { a: text('First group.'), b: text('Second group.') }, p = maybe('P value; null where the test cannot be computed.'), q = maybe('P adjusted for the number of tests (Benjamini and Hochberg).');
const lineage = names('Ranks from the kingdom down.'), rank = text('Rank of the taxa.'), distance = text('Distance between samples.'), permutations = int('Number of permutations. The seed is fixed, so a repeated request gives the same answer.');
const Differential = fields({
  design: fields({ formula: text(), coefficient: text('What the effects describe.'), samples: int(), dropped: int('Samples left out because a value is missing.') }, 'Only with a design formula.'),
  comparison: fields({ field: text(), reference: text(), compared: text(), nReference: int(), nCompared: int(), coefficient: text() }, 'The groups compared, or the coefficient of a number.', ['reference', 'compared', 'nReference', 'nCompared', 'coefficient']),
  rank, fdr: num('The setting alpha.'),
  designChecks: fields({
    warnings: names('Weak points of the study design, in sentences. Read them before you interpret a difference.'), disjointFields: names('Metadata fields of which the groups share no value.'),
    unevenFields: list(fields({ field: text(), strength: num(), p }), 'Fields that both groups share in different proportions. strength: Cramér’s V, or the correlation of the ranks for numbers; listed from 0.1 with p below 0.01.'),
    confounding: of(['string', 'null'])('Why the difference between the groups could have another cause.'),
    depth: fields({ groups: list(fields({ group: text(), samples: int(), subjects: int(), median: num(), mean: num() }, '', ['subjects'])), ratioOfMeans: num('Larger mean divided by the smaller one.'), p, test: text(), impact: text('review: the ratio is above 1.5, or at least 1.1 with p below 0.01 or without a p.', { enum: ['low', 'review'] }) }, 'Reads kept per sample in the two groups; null without read counts.', [], ['object', 'null']),
  }),
  methods: list(fields({ id: text(), name: text(), description: text(), significant: int('Taxa below the FDR.') }), 'The methods used. Read counts get more methods than proportions.'),
  consensus: fields({ enabled: yes(), rule: text(), up: names('Taxa higher in the compared group.'), down: names('Taxa lower in it.') }, 'Exploratory agreement of the methods.'),
  results: list(fields({
    taxon: text(), lineage, meanReference: maybe('Mean share in the reference group.'), meanCompared: maybe(), prevalence: num('Share of the samples that have the taxon.'),
    methods: record(fields({ log2FC: maybe('Effect, on the log2 scale.'), p, q }), 'By id of the method.'), consensusLog2FC: maybe('Median effect over the methods.'), nMethodsSignificant: int(),
    votes: fields({ up: int(), down: int() }), rraRho: maybe('Robust rank aggregation.'), rraQ: q, call: text('up, down or ns (not called).', { enum: ['up', 'down', 'ns'] }),
  }), 'One entry per taxon, the most consistent first.'),
  notes,
}, '', ['design', 'notes']);
const Summary = fields({
  dataset: text('Name of the table.'), source: text('Format that was recognised.'), isRelative: yes('false: read counts.'), measure: Measure, notes,
  samples: fields({ imported: int(), kept: int(), dropped: names() }, 'Samples before and after the filters.'), features: int('Rows of the table.'), taxa: fields({ rank, kept: int(), filteredOut: int() }, 'Taxa after the filters.'),
  depth: fields({ min: num(), mean: maybe(), max: num() }, 'Reads per sample; null without read counts.', [], ['object', 'null']), taxonomyCoverage: record(maybe(), 'Share of the rows that have a name at each rank.'),
  metadataFields: names('All fields.'), groupingFields: names('Fields with 2 to 12 values.'), groups: record(int(), 'Samples in each group of groupField.'), settings: of('object')('The settings used, defaults included.'),
});
const Alpha = fields({
  rank, samplesWithoutGroup: withoutGroup,
  samples: list(fields({ sample: text(), group: text(), Observed: maybe(), Shannon: maybe(), Simpson: maybe(), Chao1: maybe('Read counts only.'), Pielou: maybe() }, '', ['Chao1']), 'The indices of each sample.'),
  tests: record(fields({ kruskalWallis: fields({ H: maybe(), p }, 'Across all groups.', [], ['object', 'null']), wilcoxon: fields({ comparison: text(), p }, 'groupB against groupA.', [], ['object', 'null']) }), 'By index. null where there are no groups to compare.'), notes,
}, '', ['notes']);
const Beta = fields({
  distance, rank, samplesWithoutGroup: withoutGroup,
  pcoa: fields({ explained: list(maybe(), 'Share of the variation on each axis.'), coordinates: list(fields({ sample: text(), group: text(), PCo1: maybe(), PCo2: maybe(), PCo3: maybe() })) }, 'Principal coordinates of the samples.'),
  permanova: fields({ field: text(), pseudoF: maybe('null when the groups are separated perfectly.'), R2: maybe('Share of the variation that the groups explain.'), p, permutations }, 'Do the groups differ? null without groups to compare.', [], ['object', 'null']),
  dispersion: record(maybe(), 'Mean distance of the samples of each group to its centre, on all axes.'),
  permdisp: fields({
    field: text(), F: maybe(), df: list(int()), p, pParametric: maybe('P of the F distribution.'), permutations,
    groups: list(fields({ group: text(), samples: int(), meanDistance: maybe(), medianDistance: maybe() })), pairs: list(fields({ ...pair, t: maybe(), p })),
  }, 'PERMDISP: do the groups differ in spread? A small p means that PERMANOVA can react to spread as well. null where it cannot be computed.', [], ['object', 'null']), notes,
}, '', ['notes']);
const Error_ = fields({ error: text('What went wrong and what to do.'), status: int('The status code.') }, 'Every error has this form.');
const RJob = fields({
  id: text(), status: text('', { enum: ['queued', 'running', 'done', 'error'] }), methods: names(), position: int('Place in the queue.'), elapsed_s: int('Seconds since the start.'), log: names('Last lines that R wrote.'),
  error: text('Why the job failed.'), failed: record(text(), 'Methods without a result, and why.'), features: names('The taxa, in the order of the results.'),
  results: record(list(fields({ effect: maybe('log2 of the change; for maaslin3_prev the log-odds (natural logarithm). For a number: per standard deviation, or per unit with standardise false.'), se: maybe('Standard error of effect.'), p, q, extra: text() })), 'When done: for each method one entry per taxon.'),
}, '', ['error', 'failed', 'features', 'results']);
const schemas = {
  Error: Error_, AnalysisRequest, AnalysisForm: Form, Biom, Settings, Summary, Alpha, Beta, Differential,
  Checks: fields({
    level: text('The most serious level of all checks.', { enum: ['ok', 'info', 'warn', 'stop'] }), openPoints: int('How many points need a look.'),
    checks: list(fields({ about: text('The files or the design of the study.', { enum: ['input', 'design'] }), id: text(), kind: text('Which point of the design.'), level: text('', { enum: ['ok', 'info', 'warn', 'stop'] }), title: text(), detail: text() }, '', ['kind']), 'What was found and, where needed, what to do. The wording is that of the web app.'),
    samplesLeftOut: list(fields({ sample: text(), reads: num(), reason: text() }), 'Samples that the filters remove.'), notes,
  }),
  Composition: fields({
    rank, samples: names(), scale: text('Scale of values, from the setting normalisation.'),
    taxa: list(fields({ taxon: text(), lineage, meanRelAbundance: maybe(), groupMeans: record(maybe(), 'Mean share in each group.'), relAbundance: list(maybe(), 'Share in each sample.'), values: list(maybe(), 'The same on the chosen scale.') }), 'The most abundant first.'),
    other: list(maybe(), 'Share of all other taxa in each sample; absent with all=true.'), notes,
  }, '', ['other']),
  Groups: fields({
    field: text(), rank, fdr: num('The setting alpha.'), groups: list(fields({ group: text(), samples: int() }), 'The groups tested.'), groupsTooSmall: names('Groups of one sample; not tested.'), samplesWithoutGroup: withoutGroup, significant: int('Taxa with q below fdr.'),
    results: list(fields({ taxon: text(), lineage, p, q, means: record(maybe(), 'Mean share in each group.'), pairs: list(fields({ ...pair, log2FC: maybe('log2 of the mean in b divided by the mean in a.'), p, q }), 'Wilcoxon test for each pair of groups.') }), 'Kruskal–Wallis test of the CLR values of each taxon, smallest p first.'),
    permanova: fields({ distance, permutations, pseudoF: maybe(), R2: maybe(), p, pairs: list(fields({ ...pair, pseudoF: maybe(), R2: maybe(), p, q })) }, 'Do whole communities differ: all groups together, and each pair.'), notes,
  }),
  Associations: fields({
    distance, rank, samples: int(), permutations,
    results: list(fields({ field: text(), type: text('', { enum: ['categorical', 'numeric'] }), samples: int('Samples with a value.'), df: int(), R2: maybe('Share of the variation that the field explains.'), pseudoF: maybe(), p }), 'One PERMANOVA per field, the largest R2 first. Fields are not adjusted for each other, and p not for the number of fields.'),
    notTested: list(fields({ field: text(), reason: text() }), 'Fields that cannot be tested.'), notes,
  }),
  HeatTree: fields({
    comparison: fields({ reference: text(), compared: text() }), test: text(),
    nodes: list(fields({ id: text('Path in the taxonomy.'), name: text(), rankDepth: int(), rank: text(), parent: of(['string', 'null'])(), meanRelAbundance: maybe(), log2MedianRatio: maybe(), q }), 'Every node of the taxonomy, from the kingdom to the chosen rank.'), notes,
  }),
  Report: fields({ summary: ref('Summary'), alpha: ref('Alpha'), beta: ref('Beta'), differential: ref('Differential'), note: text('Why a part is missing.'), notes }, '', ['alpha', 'beta', 'differential', 'note']),
  RJobRequest: of('object')('', { additionalProperties: false, required: ['taxa', 'samples', 'counts', 'metadata', 'main', 'mainType', 'methods'], properties: {
    taxa: names(), samples: names(), counts: list(list(int()), 'Read counts: one row per taxon, one column per sample.'), metadata: record({ type: 'object' }, '{sample: {field: value}}'), main: text('Field of interest.'), mainType: text('', { enum: ['categorical', 'numeric'] }),
    reference: text('Reference group, for a categorical field.'), contrast: text('Group compared with it.'), covariates: names('Further fields.'), block: text('Field of the subject, for repeated samples.'), standardise: yes('For a numeric field of interest. true (default): effects per standard deviation; false: per unit.'), alpha: num('', { exclusiveMinimum: 0, exclusiveMaximum: 1 }),
    methods: list(text('', { enum: ['ancombc2', 'maaslin3', 'maaslin3_prev', 'linda', 'aldex2'] })),
  } }),
  RJob,
};

// ---------- operations ----------
interface Analysis { id: string; title: string; about: string; schema: string; request?: object; /** takes a table without metadata */ raw?: boolean; tsv?: string; more?: object[] }
const analysis = ({ id, title, about, schema, request = {}, raw = false, tsv, more = [] }: Analysis) => ({
  post: {
    operationId: id, tags: ['Analysis'], summary: title, description: about,
    parameters: [parameter(tsv ? 'format' : 'jsonOnly'), ...more, ...['measure', 'relativeInput', 'example', ...Object.keys(Settings.properties)].map(parameter)],
    requestBody: analysisBody(request, raw),
    responses: {
      200: {
        description: 'The results. Lists are shortened in the example.',
        headers: {
          'X-Compute-Ms': { description: 'Milliseconds of computing.', schema: { type: 'integer' } },
          ...(schema === 'Differential' || schema === 'Report' ? { 'X-Madame-Design-Warning': { description: 'potential-confounding: the two groups share no value of a metadata field. Also sent with TSV.', schema: { type: 'string' } } } : {}),
        },
        content: { 'application/json': { schema: ref(schema), example: real[id]?.json }, ...(tsv ? { 'text/tab-separated-values': { schema: text(tsv), example: real[id]?.tsv } } : {}) },
      },
      ...failures,
    },
  },
});
const get = (operationId: string, tag: string, summary: string, description: string, responses: object, parameters: object[] = []) => ({ operationId, tags: [tag], summary, description, ...(parameters.length ? { parameters } : {}), responses });
const DIAGNOSIS = { groupField: 'diagnosis', groupA: 'Control', groupB: 'IBD' };
const shareId = inPath('id', 'The id of the snapshot.', text('', { pattern: '^[A-Za-z0-9_-]{24}$' }), 'Zq3xV0c5mN8sT1rLkY7uB2dP');
const noSnapshot = error('There is no such snapshot; it may have been deleted.', 'No such shared analysis (it may have expired or been deleted).', 404);

const expired = error('Its last day is over.', 'This shared analysis has expired.', 410);

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'MADAME API', version: API_VERSION, 'x-app-version': pkg.version,
    summary: 'Analyses of processed microbiome tables, with the code of the MADAME web app.',
    description: `The API runs the same code as the web app, so both give the same numbers. Random steps have a fixed seed. ${PRIVACY}\n\nIt offers the main analyses, not every page of the web app, and no public data: ask the repositories themselves. Errors are always JSON, {"error": "…", "status": 400}. A method that an address does not know gets 405 with the header Allow. All answers can be read by other websites (CORS). Within version 1 fields may be added, and existing ones keep their meaning. The addresses /relay and /api/v1/send serve the pages of MADAME only and are not part of this API.`,
  },
  servers: [{ url: '/api/v1' }],
  tags: [
    { name: 'Analysis', description: 'Send a table, or use the example, and get the results back. The data are analysed in memory and not stored.' },
    { name: 'R jobs', description: 'Reference packages in R, on servers that have them: ask for the status first. The table is on disk until the job has ended, with sample, taxon and field names replaced, and the results stay in memory for one hour.' },
    { name: 'Example data', description: 'The files of the built-in simulated study of inflammatory bowel disease.' },
    { name: 'Shared links', description: 'These store data, and only for a limited time. Links that hold settings alone need no server.' },
    { name: 'About the API', description: 'Index, state of the server and this description in a form for programs.' },
  ],
  paths: {
    '/summary': analysis({ id: 'summary', title: 'Describe a dataset', raw: true, schema: 'Summary', about: 'Samples and taxa kept, reads per sample, names per rank, metadata fields, groups, and the settings that were used. A good first request for a new table.' }),
    '/checks': analysis({ id: 'checks', title: 'Check the data and the design', raw: true, schema: 'Checks', request: { settings: DIAGNOSIS }, tsv: 'One row per check.', about: 'The points of the page Check data: reads per sample, metadata, groups, repeated subjects, controls, and fields that could explain a difference between the groups.' }),
    '/composition': analysis({ id: 'composition', title: 'Relative abundance', raw: true, schema: 'Composition', request: { settings: { rank: 'Phylum', topN: 3 } }, tsv: 'Taxa in rows, samples in columns, on the chosen scale.', about: 'The most abundant taxa in each sample and group. values and the TSV follow the setting normalisation; the order, relAbundance and groupMeans always use proportions.',
      more: [{ name: 'all', in: 'query', description: 'true returns every taxon, not only the first topN.', schema: { type: 'boolean' } }] }),
    '/alpha': analysis({ id: 'alpha', title: 'Alpha diversity', raw: true, schema: 'Alpha', request: { settings: DIAGNOSIS }, tsv: 'One row per sample.', about: 'Observed taxa, Shannon, Simpson, Chao1 (read counts only) and Pielou for each sample, with a Kruskal–Wallis test across the groups and a Wilcoxon test of groupB against groupA.' }),
    '/beta': analysis({ id: 'beta', title: 'Beta diversity', raw: true, schema: 'Beta', request: { settings: { ...DIAGNOSIS, distance: 'aitchison', permutations: 199 } }, tsv: 'Coordinates of each sample.', about: 'Distances between samples, principal coordinates (3 axes), PERMANOVA for a difference between the groups and PERMDISP for a difference in their spread.' }),
    '/associations': analysis({ id: 'associations', title: 'Variation explained by each metadata field', schema: 'Associations', request: { settings: { permutations: 199 } }, tsv: 'One row per field.', about: 'One PERMANOVA for each metadata field on its own, as the chart “Variance explained by metadata” of the web app.' }),
    '/differential': analysis({ id: 'differential', title: 'Differential abundance', schema: 'Differential', request: { settings: { ...DIAGNOSIS, rank: 'Family' } }, tsv: 'One row per taxon. It has no design checks, but the header X-Madame-Design-Warning.', about: 'Two groups: Welch t-test of CLR values, Wilcoxon test of proportions, and for read counts also approximations of ALDEx2 and LinDA. With a design formula: regression with covariates and, for repeated samples, a fixed effect of the subject. A taxon is called when at least two and at least half of the methods find it in one direction, more than in the other, and the median effect points that way. Read designChecks before you interpret a difference.' }),
    '/groups': analysis({ id: 'groups', title: 'Compare several groups', schema: 'Groups', request: { settings: { groupField: 'subtype', permutations: 199 } }, tsv: 'One row per taxon, with three columns for each pair of groups.', about: 'For 2 to 12 groups. Each taxon: a Kruskal–Wallis test across all groups and a Wilcoxon test for each pair (CLR values). Whole communities: PERMANOVA across all groups and for each pair.' }),
    '/heat-tree': analysis({ id: 'heatTree', title: 'Differences along the taxonomy', schema: 'HeatTree', request: { settings: { ...DIAGNOSIS, rank: 'Phylum' } }, tsv: 'One row per node.', about: 'A Wilcoxon test and the log2 ratio of the medians at every node of the taxonomy, from the kingdom to the chosen rank.' }),
    '/report': analysis({ id: 'report', title: 'Several analyses at once', raw: true, schema: 'Report', request: { settings: { ...DIAGNOSIS, rank: 'Family', permutations: 199 } }, about: 'Summary, alpha and beta diversity, and differential abundance where two groups can be compared. With a design formula: summary and differential abundance only.' }),

    '/r/status': { get: get('rStatus', 'R jobs', 'Is R available?', 'Whether this server runs R, its version, and the packages it has.', { 200: json('The state of R.', fields({
      available: yes(), reason: text('Why not.'), R: text('Version of R.'), jsonlite: text(), methods: list(fields({ id: text(), name: text(), pkg: text('Package.'), note: text(), version: of(['string', 'null'])(), available: yes() })), queue: int('Jobs waiting.'), running: int() }, '', ['reason', 'R', 'jsonlite', 'queue', 'running']), 'rStatus') }) },
    '/r/jobs': { post: {
      operationId: 'submitRJob', tags: ['R jobs'], summary: 'Start an R job', description: 'Runs ANCOM-BC2, MaAsLin 3, LinDA or ALDEx2 on read counts. R sees replaced names only. Jobs run one after another: ask for the result with the id.',
      requestBody: { required: true, content: { 'application/json': { schema: ref('RJobRequest'), example: {
        taxa: TAXA, samples: SAMPLES, counts: COUNTS, metadata: Object.fromEntries(SAMPLES.map((s, j) => [s, { group: GROUPS[j] }])), main: 'group', mainType: 'categorical', reference: 'healthy', contrast: 'ill', methods: ['linda'],
      } } } },
      responses: {
        202: json('The job is accepted.', fields({ id: text('For GET /r/jobs/{id}.'), status: text(), position: int('Jobs before this one.') }), 'submitRJob'),
        ...failures, 413: error('The body is larger than 25 MB, or the table has more than 2 million cells.', 'Table too large for the R backend (3000 × 1000).', 413), 422: error('Fewer than 4 samples, or a sample without a value.', 'At least 4 samples are needed.', 422),
        429: error('The queue is full, or too many jobs from this address.', 'At most 2 R jobs per user can be queued or running at once.', 429, retry), 503: error('R or the package is not available on this server.', 'The R backend is disabled on this server.', 503),
      },
    } },
    '/r/jobs/{id}': { get: get('getRJob', 'R jobs', 'Ask for an R job', 'The state of a job and, when it is done, its results. Ask every few seconds. Results are kept for one hour.', { 200: json('The job.', ref('RJob'), 'getRJob'), 404: error('There is no such job, or its hour is over.', 'No such job (jobs are kept for one hour).', 404) },
      [inPath('id', 'The id of the job.', text('', { pattern: '^[A-Za-z0-9_-]{16}$' }), 'a5Wq0ZrT9xKdL2mB')]) },

    '/example/{file}': { get: get('exampleFile', 'Example data', 'Get a file of the example', 'The same files that “example”: true analyses. They show the formats that MADAME reads.', {
      200: { description: 'The file.', content: { 'text/tab-separated-values': { schema: text(), example: real.exampleFile?.tsv } } }, 404: error('There is no such file.', 'No such endpoint: GET /api/v1/example/x. See /api/v1', 404),
    }, [inPath('file', 'Which file.', text('', { enum: ['table', 'taxonomy', 'metadata'] }), 'metadata')]) },

    '/share': { post: {
      operationId: 'createSnapshot', tags: ['Shared links'], summary: 'Store a snapshot and get a link', description: 'Stores a dataset with the state of the analysis on this server under a random address. Anyone with the link can read the data, so send only data that you are allowed to share. Data that MADAME retrieved from a repository are not accepted: a settings link retrieves them again. GET /health says how long snapshots are kept and how large they can be.',
      requestBody: { required: true, content: { 'application/json': { schema: fields({ dataset: fields({ name: text(), source: text('upload, for data of your own.'), notes: names(), samples: names(), features: names(), counts: list(list(num()), 'Features in rows, samples in columns.'), taxonomy: record(names(), '{feature: ranks}'), metadata: of('object')('{sample: {field: value}}'), metaFields: names(), isRelative: yes() }, 'As the web app stores it.', ['name', 'source', 'notes', 'metadata', 'metaFields', 'isRelative']), state: fields({ v: int('1.'), created: text('', { format: 'date-time' }), dataset: of('object')('Where the data come from: {"kind": "upload", "name": "…", "samples": 2, "features": 2}.'), settings: of('object')(), tab: text(), selected: names(), lists: { type: 'array' }, palette: text() }, 'State of the web app.', ['created', 'dataset', 'settings', 'tab', 'selected', 'lists', 'palette']) }),
        example: { dataset: { name: 'Small table', source: 'upload', samples: ['s1', 's2'], features: ['Blautia', 'Dorea'], counts: [[210, 190], [80, 95]], taxonomy: {}, metadata: { s1: { group: 'healthy' }, s2: { group: 'ill' } }, metaFields: ['group'], notes: [], isRelative: false }, state: { v: 1, dataset: { kind: 'upload', name: 'Small table', samples: 2, features: 2 }, settings: {}, tab: 'data', selected: [], lists: [], palette: 'madame', created: '2027-01-01T00:00:00.000Z' } } } } },
      responses: {
        201: json('The snapshot is stored.', fields({ id: text(), path: text('Short address of the link on this server.'), url: text('Address of the link on this server.'), expiresAt: text('', { format: 'date-time' }), deleteToken: text('Needed to delete the snapshot. It is shown only once.'), bytes: int('Size as stored.'), days: int() }), 'createSnapshot'),
        400: error('The body is not JSON.', 'Body must be JSON {dataset, state}.', 400), 413: error('The snapshot is larger than this server allows.', 'The snapshot is larger than 20 MB, the limit of this server. Use a settings link instead.', 413), 422: error('This is not a dataset with a state, or the data come from a repository.', 'dataset must have samples, features, counts and taxonomy.', 422),
        429: error('Too many or too large snapshots from this address.', 'Too many snapshot links from this address; try again in 60 min.', 429, retry), 503: error('Snapshots are switched off on this server.', 'Snapshot links are disabled on this server; use a settings link instead.', 503), 507: error('The space for snapshots is full.', 'Snapshot storage on this server is full; use a settings link instead, or try again after older snapshots expire.', 507),
      },
    } },
    '/share/{id}': {
      get: get('getSnapshot', 'Shared links', 'Read a snapshot', 'The stored dataset and state.', { 200: json('The snapshot.', fields({ id: text(), createdAt: text('', { format: 'date-time' }), expiresAt: text('', { format: 'date-time' }), dataset: of('object')(), state: of('object')() }), 'getSnapshot'), 404: noSnapshot, 410: expired, 429: { $ref: '#/components/responses/tooMany' } }, [shareId]),
      delete: {
        ...get('deleteSnapshot', 'Shared links', 'Delete a snapshot', 'Needs the delete token in the header Authorization, not in the address, because addresses are kept in logs.', { 200: json('It is deleted.', fields({ deleted: yes(), id: text() }), 'deleteSnapshot'), 401: error('The token is missing.', 'Send the delete token as `Authorization: Bearer <token>`.', 401), 403: error('The token is wrong.', 'Wrong delete token.', 403), 404: noSnapshot, 410: expired }, [shareId]),
        security: [{ deleteToken: [] }],
      },
    },

    '/': { get: get('index', 'About the API', 'Index', 'The addresses of this API in short.', { 200: json('The index.', fields({ name: text(), version: text('Version of the web app.'), apiVersion: text('Version of this API.'), docs: text('Address of the OpenAPI document.'), privacy: text(), endpoints: record(text()), example: text('A first request.') }), 'index') }) },
    '/health': { get: get('health', 'About the API', 'State of the server', 'For monitoring, and for the limits that this server sets.', { 200: json('The server runs.', fields({
      status: text(), version: text('Version of the web app.'), apiVersion: text('Version of this API.'), revision: text('Commit that is deployed.'), uptime: int('Seconds.'),
      snapshots: fields({ enabled: yes(), days: num('How long they are kept.'), maxMB: num() }, 'Rules for snapshots.'),
      limits: fields({ bodyMB: num(), tableCells: num(), secondsPerAnalysis: num(), analysesAtATime: num('Per address.'), requestsPerMinute: num('Per address.') }, 'Limits for analyses.') }), 'health') }) },
    '/openapi.json': { get: get('openapiDocument', 'About the API', 'This description', 'OpenAPI 3.1, for programs that generate code or test an API.', { 200: json('The document.', fields({ openapi: text(), info: of('object')(), servers: list({ type: 'object' }), tags: list({ type: 'object' }), paths: of('object')(), components: of('object')() }), 'openapiDocument') }) },
  },
  components: {
    schemas, parameters, responses, examples: EXAMPLES,
    securitySchemes: { deleteToken: { type: 'http', scheme: 'bearer', description: 'The deleteToken that POST /share returned. No other operation needs a key.' } },
  },
};
