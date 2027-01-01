// Log-ratio biomarker signatures, as coda4microbiome's coda_glmnet (Calle, Pujolassos & Susin 2023, BMC
// Bioinformatics 24:82): elastic-net regression (α = 0.9) of the outcome on ALL pairwise log-ratios log(x_i / x_j), λ chosen by
// 10-fold cross-validation (lambda.1se), then each taxon's coefficient = the sum of the coefficients of the log-ratios
// it enters (+ as numerator, − as denominator). The model is a log-contrast Σ c_t·log x_t with Σ c_t = 0: a balance
// between the positive (numerator) and negative (denominator) taxa, invariant to sequencing depth (up to the zero pseudocount).
// The solver is glmnet's (Friedman, Hastie & Tibshirani 2010, J Stat Softw): features standardised with the 1/n SD,
// penalty λ[(1−α)/2‖β‖² + α‖β‖₁] on the standardised scale, IRLS + coordinate descent for the binomial, y scaled by its
// SD for the gaussian, glmnet's λ path and path-stopping rules, and cv.glmnet's cvm / cvsd / lambda.1se. The
// k(k−1)/2 log-ratio columns are never all built: the gradient of every ratio comes from k per-taxon sums
// (x_ij'r = Σ log x_i·r − Σ log x_j·r), so only the ratios that enter the model are materialised (an active set).
import { aucDeLong, makeFolds } from './ml';
import { maxOf, mulberry32 } from '../stats/stats';
import { reportProgress } from '../progress';

export type Family = 'binomial' | 'gaussian';
export interface BalanceOptions {
  family?: Family; // default: binomial when y has two distinct values
  alpha?: number; // 0.9 (coda4microbiome)
  nfolds?: number; // 10
  rule?: 'lambda.1se' | 'lambda.min';
  nLambda?: number; // 100
  seed?: number;
  blocks?: string[]; // samples with the same value stay in one fold
  foldid?: number[]; // 0-based fold of each sample; overrides the random folds (validation)
  lambda?: number[]; // a fixed λ sequence instead of glmnet's path (validation)
  thresh?: number; // coordinate-descent convergence, relative to the null deviance (glmnet: 1e-7)
}
/** The signature at one λ. */
export interface BalanceFit {
  lambdaIndex: number;
  intercept: number;
  coef: number[]; // per input taxon, raw log-contrast coefficients (sum 0)
  coefNorm: number[]; // 2·c / Σ|c| as coda4microbiome reports them (positives sum to 1, negatives to −1)
  taxa: number[]; // taxa with a non-zero coefficient, by decreasing coefficient (empty = the null model was chosen)
  ratios: { i: number; j: number; beta: number }[]; // selected log-ratios log(x_i/x_j), original scale
  pred: number[]; // in-sample linear predictor
  cvPred: number[]; // out-of-fold linear predictor at this λ
  score: number[]; // Σ coefNorm_t·log x_t (the balance)
  apparent: number; // binomial: in-sample AUC; gaussian: R² = cor(pred, y)²  (0.5 / 0 for an empty signature)
  cvAuc: number; // binomial: AUC of the out-of-fold predictions (0.5 for an empty signature; NaN for gaussian)
  cvCor: number; // gaussian: correlation of out-of-fold predictions with y (0 for an empty signature; NaN for binomial)
}
/** Top-level BalanceFit fields are those of the chosen rule (o.rule); `fits` has both. */
export interface BalanceResult extends BalanceFit {
  family: Family; n: number; k: number; pairs: number;
  measure: 'auc' | 'deviance' | 'mse';
  lambda: number[]; cvm: number[]; cvsd: number[]; nzero: number[];
  iMin: number; i1se: number; iChosen: number;
  fits: Record<'lambda.min' | 'lambda.1se', BalanceFit>;
  foldid: number[];
}

