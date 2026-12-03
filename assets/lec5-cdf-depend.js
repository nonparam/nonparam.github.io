(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const tintFill = 'var(--plot-tint, #daeacb)';

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgTextParts(attrs, parts) {
    const node = svgNode('text', attrs);
    for (const part of parts) {
      if (typeof part === 'string') {
        node.append(document.createTextNode(part));
      } else {
        node.append(svgNode('tspan', {
          'baseline-shift': part.sup ? 'super' : 'sub',
          'font-size': '75%'
        }, part.sup || part.sub));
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

  function renderMathSafe(el) {
    if (typeof window.renderCourseMath === 'function') {
      window.renderCourseMath(el);
    }
  }

  // Deterministic PRNG (Mulberry32) + Box-Muller normal generator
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
  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }
  function normCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
  function ksApproxP(d, n) {
    if (d <= 0) return 1;
    const en = Math.sqrt(n);
    const lam = (en + 0.12 + 0.11 / en) * d;
    let sum = 0;
    for (let k = 1; k <= 100; k++) {
      const term = 2 * (k % 2 === 1 ? 1 : -1) * Math.exp(-2 * k * k * lam * lam);
      sum += term;
      if (Math.abs(term) < 1e-12) break;
    }
    return Math.min(1, Math.max(0, sum));
  }

  // ==================== Lab 3: Goodness-of-fit (KS vs CvM vs Anderson-Darling) ====================
  if (byId('lab5-cdf')) {
    const distEl = byId('l5-cdf-dist');
    const nEl = byId('l5-cdf-n');
    const redrawBtn = byId('l5-cdf-redraw');
    let seed = 2026;
    let currentSample = [];

    function generateCdfSample() {
      const n = Number(nEl.value);
      const kind = distEl.value;
      const rng = makeRng(seed);
      const arr = [];
      for (let i = 0; i < n; i++) {
        let x;
        if (kind === 'norm') {
          x = randNormal(rng);
        } else if (kind === 'shift') {
          x = randNormal(rng) + 0.55;
        } else if (kind === 'scale') {
          x = randNormal(rng) * 1.65;
        } else if (kind === 't3') {
          const z = randNormal(rng);
          const g = randNormal(rng) ** 2 + randNormal(rng) ** 2 + randNormal(rng) ** 2;
          x = z / Math.sqrt(g / 3);
        } else {
          // bimodal 0.5 N(-1.2, 0.55^2) + 0.5 N(1.2, 0.55^2)
          x = (rng() < 0.5 ? -1.2 : 1.2) + 0.55 * randNormal(rng);
        }
        arr.push(Number(x.toFixed(4)));
      }
      currentSample = arr;
    }

    function renderCdfLab() {
      const n = Number(nEl.value);
      byId('l5-cdf-n-val').value = n;
      const sorted = currentSample.slice().sort((a, b) => a - b);
      const u = sorted.map(x => Math.min(1 - 1e-12, Math.max(1e-12, normCdf(x))));

      // KS statistic (checking both left and right ECDF limits)
      let ks = 0, ksX = sorted[0], ksF0 = u[0], ksFn = 0;
      for (let i = 0; i < n; i++) {
        const leftGap = Math.abs(i / n - u[i]);
        const rightGap = Math.abs((i + 1) / n - u[i]);
        if (leftGap > ks) { ks = leftGap; ksX = sorted[i]; ksF0 = u[i]; ksFn = i / n; }
        if (rightGap > ks) { ks = rightGap; ksX = sorted[i]; ksF0 = u[i]; ksFn = (i + 1) / n; }
      }
      const pKS = ksApproxP(ks, n);

      // Cramér-von Mises ω²_n
      let cvm = 1 / (12 * n);
      for (let i = 0; i < n; i++) {
        cvm += (u[i] - (2 * i + 1) / (2 * n)) ** 2;
      }
      // Asymptotic 5% critical value of CvM is 0.4614, 1% is 0.7435
      const cvmDecision = cvm > 0.4614 ? '超过 5% 临界值 (0.4614)' : '未超 5% 临界值 (0.4614)';

      // Anderson-Darling A²_n
      let adSum = 0;
      for (let i = 0; i < n; i++) {
        adSum += (2 * i + 1) * (Math.log(u[i]) + Math.log(1 - u[n - 1 - i]));
      }
      const ad = -n - adSum / n;
      // Asymptotic 5% critical value of known-parameter AD is 2.492, 1% is 3.857
      const adDecision = ad > 2.492 ? '超过 5% 临界值 (2.492)' : '未超 5% 临界值 (2.492)';

      const tbody = byId('l5-cdf-table');
      tbody.replaceChildren();
      addRow(tbody, ['Kolmogorov–Smirnov', '\\(D_n = ' + ks.toFixed(4) + '\\)', '最大纵向差（在 \\(x = ' + ksX.toFixed(2) + '\\) 处）', '近似 \\(p = ' + pKS.toFixed(4) + '\\)']);
      addRow(tbody, ['Cramér–von Mises', '\\(\\omega_n^2 = ' + cvm.toFixed(4) + '\\)', '全轴等权平方积分', cvmDecision]);
      addRow(tbody, ['Anderson–Darling', '\\(A_n^2 = ' + ad.toFixed(4) + '\\)', '尾部权重 \\([F_0(1-F_0)]^{-1}\\)', adDecision]);
      renderMathSafe(tbody);

      const info = '检验当前 n = ' + n + ' 个观测是否来自标准正态 N(0,1)。KS 最大纵向差在 x = ' + ksX.toFixed(2) +
        ' 处达到 ' + ks.toFixed(4) + '；CvM 累积平方差 ωₙ² = ' + cvm.toFixed(4) + '；尾部加权 AD 统计量 Aₙ² = ' + ad.toFixed(4) + '。';
      const cdfOut = byId('l5-cdf-out');
      cdfOut.textContent = '检验当前 \\(n = ' + n + '\\) 个观测是否来自标准正态 \\(N(0,1)\\)。KS 最大纵向差在 \\(x = ' + ksX.toFixed(2) +
        '\\) 处达到 \\(' + ks.toFixed(4) + '\\)；CvM 累积平方差 \\(\\omega_n^2 = ' + cvm.toFixed(4) + '\\)；尾部加权 AD 统计量 \\(A_n^2 = ' + ad.toFixed(4) + '\\)。';
      renderMathSafe(cdfOut);

      const { svg, width } = board('l5-cdf-plot', '经验分布函数与标准正态分布函数对比。' + info, 212);
      const left = 44, right = width - 18, top = 32, bottom = 166;
      const xMin = -3.8, xMax = 3.8;
      const clampX = x => Math.max(xMin, Math.min(xMax, x));
      const xAt = x => left + ((clampX(x) - xMin) / (xMax - xMin)) * (right - left);
      const yAt = y => bottom - y * (bottom - top);

      svg.append(svgTextParts({ x: 8, y: 19, class: 'axis-title' }, ['经验分布 F̂', { sub: 'n' }, '(x) 与参照 Φ(x)']));
      svg.append(svgTextParts({ x: width - 8, y: 19, 'text-anchor': 'end', class: 'reference-label' }, ['赭色竖线：最大差 D', { sub: 'n' }]));
      svg.append(svgNode('path', { d: 'M ' + left + ' ' + top + ' V ' + bottom + ' H ' + right, fill: 'none', class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: yAt(0.5), x2: right, y2: yAt(0.5), class: 'plot-grid' }));
      svg.append(svgNode('line', { x1: left, y1: yAt(1), x2: right, y2: yAt(1), class: 'plot-grid' }));
      for (const yv of [0, 0.5, 1]) {
        svg.append(svgNode('text', { x: left - 6, y: yAt(yv) + 4, 'text-anchor': 'end', class: 'tick' }, yv));
      }
      for (const xv of [-3, -1.5, 0, 1.5, 3]) {
        const px = xAt(xv);
        svg.append(svgNode('line', { x1: px, y1: bottom, x2: px, y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: px, y: bottom + 18, 'text-anchor': 'middle', class: 'tick' }, xv));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: 204, 'text-anchor': 'middle', class: 'axis-title' }, '观测值 x'));

      // Shaded area between ECDF and Phi(x)
      const gridN = 90;
      const topPts = [], botPts = [];
      let ptr = 0;
      for (let g = 0; g <= gridN; g++) {
        const xv = xMin + (g / gridN) * (xMax - xMin);
        while (ptr < n && sorted[ptr] <= xv) ptr++;
        const fn = ptr / n, f0 = normCdf(xv);
        topPts.push(xAt(xv).toFixed(1) + ',' + yAt(Math.max(fn, f0)).toFixed(1));
        botPts.push(xAt(xv).toFixed(1) + ',' + yAt(Math.min(fn, f0)).toFixed(1));
      }
      svg.append(svgNode('polygon', { points: topPts.concat(botPts.reverse()).join(' '), fill: tintFill, opacity: 0.55 }));

      // Theoretical N(0,1) curve
      const curvePts = [];
      for (let g = 0; g <= 100; g++) {
        const xv = xMin + (g / 100) * (xMax - xMin);
        curvePts.push(xAt(xv).toFixed(1) + ',' + yAt(normCdf(xv)).toFixed(1));
      }
      svg.append(svgNode('polyline', { points: curvePts.join(' '), fill: 'none', stroke: 'var(--plot-axis)', 'stroke-width': 1.9, 'stroke-dasharray': '5 3' }));

      // ECDF step path
      let dPath = 'M ' + left + ' ' + yAt(0);
      for (let i = 0; i < n; i++) {
        const px = xAt(sorted[i]);
        dPath += ' H ' + px.toFixed(1) + ' V ' + yAt((i + 1) / n).toFixed(1);
      }
      dPath += ' H ' + right;
      svg.append(svgNode('path', { d: dPath, fill: 'none', stroke: dataInk, 'stroke-width': 2.2 }));

      // KS gap arrow
      const kx = xAt(ksX);
      svg.append(svgNode('line', { x1: kx, y1: yAt(ksFn), x2: kx, y2: yAt(ksF0), stroke: refInk, 'stroke-width': 2.6 }));
      svg.append(svgNode('circle', { cx: kx, cy: yAt(ksFn), r: 3.8, fill: refInk }));
      svg.append(svgNode('circle', { cx: kx, cy: yAt(ksF0), r: 3.8, fill: refInk }));
    }

    distEl.addEventListener('change', () => { generateCdfSample(); renderCdfLab(); });
    nEl.addEventListener('input', () => { generateCdfSample(); renderCdfLab(); });
    redrawBtn.addEventListener('click', () => { seed += 1; generateCdfSample(); renderCdfLab(); });
    small.addEventListener('change', renderCdfLab);
    window.courseLabParams['lab5-cdf'] = () => ({ SAMPLE: currentSample });
    generateCdfSample();
    renderCdfLab();
  }

  // ==================== Lab 4: Dependence Explorer (Pearson vs dCor vs Chatterjee) ====================
  if (byId('lab5-depend')) {
    const modeEl = byId('l5-dep-mode');
    const nEl = byId('l5-dep-n');
    const noiseEl = byId('l5-dep-noise');
    const redrawBtn = byId('l5-dep-redraw');
    let seed = 505;
    let curX = [], curY = [];

    function pearson(x, y) {
      const n = x.length;
      const mx = x.reduce((s, v) => s + v, 0) / n;
      const my = y.reduce((s, v) => s + v, 0) / n;
      let num = 0, dx = 0, dy = 0;
      for (let i = 0; i < n; i++) {
        const a = x[i] - mx, b = y[i] - my;
        num += a * b; dx += a * a; dy += b * b;
      }
      return (dx > 0 && dy > 0) ? num / Math.sqrt(dx * dy) : 0;
    }

    function doubleCenterDist(arr) {
      const n = arr.length;
      const row = new Float64Array(n);
      const D = new Float64Array(n * n);
      let grand = 0;
      for (let i = 0; i < n; i++) {
        let rs = 0;
        for (let j = 0; j < n; j++) {
          const d = Math.abs(arr[i] - arr[j]);
          D[i * n + j] = d;
          rs += d;
        }
        row[i] = rs / n;
        grand += rs;
      }
      grand /= (n * n);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          D[i * n + j] = D[i * n + j] - row[i] - row[j] + grand;
        }
      }
      return D;
    }

    function dCorAndPerm(x, y, permSeed) {
      const n = x.length;
      const A = doubleCenterDist(x);
      const B = doubleCenterDist(y);
      let vXY = 0, vX = 0, vY = 0;
      for (let k = 0; k < n * n; k++) {
        vXY += A[k] * B[k];
        vX += A[k] * A[k];
        vY += B[k] * B[k];
      }
      vXY /= (n * n); vX /= (n * n); vY /= (n * n);
      const r = (vX > 0 && vY > 0) ? Math.sqrt(Math.max(0, vXY) / Math.sqrt(vX * vY)) : 0;

      // Fast permutation test (B = 199) reusing centered matrices A, B!
      const rng = makeRng(permSeed);
      const idx = Array.from({ length: n }, (_, i) => i);
      const Bperm = 199;
      let hits = 0;
      for (let b = 0; b < Bperm; b++) {
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
        }
        let s = 0;
        for (let i = 0; i < n; i++) {
          const rowA = i * n, rowB = idx[i] * n;
          for (let j = 0; j < n; j++) s += A[rowA + j] * B[rowB + idx[j]];
        }
        if (s / (n * n) >= vXY - 1e-12) hits++;
      }
      return { dcor: r, dcov2: vXY, pPerm: (1 + hits) / (1 + Bperm) };
    }

    function chatterjeeXi(x, y) {
      const n = x.length;
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => x[a] - x[b]);
      const yOrd = order.map(i => y[i]);
      const ySorted = yOrd.slice().sort((a, b) => a - b);
      // R_i = #{j: Y_j <= Y_(i)}, L_i = #{j: Y_j >= Y_(i)}
      const R = Array(n), L = Array(n);
      for (let i = 0; i < n; i++) {
        const val = yOrd[i];
        // upper bound for <= val
        let lo = 0, hi = n;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (ySorted[mid] <= val) lo = mid + 1; else hi = mid; }
        R[i] = lo;
        // lower bound for >= val
        let lo2 = 0, hi2 = n;
        while (lo2 < hi2) { const mid = (lo2 + hi2) >> 1; if (ySorted[mid] < val) lo2 = mid + 1; else hi2 = mid; }
        L[i] = n - lo2;
      }
      let num = 0, den = 0;
      for (let i = 0; i < n - 1; i++) num += Math.abs(R[i + 1] - R[i]);
      for (let i = 0; i < n; i++) den += L[i] * (n - L[i]);
      if (den === 0) return 0;
      return 1 - (n * num) / (2 * den);
    }

    function generateDepSample() {
      const n = Number(nEl.value);
      const sigma = Number(noiseEl.value);
      const mode = modeEl.value;
      const rng = makeRng(seed);
      const xs = [], ys = [];
      for (let i = 0; i < n; i++) {
        let x, y;
        if (mode === 'linear') {
          x = (rng() * 2 - 1) * 1.5;
          y = x + sigma * randNormal(rng);
        } else if (mode === 'parabola') {
          x = (rng() * 2 - 1) * 1.5;
          y = x * x - 0.75 + sigma * randNormal(rng);
        } else if (mode === 'sine') {
          x = rng() * 2 - 1;
          y = Math.sin(3 * Math.PI * x) + sigma * randNormal(rng);
        } else if (mode === 'circle') {
          const theta = rng() * 2 * Math.PI;
          x = Math.cos(theta) + sigma * 0.45 * randNormal(rng);
          y = Math.sin(theta) + sigma * 0.45 * randNormal(rng);
        } else {
          x = randNormal(rng);
          y = randNormal(rng);
        }
        xs.push(Number(x.toFixed(4)));
        ys.push(Number(y.toFixed(4)));
      }
      curX = xs; curY = ys;
    }

    function renderDepLab() {
      const n = Number(nEl.value);
      const sigma = Number(noiseEl.value);
      byId('l5-dep-n-val').value = n;
      byId('l5-dep-noise-val').value = sigma.toFixed(2);

      const r = pearson(curX, curY);
      const { dcor, pPerm } = dCorAndPerm(curX, curY, seed + 999);
      const xiXY = chatterjeeXi(curX, curY);
      const xiYX = chatterjeeXi(curY, curX);
      const pXiXY = 1 - normCdf(Math.sqrt(2.5 * n) * xiXY);
      const pXiYX = 1 - normCdf(Math.sqrt(2.5 * n) * xiYX);

      const tbody = byId('l5-dep-table');
      tbody.replaceChildren();
      addRow(tbody, ['Pearson 相关 \\(|r|\\)', Math.abs(r).toFixed(4), '\\(r = ' + r.toFixed(4) + '\\)', '仅捕捉线性单调趋势']);
      addRow(tbody, ['距离相关 \\(\\mathcal{R}_n(X, Y)\\)', dcor.toFixed(4), '置换 \\(p = ' + pPerm.toFixed(4) + '\\)（\\(B=199\\)）', '零当且仅当独立（对称）']);
      addRow(tbody, ['Chatterjee \\(\\xi_n(X, Y)\\)', xiXY.toFixed(4), '渐近右尾 \\(p = ' + pXiXY.toFixed(4) + '\\)', '检验 \\(Y\\) 是否近似为 \\(X\\) 的函数']);
      addRow(tbody, ['Chatterjee \\(\\xi_n(Y, X)\\)', xiYX.toFixed(4), '渐近右尾 \\(p = ' + pXiYX.toFixed(4) + '\\)', '检验 \\(X\\) 是否近似为 \\(Y\\) 的函数']);
      renderMathSafe(tbody);

      const mode = modeEl.value;
      const hint = mode === 'parabola' ? '抛物线 Y = X² 上 Pearson 相关接近零，距离相关显著；且 Y 是 X 的单值函数而 X 对 Y 为双值，故 ξₙ(X,Y) 明显高于 ξₙ(Y,X)。' :
        mode === 'sine' ? '高频正弦振荡下 Pearson 几乎失明，而 Chatterjee 沿 X 排序后相邻 Y 的秩变动很小，ξₙ(X,Y) 保持敏感。' :
        mode === 'circle' ? '圆周上 X 与 Y 强依赖但线性不相关，且互相都不是单值函数，观察距离相关与 Chatterjee 的差异。' :
        mode === 'indep' ? '独立样本下三类指标均接近零，Chatterjee 系数甚至可能出现轻微负值。' :
        '线性关系下三种度量均能检出关联；增大噪声可观察各自衰减速度。';
      const hintTex = mode === 'parabola' ? '抛物线 \\(Y = X^2\\) 上 Pearson 相关接近零，距离相关显著；且 \\(Y\\) 是 \\(X\\) 的单值函数而 \\(X\\) 对 \\(Y\\) 为双值，故 \\(\\xi_n(X,Y)\\) 明显高于 \\(\\xi_n(Y,X)\\)。' :
        mode === 'sine' ? '高频正弦振荡下 Pearson 几乎失明，而 Chatterjee 沿 \\(X\\) 排序后相邻 \\(Y\\) 的秩变动很小，\\(\\xi_n(X,Y)\\) 保持敏感。' :
        mode === 'circle' ? '圆周上 \\(X\\) 与 \\(Y\\) 强依赖但线性不相关，且互相都不是单值函数，观察距离相关与 Chatterjee 的差异。' :
        mode === 'indep' ? '独立样本下三类指标均接近零，Chatterjee 系数甚至可能出现轻微负值。' :
        '线性关系下三种度量均能检出关联；增大噪声可观察各自衰减速度。';
      const depOut = byId('l5-dep-out');
      depOut.textContent = hintTex;
      renderMathSafe(depOut);

      const { svg, width } = board('l5-dep-plot', '散点图与四种相关指标柱状对比。' + hint, 214);
      const split = small.matches ? width : Math.round(width * 0.52);
      // Left: scatter plot
      const pL = 36, pR = (small.matches ? width - 16 : split - 18), pT = 32, pB = 176;
      const xMin = Math.min(...curX), xMax = Math.max(...curX);
      const yMin = Math.min(...curY), yMax = Math.max(...curY);
      const xSpan = Math.max(1e-6, xMax - xMin), ySpan = Math.max(1e-6, yMax - yMin);
      const sx = v => pL + ((v - xMin) / xSpan) * (pR - pL);
      const sy = v => pB - ((v - yMin) / ySpan) * (pB - pT);

      svg.append(svgTextParts({ x: 8, y: 19, class: 'axis-title' }, ['观测散点 (X', { sub: 'i' }, ', Y', { sub: 'i' }, ')']));
      svg.append(svgNode('rect', { x: pL, y: pT, width: pR - pL, height: pB - pT, fill: 'none', class: 'axis-edge' }));
      for (let i = 0; i < n; i++) {
        svg.append(svgNode('circle', { cx: sx(curX[i]), cy: sy(curY[i]), r: 3.1, fill: dataInk, opacity: 0.78 }));
      }
      svg.append(svgNode('text', { x: (pL + pR) / 2, y: 198, 'text-anchor': 'middle', class: 'tick' }, 'X'));
      svg.append(svgNode('text', { x: 14, y: (pT + pB) / 2, 'text-anchor': 'middle', class: 'tick' }, 'Y'));

      if (!small.matches) {
        // Right: metric bars
        const bL = split + 70, bR = width - 46;
        const metrics = [
          { parts: ['|r|'], val: Math.abs(r), color: 'var(--plot-axis)' },
          { parts: ['ℛ', { sub: 'n' }, '(X,Y)'], val: dcor, color: dataInk },
          { parts: ['ξ', { sub: 'n' }, '(X,Y)'], val: Math.max(0, xiXY), raw: xiXY, color: refInk },
          { parts: ['ξ', { sub: 'n' }, '(Y,X)'], val: Math.max(0, xiYX), raw: xiYX, color: refInk }
        ];
        svg.append(svgNode('text', { x: split + 6, y: 19, class: 'axis-title' }, '度量大小（0 至 1）'));
        svg.append(svgNode('line', { x1: bL, y1: pT, x2: bL, y2: pB, class: 'axis-edge' }));
        svg.append(svgNode('line', { x1: bR, y1: pT, x2: bR, y2: pB, class: 'plot-grid' }));
        metrics.forEach((m, idx) => {
          const y = 52 + idx * 34;
          const bw = Math.min(1, m.val) * (bR - bL);
          svg.append(svgTextParts({ x: bL - 8, y: y + 5, 'text-anchor': 'end', class: 'tick' }, m.parts));
          svg.append(svgNode('rect', { x: bL, y: y - 7, width: Math.max(1, bw), height: 14, fill: m.color, opacity: idx === 3 ? 0.62 : 0.9 }));
          const lbl = (m.raw !== undefined ? m.raw : m.val).toFixed(2);
          svg.append(svgNode('text', { x: bL + bw + 6, y: y + 5, class: 'tick' }, lbl));
        });
        svg.append(svgNode('text', { x: bL, y: 196, 'text-anchor': 'middle', class: 'tick' }, '0'));
        svg.append(svgNode('text', { x: bR, y: 196, 'text-anchor': 'middle', class: 'tick' }, '1'));
      }
    }

    modeEl.addEventListener('change', () => { generateDepSample(); renderDepLab(); });
    nEl.addEventListener('input', () => { generateDepSample(); renderDepLab(); });
    noiseEl.addEventListener('input', () => { generateDepSample(); renderDepLab(); });
    redrawBtn.addEventListener('click', () => { seed += 1; generateDepSample(); renderDepLab(); });
    small.addEventListener('change', renderDepLab);
    window.courseLabParams['lab5-depend'] = () => ({ X: curX, Y: curY });
    generateDepSample();
    renderDepLab();
  }
})();
