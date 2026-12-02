(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const axisInk = 'var(--plot-axis, #53695f)';
  const tintFill = 'var(--plot-tint, #daeacb)';

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgMathText(attrs, parts) {
    const node = svgNode('text', attrs);
    for (const p of parts) {
      if (typeof p === 'string') {
        node.append(document.createTextNode(p));
      } else {
        const shift = p[0] === 'sup' ? 'super' : 'sub';
        node.append(svgNode('tspan', { 'baseline-shift': shift, 'font-size': '75%' }, p[1]));
      }
    }
    return node;
  }

  function board(container, name, height) {
    const width = small.matches ? 328 : 560;
    const svg = svgNode('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': name, class: 'stat-figure' });
    svg.append(svgNode('title', {}, name));
    byId(container).replaceChildren(svg);
    return { svg, width };
  }

  function addRow(body, values) {
    const row = body.insertRow();
    for (const val of values) row.insertCell().textContent = String(val);
  }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randNormal(rng) {
    let u = 0, v = 0;
    while (u <= 1e-12) u = rng();
    while (v <= 1e-12) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function normPdf(x, mu, sd) {
    const z = (x - mu) / sd;
    return Math.exp(-0.5 * z * z) / (Math.sqrt(2 * Math.PI) * sd);
  }

  // Dense SPD / general linear algebra helpers for n <= 65
  function invertMatrix(M) {
    const n = M.length;
    const A = M.map((row, i) => {
      const ext = new Float64Array(2 * n);
      for (let j = 0; j < n; j++) ext[j] = row[j];
      ext[n + i] = 1;
      return ext;
    });
    for (let i = 0; i < n; i++) {
      let piv = i, maxAbs = Math.abs(A[i][i]);
      for (let r = i + 1; r < n; r++) {
        const v = Math.abs(A[r][i]);
        if (v > maxAbs) { maxAbs = v; piv = r; }
      }
      if (piv !== i) { const tmp = A[i]; A[i] = A[piv]; A[piv] = tmp; }
      const diag = A[i][i];
      if (Math.abs(diag) < 1e-14) continue;
      for (let j = i; j < 2 * n; j++) A[i][j] /= diag;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = A[r][i];
        if (f === 0) continue;
        for (let j = i; j < 2 * n; j++) A[r][j] -= f * A[i][j];
      }
    }
    return A.map(row => Array.from(row.subarray(n)));
  }

  function solveSystem(M, b) {
    const n = M.length;
    const A = M.map((row, i) => {
      const ext = new Float64Array(n + 1);
      for (let j = 0; j < n; j++) ext[j] = row[j];
      ext[n] = b[i];
      return ext;
    });
    for (let i = 0; i < n; i++) {
      let piv = i, maxAbs = Math.abs(A[i][i]);
      for (let r = i + 1; r < n; r++) {
        const v = Math.abs(A[r][i]);
        if (v > maxAbs) { maxAbs = v; piv = r; }
      }
      if (piv !== i) { const tmp = A[i]; A[i] = A[piv]; A[piv] = tmp; }
      const diag = A[i][i];
      if (Math.abs(diag) < 1e-14) continue;
      for (let j = i; j <= n; j++) A[i][j] /= diag;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = A[r][i];
        if (f === 0) continue;
        for (let j = i; j <= n; j++) A[r][j] -= f * A[i][j];
      }
    }
    return A.map(row => row[n]);
  }

  // ==================== Lab 3: B-Spline vs Smoothing Spline vs RKHS Kernel Ridge ====================
  if (byId('lab6-spline-rkhs')) {
    const funcEl = byId('l6-sp-func');
    const knotsEl = byId('l6-sp-knots');
    const lamEl = byId('l6-sp-lam');
    const alphaEl = byId('l6-sp-alpha');
    const gammaEl = byId('l6-sp-gamma');
    const gcvBtn = byId('l6-sp-gcv');
    const redrawBtn = byId('l6-sp-redraw');
    let seed = 640;
    const N = 60;
    const curX = Array.from({ length: N }, (_, i) => Number(((10 * i) / (N - 1)).toFixed(4)));
    let curY = [];

    const funcs = {
      sin: { name: '正弦波（例 6–5–6–7）', f: x => Math.sin(x) },
      chirp: { name: '复合谐波', f: x => Math.sin(0.9 * x) + 0.45 * Math.cos(2.1 * x) },
      ramp: { name: 'S 型过渡曲线', f: x => 0.18 * x + 1.4 / (1 + Math.exp(-1.5 * (x - 5))) - 1.2 }
    };

    // Precompute Reinsch penalty matrix K = Q R^{-1} Q^T for fixed curX
    const KReinsch = (() => {
      const m = N - 2;
      const h = Array.from({ length: N - 1 }, (_, i) => curX[i + 1] - curX[i]);
      const Q = Array.from({ length: N }, () => Array(m).fill(0));
      const R = Array.from({ length: m }, () => Array(m).fill(0));
      for (let j = 0; j < m; j++) {
        Q[j][j] = 1 / h[j];
        Q[j + 1][j] = -(1 / h[j] + 1 / h[j + 1]);
        Q[j + 2][j] = 1 / h[j + 1];
        R[j][j] = (h[j] + h[j + 1]) / 3;
        if (j + 1 < m) {
          R[j][j + 1] = h[j + 1] / 6;
          R[j + 1][j] = h[j + 1] / 6;
        }
      }
      const Rinv = invertMatrix(R);
      const QRinv = Array.from({ length: N }, (_, i) => {
        const row = Array(m).fill(0);
        for (let k = 0; k < m; k++) {
          let s = 0;
          for (let j = Math.max(0, i - 2); j <= Math.min(m - 1, i); j++) s += Q[i][j] * Rinv[j][k];
          row[k] = s;
        }
        return row;
      });
      return Array.from({ length: N }, (_, i) => {
        const row = Array(N).fill(0);
        for (let l = 0; l < N; l++) {
          let s = 0;
          for (let k = Math.max(0, l - 2); k <= Math.min(m - 1, l); k++) s += QRinv[i][k] * Q[l][k];
          row[l] = s;
        }
        return row;
      });
    })();

    function genData() {
      const fn = funcs[funcEl.value].f;
      const rng = makeRng(seed);
      curY = curX.map(x => Number((fn(x) + 0.32 * randNormal(rng)).toFixed(4)));
    }

    // Cox-de Boor cubic B-spline basis at x for augmented knot vector t
    function bsplineRow(x, t, p) {
      const nb = t.length - p - 1;
      const xMax = t[t.length - 1];
      let b = Array(t.length - 1).fill(0);
      for (let i = 0; i < t.length - 1; i++) {
        if (x >= t[i] && x < t[i + 1]) b[i] = 1;
      }
      if (Math.abs(x - xMax) < 1e-12) {
        b.fill(0);
        b[nb - 1] = 1;
      }
      for (let deg = 1; deg <= p; deg++) {
        const next = Array(t.length - deg - 1).fill(0);
        for (let i = 0; i < next.length; i++) {
          const d1 = t[i + deg] - t[i];
          const d2 = t[i + deg + 1] - t[i + 1];
          const left = d1 > 0 ? ((x - t[i]) / d1) * b[i] : 0;
          const right = d2 > 0 ? ((t[i + deg + 1] - x) / d2) * b[i + 1] : 0;
          next[i] = left + right;
        }
        b = next;
      }
      return b;
    }

    function fitBSpline(X, Y, K) {
      const p = 3;
      const interior = [];
      for (let k = 1; k <= K; k++) interior.push((10 * k) / (K + 1));
      const t = [0, 0, 0, 0, ...interior, 10, 10, 10, 10];
      const B = X.map(x => bsplineRow(x, t, p));
      const m = B[0].length;
      const BtB = Array.from({ length: m }, () => Array(m).fill(0));
      const BtY = Array(m).fill(0);
      for (let i = 0; i < X.length; i++) {
        for (let j = 0; j < m; j++) {
          BtY[j] += B[i][j] * Y[i];
          for (let l = j; l < m; l++) BtB[j][l] += B[i][j] * B[i][l];
        }
      }
      for (let j = 0; j < m; j++) {
        BtB[j][j] += 1e-10;
        for (let l = 0; l < j; l++) BtB[j][l] = BtB[l][j];
      }
      const beta = solveSystem(BtB, BtY);
      const yhat = B.map(row => row.reduce((s, v, j) => s + v * beta[j], 0));
      const rss = Y.reduce((s, y, i) => s + (y - yhat[i]) ** 2, 0);
      const df = m;
      const gcv = (rss / X.length) / Math.pow(Math.max(1e-6, 1 - df / X.length), 2);
      return { yhat, df, rss, gcv };
    }

    function fitSmoothingSpline(Y, lam) {
      const A = KReinsch.map((row, i) => row.map((v, j) => (i === j ? 1 : 0) + lam * v));
      const S = invertMatrix(A);
      let df = 0;
      const yhat = S.map((row, i) => {
        df += row[i];
        let s = 0;
        for (let j = 0; j < N; j++) s += row[j] * Y[j];
        return s;
      });
      const rss = Y.reduce((s, y, i) => s + (y - yhat[i]) ** 2, 0);
      const gcv = (rss / N) / Math.pow(Math.max(1e-6, 1 - df / N), 2);
      return { yhat, df, rss, gcv };
    }

    function fitKernelRidge(X, Y, alpha, gamma) {
      const K = Array.from({ length: N }, (_, i) =>
        Array.from({ length: N }, (_, j) => Math.exp(-gamma * (X[i] - X[j]) ** 2))
      );
      const A = K.map((row, i) => row.map((v, j) => v + (i === j ? alpha : 0)));
      const Ainv = invertMatrix(A);
      // S = K * Ainv = I - alpha * Ainv
      let df = 0;
      const yhat = Array(N);
      for (let i = 0; i < N; i++) {
        df += 1 - alpha * Ainv[i][i];
        let ay = 0;
        for (let j = 0; j < N; j++) ay += Ainv[i][j] * Y[j];
        yhat[i] = Y[i] - alpha * ay;
      }
      const rss = Y.reduce((s, y, i) => s + (y - yhat[i]) ** 2, 0);
      const gcv = (rss / N) / Math.pow(Math.max(1e-6, 1 - df / N), 2);
      return { yhat, df, rss, gcv };
    }

    function formatSci(v) {
      if (v >= 0.01 && v < 100) return v.toFixed(v >= 10 ? 1 : (v >= 1 ? 2 : 3));
      return v.toExponential(1);
    }

    function renderSplineLab() {
      const fnObj = funcs[funcEl.value];
      const K = Number(knotsEl.value);
      const logLam = Number(lamEl.value);
      const logAlpha = Number(alphaEl.value);
      const gamma = Number(gammaEl.value);
      const lam = Number(Math.pow(10, logLam).toPrecision(3));
      const alpha = Number(Math.pow(10, logAlpha).toPrecision(3));

      byId('l6-sp-knots-val').value = K + '（df=' + (K + 4) + '）';
      byId('l6-sp-lam-val').value = formatSci(lam);
      byId('l6-sp-alpha-val').value = formatSci(alpha);
      byId('l6-sp-gamma-val').value = gamma.toFixed(2);

      const yTrue = curX.map(fnObj.f);
      const resB = fitBSpline(curX, curY, K);
      const resS = fitSmoothingSpline(curY, lam);
      const resK = fitKernelRidge(curX, curY, alpha, gamma);

      const rmse = yh => Math.sqrt(yh.reduce((s, v, i) => s + (v - yTrue[i]) ** 2, 0) / N);
      const rB = rmse(resB.yhat), rS = rmse(resS.yhat), rK = rmse(resK.yhat);

      const tbody = byId('l6-sp-table');
      tbody.replaceChildren();
      addRow(tbody, ['三次 B-样条回归', 'K = ' + K + ' 节点', resB.df.toFixed(1), resB.rss.toFixed(3), rB.toFixed(4), resB.gcv.toFixed(4)]);
      addRow(tbody, ['自然三次光滑样条', 'λ = ' + formatSci(lam), resS.df.toFixed(2), resS.rss.toFixed(3), rS.toFixed(4), resS.gcv.toFixed(4)]);
      addRow(tbody, ['RKHS 核岭（RBF）', 'α = ' + formatSci(alpha) + ', γ = ' + gamma.toFixed(2), resK.df.toFixed(2), resK.rss.toFixed(3), rK.toFixed(4), resK.gcv.toFixed(4)]);

      const tailMsg = resS.df < 2.5 ? '当前 \\(\\lambda\\) 很大，光滑样条已接近全局最小二乘直线（\\(\\mathrm{df} \\to 2\\)）。' :
        (resS.df > 35 ? '当前 \\(\\lambda\\) 很小，光滑样条趋近逐点插值（过拟合）。' : '三种线性光滑器均用“有效自由度”刻画复杂度。');
      const info = fnObj.name + '（\\(n = ' + N + '\\)）：三次 B-样条（自由度 ' + (K + 4) + '）RMSE = ' + rB.toFixed(3) +
        '；自然三次光滑样条有效自由度 \\(\\operatorname{tr}(S_\\lambda) = ' + resS.df.toFixed(2) + '\\)（RMSE = ' + rS.toFixed(3) +
        '）；RBF 核岭回归有效自由度 \\(\\operatorname{tr}(S_\\alpha) = ' + resK.df.toFixed(2) + '\\)（RMSE = ' + rK.toFixed(3) + '）。' + tailMsg;
      const ariaInfo = fnObj.name + '（n = ' + N + '）：三次 B-样条自由度 ' + (K + 4) + '（RMSE ' + rB.toFixed(3) +
        '），光滑样条有效自由度 ' + resS.df.toFixed(2) + '（RMSE ' + rS.toFixed(3) +
        '），RBF 核岭回归有效自由度 ' + resK.df.toFixed(2) + '（RMSE ' + rK.toFixed(3) + '）。';
      const outEl = byId('l6-sp-out');
      outEl.textContent = info;
      if (typeof window.renderCourseMath === 'function') window.renderCourseMath(outEl);

      let yMin = Infinity, yMax = -Infinity;
      for (const arr of [curY, yTrue, resB.yhat, resS.yhat, resK.yhat]) {
        for (const v of arr) { if (v < yMin) yMin = v; if (v > yMax) yMax = v; }
      }
      const pad = Math.max(0.25, (yMax - yMin) * 0.12);
      yMin -= pad; yMax += pad;

      const { svg, width } = board('l6-sp-plot', 'B-样条、自然三次光滑样条与 RBF 核岭回归曲线对比。' + ariaInfo, small.matches ? 286 : 276);
      const left = 50, right = width - 16, top = small.matches ? 72 : 60, bottom = small.matches ? 236 : 226;
      const xAt = x => left + (x / 10) * (right - left);
      const yAt = y => bottom - ((y - yMin) / (yMax - yMin)) * (bottom - top);

      svg.append(svgNode('text', { x: 8, y: 18, class: 'axis-title' }, '全局基与惩罚回归对比'));
      if (small.matches) {
        svg.append(svgNode('text', { x: 8, y: 38, class: 'reference-label' }, '青实线光滑样条 · 棕虚线核岭'));
        svg.append(svgNode('text', { x: 8, y: 58, class: 'tick' }, '青点划 B-样条 · 灰点线真函数'));
      } else {
        svg.append(svgNode('text', { x: width - 8, y: 18, 'text-anchor': 'end', class: 'reference-label' }, '青实线：光滑样条　棕虚线：RKHS 核岭　青点划：B-样条'));
        svg.append(svgNode('text', { x: width - 8, y: 40, 'text-anchor': 'end', class: 'tick' }, '灰点线：真实函数 m(x)'));
      }

      for (let k = 0; k <= 4; k++) {
        const yv = yMin + (k / 4) * (yMax - yMin);
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 8, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(1)));
      }
      for (let i = 0; i < N; i++) {
        svg.append(svgNode('circle', { cx: xAt(curX[i]).toFixed(1), cy: yAt(curY[i]).toFixed(1), r: 2.6, fill: axisInk, opacity: 0.48 }));
      }
      const pts = arr => curX.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(arr[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: pts(yTrue), fill: 'none', stroke: axisInk, 'stroke-width': 1.7, 'stroke-dasharray': '3 3' }));
      svg.append(svgNode('polyline', { points: pts(resB.yhat), fill: 'none', stroke: dataInk, 'stroke-width': 1.8, 'stroke-dasharray': '6 3 2 3', opacity: 0.85 }));
      svg.append(svgNode('polyline', { points: pts(resK.yhat), fill: 'none', stroke: refInk, 'stroke-width': 2.0, 'stroke-dasharray': '5 3' }));
      svg.append(svgNode('polyline', { points: pts(resS.yhat), fill: 'none', stroke: dataInk, 'stroke-width': 2.5 }));

      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      for (const txv of [0, 2, 4, 6, 8, 10]) {
        const tx = xAt(txv);
        svg.append(svgNode('line', { x1: tx, y1: bottom, x2: tx, y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: bottom + 20, 'text-anchor': 'middle', class: 'tick' }, txv));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: small.matches ? 278 : 268, 'text-anchor': 'middle', class: 'axis-title' }, '自变量 x'));
    }

    funcEl.addEventListener('change', () => { genData(); renderSplineLab(); });
    knotsEl.addEventListener('input', renderSplineLab);
    lamEl.addEventListener('input', renderSplineLab);
    alphaEl.addEventListener('input', renderSplineLab);
    gammaEl.addEventListener('input', renderSplineLab);
    gcvBtn.addEventListener('click', () => {
      const gamma = Number(gammaEl.value);
      let bestLam = -0.5, bestGcvL = Infinity;
      for (let l = -3.0; l <= 2.01; l += 0.25) {
        const g = fitSmoothingSpline(curY, Math.pow(10, l)).gcv;
        if (g < bestGcvL) { bestGcvL = g; bestLam = l; }
      }
      let bestAlp = -1.0, bestGcvA = Infinity;
      for (let a = -2.5; a <= 1.01; a += 0.25) {
        const g = fitKernelRidge(curX, curY, Math.pow(10, a), gamma).gcv;
        if (g < bestGcvA) { bestGcvA = g; bestAlp = a; }
      }
      lamEl.value = bestLam.toFixed(1);
      alphaEl.value = bestAlp.toFixed(1);
      renderSplineLab();
    });
    redrawBtn.addEventListener('click', () => { seed += 1; genData(); renderSplineLab(); });
    small.addEventListener('change', renderSplineLab);
    window.courseLabParams['lab6-spline-rkhs'] = () => ({
      X: curX,
      Y: curY,
      KNOTS: Number(knotsEl.value),
      LAMBDA: Number(Math.pow(10, Number(lamEl.value)).toPrecision(3)),
      ALPHA: Number(Math.pow(10, Number(alphaEl.value)).toPrecision(3)),
      GAMMA: Number(gammaEl.value)
    });
    genData();
    renderSplineLab();
  }

  // ==================== Lab 4: Fourier Perspective on KDE (Low-pass Filter & Parseval) ====================
  if (byId('lab6-fourier')) {
    const distEl = byId('l6-ft-dist');
    const kernelEl = byId('l6-ft-kernel');
    const hEl = byId('l6-ft-h');
    const nEl = byId('l6-ft-n');
    const redrawBtn = byId('l6-ft-redraw');
    let seed = 655;
    let sample = [];

    const specs = {
      bimodal: {
        name: '双峰混合',
        comps: [{ w: 0.65, mu: -1.2, sd: 0.7 }, { w: 0.35, mu: 2.0, sd: 0.55 }],
        xMin: -4.2, xMax: 4.6
      },
      norm: {
        name: '标准正态 N(0, 1)',
        comps: [{ w: 1.0, mu: 0.0, sd: 1.0 }],
        xMin: -4.0, xMax: 4.0
      },
      skew: {
        name: '偏态混合',
        comps: [{ w: 0.6, mu: -0.8, sd: 0.55 }, { w: 0.4, mu: 0.9, sd: 1.15 }],
        xMin: -3.5, xMax: 5.0
      }
    };

    function truePdf(sp, x) {
      let s = 0;
      for (const c of sp.comps) s += c.w * normPdf(x, c.mu, c.sd);
      return s;
    }

    function trueCF(sp, t) {
      let re = 0, im = 0;
      for (const c of sp.comps) {
        const amp = c.w * Math.exp(-0.5 * c.sd * c.sd * t * t);
        re += amp * Math.cos(-t * c.mu);
        im += amp * Math.sin(-t * c.mu);
      }
      return [re, im];
    }

    function kernelSpatial(u, kind) {
      if (kind === 'gaussian') return Math.exp(-0.5 * u * u) / Math.sqrt(2 * Math.PI);
      if (Math.abs(u) > 1) return 0;
      return kind === 'epanechnikov' ? 0.75 * (1 - u * u) : 0.5;
    }

    function kernelCF(s, kind) {
      if (kind === 'gaussian') return Math.exp(-0.5 * s * s);
      const as = Math.abs(s);
      if (kind === 'uniform') return as < 1e-4 ? 1 - s * s / 6 : Math.sin(s) / s;
      // Epanechnikov: 3(sin s - s cos s) / s^3
      if (as < 1e-2) return 1 - (s * s) / 10 + (s * s * s * s) / 280;
      return 3 * (Math.sin(s) - s * Math.cos(s)) / (s * s * s);
    }

    function halfCutoff(h, kind) {
      // Solve |psi_K(h * t)| = 0.5 for smallest t > 0
      const base = kind === 'gaussian' ? Math.sqrt(2 * Math.LN2) : (kind === 'epanechnikov' ? 2.498 : 1.8955);
      return base / h;
    }

    function genSample() {
      const sp = specs[distEl.value];
      const n = Number(nEl.value);
      const rng = makeRng(seed);
      const arr = [];
      for (let i = 0; i < n; i++) {
        let u = rng(), acc = 0, chosen = sp.comps[0];
        for (const c of sp.comps) { acc += c.w; if (u <= acc) { chosen = c; break; } }
        arr.push(Number((chosen.mu + chosen.sd * randNormal(rng)).toFixed(4)));
      }
      sample = arr;
    }

    function renderFourier() {
      const sp = specs[distEl.value];
      const kind = kernelEl.value;
      const h = Number(hEl.value);
      const n = sample.length;
      byId('l6-ft-h-val').value = h.toFixed(2);
      byId('l6-ft-n-val').value = n;

      // 1. Spatial domain KDE vs True density & Spatial ISE
      const GX = 180;
      const xMin = sp.xMin, xMax = sp.xMax, dx = (xMax - xMin) / GX;
      const xs = [], fT = [], fK = [];
      let spatialIse = 0, maxF = 0;
      for (let g = 0; g <= GX; g++) {
        const x = xMin + g * dx;
        const ft = truePdf(sp, x);
        let s = 0;
        for (let i = 0; i < n; i++) s += kernelSpatial((x - sample[i]) / h, kind);
        const fk = s / (n * h);
        xs.push(x); fT.push(ft); fK.push(fk);
        const wt = (g === 0 || g === GX) ? 0.5 : 1;
        spatialIse += wt * (fk - ft) * (fk - ft) * dx;
        if (ft > maxF) maxF = ft;
        if (fk > maxF) maxF = fk;
      }
      maxF = Math.max(0.4, maxF * 1.15);

      // 2. Frequency domain t in [0, 8] for plotting + [0, 32] for Parseval ISE
      const TPlot = 8.0, GT = 160;
      const ts = [], modTrue = [], modEmp = [], modFilt = [], modHat = [];
      for (let g = 0; g <= GT; g++) {
        const t = (TPlot * g) / GT;
        ts.push(t);
        const [tr, ti] = trueCF(sp, t);
        let er = 0, ei = 0;
        for (let i = 0; i < n; i++) {
          const ang = -t * sample[i];
          er += Math.cos(ang); ei += Math.sin(ang);
        }
        er /= n; ei /= n;
        const flt = kernelCF(h * t, kind);
        modTrue.push(Math.hypot(tr, ti));
        modEmp.push(Math.hypot(er, ei));
        modFilt.push(Math.abs(flt));
        modHat.push(Math.hypot(er * flt, ei * flt));
      }

      // Parseval integral (1/pi) \int_0^{32} |\psi_{\hat f}(t) - \psi_f(t)|^2 dt
      const TMax = 32.0, GP = 320, dt = TMax / GP;
      let parsevalIse = 0, hfEmp = 0, hfHat = 0;
      for (let g = 0; g <= GP; g++) {
        const t = g * dt;
        const [tr, ti] = trueCF(sp, t);
        let er = 0, ei = 0;
        for (let i = 0; i < n; i++) {
          const ang = -t * sample[i];
          er += Math.cos(ang); ei += Math.sin(ang);
        }
        er /= n; ei /= n;
        const flt = kernelCF(h * t, kind);
        const dr = er * flt - tr, di = ei * flt - ti;
        const wt = (g === 0 || g === GP) ? 0.5 : 1;
        parsevalIse += wt * (dr * dr + di * di) * dt / Math.PI;
        if (t >= 3.0 && t <= 8.0) {
          hfEmp += wt * (er * er + ei * ei) * dt;
          hfHat += wt * (er * er + ei * ei) * flt * flt * dt;
        }
      }
      const hfKeep = hfEmp > 0 ? (hfHat / hfEmp) * 100 : 0;
      const tCut = halfCutoff(h, kind);

      const kLabel = kind === 'gaussian' ? 'Gauss 核' : (kind === 'epanechnikov' ? 'Epanechnikov 核' : '均匀核');
      const tbody = byId('l6-ft-table');
      tbody.replaceChildren();
      addRow(tbody, [kLabel + '滤波器 \\(\\psi_K(ht)\\)', '\\(t_{0.5} = ' + tCut.toFixed(2) + '\\)', hfKeep.toFixed(1) + '%', spatialIse.toFixed(5), parsevalIse.toFixed(5)]);
      if (typeof window.renderCourseMath === 'function') window.renderCourseMath(tbody);

      const tailNote = kind === 'uniform' ? '注意均匀核的 \\(\\operatorname{sinc}\\) 滤波器存在明显旁瓣振铃，空间域呈现细碎锯齿。' :
        (h < 0.2 ? '带宽过小时滤波器近似恒为 1，高频抽样噪声大量放行。' :
          (h > 1.0 ? '带宽过大时滤波器过早衰减，连真实信号的中低频成分也被扼杀。' : ''));
      const info = sp.name + '（\\(n = ' + n + ',\\ h = ' + h.toFixed(2) + '\\)）：低通滤波器半高截止频率 \\(t_{0.5} = ' + tCut.toFixed(2) +
        '\\)，高频段 \\([3, 8]\\) 能量保留 ' + hfKeep.toFixed(1) + '%；空间域 ISE 为 ' + spatialIse.toFixed(5) +
        '，与 Parseval 频域积分误差 ' + parsevalIse.toFixed(5) + ' 高度吻合。' + tailNote;
      const ariaInfo = sp.name + '（n = ' + n + ', h = ' + h.toFixed(2) + '）：低通滤波器半高截止频率 ' + tCut.toFixed(2) +
        '，高频段能量保留 ' + hfKeep.toFixed(1) + '%，空间域 ISE ' + spatialIse.toFixed(5) + '，Parseval 频域 ISE ' + parsevalIse.toFixed(5) + '。';
      const outEl = byId('l6-ft-out');
      outEl.textContent = info;
      if (typeof window.renderCourseMath === 'function') window.renderCourseMath(outEl);

      const { svg, width } = board('l6-ft-plot', '频域低通滤波与空间域核密度估计联动图。' + ariaInfo, small.matches ? 464 : 434);
      const left = 50, right = width - 16;

      // Top panel: Frequency domain |psi(t)|
      const top1 = small.matches ? 72 : 58, bot1 = small.matches ? 202 : 188;
      const tAt = t => left + (t / TPlot) * (right - left);
      const mAt = m => bot1 - Math.min(1.05, m) / 1.05 * (bot1 - top1);

      if (small.matches) {
        svg.append(svgNode('text', { x: 8, y: 18, class: 'axis-title' }, '频域：经验谱与滤波器'));
        svg.append(svgNode('text', { x: 8, y: 38, class: 'reference-label' }, '棕虚线滤波器 · 青实线滤波后'));
        svg.append(svgNode('text', { x: 8, y: 58, class: 'tick' }, '灰细线经验谱 · 灰点线真谱'));
      } else {
        svg.append(svgMathText({ x: 8, y: 18, class: 'axis-title' }, ['频域：|ψ', ['sub', 'f'], '(t)|、经验谱与滤波器']));
        svg.append(svgMathText({ x: width - 8, y: 18, 'text-anchor': 'end', class: 'reference-label' }, ['棕虚线：|ψ', ['sub', 'K'], '(ht)|　青实线：|ψ', ['sub', 'f̂'], '(t)|']));
        svg.append(svgMathText({ x: width - 8, y: 40, 'text-anchor': 'end', class: 'tick' }, ['灰细线：经验谱 |ψ', ['sub', 'emp'], '(t)|　灰点线：真谱 |ψ', ['sub', 'f'], '(t)|']));
      }

      for (const mv of [0, 0.5, 1.0]) {
        const py = mAt(mv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 8, y: py + 4, 'text-anchor': 'end', class: 'tick' }, mv.toFixed(1)));
      }
      const fPts = arr => ts.map((t, i) => tAt(t).toFixed(1) + ',' + mAt(arr[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: fPts(modEmp), fill: 'none', stroke: axisInk, 'stroke-width': 1.2, opacity: 0.55 }));
      svg.append(svgNode('polyline', { points: fPts(modTrue), fill: 'none', stroke: axisInk, 'stroke-width': 1.8, 'stroke-dasharray': '3 3' }));
      svg.append(svgNode('polyline', { points: fPts(modFilt), fill: 'none', stroke: refInk, 'stroke-width': 2.0, 'stroke-dasharray': '6 3' }));
      svg.append(svgNode('polyline', { points: fPts(modHat), fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));

      svg.append(svgNode('line', { x1: left, y1: bot1, x2: right, y2: bot1, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top1, x2: left, y2: bot1, class: 'axis-edge' }));
      for (const tv of [0, 2, 4, 6, 8]) {
        const tx = tAt(tv);
        svg.append(svgNode('line', { x1: tx, y1: bot1, x2: tx, y2: bot1 + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: bot1 + 20, 'text-anchor': 'middle', class: 'tick' }, tv));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: bot1 + 42, 'text-anchor': 'middle', class: 'tick' }, '频率 t'));

      // Bottom panel: Spatial domain density
      const title2Y = bot1 + 70;
      const top2 = small.matches ? title2Y + 38 : title2Y + 24;
      const bot2 = top2 + 96;
      const xAt = x => left + ((x - xMin) / (xMax - xMin)) * (right - left);
      const yAt = y => bot2 - (y / maxF) * (bot2 - top2);

      if (small.matches) {
        svg.append(svgNode('text', { x: 8, y: title2Y, class: 'axis-title' }, '空间域：真密度与核密度'));
      } else {
        svg.append(svgMathText({ x: 8, y: title2Y, class: 'axis-title' }, ['空间域：真密度 f(x) 与核密度 f̂', ['sub', 'h'], '(x)']));
      }
      svg.append(svgMathText({
        x: small.matches ? 8 : width - 8,
        y: small.matches ? title2Y + 20 : title2Y,
        'text-anchor': small.matches ? 'start' : 'end',
        class: 'reference-label'
      }, ['青实线：f̂', ['sub', 'h'], '(x)　棕虚线：f(x)']));

      for (let k = 0; k <= 2; k++) {
        const yv = (maxF * k) / 2;
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 8, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(2)));
      }
      const xPts = arr => xs.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(arr[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: xPts(fT), fill: 'none', stroke: refInk, 'stroke-width': 1.9, 'stroke-dasharray': '5 3' }));
      svg.append(svgNode('polyline', { points: xPts(fK), fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));

      svg.append(svgNode('line', { x1: left, y1: bot2, x2: right, y2: bot2, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top2, x2: left, y2: bot2, class: 'axis-edge' }));
      for (const xv of [-3, -1, 1, 3]) {
        if (xv < xMin || xv > xMax) continue;
        const tx = xAt(xv);
        svg.append(svgNode('line', { x1: tx, y1: bot2, x2: tx, y2: bot2 + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: bot2 + 20, 'text-anchor': 'middle', class: 'tick' }, xv));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: bot2 + 42, 'text-anchor': 'middle', class: 'axis-title' }, '观测值 x'));
    }

    distEl.addEventListener('change', () => { genSample(); renderFourier(); });
    nEl.addEventListener('input', () => { genSample(); renderFourier(); });
    kernelEl.addEventListener('change', renderFourier);
    hEl.addEventListener('input', renderFourier);
    redrawBtn.addEventListener('click', () => { seed += 1; genSample(); renderFourier(); });
    small.addEventListener('change', renderFourier);
    window.courseLabParams['lab6-fourier'] = () => ({
      SAMPLE: sample,
      KERNEL: kernelEl.value,
      BANDWIDTH: Number(hEl.value)
    });
    genSample();
    renderFourier();
  }
})();