/** coda4microbiome::impute_zeros: when any zero, add 1 (counts, smallest positive ≥ 1) or half the smallest positive value. */
export function imputeZeros(x: number[][]): number[][] {
  let anyZero = false, xmin = Infinity;
  for (const r of x) for (const v of r) { if (!(v >= 0) || v === Infinity) throw new Error('Abundances must be finite and non-negative'); if (v === 0) anyZero = true; else if (v < xmin) xmin = v; }
  if (!anyZero) return x.map((r) => r.slice());
  const add = xmin >= 1 ? 1 : xmin / 2;
  return x.map((r) => r.map((v) => v + add));
}

/** Indices of the k taxa present (count > 0) in most of the given samples; ties by total count. counts: taxa × samples. */
export function topPrevalent(counts: number[][], samples: number[], k: number): number[] {
  const s = counts.map((r, i) => { let p = 0, t = 0; for (const j of samples) { if (r[j] > 0) p++; t += r[j]; } return { i, p, t }; });
  return s.filter((x) => x.p > 0).sort((a, b) => b.p - a.p || b.t - a.t || a.i - b.i).slice(0, k).map((x) => x.i);
}

interface Path { lambda: number[]; a0: number[]; c: Float64Array[]; beta: Map<number, number>[]; dev: number[] }
const soft = (z: number, g: number) => (z > g ? z - g : z < -g ? z + g : 0);

/**
 * glmnet path on the pairwise log-ratios of L (k taxon columns of log abundances) for the samples `rows`.
 * lam = null: glmnet's own path (λmax → λmax·ratio, stopped early as glmnet does); otherwise exactly these λ.
 * Each fit is returned on the original log scale: intercept a0 and per-taxon coefficients c (prediction a0 + Σ c_t·log x_t).
 */
