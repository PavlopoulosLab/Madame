// From this folder: node export_genus.mjs OUT   French cohort (crc_zeller.json) at genus level as the app collapses it, without a prevalence filter.
import { writeFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { example } from '../../app/src/test/examples';
const ds = example('crc_zeller');
const p = processDataset(ds, { ...defaultSettings(ds), minPrevalence: 0 });
writeFileSync(`${process.argv[2]}/genus_table.json`, JSON.stringify({ features: p.taxa, rel: p.rel }));
console.log(p.rank, p.taxa.length, p.samples.length);
