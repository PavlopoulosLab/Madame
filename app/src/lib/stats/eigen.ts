// Eigen-decomposition of symmetric matrices, shared by PERMDISP, MiRKAT, db-RDA and robust PCA.

/**
 * Symmetric eigen-decomposition by Householder tridiagonalisation + implicit QL (JAMA tred2/tql2), O(n³). A is n×n
 * row-major. Returns the eigenvalues d (unsorted) and the unit eigenvectors one after the other: vector k is
 * V[k*n … k*n+n−1]. The inner loops run along a vector, so keeping each one contiguous avoids the slowdown that
 * column access has at sizes such as 512 and 1024.
 */
export function symEigen(A: Float64Array, n: number, onProgress?: (f: number) => void): { d: Float64Array; V: Float64Array } {
  const V = Float64Array.from(A), d = new Float64Array(n), e = new Float64Array(n);
  const v = (i: number, j: number) => j * n + i;
  for (let j = 0; j < n; j++) d[j] = V[v(n - 1, j)];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) {
      e[i] = d[i - 1];
      for (let j = 0; j < i; j++) { d[j] = V[v(i - 1, j)]; V[v(i, j)] = 0; V[v(j, i)] = 0; }
    } else {
      for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
      let f = d[i - 1], g = Math.sqrt(h);
      if (f > 0) g = -g;
      e[i] = scale * g; h -= f * g; d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j]; V[v(j, i)] = f; g = e[j] + V[v(j, j)] * f;
        for (let k = j + 1; k <= i - 1; k++) { g += V[v(k, j)] * d[k]; e[k] += V[v(k, j)] * f; }
        e[j] = g;
      }
      f = 0;
      for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
      const hh = f / (h + h);
      for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) {
        f = d[j]; g = e[j];
        for (let k = j; k <= i - 1; k++) V[v(k, j)] -= f * e[k] + g * d[k];
        d[j] = V[v(i - 1, j)]; V[v(i, j)] = 0;
      }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[v(n - 1, i)] = V[v(i, i)]; V[v(i, i)] = 1;
    const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[v(k, i + 1)] / h;
      for (let j = 0; j <= i; j++) {
        let g = 0;
        for (let k = 0; k <= i; k++) g += V[v(k, i + 1)] * V[v(k, j)];
        for (let k = 0; k <= i; k++) V[v(k, j)] -= g * d[k];
      }
    }
    for (let k = 0; k <= i; k++) V[v(k, i + 1)] = 0;
  }
  for (let j = 0; j < n; j++) { d[j] = V[v(n - 1, j)]; V[v(n - 1, j)] = 0; }
  if (n) V[v(n - 1, n - 1)] = 1;
  e[0] = 0;
  onProgress?.(0.3);
  // tql2
  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  if (n) e[n - 1] = 0;
  let f = 0, tst1 = 0;
  const eps = 2 ** -52;
  for (let l = 0; l < n; l++) {
    if ((l & 7) === 0) onProgress?.(0.3 + (0.7 * l) / n);
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n) { if (Math.abs(e[m]) <= eps * tst1) break; m++; }
    if (m > l) {
      let iter = 0;
      do {
        if (++iter > 300) throw new Error('Eigen-decomposition did not converge.');
        let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h;
        p = d[m];
        let c = 1, c2 = c, c3 = c, s = 0, s2 = 0;
        const el1 = e[l + 1];
        for (let i = m - 1; i >= l; i--) {
          c3 = c2; c2 = c; s2 = s;
          g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]);
          e[i + 1] = s * r; s = e[i] / r; c = p / r;
          p = c * d[i] - s * g;
          d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = i * n, q = k + n; k < i * n + n; k++, q++) { h = V[q]; V[q] = s * V[k] + c * h; V[k] = c * V[k] - s * h; }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1;
        e[l] = s * p; d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst1);
    }
    d[l] += f; e[l] = 0;
  }
  return { d, V };
}