function fitPath(L: Float64Array[], rows: number[], y: number[], fam: Family, alpha: number, lam: number[] | null, nLambda: number, thresh: number, prog?: (f: number) => void): Path {
  const n = rows.length, k = L.length, P = (k * (k - 1)) / 2;
  const Lr = L.map((col) => Float64Array.from(rows, (s) => col[s]));
  const mu = Lr.map((c) => c.reduce((a, b) => a + b, 0) / n);
  const C = Array.from({ length: k }, () => new Float64Array(k));
  for (let a = 0; a < k; a++) for (let b = a; b < k; b++) { let s = 0; const ca = Lr[a], cb = Lr[b]; for (let i = 0; i < n; i++) s += (ca[i] - mu[a]) * (cb[i] - mu[b]); C[a][b] = C[b][a] = s / n; }
  // pairs in coda4microbiome's order: (1,2), (1,3), …, (1,k), (2,3), …
  const pi = new Int32Array(P), pj = new Int32Array(P), m = new Float64Array(P), sd = new Float64Array(P);
  for (let a = 0, p = 0; a < k - 1; a++) for (let b = a + 1; b < k; b++, p++) {
    pi[p] = a; pj[p] = b; m[p] = mu[a] - mu[b];
    const v = C[a][a] + C[b][b] - 2 * C[a][b];
    sd[p] = v > 1e-20 * (C[a][a] + C[b][b] + 1e-300) ? Math.sqrt(v) : 0; // constant ratios are left out, as glmnet does
  }
  const cols = new Map<number, Float64Array>();
  const col = (p: number) => {
    let c = cols.get(p);
    if (!c) { c = new Float64Array(n); const a = Lr[pi[p]], b = Lr[pj[p]]; for (let i = 0; i < n; i++) c[i] = (a[i] - b[i] - m[p]) / sd[p]; cols.set(p, c); }
    return c;
  };
  // x_p'q / n for every ratio from k sums
  const U = new Float64Array(k);
  const grad = (q: Float64Array, out: Float64Array) => {
    let Q = 0; for (let i = 0; i < n; i++) Q += q[i];
    for (let t = 0; t < k; t++) { let s = 0; const c = Lr[t]; for (let i = 0; i < n; i++) s += c[i] * q[i]; U[t] = s; }
    for (let p = 0; p < P; p++) out[p] = sd[p] ? (U[pi[p]] - U[pj[p]] - m[p] * Q) / (sd[p] * n) : 0;
  };
  const g = new Float64Array(P);
  const bin = fam === 'binomial';
  const ym = y.reduce((a, b) => a + b, 0) / n;
  const ys = bin ? 1 : Math.sqrt(y.reduce((a, v) => a + (v - ym) ** 2, 0) / n) || 1;
  const yt = bin ? Float64Array.from(y) : Float64Array.from(y, (v) => (v - ym) / ys);
  const binDev = (eta: Float64Array) => { let d = 0; for (let i = 0; i < n; i++) { const pr = Math.min(1 - 1e-9, Math.max(1e-9, 1 / (1 + Math.exp(-eta[i])))); d -= 2 * (yt[i] * Math.log(pr) + (1 - yt[i]) * Math.log(1 - pr)); } return d; };
  const dev0 = bin ? (ym > 0 && ym < 1 ? -2 * n * (ym * Math.log(ym) + (1 - ym) * Math.log(1 - ym)) : 1) : n;
  // λ path: λmax = max|x'(y − ȳ)|/(n·α) on the original scale; ratio 0.01 when n < number of ratios
  let lambdas = lam;
  if (!lambdas) {
    const q = Float64Array.from(y, (v) => v - ym);
    grad(q, g);
    let mx = 0; for (let p = 0; p < P; p++) mx = Math.max(mx, Math.abs(g[p]));
    const lmax = mx / Math.max(alpha, 1e-3), ratio = n < P ? 0.01 : 1e-4;
    lambdas = Array.from({ length: nLambda }, (_, t) => lmax * Math.pow(ratio, t / (nLambda - 1)));
  }
  const auto = !lam;
  const beta = new Float64Array(P);
  const active: number[] = [], isActive = new Uint8Array(P);
  let b0 = bin ? Math.log((ym + 1e-12) / (1 - ym + 1e-12)) : 0;
  const eta = new Float64Array(n).fill(b0), w = new Float64Array(n).fill(1), r = new Float64Array(n);
  const xv = new Map<number, number>();
  const thr = thresh * dev0 / (2 * n);
  const out: Path = { lambda: [], a0: [], c: [], beta: [], dev: [] };
  let prevDev = 0;
  for (let li = 0; li < lambdas.length; li++) {
    const lamS = lambdas[li] / ys; // gaussian: glmnet fits y/sd(y) with λ/sd(y)
    // glmnet fits its own first λ as +∞ (null model): at exactly λmax rounding could otherwise let one ratio in
    const l1 = auto && li === 0 ? Infinity : lamS * alpha, l2 = lamS * (1 - alpha);
    for (let outer = 0; outer < 100; outer++) {
      let sw = n;
      if (bin) {
        sw = 0;
        for (let i = 0; i < n; i++) { const pr = 1 / (1 + Math.exp(-eta[i])), pc = Math.min(1 - 1e-9, Math.max(1e-9, pr)); w[i] = pc * (1 - pc); r[i] = yt[i] - pr; sw += w[i]; }
      } else for (let i = 0; i < n; i++) r[i] = yt[i] - eta[i];
      const xvOf = (p: number) => { if (!bin) return 1; const c = col(p); let s = 0; for (let i = 0; i < n; i++) s += w[i] * c[i] * c[i]; return s / n; };
      for (const p of active) xv.set(p, xvOf(p));
      let firstDlx = -1, added = false;
      for (let kkt = 0; kkt < 100; kkt++) {
        for (let sweep = 0; sweep < 100000; sweep++) {
          let dlx = 0;
          if (bin) { let s = 0; for (let i = 0; i < n; i++) s += r[i]; const d = s / sw; if (d !== 0) { b0 += d; for (let i = 0; i < n; i++) r[i] -= d * w[i]; dlx = Math.max(dlx, (sw / n) * d * d); } }
          for (const p of active) {
            const c = col(p), v = xv.get(p)!;
            let s = 0; for (let i = 0; i < n; i++) s += c[i] * r[i];
            const nb = soft(s / n + v * beta[p], l1) / (v + l2), d = nb - beta[p];
            if (d !== 0) { beta[p] = nb; if (bin) for (let i = 0; i < n; i++) r[i] -= d * w[i] * c[i]; else for (let i = 0; i < n; i++) r[i] -= d * c[i]; dlx = Math.max(dlx, v * d * d); }
          }
          if (firstDlx < 0) firstDlx = dlx;
          if (dlx < thr) break;
        }
        // KKT check over every ratio not yet in the model
        grad(r, g);
        let viol = false;
        for (let p = 0; p < P; p++) if (!isActive[p] && sd[p] && Math.abs(g[p]) > l1) { isActive[p] = 1; active.push(p); xv.set(p, xvOf(p)); viol = true; }
        if (!viol) break;
        added = true;
      }
      // refresh the linear predictor exactly
      for (let i = 0; i < n; i++) eta[i] = b0;
      for (const p of active) if (beta[p] !== 0) { const c = col(p), b = beta[p]; for (let i = 0; i < n; i++) eta[i] += b * c[i]; }
      if (!bin || (firstDlx < thr && !added)) break;
    }
    // back to the original scale: β_orig = ys·β/sd; taxon i gets +β_orig, taxon j −β_orig
    const c = new Float64Array(k), bm = new Map<number, number>();
    let a0 = bin ? b0 : ym;
    for (const p of active) if (beta[p] !== 0) { const bo = (ys * beta[p]) / sd[p]; c[pi[p]] += bo; c[pj[p]] -= bo; a0 -= bo * m[p]; bm.set(p, bo); }
    let devRatio: number;
    if (bin) devRatio = 1 - binDev(eta) / dev0;
    else { let rss = 0; for (let i = 0; i < n; i++) rss += (yt[i] - eta[i]) ** 2; devRatio = 1 - rss / n; }
    out.lambda.push(lambdas[li]); out.a0.push(a0); out.c.push(c); out.beta.push(bm); out.dev.push(devRatio);
    prog?.((li + 1) / lambdas.length);
    // glmnet's path stopping (only on its own path): from the 5th λ, stop when ≥ 99.9% of the deviance is explained or it barely changes
    if (auto && li >= 4) {
      if (devRatio > 0.999) break;
      if (bin ? devRatio - prevDev < 1e-5 : devRatio - prevDev < 1e-5 * devRatio) break;
    }
    prevDev = devRatio;
  }
  // pair index → (i, j) is needed by the caller
  (out as Path & { pi: Int32Array; pj: Int32Array }).pi = pi;
  (out as Path & { pi: Int32Array; pj: Int32Array }).pj = pj;
  return out;
}

