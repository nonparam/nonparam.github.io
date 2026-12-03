(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  if (!byId('lab1-edf')) return;

  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const axisInk = 'var(--plot-axis, #53695f)';
  const tintFill = 'var(--plot-tint, #daeacb)';
  const paperFill = 'var(--plot-paper, #fbfcfa)';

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
    const svg = svgNode('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      role: 'img',
      'aria-label': name,
      class: 'stat-figure'
    });
    svg.append(svgNode('title', {}, name));
    byId(container).replaceChildren(svg);
    return { svg, width };
  }

  function fmtMinus(str) {
    return String(str).replace(/-/g, '−');
  }

  function renderMathSafe(el) {
    if (typeof window.renderCourseMath === 'function') {
      window.renderCourseMath(el);
    }
  }

  function addRow(body, values) {
    const row = body.insertRow();
    for (const val of values) row.insertCell().textContent = String(val);
  }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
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

  function normCdf(z) {
    return 0.5 * (1 + erf(z / Math.SQRT2));
  }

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

  function averageRanks(values) {
    const idx = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = Array(values.length);
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1].v === idx[i].v) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[idx[k].i] = avg;
      i = j + 1;
    }
    return ranks;
  }

  function combinations(n, k) {
    const res = [];
    const cur = [];
    function dfs(start) {
      if (cur.length === k) {
        res.push(cur.slice());
        return;
      }
      for (let i = start; i <= n - (k - cur.length); i++) {
        cur.push(i);
        dfs(i + 1);
        cur.pop();
      }
    }
    dfs(0);
    return res;
  }

  const allComb84 = combinations(8, 4); // exact 70 combinations

  // Controls
  const tabEdfBtn = byId('l1-edf-tab-edf');
  const tabPermBtn = byId('l1-edf-tab-perm');
  const edfControls = byId('l1-edf-controls');
  const permControls = byId('l1-perm-controls');
  const distEl = byId('l1-edf-dist');
  const nEl = byId('l1-edf-n');
  const nValEl = byId('l1-edf-n-val');
  const redrawBtn = byId('l1-edf-redraw');
  const presetEl = byId('l1-perm-preset');
  const statEl = byId('l1-perm-stat');
  const shuffleBtn = byId('l1-perm-shuffle');

  let mode = 'edf';
  let edfSeed = 202631;
  let currentSample = [];
  let shuffleRng = makeRng(202688);
  let lastShuffleIdx = null;

  const edfSpecs = {
    exp: {
      name: '右偏指数分布 Exp(1)',
      xMin: -0.25, xMax: 5.0, ticks: [0, 1, 2, 3, 4, 5],
      draw: rng => -Math.log(Math.max(1e-12, 1 - rng())),
      cdf: x => x <= 0 ? 0 : 1 - Math.exp(-x)
    },
    bimodal: {
      name: '双峰混合分布',
      xMin: -3.4, xMax: 3.4, ticks: [-3, -1.5, 0, 1.5, 3],
      draw: rng => (rng() < 0.5 ? -1.4 : 1.4) + 0.55 * randNormal(rng),
      cdf: x => 0.5 * normCdf((x + 1.4) / 0.55) + 0.5 * normCdf((x - 1.4) / 0.55)
    },
    norm: {
      name: '标准正态分布 N(0, 1)',
      xMin: -3.4, xMax: 3.4, ticks: [-3, -1.5, 0, 1.5, 3],
      draw: rng => randNormal(rng),
      cdf: x => normCdf(x)
    }
  };

  const permPresets = {
    clean: {
      name: '清晰位置偏移（无离群点）',
      a: [2.1, 2.9, 3.5, 4.1],
      b: [4.6, 5.4, 6.2, 7.1]
    },
    outlier: {
      name: '含极端离群点（对比秩和与均值差）',
      a: [2.1, 2.9, 3.5, 18.5],
      b: [4.6, 5.4, 6.2, 7.1]
    },
    null: {
      name: '同分布零假设（无真实差异）',
      a: [2.4, 4.0, 5.3, 6.8],
      b: [2.9, 4.5, 5.0, 6.4]
    }
  };

  function styleTab(btn, active) {
    btn.setAttribute('aria-pressed', String(active));
    btn.style.background = active ? 'var(--reader-sea, var(--plot-data, #17655e))' : '';
    btn.style.color = active ? 'var(--reader-paper, var(--plot-paper, #fbfcfa))' : '';
    btn.style.borderColor = active ? 'var(--reader-sea, var(--plot-data, #17655e))' : '';
  }

  function generateEdfSample() {
    const n = Number(nEl.value);
    const sp = edfSpecs[distEl.value];
    const rng = makeRng(edfSeed);
    const arr = [];
    for (let i = 0; i < n; i++) arr.push(Number(sp.draw(rng).toFixed(4)));
    currentSample = arr;
  }

  function renderEdfMode() {
    const n = Number(nEl.value);
    nValEl.value = String(n);
    const sp = edfSpecs[distEl.value];
    const sorted = currentSample.slice().sort((a, b) => a - b);

    // Exact Kolmogorov-Smirnov supremum D_n
    let ks = 0, ksX = sorted[0], ksF0 = sp.cdf(sorted[0]), ksFn = 0;
    for (let i = 0; i < n; i++) {
      const f0 = sp.cdf(sorted[i]);
      const gLeft = Math.abs(i / n - f0);
      const gRight = Math.abs((i + 1) / n - f0);
      if (gLeft > ks) { ks = gLeft; ksX = sorted[i]; ksF0 = f0; ksFn = i / n; }
      if (gRight > ks) { ks = gRight; ksX = sorted[i]; ksF0 = f0; ksFn = (i + 1) / n; }
    }
    const epsDkw = Math.sqrt(Math.log(2 / 0.05) / (2 * n));
    const covered = ks <= epsDkw + 1e-12;
    const pKs = ksApproxP(ks, n);

    const tbody = byId('l1-edf-table');
    tbody.replaceChildren();
    addRow(tbody, [
      '样本量与真实总体',
      '\\(n = ' + n + '\\)（' + sp.name + '）',
      '样本量越大，经验阶梯步高 \\(1/n\\) 越细密'
    ]);
    addRow(tbody, [
      'K–S 最大纵向偏差 \\(D_n\\)',
      '\\(D_n = ' + ks.toFixed(4) + '\\)（在 \\(x = ' + ksX.toFixed(2) + '\\) 处）',
      '衡量 \\(\\sup_x |\\widehat{F}_n(x) - F(x)|\\)，以 \\(O_p(n^{-1/2})\\) 趋近 \\(0\\)'
    ]);
    addRow(tbody, [
      '95% DKW 一致置信带半宽',
      '\\(\\varepsilon_n = ' + epsDkw.toFixed(4) + '\\)',
      covered ? '当前整条真实 \\(F(x)\\) 完全落入免分布置信带内' : '本次罕见抽样局部越出 95% 带（理论概率 \\(\\le 5\\%\\)）'
    ]);
    addRow(tbody, [
      'K–S 检验双侧近似 \\(p\\) 值',
      '\\(p = ' + pKs.toFixed(4) + '\\)',
      '不依赖 \\(F\\) 具体形态的分布无关拟合优度检验'
    ]);
    renderMathSafe(tbody);

    const outEl = byId('l1-edf-out');
    outEl.textContent = '经验分布逼近（' + sp.name + '，\\(n = ' + n + '\\)）：最大纵向偏差 \\(D_n = ' + ks.toFixed(4) +
      '\\)（发生在 \\(x = ' + ksX.toFixed(2) + '\\)），95% DKW 一致置信带半宽 \\(\\varepsilon_n = ' + epsDkw.toFixed(4) +
      '\\)。试着把 \\(n\\) 从 8 拉到 80，观察阶梯曲线 \\(\\widehat{F}_n(x)\\) 如何在完全不预设分布族的情况下一致逼近真实 \\(F(x)\\)。';
    renderMathSafe(outEl);

    // Draw SVG
    const isNarrow = small.matches;
    const height = 282;
    const aria = '经验分布函数阶梯图与真实总体分布函数及 95% DKW 置信带。样本量 ' + n + '，最大纵向偏差 ' + ks.toFixed(4) + '。';
    const { svg, width } = board('l1-edf-plot', aria, height);
    const left = isNarrow ? 42 : 46;
    const right = width - 16;
    const top = 62;
    const bottom = height - 54;
    const clampX = x => Math.max(sp.xMin, Math.min(sp.xMax, x));
    const xAt = x => left + ((clampX(x) - sp.xMin) / (sp.xMax - sp.xMin)) * (right - left);
    const yAt = y => bottom - y * (bottom - top);

    svg.append(svgTextParts({
      x: 10, y: 20, class: 'axis-title', style: 'font-size:' + (isNarrow ? '12.5px' : '13.5px')
    }, ['经验分布 F̂', { sub: 'n' }, '(x) 逼近真实 F(x)']));
    svg.append(svgTextParts({
      x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label', style: 'font-size:' + (isNarrow ? '11px' : '12px')
    }, ['最大差 D', { sub: 'n' }, ' = ' + ks.toFixed(3)]));

    // Row 2 swatch legend
    let lx = 10;
    const ly = 42;
    const legStyle = 'font-size:' + (isNarrow ? '10.5px' : '11.5px');
    svg.append(svgNode('line', { x1: lx, y1: ly - 4, x2: lx + 15, y2: ly - 4, stroke: dataInk, 'stroke-width': 2.3 }));
    svg.append(svgTextParts({ x: lx + 19, y: ly, class: 'tick', style: legStyle }, ['阶梯 F̂', { sub: 'n' }]));
    lx += isNarrow ? 76 : 92;
    svg.append(svgNode('line', { x1: lx, y1: ly - 4, x2: lx + 15, y2: ly - 4, stroke: axisInk, 'stroke-width': 1.9, 'stroke-dasharray': '5 3' }));
    svg.append(svgNode('text', { x: lx + 19, y: ly, class: 'tick', style: legStyle }, '真实 F(x)'));
    lx += isNarrow ? 84 : 100;
    svg.append(svgNode('rect', { x: lx, y: ly - 9, width: 13, height: 9, fill: tintFill, opacity: 0.75 }));
    svg.append(svgNode('text', { x: lx + 17, y: ly, class: 'tick', style: legStyle }, isNarrow ? '95% DKW 带' : '95% DKW 一致置信带'));

    // Grid & Y ticks
    for (const yv of [0, 0.25, 0.5, 0.75, 1]) {
      const py = yAt(yv);
      svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
      if (yv === 0 || yv === 0.5 || yv === 1) {
        svg.append(svgNode('text', {
          x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick', style: 'font-size:11.5px'
        }, yv === 0.5 ? '0.5' : String(yv)));
      }
    }

    // 95% DKW confidence band polygon around ECDF
    const upperPts = [];
    const lowerPts = [];
    const bandSteps = 140;
    let ptr = 0;
    for (let g = 0; g <= bandSteps; g++) {
      const xv = sp.xMin + (g / bandSteps) * (sp.xMax - sp.xMin);
      while (ptr < n && sorted[ptr] <= xv) ptr++;
      const fn = ptr / n;
      const hi = Math.min(1, fn + epsDkw);
      const lo = Math.max(0, fn - epsDkw);
      upperPts.push(xAt(xv).toFixed(1) + ',' + yAt(hi).toFixed(1));
      lowerPts.push(xAt(xv).toFixed(1) + ',' + yAt(lo).toFixed(1));
    }
    svg.append(svgNode('polygon', {
      points: upperPts.concat(lowerPts.reverse()).join(' '),
      fill: tintFill,
      opacity: 0.55
    }));

    // True population CDF dashed curve
    const truePts = [];
    for (let g = 0; g <= 120; g++) {
      const xv = sp.xMin + (g / 120) * (sp.xMax - sp.xMin);
      truePts.push(xAt(xv).toFixed(1) + ',' + yAt(sp.cdf(xv)).toFixed(1));
    }
    svg.append(svgNode('polyline', {
      points: truePts.join(' '),
      fill: 'none',
      stroke: axisInk,
      'stroke-width': 2.0,
      'stroke-dasharray': '5 3'
    }));

    // Right-continuous ECDF step path
    let dPath = 'M ' + xAt(sp.xMin).toFixed(1) + ' ' + yAt(0).toFixed(1);
    let curY = 0;
    for (let i = 0; i < n; i++) {
      const xi = sorted[i];
      const nextY = (i + 1) / n;
      if (xi < sp.xMin) {
        curY = nextY;
        dPath = 'M ' + xAt(sp.xMin).toFixed(1) + ' ' + yAt(curY).toFixed(1);
        continue;
      }
      if (xi > sp.xMax) break;
      const px = xAt(xi).toFixed(1);
      dPath += ' H ' + px + ' V ' + yAt(nextY).toFixed(1);
      curY = nextY;
    }
    dPath += ' H ' + xAt(sp.xMax).toFixed(1);
    svg.append(svgNode('path', {
      d: dPath,
      fill: 'none',
      stroke: dataInk,
      'stroke-width': 2.2
    }));

    // Highlight K-S vertical gap D_n
    const kx = xAt(ksX);
    const ky1 = yAt(ksFn);
    const ky2 = yAt(ksF0);
    svg.append(svgNode('line', {
      x1: kx.toFixed(1), y1: ky1.toFixed(1), x2: kx.toFixed(1), y2: ky2.toFixed(1),
      stroke: refInk, 'stroke-width': 2.6
    }));
    svg.append(svgNode('circle', { cx: kx.toFixed(1), cy: ky1.toFixed(1), r: 3.5, fill: refInk, stroke: paperFill, 'stroke-width': 1.2 }));
    svg.append(svgNode('circle', { cx: kx.toFixed(1), cy: ky2.toFixed(1), r: 3.5, fill: refInk, stroke: paperFill, 'stroke-width': 1.2 }));

    // Axes & X ticks
    svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));
    svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
    for (const tv of sp.ticks) {
      const tx = xAt(tv);
      svg.append(svgNode('line', { x1: tx, y1: bottom, x2: tx, y2: bottom + 4, class: 'axis-edge' }));
      svg.append(svgNode('text', {
        x: tx, y: bottom + 18, 'text-anchor': 'middle', class: 'tick', style: 'font-size:11.5px'
      }, fmtMinus(tv)));
    }
    svg.append(svgNode('text', {
      x: (left + right) / 2, y: height - 16, 'text-anchor': 'middle', class: 'axis-title', style: 'font-size:' + (isNarrow ? '11.5px' : '12.5px')
    }, isNarrow ? '观测值 x（赭色竖段：K–S 最大差）' : '观测值 x（赭色竖段标出 K–S 最大差位置）'));
  }

  function renderPermMode() {
    const preset = permPresets[presetEl.value];
    const statKind = statEl.value; // 'ranksum' or 'meandiff'
    const pooled = preset.a.concat(preset.b);
    const ranks = averageRanks(pooled);

    const obsDiff = (preset.b.reduce((s, v) => s + v, 0) - preset.a.reduce((s, v) => s + v, 0)) / 4;
    const obsW = ranks.slice(4).reduce((s, v) => s + v, 0);
    const expW = 18; // 4 * (8 + 1) / 2

    const allDiffs = [];
    const allWs = [];
    for (const idxB of allComb84) {
      const inB = new Set(idxB);
      let sumB = 0, sumA = 0, wB = 0;
      for (let i = 0; i < 8; i++) {
        if (inB.has(i)) {
          sumB += pooled[i];
          wB += ranks[i];
        } else {
          sumA += pooled[i];
        }
      }
      allDiffs.push((sumB - sumA) / 4);
      allWs.push(wB);
    }

    const tailDiffCount = allDiffs.filter(v => Math.abs(v) >= Math.abs(obsDiff) - 1e-10).length;
    const pDiff = tailDiffCount / 70;
    const tailWCount = allWs.filter(v => Math.abs(v - expW) >= Math.abs(obsW - expW) - 1e-10).length;
    const pW = tailWCount / 70;

    const isRank = statKind === 'ranksum';
    const activeVals = isRank ? allWs : allDiffs;
    const activeObs = isRank ? obsW : obsDiff;
    const activeExp = isRank ? expW : 0;
    const activeTailCount = isRank ? tailWCount : tailDiffCount;
    const activeP = isRank ? pW : pDiff;

    let shuffleNote = '尚未点击洗牌演示（可点击按钮随机抽取 1 种标签分配）';
    let shuffleVal = null;
    if (lastShuffleIdx !== null) {
      const idxB = allComb84[lastShuffleIdx];
      const inB = new Set(idxB);
      const drawA = [], drawB = [];
      for (let i = 0; i < 8; i++) {
        if (inB.has(i)) drawB.push(pooled[i]); else drawA.push(pooled[i]);
      }
      shuffleVal = activeVals[lastShuffleIdx];
      shuffleNote = '抽得分配 #' + (lastShuffleIdx + 1) + '/70：A* = {' + drawA.join(', ') + '}，B* = {' + drawB.join(', ') +
        '}，统计量 = ' + (isRank ? shuffleVal.toFixed(0) : fmtMinus(shuffleVal.toFixed(2)));
    }

    const tbody = byId('l1-edf-table');
    tbody.replaceChildren();
    addRow(tbody, [
      '当前两组观测（共 8 例）',
      'A: {' + preset.a.join(', ') + '}；B: {' + preset.b.join(', ') + '}',
      '零假设下标签可交换，合并后共 \\(\\binom{8}{4} = 70\\) 种等概率分配'
    ]);
    addRow(tbody, [
      isRank ? '当前统计量：Wilcoxon 秩和 \\(W\\)' : '当前统计量：两组均值差 \\(\\bar{Y}_B - \\bar{Y}_A\\)',
      isRank ? '\\(W_{\\mathrm{obs}} = ' + obsW.toFixed(0) + '\\)（期望 \\(18\\)）'
        : '\\(\\Delta_{\\mathrm{obs}} = ' + obsDiff.toFixed(3) + '\\)（期望 \\(0\\)）',
      isRank ? '精确零分布仅依赖样本量 \\((4, 4)\\)，彻底分布无关'
        : 'Pitman 精确置换零分布依赖观测数值，但无需任何正态假设'
    ]);
    addRow(tbody, [
      '精确双侧置换 \\(p\\) 值',
      '\\(' + activeTailCount + '/70 = ' + activeP.toFixed(4) + '\\)',
      activeP <= 0.05 ? '5% 水平下显著拒绝同分布零假设' : '在 5% 水平下尚不足以拒绝零假设'
    ]);
    addRow(tbody, [
      isRank ? '对照：均值差精确置换 \\(p\\) 值' : '对照：Wilcoxon 秩和精确置换 \\(p\\) 值',
      isRank ? '\\(' + tailDiffCount + '/70 = ' + pDiff.toFixed(4) + '\\)（\\(\\Delta = ' + obsDiff.toFixed(2) + '\\)）'
        : '\\(' + tailWCount + '/70 = ' + pW.toFixed(4) + '\\)（\\(W = ' + obsW.toFixed(0) + '\\)）',
      presetEl.value === 'outlier'
        ? '离群点 18.5 把均值差符号彻底颠倒，而秩和分布形态完全不受侵蚀'
        : '无极端离群点时，两种置换统计量的推断结论高度一致'
    ]);
    renderMathSafe(tbody);

    const outEl = byId('l1-edf-out');
    outEl.textContent = preset.name + '：将 8 个观测合并并枚举全部 \\(\\binom{8}{4}=70\\) 种标签分配，' +
      (isRank ? 'Wilcoxon 秩和 \\(W = ' + obsW.toFixed(0) + '\\)，精确双侧置换 \\(p = ' + activeTailCount + '/70 = ' + activeP.toFixed(4) + '\\)。'
        : '均值差 \\(\\bar{Y}_B - \\bar{Y}_A = ' + obsDiff.toFixed(3) + '\\)，精确双侧置换 \\(p = ' + activeTailCount + '/70 = ' + activeP.toFixed(4) + '\\)。') +
      (presetEl.value === 'outlier'
        ? ' 试着在「Wilcoxon 秩和」与「两组均值差」之间来回切换：单个离群点 18.5 会把均值差置换分布撕裂成两座孤岛，而秩和分布始终是稳健对称的钟形。'
        : ' ') +
      (lastShuffleIdx !== null ? ' 最新洗牌：' + shuffleNote + '。' : '');
    renderMathSafe(outEl);

    // Draw 70-allocation exact permutation histogram
    const isNarrow = small.matches;
    const height = 282;
    const aria = '小样本两独立组 70 种精确标签置换分布直方图。观测统计量 ' + activeObs.toFixed(2) + '，精确双侧 p 值 ' + activeP.toFixed(4) + '。';
    const { svg, width } = board('l1-edf-plot', aria, height);
    const left = isNarrow ? 42 : 46;
    const right = width - 16;
    const top = 62;
    const bottom = height - 54;

    svg.append(svgTextParts({
      x: 10, y: 20, class: 'axis-title', style: 'font-size:' + (isNarrow ? '12.5px' : '13.5px')
    }, isRank
      ? [isNarrow ? '70 种分配精确秩和分布（W）' : '70 种标签分配的精确秩和分布（W）']
      : [isNarrow ? '70 种分配精确均值差分布' : '70 种标签分配的精确均值差分布']));
    svg.append(svgNode('text', {
      x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label', style: 'font-size:' + (isNarrow ? '11px' : '12px')
    }, '精确 p = ' + activeTailCount + '/70'));

    // Row 2 swatch legend
    let lx = 10;
    const ly = 42;
    const legStyle = 'font-size:' + (isNarrow ? '10.5px' : '11.5px');
    svg.append(svgNode('rect', { x: lx, y: ly - 9, width: 12, height: 9, fill: dataInk, opacity: 0.8 }));
    svg.append(svgNode('text', { x: lx + 16, y: ly, class: 'tick', style: legStyle }, '非尾部频数'));
    lx += isNarrow ? 84 : 104;
    svg.append(svgNode('rect', { x: lx, y: ly - 9, width: 12, height: 9, fill: refInk, opacity: 0.9 }));
    svg.append(svgNode('text', { x: lx + 16, y: ly, class: 'tick', style: legStyle }, '计入双侧 p 值'));
    if (shuffleVal !== null) {
      lx += isNarrow ? 98 : 118;
      svg.append(svgNode('path', { d: 'M ' + (lx + 5) + ' ' + (ly - 9) + ' l 5 5 -5 5 -5 -5 z', fill: dataInk, stroke: paperFill, 'stroke-width': 1 }));
      svg.append(svgNode('text', { x: lx + 14, y: ly, class: 'tick', style: legStyle }, '最新洗牌'));
    }

    if (isRank) {
      // Exact discrete integer bins 10..26 (17 values)
      const bins = [];
      for (let w = 10; w <= 26; w++) {
        const count = allWs.filter(v => Math.abs(v - w) < 1e-6).length;
        const inTail = Math.abs(w - expW) >= Math.abs(obsW - expW) - 1e-10;
        bins.push({ w, count, inTail });
      }
      const maxC = Math.max(1, ...bins.map(b => b.count));
      const yMax = Math.ceil(maxC * 1.15);
      const step = (right - left) / bins.length;
      const bw = Math.max(5, step - 4);
      const xOfW = w => left + (w - 10 + 0.5) * step;
      const yAt = c => bottom - (c / yMax) * (bottom - top);

      for (const yv of [0, Math.round(yMax / 2), yMax]) {
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick', style: 'font-size:11.5px' }, String(yv)));
      }

      for (const b of bins) {
        const cx = xOfW(b.w);
        const bh = (b.count / yMax) * (bottom - top);
        const rect = svgNode('rect', {
          x: (cx - bw / 2).toFixed(1),
          y: (bottom - bh).toFixed(1),
          width: bw.toFixed(1),
          height: bh.toFixed(1),
          fill: b.inTail ? refInk : dataInk,
          opacity: b.w === obsW ? 1 : 0.82
        });
        rect.append(svgNode('title', {}, 'W = ' + b.w + '：共 ' + b.count + '/70 种分配（概率 ' + (b.count / 70).toFixed(4) + '）'));
        svg.append(rect);
      }

      // Observed vertical dashed rule & dot
      const ox = xOfW(obsW);
      svg.append(svgNode('line', { x1: ox.toFixed(1), y1: top, x2: ox.toFixed(1), y2: bottom, class: 'reference-rule' }));
      svg.append(svgNode('circle', { cx: ox.toFixed(1), cy: (top + 6).toFixed(1), r: 4.2, class: 'reference-point' }));

      // Latest shuffle diamond
      if (shuffleVal !== null) {
        const sx = xOfW(shuffleVal);
        const sy = bottom - 8;
        svg.append(svgNode('path', {
          d: 'M ' + sx.toFixed(1) + ' ' + (sy - 6).toFixed(1) + ' l 6 6 -6 6 -6 -6 z',
          fill: dataInk, stroke: paperFill, 'stroke-width': 1.5
        }));
      }

      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      for (const wt of [10, 14, 18, 22, 26]) {
        const tx = xOfW(wt);
        svg.append(svgNode('line', { x1: tx, y1: bottom, x2: tx, y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: bottom + 18, 'text-anchor': 'middle', class: 'tick', style: 'font-size:11.5px' }, String(wt)));
      }
      svg.append(svgTextParts({
        x: (left + right) / 2, y: height - 16, 'text-anchor': 'middle', class: 'axis-title', style: 'font-size:' + (isNarrow ? '11.5px' : '12.5px')
      }, [isNarrow ? 'B 组秩和 W（观测 W' : 'B 组秩和 W（虚线：当前观测 W', { sub: 'obs' }, ' = ' + obsW.toFixed(0) + '）']));
    } else {
      // Continuous mean difference histogram (symmetric around 0, 15 bins)
      const maxAbs = Math.max(1e-6, ...allDiffs.map(v => Math.abs(v))) * 1.06;
      const xMin = -maxAbs, xMax = maxAbs;
      const numBins = 15;
      const binW = (xMax - xMin) / numBins;
      const bins = Array.from({ length: numBins }, (_, j) => ({
        lo: xMin + j * binW,
        hi: xMin + (j + 1) * binW,
        midCount: 0,
        tailCount: 0
      }));
      for (const v of allDiffs) {
        const idx = Math.min(numBins - 1, Math.max(0, Math.floor((v - xMin) / binW)));
        if (Math.abs(v) >= Math.abs(obsDiff) - 1e-10) bins[idx].tailCount++;
        else bins[idx].midCount++;
      }
      const maxC = Math.max(1, ...bins.map(b => b.midCount + b.tailCount));
      const yMax = Math.ceil(maxC * 1.15);
      const xAt = v => left + ((v - xMin) / (xMax - xMin)) * (right - left);
      const yAt = c => bottom - (c / yMax) * (bottom - top);

      for (const yv of [0, Math.round(yMax / 2), yMax]) {
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick', style: 'font-size:11.5px' }, String(yv)));
      }

      for (const b of bins) {
        const x0 = xAt(b.lo) + 1.5;
        const bw = Math.max(2, xAt(b.hi) - xAt(b.lo) - 3);
        const tot = b.midCount + b.tailCount;
        if (tot === 0) continue;
        const hMid = (b.midCount / yMax) * (bottom - top);
        const hTail = (b.tailCount / yMax) * (bottom - top);
        if (b.midCount > 0) {
          const r1 = svgNode('rect', {
            x: x0.toFixed(1), y: (bottom - hMid).toFixed(1),
            width: bw.toFixed(1), height: hMid.toFixed(1),
            fill: dataInk, opacity: 0.82
          });
          r1.append(svgNode('title', {}, '区间 [' + b.lo.toFixed(2) + ', ' + b.hi.toFixed(2) + ']：非尾部 ' + b.midCount + ' 种'));
          svg.append(r1);
        }
        if (b.tailCount > 0) {
          const r2 = svgNode('rect', {
            x: x0.toFixed(1), y: (bottom - hMid - hTail).toFixed(1),
            width: bw.toFixed(1), height: hTail.toFixed(1),
            fill: refInk, opacity: 0.9
          });
          r2.append(svgNode('title', {}, '区间 [' + b.lo.toFixed(2) + ', ' + b.hi.toFixed(2) + ']：尾部 ' + b.tailCount + ' 种'));
          svg.append(r2);
        }
      }

      const ox = xAt(obsDiff);
      svg.append(svgNode('line', { x1: ox.toFixed(1), y1: top, x2: ox.toFixed(1), y2: bottom, class: 'reference-rule' }));
      svg.append(svgNode('circle', { cx: ox.toFixed(1), cy: (top + 6).toFixed(1), r: 4.2, class: 'reference-point' }));

      if (shuffleVal !== null) {
        const sx = xAt(shuffleVal);
        const sy = bottom - 8;
        svg.append(svgNode('path', {
          d: 'M ' + sx.toFixed(1) + ' ' + (sy - 6).toFixed(1) + ' l 6 6 -6 6 -6 -6 z',
          fill: dataInk, stroke: paperFill, 'stroke-width': 1.5
        }));
      }

      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      for (const frac of [-0.85, -0.42, 0, 0.42, 0.85]) {
        const tv = frac * maxAbs;
        const tx = xAt(tv);
        svg.append(svgNode('line', { x1: tx, y1: bottom, x2: tx, y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', {
          x: tx, y: bottom + 18, 'text-anchor': 'middle', class: 'tick', style: 'font-size:11.5px'
        }, Math.abs(tv) < 1e-6 ? '0' : fmtMinus(tv.toFixed(1))));
      }
      svg.append(svgTextParts({
        x: (left + right) / 2, y: height - 16, 'text-anchor': 'middle', class: 'axis-title', style: 'font-size:' + (isNarrow ? '11.5px' : '12.5px')
      }, [isNarrow ? '均值差（观测 ' + fmtMinus(obsDiff.toFixed(2)) + '）' : 'B 组均值 − A 组均值（虚线：观测值 ' + fmtMinus(obsDiff.toFixed(2)) + '）']));
    }
  }

  function render() {
    styleTab(tabEdfBtn, mode === 'edf');
    styleTab(tabPermBtn, mode === 'perm');
    edfControls.hidden = mode !== 'edf';
    permControls.hidden = mode !== 'perm';
    if (mode === 'edf') renderEdfMode();
    else renderPermMode();
  }

  tabEdfBtn.addEventListener('click', () => {
    mode = 'edf';
    render();
  });
  tabPermBtn.addEventListener('click', () => {
    mode = 'perm';
    render();
  });
  distEl.addEventListener('change', () => {
    generateEdfSample();
    render();
  });
  nEl.addEventListener('input', () => {
    generateEdfSample();
    render();
  });
  redrawBtn.addEventListener('click', () => {
    edfSeed += 1;
    generateEdfSample();
    render();
  });
  presetEl.addEventListener('change', () => {
    lastShuffleIdx = null;
    render();
  });
  statEl.addEventListener('change', render);
  shuffleBtn.addEventListener('click', () => {
    lastShuffleIdx = Math.floor(shuffleRng() * allComb84.length);
    render();
  });
  small.addEventListener('change', render);

  window.courseLabParams['lab1-edf'] = () => ({
    MODE: mode,
    DIST: distEl.value,
    SAMPLE: currentSample,
    GROUP_A: permPresets[presetEl.value].a,
    GROUP_B: permPresets[presetEl.value].b,
    PERM_STAT: statEl.value
  });

  generateEdfSample();
  render();
})();
