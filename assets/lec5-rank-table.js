(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const mutedInk = 'var(--plot-axis, #53695f)';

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

  function formatP(p) {
    if (p === null || Number.isNaN(p)) return '—';
    if (p < 1e-4) return p.toExponential(2);
    return p.toFixed(4);
  }

  // Standard normal erf and Acklam rational inverse CDF
  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }
  function normCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
  function normInv(p) {
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const pLow = 0.02425, pHigh = 1 - pLow;
    if (p < pLow) {
      const q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
             ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p <= pHigh) {
      const q = p - 0.5, r = q * q;
      return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
             (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
            ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  function chi2Df1Tail(x) { return x <= 0 ? 1 : Math.max(0, 2 * (1 - normCdf(Math.sqrt(x)))); }
  function chi2Df2Tail(x) { return x <= 0 ? 1 : Math.exp(-0.5 * x); }

  function averageRanks(values) {
    const idx = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = Array(values.length);
    const ties = [];
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1].v === idx[i].v) j++;
      const avg = (i + j) / 2 + 1;
      const count = j - i + 1;
      if (count > 1) ties.push(count);
      for (let k = i; k <= j; k++) ranks[idx[k].i] = avg;
      i = j + 1;
    }
    return { ranks, ties };
  }

  // ==================== Lab 1: Kruskal-Wallis vs van der Waerden vs ANOVA ====================
  if (byId('lab5-rank')) {
    const baseA = [60, 68, 75, 80, 92];
    const baseB = [50, 55, 65, 70, 78, 90];
    const baseC = [85, 88, 95, 97];
    const shiftEl = byId('l5-kw-shift');
    const outlierEl = byId('l5-kw-outlier');
    const resetBtn = byId('l5-kw-reset');

    function getRankGroups() {
      const shift = Number(shiftEl.value);
      const outlier = Number(outlierEl.value);
      const a = baseA.slice();
      a[4] = outlier;
      const b = baseB.slice();
      const c = baseC.map(v => v + shift);
      return { a, b, c, shift, outlier };
    }

    function renderRankLab() {
      const { a, b, c, shift, outlier } = getRankGroups();
      byId('l5-kw-shift-val').value = (shift >= 0 ? '+' : '') + shift;
      byId('l5-kw-outlier-val').value = outlier;

      const all = [...a, ...b, ...c];
      const N = all.length;
      const { ranks, ties } = averageRanks(all);
      const rA = ranks.slice(0, a.length);
      const rB = ranks.slice(a.length, a.length + b.length);
      const rC = ranks.slice(a.length + b.length);

      const mean = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
      const sum = arr => arr.reduce((s, v) => s + v, 0);
      const mRA = mean(rA), mRB = mean(rB), mRC = mean(rC);
      const grandRank = (N + 1) / 2;

      // Kruskal-Wallis H and tie-corrected H_C
      const Hraw = (12 / (N * (N + 1))) * (
        a.length * (mRA - grandRank) ** 2 +
        b.length * (mRB - grandRank) ** 2 +
        c.length * (mRC - grandRank) ** 2
      );
      const tieSum = ties.reduce((s, t) => s + (t ** 3 - t), 0);
      const tieFactor = 1 - tieSum / (N ** 3 - N);
      const H = tieFactor > 0 ? Hraw / tieFactor : 0;
      const pKW = chi2Df2Tail(H);

      // van der Waerden V
      const zScores = ranks.map(r => normInv(r / (N + 1)));
      const zA = zScores.slice(0, a.length);
      const zB = zScores.slice(a.length, a.length + b.length);
      const zC = zScores.slice(a.length + b.length);
      const sumZ2 = zScores.reduce((s, z) => s + z * z, 0);
      const V = sumZ2 > 0 ? ((N - 1) / sumZ2) * (
        a.length * mean(zA) ** 2 + b.length * mean(zB) ** 2 + c.length * mean(zC) ** 2
      ) : 0;
      const pVDW = chi2Df2Tail(V);

      // One-way ANOVA F (df1 = 2, df2 = N - 3 = 12)
      const gMean = mean(all);
      const mA = mean(a), mB = mean(b), mC = mean(c);
      const ssb = a.length * (mA - gMean) ** 2 + b.length * (mB - gMean) ** 2 + c.length * (mC - gMean) ** 2;
      const ssw = sum(a.map(v => (v - mA) ** 2)) + sum(b.map(v => (v - mB) ** 2)) + sum(c.map(v => (v - mC) ** 2));
      const d1 = 2, d2 = N - 3;
      const F = ssw > 0 ? (ssb / d1) / (ssw / d2) : 0;
      const pF = Math.pow(1 + (d1 * F) / d2, -d2 / 2);

      const tbody = byId('l5-kw-table');
      tbody.replaceChildren();
      addRow(tbody, ['Kruskal–Wallis 检验', 'H = ' + H.toFixed(4), 'χ²(2) 近似', formatP(pKW), pKW <= 0.05 ? '拒绝 H₀' : '不拒绝 H₀']);
      addRow(tbody, ['van der Waerden 检验', 'V = ' + V.toFixed(4), 'χ²(2) 近似', formatP(pVDW), pVDW <= 0.05 ? '拒绝 H₀' : '不拒绝 H₀']);
      addRow(tbody, ['单因素方差分析', 'F = ' + F.toFixed(4), 'F(2, 12) 精确', formatP(pF), pF <= 0.05 ? '拒绝 H₀' : '不拒绝 H₀']);

      const info = '三组秩和分别为 A 组 ' + sum(rA).toFixed(1) + '、B 组 ' + sum(rB).toFixed(1) + '、C 组 ' + sum(rC).toFixed(1) +
        '（平均秩 ' + mRA.toFixed(2) + '、' + mRB.toFixed(2) + '、' + mRC.toFixed(2) + '，总平均秩 8.00）。' +
        (outlier > 110 ? 'A 组最高分拉高到 ' + outlier + ' 后，该观测的秩最多只升至 15，秩检验几乎不动，而方差分析的组内方差被急剧放大，F 值骤降。' :
          (shift === 0 && outlier === 92 ? '当前为例 5–3 原数据：H = 6.0150（p = 0.0494），正态分数 V = 6.0928（p = 0.0475）。' :
            'C 组平移 ' + (shift >= 0 ? '+' : '') + shift + ' 分后，观察三组平均秩与虚线 8.00 的离散程度。'));
      byId('l5-kw-out').textContent = info;

      const { svg, width } = board('l5-kw-plot', '三组在合并样本中的秩分布与各组平均秩。' + info, 198);
      const left = 64, right = width - 22;
      const xAt = r => left + ((r - 1) / (N - 1)) * (right - left);
      svg.append(svgNode('text', { x: 10, y: 20, class: 'axis-title' }, '合并样本中的秩（1 至 15）'));
      svg.append(svgNode('text', { x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label' }, '◆ 组平均秩　虚线：总平均 8'));

      svg.append(svgNode('line', { x1: xAt(grandRank), y1: 32, x2: xAt(grandRank), y2: 152, class: 'reference-rule' }));
      const groups = [
        { name: '方法 A', ranks: rA, mean: mRA, y: 55 },
        { name: '方法 B', ranks: rB, mean: mRB, y: 95 },
        { name: '方法 C', ranks: rC, mean: mRC, y: 135 }
      ];
      for (const g of groups) {
        svg.append(svgNode('text', { x: left - 10, y: g.y + 5, 'text-anchor': 'end', class: 'tick' }, g.name));
        svg.append(svgNode('line', { x1: left, y1: g.y, x2: right, y2: g.y, class: 'plot-grid' }));
        // Mean rank diamond + stem from grand rank
        svg.append(svgNode('line', { x1: xAt(grandRank), y1: g.y, x2: xAt(g.mean), y2: g.y, stroke: refInk, 'stroke-width': 3.5, opacity: 0.45 }));
        for (const r of g.ranks) {
          svg.append(svgNode('circle', { cx: xAt(r), cy: g.y, r: 5, fill: dataInk, opacity: 0.88 }));
        }
        const mx = xAt(g.mean);
        svg.append(svgNode('path', { d: 'M ' + mx + ' ' + (g.y - 8) + ' l 7 8 -7 8 -7 -8 z', fill: refInk }));
      }
      svg.append(svgNode('line', { x1: left, y1: 155, x2: right, y2: 155, class: 'axis-edge' }));
      for (const tick of [1, 4, 8, 12, 15]) {
        const tx = xAt(tick);
        svg.append(svgNode('line', { x1: tx, y1: 155, x2: tx, y2: 160, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: 176, 'text-anchor': 'middle', class: 'tick' }, tick));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: 193, 'text-anchor': 'middle', class: 'axis-title' }, '秩次 R'));
    }

    shiftEl.addEventListener('input', renderRankLab);
    outlierEl.addEventListener('input', renderRankLab);
    resetBtn.addEventListener('click', () => { shiftEl.value = '0'; outlierEl.value = '92'; renderRankLab(); });
    small.addEventListener('change', renderRankLab);
    window.courseLabParams['lab5-rank'] = () => {
      const { a, b, c } = getRankGroups();
      return { GROUP_A: a, GROUP_B: b, GROUP_C: c };
    };
    renderRankLab();
  }

  // ==================== Lab 2: 2x2 Contingency Table (Chi2, G2, Fisher, McNemar) ====================
  if (byId('lab5-table')) {
    const presetEl = byId('l5-tab-preset');
    const scaleEl = byId('l5-tab-scale');
    const inA = byId('l5-tab-a'), inB = byId('l5-tab-b'), inC = byId('l5-tab-c'), inD = byId('l5-tab-d');

    const presets = {
      tea: [4, 0, 0, 4],
      hand: [43, 9, 44, 4],
      smoke: [9, 2, 3, 8],
      drug: [101, 121, 59, 33],
      train: [20, 5, 10, 15]
    };

    const logFactCache = [0, 0];
    function logFact(n) {
      for (let i = logFactCache.length; i <= n; i++) logFactCache[i] = logFactCache[i - 1] + Math.log(i);
      return logFactCache[n];
    }
    function logComb(n, k) {
      if (k < 0 || k > n) return -Infinity;
      return logFact(n) - logFact(k) - logFact(n - k);
    }
    function binomTwoSided(k, n) {
      if (n === 0) return 1;
      const m = Math.min(k, n - k);
      let s = 0;
      const logHalf = -n * Math.LN2;
      for (let i = 0; i <= m; i++) s += Math.exp(logComb(n, i) + logHalf);
      return Math.min(1, 2 * s);
    }

    function tableInputs() {
      const s = Number(scaleEl.value);
      const raw = [inA, inB, inC, inD].map(el => Math.max(0, Math.round(Number(el.value) || 0)));
      const [a, b, c, d] = raw.map(v => v * s);
      if (a + b + c + d === 0) return null;
      return { A: a, B: b, C: c, D: d };
    }

    function renderTableLab() {
      const s = Number(scaleEl.value);
      byId('l5-tab-scale-val').value = s + '×';
      const vals = tableInputs();
      if (!vals) {
        byId('l5-tab-out').textContent = '四个格子的频数不能全部为零，请至少输入一个正整数。';
        byId('l5-tab-table').replaceChildren();
        byId('l5-tab-plot').replaceChildren();
        return;
      }
      const { A: a, B: b, C: c, D: d } = vals;
      const r1 = a + b, r2 = c + d, c1 = a + c, c2 = b + d, n = r1 + r2;
      const e11 = r1 * c1 / n, e12 = r1 * c2 / n, e21 = r2 * c1 / n, e22 = r2 * c2 / n;
      const minExp = Math.min(e11, e12, e21, e22);

      // Pearson Q & LRT G^2
      const cells = [[a, e11], [b, e12], [c, e21], [d, e22]];
      const validMargins = r1 > 0 && r2 > 0 && c1 > 0 && c2 > 0;
      const Q = validMargins ? cells.reduce((acc, [o, e]) => acc + (o - e) ** 2 / e, 0) : 0;
      const G2 = validMargins ? 2 * cells.reduce((acc, [o, e]) => acc + (o > 0 ? o * Math.log(o / e) : 0), 0) : 0;
      const pQ = validMargins ? chi2Df1Tail(Q) : 1;
      const pG2 = validMargins ? chi2Df1Tail(G2) : 1;

      // Fisher Exact (hypergeometric distribution of O11)
      const kMin = Math.max(0, c1 - r2), kMax = Math.min(r1, c1);
      const denom = logComb(n, c1);
      const probs = [];
      let pObs = 0, pGreater = 0, pLess = 0, pTwo = 0;
      for (let k = kMin; k <= kMax; k++) {
        const pk = Math.exp(logComb(r1, k) + logComb(r2, c1 - k) - denom);
        probs.push({ k, p: pk });
        if (k === a) pObs = pk;
      }
      for (const item of probs) {
        if (item.k >= a) pGreater += item.p;
        if (item.k <= a) pLess += item.p;
        if (item.p <= pObs * (1 + 1e-10)) pTwo += item.p;
      }
      pGreater = Math.min(1, pGreater);
      pTwo = Math.min(1, pTwo);

      // McNemar (if table represents paired before/after counts: discordant b, c)
      const disc = b + c;
      const mcQ = disc > 0 ? ((b - c) ** 2) / disc : 0;
      const mcEdw = disc > 0 ? (Math.max(0, Math.abs(b - c) - 1) ** 2) / disc : 0;
      const pMcQ = disc > 0 ? chi2Df1Tail(mcQ) : 1;
      const pMcEdw = disc > 0 ? chi2Df1Tail(mcEdw) : 1;
      const pMcBin = binomTwoSided(b, disc);

      const tbody = byId('l5-tab-table');
      tbody.replaceChildren();
      addRow(tbody, ['Pearson 卡方（独立/齐性）', 'Q = ' + Q.toFixed(4), formatP(pQ), minExp < 5 ? '最小期望 ' + minExp.toFixed(2) + ' < 5，近似需谨慎' : '最小期望 ' + minExp.toFixed(2) + ' ≥ 5']);
      addRow(tbody, ['多项似然比（独立/齐性）', 'G² = ' + G2.toFixed(4), formatP(pG2), '二阶展开得 Pearson Q']);
      addRow(tbody, ['Fisher 精确（右尾 / 双侧）', 'O₁₁ = ' + a, formatP(pGreater) + ' / ' + formatP(pTwo), '超几何精确分布，无需大样本']);
      addRow(tbody, ['McNemar（若为配对表）', 'χ² = ' + mcQ.toFixed(4) + '（校正 ' + mcEdw.toFixed(4) + '）', formatP(pMcQ) + '（二项 ' + formatP(pMcBin) + '）', '仅用不一致对 b=' + b + ', c=' + c]);

      const info = '当前列联表 [[' + a + ', ' + b + '], [' + c + ', ' + d + ']]，总样本量 n = ' + n +
        '，固定边际下 O₁₁ 可取 ' + kMin + ' 至 ' + kMax + '，观测格概率 P(O₁₁=' + a + ') = ' + pObs.toFixed(4) + '。' +
        (minExp < 5 ? '注意：至少一格期望频数小于 5，独立性检验应以 Fisher 精确 p 值为准。' : '各格期望频数均不小于 5，卡方近似与精确双侧结果已很接近。');
      byId('l5-tab-out').textContent = info;

      // Plot hypergeometric pmf (window around mean/observed if huge)
      const { svg, width } = board('l5-tab-plot', '固定边际下 O₁₁ 的超几何精确分布。' + info, 202);
      const left = 44, right = width - 18, top = 34, bottom = 152;
      let shown = probs;
      if (probs.length > 35) {
        const mode = probs.reduce((best, cur) => cur.p > best.p ? cur : best, probs[0]).k;
        const lo = Math.max(kMin, Math.min(a, mode) - 12);
        const hi = Math.min(kMax, Math.max(a, mode) + 12);
        shown = probs.filter(item => item.k >= lo && item.k <= hi);
      }
      const maxP = Math.max(0.01, ...shown.map(item => item.p));
      const bw = Math.max(3, Math.min(28, (right - left) / shown.length - 3));
      const step = (right - left) / shown.length;

      svg.append(svgTextParts({ x: 8, y: 20, class: 'axis-title' }, ['固定边际下的超几何分布 P(O', { sub: '11' }, ' = k)']));
      svg.append(svgNode('text', { x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label' }, '赭色：计入双侧 Fisher p 值'));
      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('text', { x: left - 6, y: top + 5, 'text-anchor': 'end', class: 'tick' }, maxP.toFixed(2)));
      svg.append(svgNode('text', { x: left - 6, y: bottom + 4, 'text-anchor': 'end', class: 'tick' }, '0'));

      const labelStride = Math.max(1, Math.ceil(shown.length / 10));
      shown.forEach((item, idx) => {
        const cx = left + (idx + 0.5) * step;
        const h = Math.max(1, (item.p / maxP) * (bottom - top));
        const inTail = item.p <= pObs * (1 + 1e-10);
        const rect = svgNode('rect', {
          x: cx - bw / 2, y: bottom - h, width: bw, height: h,
          fill: inTail ? refInk : dataInk, opacity: item.k === a ? 1 : 0.78
        });
        rect.append(svgNode('title', {}, 'O₁₁ = ' + item.k + '，概率 ' + item.p.toFixed(5)));
        svg.append(rect);
        if (item.k === a) {
          svg.append(svgNode('circle', { cx, cy: Math.max(top - 4, bottom - h - 7), r: 3.6, fill: refInk }));
        }
        if (idx % labelStride === 0 || item.k === a || idx === shown.length - 1) {
          svg.append(svgNode('text', { x: cx, y: bottom + 17, 'text-anchor': 'middle', class: 'tick' }, item.k));
        }
      });
      svg.append(svgTextParts({ x: (left + right) / 2, y: 188, 'text-anchor': 'middle', class: 'axis-title' }, ['左上格频数 O', { sub: '11' }, '（圆点标出当前观测值）']));
    }

    presetEl.addEventListener('change', () => {
      const p = presets[presetEl.value];
      if (!p) return;
      [inA.value, inB.value, inC.value, inD.value] = p.map(String);
      scaleEl.value = '1';
      renderTableLab();
    });
    for (const el of [inA, inB, inC, inD, scaleEl]) el.addEventListener('input', renderTableLab);
    small.addEventListener('change', renderTableLab);
    window.courseLabParams['lab5-table'] = tableInputs;
    renderTableLab();
  }
})();