/**
 * coda_glmnet. x: samples × taxa (counts or proportions; zeros imputed as coda4microbiome), y: 0/1 (binomial) or numeric.
 */
export function codaGlmnet(x: number[][], y: number[], o: BalanceOptions = {}): BalanceResult {
  const n = x.length, k = x[0]?.length ?? 0;
  if (k < 2) throw new Error('Need at least two taxa');
  if (y.length !== n || y.some((v) => !isFinite(v))) throw new Error('The outcome must be a finite number for every sample');
  const fam: Family = o.family ?? (new Set(y).size === 2 ? 'binomial' : 'gaussian');
  if (fam === 'binomial' ? y.some((v) => v !== 0 && v !== 1) || new Set(y).size < 2 : y.every((v) => v === y[0]))
    throw new Error(fam === 'binomial' ? 'The binomial outcome must be 0/1 with both classes present' : 'The outcome is constant over these samples');
  const alpha = o.alpha ?? 0.9, nLambda = o.nLambda ?? 100, thresh = o.thresh ?? 1e-10;
  const xi = imputeZeros(x);
  const L = Array.from({ length: k }, (_, t) => Float64Array.from(xi, (r) => Math.log(r[t])));
  const all = [...Array(n).keys()];
  let foldid = o.foldid;
  if (!foldid) {
    const rng = mulberry32(o.seed ?? 1), nf = o.nfolds ?? 10;
    if (fam === 'binomial') foldid = makeFolds(y, nf, rng, o.blocks);
    else {
      const units = o.blocks ? [...new Set(o.blocks)] : all, fold = units.map((_, i) => i % nf);
      for (let i = units.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [fold[i], fold[j]] = [fold[j], fold[i]]; }
      const at = new Map(units.map((u, i) => [u, fold[i]]));
      foldid = all.map((i) => at.get(o.blocks?.[i] ?? i)!);
    }
  }
  const nf = maxOf(foldid) + 1;
  const parts = nf + 1;
  const full = fitPath(L, all, y, fam, alpha, o.lambda ?? null, nLambda, thresh, (f) => reportProgress(f / parts)) as Path & { pi: Int32Array; pj: Int32Array };
  const lam = full.lambda, nl = lam.length;
  const predAt = (a0: number, c: Float64Array, s: number) => { let v = a0; for (let t = 0; t < k; t++) if (c[t] !== 0) v += c[t] * L[t][s]; return v; };
  // out-of-fold linear predictors for every λ. As cv.glmnet: each fold fits its own λ path (unless λ was given) and
  // is predicted at the full-data λ by linear interpolation between its path values (glmnet's lambda.interp)
  const predmat = Array.from({ length: n }, () => new Float64Array(nl));
  for (let f = 0; f < nf; f++) {
    const tr = all.filter((i) => foldid![i] !== f), te = all.filter((i) => foldid![i] === f);
    if (!te.length) continue;
    const fp = fitPath(L, tr, tr.map((i) => y[i]), fam, alpha, o.lambda ?? null, nLambda, thresh, (g) => reportProgress((f + 1 + g) / parts));
    const fl = fp.lambda, K = fl.length;
    for (let t = 0; t < nl; t++) {
      let left = 0, right = 0, frac = 1;
      if (K > 1) {
        const s = Math.min(fl[0], Math.max(fl[K - 1], lam[t]));
        while (right < K - 1 && fl[right] > s) right++;
        left = Math.max(0, right - 1);
        if (fl[right] === s) left = right;
        frac = left === right || Math.abs(fl[left] - fl[right]) < 2.2e-16 ? 1 : (s - fl[right]) / (fl[left] - fl[right]);
      }
      for (const s of te) predmat[s][t] = frac * predAt(fp.a0[left], fp.c[left], s) + (1 - frac) * predAt(fp.a0[right], fp.c[right], s);
    }
  }
  // cv.glmnet: AUC needs ≥ 10 samples per fold, otherwise it falls back to the binomial deviance
  const measure: BalanceResult['measure'] = fam === 'gaussian' ? 'mse' : n / nf < 10 ? 'deviance' : 'auc';
  const foldIdx = Array.from({ length: nf }, (_, f) => all.filter((i) => foldid![i] === f));
  const cvm: number[] = [], cvsd: number[] = [];
  for (let t = 0; t < nl; t++) {
    if (measure === 'auc') {
      let sw = 0, sm = 0; const a: [number, number][] = [];
      for (const te of foldIdx) { const yy = te.map((i) => y[i]); if (new Set(yy).size < 2) continue; const v = aucDeLong(te.map((i) => predmat[i][t]), yy).auc; a.push([v, te.length]); sw += te.length; sm += v * te.length; }
      const mean = sm / sw;
      cvm.push(mean); cvsd.push(Math.sqrt(a.reduce((s, [v, wt]) => s + wt * (v - mean) ** 2, 0) / sw / (nf - 1)));
    } else {
      const raw = all.map((i) => {
        if (measure === 'mse') return (y[i] - predmat[i][t]) ** 2;
        const pr = Math.min(1 - 1e-5, Math.max(1e-5, 1 / (1 + Math.exp(-predmat[i][t]))));
        return -2 * (y[i] * Math.log(pr) + (1 - y[i]) * Math.log(1 - pr));
      });
      const mean = raw.reduce((a, b) => a + b, 0) / n;
      cvm.push(mean);
      if (n / nf >= 3) { // grouped: spread of the fold means
        const s = foldIdx.reduce((acc, te) => { if (!te.length) return acc; const fm = te.reduce((q, i) => q + raw[i], 0) / te.length; return acc + te.length * (fm - mean) ** 2; }, 0);
        cvsd.push(Math.sqrt(s / n / (nf - 1)));
      } else cvsd.push(Math.sqrt(raw.reduce((s, v) => s + (v - mean) ** 2, 0) / n / (n - 1)));
    }
  }
  // glmnet getOptcv: lambda.min = largest λ at the best cvm; lambda.1se = largest λ within one SE of it
  const sign = measure === 'auc' ? -1 : 1;
  let best = Infinity;
  for (let t = 0; t < nl; t++) if (isFinite(cvm[t]) && sign * cvm[t] < best) best = sign * cvm[t];
  const iMin = isFinite(best) ? cvm.findIndex((v) => sign * v <= best) : -1;
  if (iMin < 0) throw new Error('Cross-validation gave no finite error at any λ (check the input for missing or infinite values)');
  const semin = sign * cvm[iMin] + (isFinite(cvsd[iMin]) ? cvsd[iMin] : 0);
  const i1se = cvm.findIndex((v) => sign * v <= semin);
  const pearson = (a: number[], b: number[]) => {
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
    let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
    return saa && sbb ? sab / Math.sqrt(saa * sbb) : NaN;
  };
  const bin = fam === 'binomial';
  // the signature at one λ; both rules are returned so a viewer can switch without re-running the CV
  const fitAt = (i: number): BalanceFit => {
    const c = Array.from(full.c[i]), a0 = full.a0[i];
    const mx = maxOf(c.map(Math.abs), 1e-300);
    c.forEach((v, t) => { if (Math.abs(v) < 1e-12 * mx) c[t] = 0; }); // sums of opposite ratio coefficients that cancel exactly
    const sa = c.reduce((s, v) => s + Math.abs(v), 0);
    const coefNorm = c.map((v) => (sa ? (2 * v) / sa : 0));
    const taxa = c.map((v, t) => [v, t]).filter(([v]) => v !== 0).sort((a, b) => b[0] - a[0]).map(([, t]) => t);
    const ratios = [...full.beta[i]].map(([p, b]) => ({ i: full.pi[p], j: full.pj[p], beta: b })).sort((a, b) => Math.abs(b.beta) - Math.abs(a.beta));
    const cf = Float64Array.from(c), cn = Float64Array.from(coefNorm);
    const pred = all.map((s) => predAt(a0, cf, s));
    const cvPred = all.map((s) => predmat[s][i]);
    // empty signature (null model): out-of-fold predictions are each training fold's intercept, anti-correlated with the
    // held-out labels, so their AUC / correlation is an artefact, not a performance; report the no-information value
    const nul = taxa.length === 0;
    return {
      lambdaIndex: i, intercept: a0, coef: c, coefNorm, taxa, ratios, pred, cvPred, score: all.map((s) => predAt(0, cn, s)),
      apparent: bin ? (nul ? 0.5 : aucDeLong(pred, y).auc) : nul ? 0 : pearson(pred, y) ** 2,
      cvAuc: bin ? (nul ? 0.5 : aucDeLong(cvPred, y).auc) : NaN, cvCor: bin ? NaN : nul ? 0 : pearson(cvPred, y),
    };
  };
  const fits = { 'lambda.min': fitAt(iMin), 'lambda.1se': fitAt(i1se) };
  const chosen = fits[o.rule ?? 'lambda.1se'];
  reportProgress(1);
  return {
    family: fam, n, k, pairs: (k * (k - 1)) / 2, measure, lambda: lam, cvm, cvsd, nzero: full.beta.map((b) => b.size),
    iMin, i1se, iChosen: chosen.lambdaIndex, ...chosen, fits, foldid,
  };
}
