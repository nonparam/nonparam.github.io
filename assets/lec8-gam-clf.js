(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const mutedInk = 'var(--plot-axis, #53695f)';
  const gridInk = 'var(--plot-grid, #cbd7d2)';
  const tintFill = 'var(--plot-tint, #daeacb)';
  const paperInk = 'var(--plot-paper, #fbfcfa)';
  const tieFill = 'var(--plot-tie, #f5e3bb)';

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgRichText(attrs, parts) {
    const node = svgNode('text', attrs);
    for (const part of parts) {
      if (typeof part === 'string') {
        node.append(document.createTextNode(part));
      } else if (part.sub !== undefined) {
        node.append(svgNode('tspan', { 'baseline-shift': 'sub', 'font-size': '75%' }, part.sub));
      } else if (part.sup !== undefined) {
        node.append(svgNode('tspan', { 'baseline-shift': 'super', 'font-size': '75%' }, part.sup));
      }
    }
    return node;
  }

  function renderMathSafe(el) {
    if (el && typeof window.renderCourseMath === 'function') window.renderCourseMath(el);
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

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randNorm(rng) {
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  // Solve linear system A x = b via Gaussian elimination with partial pivoting
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      }
      if (piv !== col) { const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp; }
      const diag = M[col][col];
      if (Math.abs(diag) < 1e-12) continue;
      for (let r = col + 1; r < n; r++) {
        const factor = M[r][col] / diag;
        for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
      x[r] = Math.abs(M[r][r]) > 1e-12 ? s / M[r][r] : 0;
    }
    return x;
  }

  // Invert small SPD matrix via Gauss-Jordan
  function invertMatrix(A) {
    const n = A.length;
    const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      }
      if (piv !== col) { const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp; }
      const diag = M[col][col] || 1e-12;
      for (let c = 0; c < 2 * n; c++) M[col][c] /= diag;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let c = 0; c < 2 * n; c++) M[r][c] -= f * M[col][c];
      }
    }
    return M.map(row => row.slice(n));
  }

  // ==================== Lab 1: Additive Model (Backfitting) vs OLS ====================
  if (byId('lab8-gam')) {
    const modeEl = byId('l8-gam-mode');
    const lamEl = byId('l8-gam-lam');
    const noiseEl = byId('l8-gam-noise');
    const interEl = byId('l8-gam-inter');
    const redrawBtn = byId('l8-gam-redraw');
    let seed = 20260801;

    const knots = [-1.6, -1.0, -0.4, 0.2, 0.8, 1.4]; // 6 interior knots on [-2, 2]
    const K = 3 + knots.length; // [x, x^2, x^3, (x-t_k)_+^3] -> 9 non-constant basis terms

    function splineBasisRow(x) {
      const row = [x, x * x, x * x * x];
      for (let k = 0; k < knots.length; k++) {
        const d = x - knots[k];
        row.push(d > 0 ? d * d * d : 0);
      }
      return row;
    }

    function trueEffects(mode, x1, x2) {
      if (mode === 'sinquad') {
        return { f1: 1.35 * Math.sin(1.45 * x1), f2: 0.45 * (x2 * x2 - 1.333) };
      }
      if (mode === 'satU') {
        return { f1: 1.6 * Math.tanh(1.1 * x1), f2: -0.9 * Math.cos(1.35 * x2) };
      }
      return { f1: 0.75 * x1, f2: -0.55 * x2 };
    }

    function genGamData(mode, noise, inter, s) {
      const rng = mulberry32(s);
      const makeSet = n => {
        const xs1 = [], xs2 = [], ys = [];
        for (let i = 0; i < n; i++) {
          const x1 = -2 + 4 * rng();
          const x2 = -2 + 4 * rng();
          const { f1, f2 } = trueEffects(mode, x1, x2);
          const y = 1.0 + f1 + f2 + inter * 0.65 * x1 * x2 + noise * randNorm(rng);
          xs1.push(x1); xs2.push(x2); ys.push(y);
        }
        return { x1: xs1, x2: xs2, y: ys };
      };
      return { train: makeSet(85), test: makeSet(200) };
    }

    // Build centered basis B (n x K), smoother solver, and effective df for one variable
    function buildSmoother(xs, lambda) {
      const n = xs.length;
      const raw = xs.map(splineBasisRow);
      const colMean = new Array(K).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < K; j++) colMean[j] += raw[i][j] / n;
      const B = raw.map(r => r.map((v, j) => v - colMean[j]));

      // Penalty matrix P: penalize quadratic, cubic, and truncated-power knots (leave linear unpenalized)
      const BtB = Array.from({ length: K }, () => new Array(K).fill(0));
      for (let i = 0; i < n; i++) {
        for (let a = 0; a < K; a++) {
          for (let b = a; b < K; b++) BtB[a][b] += B[i][a] * B[i][b];
        }
      }
      for (let a = 0; a < K; a++) for (let b = 0; b < a; b++) BtB[a][b] = BtB[b][a];

      const M = BtB.map(r => r.slice());
      // Exact curvature penalty weights on polynomial & truncated cubic terms
      M[0][0] += 1e-6; // tiny jitter for stability
      M[1][1] += lambda * 4.0;
      M[2][2] += lambda * 16.0;
      for (let k = 3; k < K; k++) M[k][k] += lambda * 12.0;

      const Minv = invertMatrix(M);
      // Effective df = tr(B Minv B^T) = tr(Minv BtB)
      let df = 0;
      for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) df += Minv[a][b] * BtB[b][a];

      function fit(resid) {
        const Btr = new Array(K).fill(0);
        for (let i = 0; i < n; i++) for (let j = 0; j < K; j++) Btr[j] += B[i][j] * resid[i];
        const beta = new Array(K).fill(0);
        for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) beta[a] += Minv[a][b] * Btr[b];
        const pred = new Array(n).fill(0);
        for (let i = 0; i < n; i++) {
          let s = 0;
          for (let j = 0; j < K; j++) s += B[i][j] * beta[j];
          pred[i] = s;
        }
        return { beta, pred };
      }

      function evalAt(xVal, beta) {
        const row = splineBasisRow(xVal);
        let s = 0;
        for (let j = 0; j < K; j++) s += (row[j] - colMean[j]) * beta[j];
        return s;
      }

      return { fit, evalAt, df };
    }

    function fitOls(x1, x2, y) {
      const n = y.length;
      const X = Array.from({ length: n }, (_, i) => [1, x1[i], x2[i]]);
      const XtX = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      const Xty = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        for (let a = 0; a < 3; a++) {
          Xty[a] += X[i][a] * y[i];
          for (let b = 0; b < 3; b++) XtX[a][b] += X[i][a] * X[i][b];
        }
      }
      return solveLinear(XtX, Xty);
    }

    function renderGamLab() {
      const mode = modeEl.value;
      const logLam = Number(lamEl.value);
      const lambda = Math.pow(10, logLam);
      const noise = Number(noiseEl.value);
      const inter = Number(interEl.value);

      byId('l8-gam-lam-val').value = lambda >= 10 ? lambda.toFixed(0) : (lambda >= 1 ? lambda.toFixed(1) : lambda.toFixed(2));
      byId('l8-gam-noise-val').value = noise.toFixed(2);
      byId('l8-gam-inter-val').value = inter.toFixed(1);

      const { train, test } = genGamData(mode, noise, inter, seed);
      const n = train.y.length;
      const alphaHat = train.y.reduce((s, v) => s + v, 0) / n;

      // Backfitting (Algorithm 8–1)
      const sm1 = buildSmoother(train.x1, lambda);
      const sm2 = buildSmoother(train.x2, lambda);
      let f1 = new Array(n).fill(0);
      let f2 = new Array(n).fill(0);
      let b1 = new Array(K).fill(0);
      let b2 = new Array(K).fill(0);
      let iters = 0;
      for (let it = 0; it < 30; it++) {
        iters = it + 1;
        const r1 = train.y.map((yi, i) => yi - alphaHat - f2[i]);
        const fit1 = sm1.fit(r1);
        const r2 = train.y.map((yi, i) => yi - alphaHat - fit1.pred[i]);
        const fit2 = sm2.fit(r2);
        let diff = 0;
        for (let i = 0; i < n; i++) {
          diff = Math.max(diff, Math.abs(fit1.pred[i] - f1[i]), Math.abs(fit2.pred[i] - f2[i]));
        }
        f1 = fit1.pred; b1 = fit1.beta;
        f2 = fit2.pred; b2 = fit2.beta;
        if (diff < 1e-4) break;
      }

      // Evaluate AM
      let rssAm = 0;
      for (let i = 0; i < n; i++) { const e = train.y[i] - alphaHat - f1[i] - f2[i]; rssAm += e * e; }
      const dfAm = 1 + sm1.df + sm2.df;
      const gcvAm = (rssAm / n) / Math.pow(Math.max(0.05, 1 - dfAm / n), 2);
      const trainRmseAm = Math.sqrt(rssAm / n);
      let teAm = 0;
      for (let i = 0; i < test.y.length; i++) {
        const pred = alphaHat + sm1.evalAt(test.x1[i], b1) + sm2.evalAt(test.x2[i], b2);
        teAm += (test.y[i] - pred) ** 2;
      }
      const testRmseAm = Math.sqrt(teAm / test.y.length);

      // Evaluate OLS
      const olsB = fitOls(train.x1, train.x2, train.y);
      const meanX1 = train.x1.reduce((s, v) => s + v, 0) / n;
      const meanX2 = train.x2.reduce((s, v) => s + v, 0) / n;
      let rssOls = 0;
      for (let i = 0; i < n; i++) {
        const e = train.y[i] - (olsB[0] + olsB[1] * train.x1[i] + olsB[2] * train.x2[i]);
        rssOls += e * e;
      }
      const gcvOls = (rssOls / n) / Math.pow(1 - 3 / n, 2);
      const trainRmseOls = Math.sqrt(rssOls / n);
      let teOls = 0;
      for (let i = 0; i < test.y.length; i++) {
        const pred = olsB[0] + olsB[1] * test.x1[i] + olsB[2] * test.x2[i];
        teOls += (test.y[i] - pred) ** 2;
      }
      const testRmseOls = Math.sqrt(teOls / test.y.length);

      const tbody = byId('l8-gam-table');
      tbody.replaceChildren();
      addRow(tbody, ['可加模型（向后拟合 ' + iters + ' 轮）', dfAm.toFixed(2), trainRmseAm.toFixed(3), testRmseAm.toFixed(3), gcvAm.toFixed(3)]);
      addRow(tbody, ['多元线性回归（OLS）', '3.00', trainRmseOls.toFixed(3), testRmseOls.toFixed(3), gcvOls.toFixed(3)]);

      const gain = ((testRmseOls - testRmseAm) / testRmseOls * 100);
      let msg = '向后拟合经 ' + iters + ' 轮收敛（总有效自由度 \\(\\mathrm{df} = ' + dfAm.toFixed(2) + '\\)）。';
      if (mode === 'linear') {
        msg += '真实关系本为线性，OLS 测试 RMSE 为 ' + testRmseOls.toFixed(3) + '；增大惩罚 \\(\\lambda\\) 后可加模型自动退化贴近 OLS。';
      } else if (inter >= 0.5) {
        msg += '交互项强度 \\(\\gamma = ' + inter.toFixed(1) + '\\) 较大，纯可加结构存在模型偏误，测试 RMSE 升至 ' + testRmseAm.toFixed(3) + '（但仍优于线性模型 ' + testRmseOls.toFixed(3) + '）。';
      } else {
        msg += '相对 OLS，可加模型将测试 RMSE 从 ' + testRmseOls.toFixed(3) + ' 降至 ' + testRmseAm.toFixed(3) + '（降幅 ' + gain.toFixed(1) + '%）。';
      }
      const outEl = byId('l8-gam-out');
      outEl.textContent = msg;
      renderMathSafe(outEl);

      // Draw 2-panel SVG (side-by-side on desktop, stacked on mobile)
      const stacked = small.matches;
      const height = stacked ? 390 : 236;
      const { svg, width } = board('l8-gam-plot', '可加模型两个分项平滑效应对比线性回归', height);

      // Center true curves on training sample for fair overlay
      const true1Mean = train.x1.reduce((s, x) => s + trueEffects(mode, x, 0).f1, 0) / n;
      const true2Mean = train.x2.reduce((s, x) => s + trueEffects(mode, 0, x).f2, 0) / n;

      const panels = [
        {
          titleParts: ['分项效应 f', { sub: '1' }, '(x', { sub: '1' }, ')'],
          xs: train.x1,
          presid: train.y.map((yi, i) => yi - alphaHat - f2[i]),
          evalAm: x => sm1.evalAt(x, b1),
          evalOls: x => olsB[1] * (x - meanX1),
          evalTrue: x => trueEffects(mode, x, 0).f1 - true1Mean,
          box: stacked ? { x0: 44, x1: width - 14, y0: 26, y1: 176 } : { x0: 42, x1: 264, y0: 30, y1: 194 }
        },
        {
          titleParts: ['分项效应 f', { sub: '2' }, '(x', { sub: '2' }, ')'],
          xs: train.x2,
          presid: train.y.map((yi, i) => yi - alphaHat - f1[i]),
          evalAm: x => sm2.evalAt(x, b2),
          evalOls: x => olsB[2] * (x - meanX2),
          evalTrue: x => trueEffects(mode, 0, x).f2 - true2Mean,
          box: stacked ? { x0: 44, x1: width - 14, y0: 218, y1: 368 } : { x0: 326, x1: width - 14, y0: 30, y1: 194 }
        }
      ];

      // Shared y-range across both panels
      let yMin = -2.2, yMax = 2.2;
      for (const p of panels) {
        for (const v of p.presid) {
          if (v < yMin) yMin = Math.max(-4.5, v - 0.2);
          if (v > yMax) yMax = Math.min(4.5, v + 0.2);
        }
      }

      // Legend at top right on desktop, or top bar
      if (!stacked) {
        svg.append(svgNode('text', { x: width - 14, y: 17, 'text-anchor': 'end', class: 'tick', 'font-size': 12 }, '实线：可加模型　虚线：真实效应　点划线：OLS'));
      }

      for (const p of panels) {
        const { x0, x1, y0, y1 } = p.box;
        const xAt = x => x0 + ((x + 2) / 4) * (x1 - x0);
        const yAt = y => y1 - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * (y1 - y0);

        svg.append(svgRichText({ x: x0, y: y0 - 11, class: 'axis-title', 'font-size': 13 }, p.titleParts));
        svg.append(svgNode('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: gridInk, 'stroke-width': 1 }));
        svg.append(svgNode('line', { x1: x0, y1: yAt(0), x2: x1, y2: yAt(0), class: 'plot-grid' }));

        // Partial residual dots
        for (let i = 0; i < n; i++) {
          svg.append(svgNode('circle', {
            cx: xAt(p.xs[i]).toFixed(1),
            cy: yAt(p.presid[i]).toFixed(1),
            r: 2.3,
            fill: mutedInk,
            opacity: 0.38
          }));
        }

        // True curve (ochre dashed)
        const gridN = 64;
        let dTrue = '', dAm = '', dOls = '';
        for (let g = 0; g <= gridN; g++) {
          const x = -2 + (4 * g) / gridN;
          const cmd = g === 0 ? 'M ' : 'L ';
          dTrue += cmd + xAt(x).toFixed(1) + ' ' + yAt(p.evalTrue(x)).toFixed(1) + ' ';
          dAm += cmd + xAt(x).toFixed(1) + ' ' + yAt(p.evalAm(x)).toFixed(1) + ' ';
          dOls += cmd + xAt(x).toFixed(1) + ' ' + yAt(p.evalOls(x)).toFixed(1) + ' ';
        }
        svg.append(svgNode('path', { d: dOls, fill: 'none', stroke: mutedInk, 'stroke-width': 1.5, 'stroke-dasharray': '2 3' }));
        svg.append(svgNode('path', { d: dTrue, fill: 'none', stroke: refInk, 'stroke-width': 1.8, 'stroke-dasharray': '5 3' }));
        svg.append(svgNode('path', { d: dAm, fill: 'none', stroke: dataInk, 'stroke-width': 2.5 }));

        // Ticks
        for (const tx of [-2, -1, 0, 1, 2]) {
          svg.append(svgNode('text', { x: xAt(tx).toFixed(1), y: y1 + 15, 'text-anchor': 'middle', class: 'tick', 'font-size': 11.5 }, String(tx)));
        }
        for (const ty of [Math.ceil(yMin), 0, Math.floor(yMax)]) {
          svg.append(svgNode('text', { x: x0 - 6, y: (yAt(ty) + 4).toFixed(1), 'text-anchor': 'end', class: 'tick', 'font-size': 11.5 }, String(ty)));
        }
      }
      if (stacked) {
        svg.append(svgNode('text', { x: width / 2, y: height - 4, 'text-anchor': 'middle', class: 'tick', 'font-size': 11.5 }, '实线：可加模型　虚线：真实效应　点划线：OLS'));
      }
    }

    window.courseLabParams['lab8-gam'] = () => ({
      MODE: modeEl.value,
      LAMBDA: Number(Math.pow(10, Number(lamEl.value)).toFixed(3)),
      NOISE: Number(noiseEl.value),
      INTERACTION: Number(interEl.value),
      SEED: seed
    });

    for (const el of [modeEl, lamEl, noiseEl, interEl]) el.addEventListener('input', renderGamLab);
    redrawBtn.addEventListener('click', () => { seed += 73; renderGamLab(); });
    small.addEventListener('change', renderGamLab);
    renderGamLab();
  }

  // ==================== Lab 2: kNN vs Soft-Margin / RBF SVM ====================
  if (byId('lab8-knn-svm')) {
    const dataEl = byId('l8-clf-data');
    const modelEl = byId('l8-clf-model');
    const kEl = byId('l8-clf-k');
    const metricEl = byId('l8-clf-metric');
    const cEl = byId('l8-clf-c');
    const gammaEl = byId('l8-clf-gamma');
    const redrawBtn = byId('l8-clf-redraw');
    let seed = 20260802;

    function genClfData(kind, s) {
      const rng = mulberry32(s);
      const make = (nHalf, withOutliers) => {
        const pts = [];
        for (let i = 0; i < nHalf; i++) {
          if (kind === 'moons') {
            const t1 = Math.PI * (i + rng()) / nHalf;
            pts.push({ x1: Math.cos(t1) - 0.45 + 0.16 * randNorm(rng), x2: Math.sin(t1) - 0.15 + 0.16 * randNorm(rng), y: 1 });
            const t2 = Math.PI * (i + rng()) / nHalf;
            pts.push({ x1: 1.0 - Math.cos(t2) - 0.45 + 0.16 * randNorm(rng), x2: 0.45 - Math.sin(t2) - 0.15 + 0.16 * randNorm(rng), y: -1 });
          } else if (kind === 'linear_noisy') {
            pts.push({ x1: -0.75 + 0.55 * randNorm(rng), x2: 0.65 + 0.55 * randNorm(rng), y: 1 });
            pts.push({ x1: 0.75 + 0.55 * randNorm(rng), x2: -0.65 + 0.55 * randNorm(rng), y: -1 });
          } else {
            const r1 = 0.55 * Math.sqrt(rng()), a1 = 2 * Math.PI * rng();
            pts.push({ x1: r1 * Math.cos(a1) + 0.10 * randNorm(rng), x2: r1 * Math.sin(a1) + 0.10 * randNorm(rng), y: 1 });
            const r2 = 1.05 + 0.42 * rng(), a2 = 2 * Math.PI * rng();
            pts.push({ x1: r2 * Math.cos(a2) + 0.10 * randNorm(rng), x2: r2 * Math.sin(a2) + 0.10 * randNorm(rng), y: -1 });
          }
        }
        if (withOutliers && kind === 'moons' && pts.length >= 6) {
          pts[2].y = -pts[2].y;
          pts[5].y = -pts[5].y;
        }
        return pts;
      };
      return { train: make(24, true), test: make(60, false) };
    }

    function kernelVal(a, b, type, gamma) {
      if (type === 'linear') return a.x1 * b.x1 + a.x2 * b.x2;
      const d1 = a.x1 - b.x1, d2 = a.x2 - b.x2;
      return Math.exp(-gamma * (d1 * d1 + d2 * d2));
    }

    // Simplified Platt SMO solver (Algorithm 8–4)
    function trainSmo(train, C, kernelType, gamma) {
      const n = train.length;
      const Kmat = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => kernelVal(train[i], train[j], kernelType, gamma))
      );
      const alpha = new Float64Array(n);
      const y = train.map(p => p.y);
      let b = 0;
      const tol = 1e-3, eps = 1e-4;
      const rng = mulberry32(9911);

      function scoreIdx(idx) {
        let s = b;
        for (let i = 0; i < n; i++) if (alpha[i] > 0) s += alpha[i] * y[i] * Kmat[i][idx];
        return s;
      }

      let passes = 0;
      const maxPasses = 18;
      let iter = 0;
      while (passes < maxPasses && iter < 450) {
        iter++;
        let changed = 0;
        for (let i = 0; i < n; i++) {
          const Ei = scoreIdx(i) - y[i];
          if ((y[i] * Ei < -tol && alpha[i] < C) || (y[i] * Ei > tol && alpha[i] > 0)) {
            // Pick j maximizing |Ei - Ej| (with occasional random fallback)
            let j = Math.floor(rng() * (n - 1));
            if (j >= i) j++;
            if (iter % 2 === 1) {
              let bestDiff = -1;
              for (let cand = 0; cand < n; cand++) {
                if (cand === i) continue;
                const d = Math.abs(Ei - (scoreIdx(cand) - y[cand]));
                if (d > bestDiff) { bestDiff = d; j = cand; }
              }
            }
            const Ej = scoreIdx(j) - y[j];
            const aiOld = alpha[i], ajOld = alpha[j];
            let L, H;
            if (y[i] !== y[j]) {
              L = Math.max(0, ajOld - aiOld);
              H = Math.min(C, C + ajOld - aiOld);
            } else {
              L = Math.max(0, aiOld + ajOld - C);
              H = Math.min(C, aiOld + ajOld);
            }
            if (L === H) continue;
            const eta = 2 * Kmat[i][j] - Kmat[i][i] - Kmat[j][j];
            if (eta >= -1e-12) continue;
            let ajNew = ajOld - (y[j] * (Ei - Ej)) / eta;
            if (ajNew > H) ajNew = H;
            else if (ajNew < L) ajNew = L;
            if (Math.abs(ajNew - ajOld) < eps) continue;
            const aiNew = aiOld + y[i] * y[j] * (ajOld - ajNew);
            const b1 = b - Ei - y[i] * (aiNew - aiOld) * Kmat[i][i] - y[j] * (ajNew - ajOld) * Kmat[i][j];
            const b2 = b - Ej - y[i] * (aiNew - aiOld) * Kmat[i][j] - y[j] * (ajNew - ajOld) * Kmat[j][j];
            if (aiNew > 0 && aiNew < C) b = b1;
            else if (ajNew > 0 && ajNew < C) b = b2;
            else b = 0.5 * (b1 + b2);
            alpha[i] = aiNew;
            alpha[j] = ajNew;
            changed++;
          }
        }
        passes = changed === 0 ? passes + 1 : 0;
      }

      const svIndices = [];
      let marginViol = 0;
      for (let i = 0; i < n; i++) {
        if (alpha[i] > 1e-3) svIndices.push(i);
        if (y[i] * scoreIdx(i) < 1 - 1e-2) marginViol++;
      }

      function decision(pt) {
        let s = b;
        for (const i of svIndices) s += alpha[i] * y[i] * kernelVal(train[i], pt, kernelType, gamma);
        return s;
      }

      return { alpha, b, svIndices, marginViol, decision };
    }

    function knnDecision(train, pt, k, metric) {
      const dists = train.map(p => ({
        d: metric === 'l1' ? Math.abs(p.x1 - pt.x1) + Math.abs(p.x2 - pt.x2) : Math.hypot(p.x1 - pt.x1, p.x2 - pt.x2),
        y: p.y
      }));
      dists.sort((a, b) => a.d - b.d);
      let s = 0;
      for (let i = 0; i < k; i++) s += dists[i].y;
      return s / k; // in [-1, 1], boundary at 0
    }

    // Marching squares segment extractor for level iso on 2D grid vals[gy][gx]
    function contourPaths(vals, level, xAtGrid, yAtGrid) {
      const ny = vals.length - 1, nx = vals[0].length - 1;
      const segs = [];
      const interp = (a, b, va, vb) => {
        const denom = vb - va;
        const t = Math.abs(denom) < 1e-12 ? 0.5 : (level - va) / denom;
        return a + Math.max(0, Math.min(1, t)) * (b - a);
      };
      for (let r = 0; r < ny; r++) {
        for (let c = 0; c < nx; c++) {
          const v0 = vals[r][c], v1 = vals[r][c + 1], v2 = vals[r + 1][c + 1], v3 = vals[r + 1][c];
          const xL = xAtGrid(c), xR = xAtGrid(c + 1), yT = yAtGrid(r), yB = yAtGrid(r + 1);
          const pts = [];
          if ((v0 < level) !== (v1 < level)) pts.push([interp(xL, xR, v0, v1), yT]);
          if ((v1 < level) !== (v2 < level)) pts.push([xR, interp(yT, yB, v1, v2)]);
          if ((v2 < level) !== (v3 < level)) pts.push([interp(xR, xL, v2, v3), yB]);
          if ((v3 < level) !== (v0 < level)) pts.push([xL, interp(yB, yT, v3, v0)]);
          if (pts.length === 2) {
            segs.push('M ' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1) + ' L ' + pts[1][0].toFixed(1) + ' ' + pts[1][1].toFixed(1));
          } else if (pts.length === 4) {
            segs.push('M ' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1) + ' L ' + pts[1][0].toFixed(1) + ' ' + pts[1][1].toFixed(1));
            segs.push('M ' + pts[2][0].toFixed(1) + ' ' + pts[2][1].toFixed(1) + ' L ' + pts[3][0].toFixed(1) + ' ' + pts[3][1].toFixed(1));
          }
        }
      }
      return segs.join(' ');
    }

    function renderClfLab() {
      const kind = dataEl.value;
      const model = modelEl.value;
      const k = Number(kEl.value);
      const metric = metricEl.value;
      const C = Number(Math.pow(10, Number(cEl.value)).toFixed(2));
      const gamma = Number(Math.pow(10, Number(gammaEl.value)).toFixed(2));

      byId('l8-clf-k-val').value = String(k);
      byId('l8-clf-c-val').value = C >= 10 ? C.toFixed(0) : C.toFixed(2);
      byId('l8-clf-gamma-val').value = gamma.toFixed(2);

      // Enable/disable irrelevant controls visually
      kEl.disabled = model !== 'knn';
      metricEl.disabled = model !== 'knn';
      cEl.disabled = model === 'knn';
      gammaEl.disabled = model !== 'svm_rbf';

      const { train, test } = genClfData(kind, seed);
      let scorer, svSet = new Set(), svCount = 0, marginViol = 0;

      if (model === 'knn') {
        scorer = pt => knnDecision(train, pt, k, metric);
      } else {
        const svm = trainSmo(train, C, model === 'svm_linear' ? 'linear' : 'rbf', gamma);
        scorer = svm.decision;
        svSet = new Set(svm.svIndices);
        svCount = svm.svIndices.length;
        marginViol = svm.marginViol;
      }

      const acc = arr => arr.filter(p => (scorer(p) >= 0 ? 1 : -1) === p.y).length / arr.length;
      const trAcc = acc(train), teAcc = acc(test);

      // Also compare with baseline partner model in the summary table
      const altKnn = pt => knnDecision(train, pt, k, metric);
      const altRbf = trainSmo(train, C, 'rbf', gamma);
      const altLin = trainSmo(train, C, 'linear', gamma);
      const tbody = byId('l8-clf-table');
      tbody.replaceChildren();
      addRow(tbody, [
        'kNN（\\(k=' + k + '\\)，' + (metric === 'l1' ? 'Manhattan \\(L_1\\)' : 'Euclid \\(L_2\\)') + '）' + (model === 'knn' ? ' ★' : ''),
        (train.filter(p => (altKnn(p) >= 0 ? 1 : -1) === p.y).length / train.length * 100).toFixed(1) + '%',
        (test.filter(p => (altKnn(p) >= 0 ? 1 : -1) === p.y).length / test.length * 100).toFixed(1) + '%',
        '无显式参数（惰性学习）'
      ]);
      addRow(tbody, [
        '线性软间隔 SVM（\\(C=' + C + '\\)）' + (model === 'svm_linear' ? ' ★' : ''),
        (train.filter(p => (altLin.decision(p) >= 0 ? 1 : -1) === p.y).length / train.length * 100).toFixed(1) + '%',
        (test.filter(p => (altLin.decision(p) >= 0 ? 1 : -1) === p.y).length / test.length * 100).toFixed(1) + '%',
        altLin.svIndices.length + ' 个支持向量（间隔内/错分 ' + altLin.marginViol + '）'
      ]);
      addRow(tbody, [
        'RBF 核 SVM（\\(C=' + C + ',\\,\\gamma=' + gamma + '\\)）' + (model === 'svm_rbf' ? ' ★' : ''),
        (train.filter(p => (altRbf.decision(p) >= 0 ? 1 : -1) === p.y).length / train.length * 100).toFixed(1) + '%',
        (test.filter(p => (altRbf.decision(p) >= 0 ? 1 : -1) === p.y).length / test.length * 100).toFixed(1) + '%',
        altRbf.svIndices.length + ' 个支持向量（间隔内/错分 ' + altRbf.marginViol + '）'
      ]);
      renderMathSafe(tbody);

      let msg = '';
      if (model === 'knn') {
        msg = '当前展示 kNN（\\(k = ' + k + '\\)，' + (metric === 'l1' ? 'Manhattan 距离' : 'Euclid 距离') + '）：训练准确率 ' +
          (trAcc * 100).toFixed(1) + '%，测试准确率 ' + (teAcc * 100).toFixed(1) + '%。' +
          (k <= 3 ? '较小 \\(k\\) 值紧紧贴合局部噪声点，容易出现孤岛状过拟合边界。' : (k >= 17 ? '较大 \\(k\\) 值使边界高度平滑，但可能抹平弯曲细节。' : '中等 \\(k\\) 值在抑制错标噪声与保留弯折结构间取得折中。'));
      } else {
        msg = '当前展示 ' + (model === 'svm_linear' ? '线性软间隔' : 'Gauss 核') + ' SVM（\\(C = ' + C + (model === 'svm_rbf' ? ',\\,\\gamma = ' + gamma : '') +
          '\\)）：支持向量 ' + svCount + ' / ' + train.length + ' 个，训练准确率 ' + (trAcc * 100).toFixed(1) + '%，测试准确率 ' + (teAcc * 100).toFixed(1) + '%。' +
          (kind === 'circles' && model === 'svm_linear' ? '同心圆数据在原空间线性不可分，线性超平面准确率接近随机猜测；切换为 RBF 核即可圈出闭合边界。' : '外圈高亮的样本即 \\(\\alpha_i > 0\\) 的支持向量，虚线为 \\(f(\\mathbf{x}) = \\pm 1\\) 间隔边界。');
      }
      const outEl = byId('l8-clf-out');
      outEl.textContent = msg;
      renderMathSafe(outEl);

      // Render 2D decision plot
      const height = small.matches ? 260 : 284;
      const { svg, width } = board('l8-clf-plot', '二维非参数分类决策边界与支持向量', height);
      const x0 = 42, x1 = width - 16, y0 = 28, y1 = height - 30;
      const dom = 2.05;
      const xAt = v => x0 + ((v + dom) / (2 * dom)) * (x1 - x0);
      const yAt = v => y1 - ((v + dom) / (2 * dom)) * (y1 - y0);

      svg.append(svgNode('text', { x: x0, y: 17, class: 'axis-title', 'font-size': 13 },
        model === 'knn' ? 'kNN 决策边界（k=' + k + '）' : (model === 'svm_linear' ? '线性软间隔 SVM（实线 f=0，虚线 f=±1）' : 'RBF 核 SVM（实线 f=0，虚线 f=±1）')));
      if (!small.matches) {
        svg.append(svgNode('text', { x: x1, y: 17, 'text-anchor': 'end', class: 'tick', 'font-size': 12 }, '● +1 类　■ −1 类　○ 支持向量'));
      }

      // Decision region background grid
      const nx = 34, ny = 24;
      const cellW = (x1 - x0) / nx, cellH = (y1 - y0) / ny;
      const gridVals = Array.from({ length: ny + 1 }, () => new Array(nx + 1).fill(0));
      for (let r = 0; r <= ny; r++) {
        const yv = dom - (r / ny) * (2 * dom);
        for (let c = 0; c <= nx; c++) {
          const xv = -dom + (c / nx) * (2 * dom);
          gridVals[r][c] = scorer({ x1: xv, x2: yv });
        }
      }
      for (let r = 0; r < ny; r++) {
        for (let c = 0; c < nx; c++) {
          const v = 0.25 * (gridVals[r][c] + gridVals[r][c + 1] + gridVals[r + 1][c] + gridVals[r + 1][c + 1]);
          svg.append(svgNode('rect', {
            x: (x0 + c * cellW).toFixed(1),
            y: (y0 + r * cellH).toFixed(1),
            width: (cellW + 0.4).toFixed(1),
            height: (cellH + 0.4).toFixed(1),
            fill: v >= 0 ? tintFill : tieFill,
            opacity: v >= 0 ? 0.55 : 0.45
          }));
        }
      }

      // Contours
      const xAtG = c => x0 + (c / nx) * (x1 - x0);
      const yAtG = r => y0 + (r / ny) * (y1 - y0);
      if (model !== 'knn') {
        const mPos = contourPaths(gridVals, 1.0, xAtG, yAtG);
        const mNeg = contourPaths(gridVals, -1.0, xAtG, yAtG);
        if (mPos) svg.append(svgNode('path', { d: mPos, fill: 'none', stroke: dataInk, 'stroke-width': 1.2, 'stroke-dasharray': '4 3', opacity: 0.85 }));
        if (mNeg) svg.append(svgNode('path', { d: mNeg, fill: 'none', stroke: refInk, 'stroke-width': 1.2, 'stroke-dasharray': '4 3', opacity: 0.85 }));
      }
      const boundary = contourPaths(gridVals, 0.0, xAtG, yAtG);
      if (boundary) svg.append(svgNode('path', { d: boundary, fill: 'none', stroke: 'var(--plot-text, #293f3a)', 'stroke-width': 2.1 }));

      // Frame & ticks
      svg.append(svgNode('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: mutedInk, 'stroke-width': 1 }));
      for (const tv of [-2, -1, 0, 1, 2]) {
        svg.append(svgNode('text', { x: xAt(tv).toFixed(1), y: y1 + 16, 'text-anchor': 'middle', class: 'tick', 'font-size': 11.5 }, String(tv)));
        svg.append(svgNode('text', { x: x0 - 6, y: (yAt(tv) + 4).toFixed(1), 'text-anchor': 'end', class: 'tick', 'font-size': 11.5 }, String(tv)));
      }

      // Points & SV rings
      train.forEach((p, idx) => {
        const cx = xAt(Math.max(-dom + 0.05, Math.min(dom - 0.05, p.x1)));
        const cy = yAt(Math.max(-dom + 0.05, Math.min(dom - 0.05, p.x2)));
        if (svSet.has(idx)) {
          svg.append(svgNode('circle', { cx: cx.toFixed(1), cy: cy.toFixed(1), r: 6.4, fill: 'none', stroke: 'var(--plot-text, #293f3a)', 'stroke-width': 1.3 }));
        }
        if (p.y === 1) {
          svg.append(svgNode('circle', { cx: cx.toFixed(1), cy: cy.toFixed(1), r: 3.6, fill: dataInk, stroke: paperInk, 'stroke-width': 0.8 }));
        } else {
          svg.append(svgNode('rect', { x: (cx - 3.2).toFixed(1), y: (cy - 3.2).toFixed(1), width: 6.4, height: 6.4, fill: refInk, stroke: paperInk, 'stroke-width': 0.8 }));
        }
      });
    }

    window.courseLabParams['lab8-knn-svm'] = () => ({
      DATASET: dataEl.value,
      MODEL: modelEl.value,
      K: Number(kEl.value),
      METRIC: metricEl.value,
      C_VAL: Number(Math.pow(10, Number(cEl.value)).toFixed(2)),
      GAMMA: Number(Math.pow(10, Number(gammaEl.value)).toFixed(2)),
      SEED: seed
    });

    for (const el of [dataEl, modelEl, kEl, metricEl, cEl, gammaEl]) el.addEventListener('input', renderClfLab);
    redrawBtn.addEventListener('click', () => { seed += 101; renderClfLab(); });
    small.addEventListener('change', renderClfLab);
    renderClfLab();
  }
})();
