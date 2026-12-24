// How the browser methods compare with the R packages they follow (numbers from the repository's validation runs).
import validation from '../../data/validation.json';
import validationDesign from '../../data/validation_design.json';
import { About } from '../../ui';

/** Validation of the browser methods against their reference R implementations (numbers from validation/REPORT.md). */
export function Validation() {
  const v = validation;
  const ald = v.methods.find((m) => m.method.startsWith('ALDEx2'))!;
  return (
    <>
      <h2>Validated against the reference R packages</h2>
      <p className="lede">Each browser method was run on the same count tables as its R reference. The table shows the worst case over {v.datasets.length} datasets.</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>MADAME method vs reference</th><th>min effect r</th><th>min −log10 p ρ</th><th>min κ (FDR &lt; 0.05 calls)</th></tr></thead>
          <tbody>{v.methods.map((m) => <tr key={m.method}><td>{m.method}</td><td>{m.minEffectR.toFixed(4)}</td><td>{m.minLogpRho.toFixed(4)}</td><td>{m.minKappa.toFixed(3)}</td></tr>)}</tbody>
        </table>
      </div>
      <About title="Datasets, versions and how to repeat this">
        <p>Datasets: {v.datasets.join(', ')}. Reference: {v.reference}. Reproduce with <code>validation/run_all.sh</code>; full report in <code>validation/REPORT.md</code> ({v.generated}).</p>
        <p>ALDEx2 is stochastic: two runs of ALDEx2 itself agree with κ ≥ {v.aldexSeedNoise.minKappa.toFixed(3)} and effect r ≥ {v.aldexSeedNoise.minEffectR.toFixed(4)} (median over 5 seeds), so the ALDEx2-like gap (κ ≥ {ald.minKappa.toFixed(3)}) is Monte Carlo noise. CLR-t, Wilcoxon and LinDA-like are numerically identical to R.</p>
      </About>
      <h3>Accuracy on the simulated IBD example (known truth)</h3>
      <table className="data narrow-table">
        <thead><tr><th>Method</th><th>Sensitivity</th><th>FDR</th></tr></thead>
        <tbody>{v.simulation.filter((x) => x.method.startsWith('MADAME') || x.method.includes('ANCOM')).map((x) => <tr key={x.method}><td>{x.method.replace('MADAME ', '')}</td><td>{x.sensitivity.toFixed(2)}</td><td>{x.fdr.toFixed(2)}</td></tr>)}</tbody>
      </table>
      <p className="small muted">The browser methods share a known weakness of CLR- and proportion-based tests: when some taxa collapse, others appear to rise in relative terms (6 false &ldquo;up&rdquo; calls in the simulation, the same in R). ANCOM-BC2, which estimates sample-specific bias, avoided them; run it from the generated R script when this matters.</p>
    </>
  );
}

/** Validation of the design-formula methods (numbers from validation/design/agreement.tsv). */
export function DesignValidation() {
  const v = validationDesign;
  return (
    <>
      <h2>Validated against R</h2>
      <p className="lede">Each design method was compared with its R reference. The table shows the worst case over {v.designs.length} designs.</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>MADAME method vs reference</th><th>min effect r</th><th>max |Δ effect|</th><th>min −log10 p ρ</th><th>min κ (FDR &lt; 0.05)</th></tr></thead>
          <tbody>{v.methods.map((m) => <tr key={m.method}><td>{m.method}</td><td>{m.minEffectR.toFixed(4)}</td><td>{m.maxEffectDiff.toExponential(1)}</td><td>{m.minLogpRho.toFixed(4)}</td><td>{m.minKappa.toFixed(3)}</td></tr>)}</tbody>
        </table>
      </div>
      <About title="Designs and how to repeat this">
        <p>Designs: {v.designs.join('; ')} ({v.generated}; <code>validation/design/</code>).</p>
        <p>CLR linear model, prevalence logistic and LinDA match lm(), glm(binomial) and MicrobiomeStat::linda(formula) to numerical precision. ALDEx2-glm-like is stochastic (Monte Carlo), as aldex.glm itself: {v.aldexNote}</p>
      </About>
    </>
  );
}
