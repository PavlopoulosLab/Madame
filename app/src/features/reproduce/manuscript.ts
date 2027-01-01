import { MEASURES } from '../../lib/core/types';
import type { Ctx } from '../../app/context';
import { methodsFor } from '../../lib/io/methods';
import { testsRun } from '../explore/diversityRuns';
import { hitName, requiredVotes } from '../../lib/methods/da';
import { describeFilters } from '../../lib/core/subset';

// Only describe analyses with results. A visible plot or a selected option alone
// is not evidence that a differential model ran. Saved figures (their export names)
// only add the references of the methods they show. Diversity is described for the whole report, not for one figure, and only the tests that ran.
export function manuscript(ctx: Ctx, includeDA = true, figures: string[] = [], diversity = true) {
  const {ds, dsAll, proc, st, design, da} = ctx;
  const fitted = includeDA && !!da?.length;
  const methods = ctx.methods.filter(m => fitted && da?.[0].methods[m.id]);
  const mt = methodsFor([...(diversity ? testsRun(ctx) : []), ...(fitted ? ['volcano'] : [])], {ds,proc,st}, figures);
  const filters = describeFilters(st);
  const paragraphs = [
    mt.text,
    'MADAME ' + __APP_VERSION__ + ' (' + __REVISION__ + ') processed ' + dsAll.samples.length +
      ' imported samples. ' + (dsAll.samples.length - proc.samples.length) + ' were excluded. ' +
      (filters ? 'Selection and processing rules included ' + filters + '. ' : '') +
      'The selected composition scale was ' + (st.normalisation === 'none' ? MEASURES[proc.measure].plural + (proc.isRelative ? ' as measured' : '') : st.normalisation) + '.' +
      (st.normalisation === 'rarefy' && proc.depth.length ? ' Rarefaction used seed 42 and a depth of ' + Math.min(...proc.depth) + ' reads.' : '') +
      (st.normalisation === 'absolute' ? ' Only positive loads were retained (' + (st.absolute?.unit || 'load units') + ').' + (fitted ? ' The differential tests did not use the loads: they compare proportions, not amounts.' : '') : '') +
      (st.absolute?.qmp ? ' Quantitative profiling used seed 42.' : ''),
    !proc.isRelative ? '' : !dsAll.isRelative && st.lengthNorm ? 'Reads per kb are not read counts, so count models were excluded.' : 'Read depths were unavailable. Count models were excluded.'
  ];
  if (fitted) {
    paragraphs.push(design ? 'The model ' + design.d.formula + ' estimated ' + design.label + ' using ' +
      design.d.samples.length + ' complete observations (' + design.d.dropped + ' omitted).' +
      (st.design?.block ? ' The blocking factor was ' + st.design.block + '.' : '') :
      'The comparison used ' + st.groupField + ' with ' + ctx.idxB.length + ' observations in ' + st.groupB +
      ' and ' + ctx.idxA.length + ' in the reference group ' + st.groupA + '.');
    paragraphs.push('The fitted methods were ' + methods.map(m=>m.name).join(', ') + '.' +
      (methods.some(m=>m.id==='aldex' || m.id==='aldex_glm') ? ' Dirichlet sampling used 128 draws and seed 11.' : '') +
      (!proc.isRelative ? ' Before taking logarithms, 0.5 was added to every count' + (methods.some(m=>m.id==='linda') ? ' (in LinDA only when the table contains zeros, and without imputing them from the read depth)' : '') + '.' : '') +
      (methods.length>1 ? ' Exploratory agreement required at least ' + requiredVotes(methods.length) +
        ' of ' + methods.length + ' methods with adjusted P < ' + st.alpha + ' and effects in the same direction, more methods than in the opposite direction, and a median effect in that direction.' :
        ' The significance threshold was adjusted P < ' + st.alpha + '. Hits are the calls of this one method (' +
        hitName(methods) + '). No consensus vote was performed.'));
  }
  const body = paragraphs.filter(Boolean).join('\n\n');
  const references = mt.refs.map((r,i)=>(i+1)+'. '+r).join('\n');
  return {text:body+'\n\nReferences\n'+references, markdown:'## Methods\n\n'+body+'\n\n## References\n\n'+references+'\n', refs:mt.refs};
}
