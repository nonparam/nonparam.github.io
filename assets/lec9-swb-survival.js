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

  function board(container, name, height) {
    const width = small.matches ? 328 : 560;
    const svg = svgNode('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': name, class: 'stat-figure' });
    svg.append(svgNode('title', {}, name));
    byId(container).replaceChildren(svg);
    return { svg, width };
  }

  function appendRich(el, parts) {
    if (!Array.isArray(parts)) { el.textContent = String(parts); return; }
    el.replaceChildren();
    for (const part of parts) {
      if (typeof part === 'string') el.append(document.createTextNode(part));
      else {
        const node = document.createElement(part.tag);
        node.textContent = part.text;
        el.append(node);
      }
    }
  }

  function addRow(body, values) {
    const row = body.insertRow();
    for (const val of values) appendRich(row.insertCell(), val);
  }

  function formatP(p) {
    if (p === null || Number.isNaN(p)) return '—';
    if (p < 1e-4) return p.toExponential(2);
    return p.toFixed(4);
  }

  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }
  function normCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
  function chi2Df1Tail(x) { return x <= 0 ? 1 : Math.max(0, 2 * (1 - normCdf(Math.sqrt(x)))); }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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

  function spearman(x, y) {
    return pearson(averageRanks(x), averageRanks(y));
  }

  function median(arr) {
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length;
    return m % 2 === 1 ? s[(m - 1) >> 1] : 0.5 * (s[m / 2 - 1] + s[m / 2]);
  }

  // Tricube weighted local linear regression (LOWESS) on grid
  function lowessCurve(xs, ys, frac, gridX) {
    const n = xs.length;
    const k = Math.max(3, Math.min(n, Math.ceil(frac * n)));
    return gridX.map(x0 => {
      const dists = xs.map((x, i) => ({ d: Math.abs(x - x0), x, y: ys[i] })).sort((a, b) => a.d - b.d);
      const h = Math.max(dists[k - 1].d, 1e-6);
      let sw = 0, swx = 0, swy = 0, swxx = 0, swxy = 0;
      for (let i = 0; i < n; i++) {
        const u = Math.abs(xs[i] - x0) / h;
        if (u >= 1) continue;
        const w = Math.pow(1 - u * u * u, 3);
        const dx = xs[i] - x0;
        sw += w; swx += w * dx; swy += w * ys[i];
        swxx += w * dx * dx; swxy += w * dx * ys[i];
      }
      const det = sw * swxx - swx * swx;
      if (det > 1e-12) return (swxx * swy - swx * swxy) / det;
      return sw > 0 ? swy / sw : median(ys);
    });
  }

  function kdeEvaluate(data, grid, bw) {
    const n = data.length;
    const inv = 1 / (n * bw * Math.sqrt(2 * Math.PI));
    return grid.map(x => {
      let s = 0;
      for (let i = 0; i < n; i++) {
        const z = (x - data[i]) / bw;
        s += Math.exp(-0.5 * z * z);
      }
      return s * inv;
    });
  }

  // ==================== Lab 1: CGSS 2023 Subjective Well-Being (16 Provinces) ====================
  if (byId('lab9-swb')) {
    const PROVINCES = [
      { name: '上海', region: '东部', gdp: 18.93, happy: 0.831, urban: 0.831, rural: null },
      { name: '山西', region: '中部', gdp: 6.59,  happy: 0.824, urban: 0.830, rural: 0.803 },
      { name: '河南', region: '中部', gdp: 5.57,  happy: 0.805, urban: 0.838, rural: 0.769 },
      { name: '甘肃', region: '西部', gdp: 3.84,  happy: 0.802, urban: 0.919, rural: 0.762 },
      { name: '四川', region: '西部', gdp: 6.39,  happy: 0.800, urban: 0.828, rural: 0.765 },
      { name: '青海', region: '西部', gdp: 5.83,  happy: 0.793, urban: 0.778, rural: 0.840 },
      { name: '福建', region: '东部', gdp: 13.17, happy: 0.783, urban: 0.826, rural: 0.640 },
      { name: '安徽', region: '中部', gdp: 6.40,  happy: 0.770, urban: 0.802, rural: 0.749 },
      { name: '河北', region: '东部', gdp: 5.13,  happy: 0.768, urban: 0.810, rural: 0.728 },
      { name: '天津', region: '东部', gdp: 12.40, happy: 0.765, urban: 0.765, rural: null },
      { name: '江西', region: '中部', gdp: 5.87,  happy: 0.762, urban: 0.757, rural: 0.780 },
      { name: '云南', region: '西部', gdp: 3.29,  happy: 0.754, urban: 0.790, rural: 0.743 },
      { name: '吉林', region: '东北', gdp: 4.78,  happy: 0.734, urban: 0.747, rural: 0.727 },
      { name: '重庆', region: '西部', gdp: 8.11,  happy: 0.733, urban: 0.759, rural: 0.722 },
      { name: '辽宁', region: '东北', gdp: 6.72,  happy: 0.725, urban: 0.756, rural: 0.663 },
      { name: '广西', region: '西部', gdp: 3.69,  happy: 0.720, urban: 0.767, rural: 0.684 }
    ];

    const viewEl = byId('l9-swb-view');
    const fracEl = byId('l9-swb-frac');
    const dropEl = byId('l9-swb-drop');
    const resetBtn = byId('l9-swb-reset');

    // Exact two-sided paired Wilcoxon signed-rank p-value via enumeration (n <= 14 -> 2^14 = 16384)
    function wilcoxonPairedExact(diffs) {
      const nz = diffs.filter(d => Math.abs(d) > 1e-12);
      const n = nz.length;
      const ranks = averageRanks(nz.map(d => Math.abs(d)));
      let wPlus = 0, wMinus = 0;
      for (let i = 0; i < n; i++) {
        if (nz[i] > 0) wPlus += ranks[i];
        else wMinus += ranks[i];
      }
      const W = Math.min(wPlus, wMinus);
      const total = wPlus + wMinus;
      const rRb = total > 0 ? (wPlus - wMinus) / total : 0;
      const center = total / 2;
      const dev = Math.abs(wPlus - center) - 1e-11;
      const combos = 1 << n;
      let extreme = 0;
      for (let mask = 0; mask < combos; mask++) {
        let s = 0;
        for (let i = 0; i < n; i++) if ((mask >>> i) & 1) s += ranks[i];
        if (Math.abs(s - center) >= dev) extreme++;
      }
      return { W, wPlus, rRb, p: extreme / combos, n };
    }

    function renderSwb() {
      const view = viewEl.value;
      const frac = Number(fracEl.value);
      const dropName = dropEl.value;
      byId('l9-swb-frac-val').value = frac.toFixed(2);

      const active = dropName === 'none' ? PROVINCES : PROVINCES.filter(p => p.name !== dropName);
      const gdps = active.map(p => p.gdp);
      const haps = active.map(p => p.happy);
      const rho = spearman(gdps, haps);
      const rLin = pearson(gdps, haps);
      const baseRho = spearman(PROVINCES.map(p => p.gdp), PROVINCES.map(p => p.happy));
      const dRho = rho - baseRho;

      // OLS slope/intercept
      const mx = gdps.reduce((s, v) => s + v, 0) / gdps.length;
      const my = haps.reduce((s, v) => s + v, 0) / haps.length;
      let sxx = 0, sxy = 0;
      for (let i = 0; i < gdps.length; i++) { sxx += (gdps[i] - mx) ** 2; sxy += (gdps[i] - mx) * (haps[i] - my); }
      const b1 = sxy / sxx, b0 = my - b1 * mx;

      // Paired urban-rural on active provinces with both urban & rural
      const paired = active.filter(p => p.rural !== null);
      const uArr = paired.map(p => p.urban);
      const rArr = paired.map(p => p.rural);
      const diffs = paired.map(p => p.urban - p.rural);
      const wx = wilcoxonPairedExact(diffs);

      // Stage slopes on LOWESS curve
      const gridLow = [];
      for (let i = 0; i <= 70; i++) gridLow.push(3.0 + (i / 70) * 16.5);
      const yLow = lowessCurve(gdps, haps, frac, gridLow);
      const lowStage = yLow[6] - yLow[0]; // ~3.0 to ~4.4
      const midStage = yLow[22] - yLow[6]; // ~4.4 to ~8.2

      const tbody = byId('l9-swb-table');
      tbody.replaceChildren();
      addRow(tbody, ['Spearman 秩相关 ρ', rho.toFixed(4) + (dropName === 'none' ? '（基准）' : '（Δρ=' + (dRho >= 0 ? '+' : '') + dRho.toFixed(4) + '）'), '单调关联（稳健抗杠杆）']);
      addRow(tbody, ['Pearson 线性相关 r', rLin.toFixed(4) + '（OLS 斜率 ' + b1.toFixed(4) + '）', '易受上海高 GDP 杠杆拉升']);
      addRow(tbody, ['配对 Wilcoxon 符号秩', 'W = ' + wx.W.toFixed(1) + '，精确 p = ' + formatP(wx.p), ['n = ' + wx.n + ' 省，', { tag: 'i', text: 'r' }, { tag: 'sub', text: 'rb' }, ' = ' + wx.rRb.toFixed(3)]]);
      addRow(tbody, ['城乡中位数对比', '城镇 ' + median(uArr).toFixed(3) + ' vs 农村 ' + median(rArr).toFixed(3), '城镇中位数高 +' + (median(uArr) - median(rArr)).toFixed(3)]);

      let info;
      if (view === 'lowess') {
        info = '当前纳入 ' + active.length + ' 省' + (dropName === 'none' ? '（全部 16 省）' : '（已留一剔除' + dropName + '）') +
          '，LOWESS 窗口 frac = ' + frac.toFixed(2) + '。Spearman ρ = ' + rho.toFixed(4) +
          (dropName !== 'none' ? '（相对全样本 0.2500 变化 ' + (dRho >= 0 ? '+' : '') + dRho.toFixed(4) + '）' : '') +
          '；' + (frac <= 0.35 ? '注意：窗口过窄（≤0.35）时在 7–12 万元稀疏区间剧烈震荡，暴露小样本局部过拟合风险！' :
            '在 4–8 万元区间斜率放缓并趋于平稳，直观呈现省级“伊斯特林饱和平台”。');
        byId('l9-swb-out').textContent = info;
      } else {
        const bwScale = frac / 0.60;
        const prefix = '城乡配对核密度视图（n = ' + wx.n + ' 个含完整城乡数据省份，带宽缩放 ' + bwScale.toFixed(2) + '×）。' +
          '城镇分布整体右移且更集中（中位数 ' + median(uArr).toFixed(3) + '），农村更分散（中位数 ' + median(rArr).toFixed(3) +
          '），配对 Wilcoxon 符号秩 W = ' + wx.W.toFixed(1) + '，精确 p = ' + formatP(wx.p) + '，';
        info = prefix + '秩双列相关系数 = ' + wx.rRb.toFixed(3) + '。';
        appendRich(byId('l9-swb-out'), [prefix, { tag: 'i', text: 'r' }, { tag: 'sub', text: 'rb' }, ' = ' + wx.rRb.toFixed(3) + '。']);
      }

      const { svg, width } = board('l9-swb-plot', info, 232);
      if (view === 'lowess') {
        const left = 52, right = width - 20, top = 34, bottom = 186;
        const xMin = 2.5, xMax = 20.0, yMin = 0.68, yMax = 0.86;
        const xAt = x => left + ((x - xMin) / (xMax - xMin)) * (right - left);
        const yAt = y => bottom - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * (bottom - top);

        svg.append(svgNode('text', { x: 8, y: 19, class: 'axis-title' }, small.matches ? 'GDP vs 幸福感比例' : '人均 GDP 与省级幸福感比例（LOWESS vs OLS）'));
        svg.append(svgNode('text', { x: width - 8, y: 19, 'text-anchor': 'end', class: 'reference-label' }, small.matches ? '实线 LOWESS · 虚线 OLS' : '青实线：LOWESS　赭虚线：OLS'));

        // Stage dividers at 4万 and 8万
        for (const thr of [4, 8]) {
          svg.append(svgNode('line', { x1: xAt(thr), y1: top, x2: xAt(thr), y2: bottom, class: 'plot-grid' }));
          svg.append(svgNode('text', { x: xAt(thr) + 3, y: top + 12, class: 'tick', 'font-size': '11' }, thr + '万'));
        }
        svg.append(svgNode('path', { d: 'M ' + left + ' ' + top + ' V ' + bottom + ' H ' + right, fill: 'none', class: 'axis-edge' }));
        for (const yv of [0.70, 0.75, 0.80, 0.85]) {
          svg.append(svgNode('line', { x1: left, y1: yAt(yv), x2: right, y2: yAt(yv), class: 'plot-grid' }));
          svg.append(svgNode('text', { x: left - 6, y: yAt(yv) + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(2)));
        }
        for (const xv of [4, 8, 12, 16, 20]) {
          svg.append(svgNode('line', { x1: xAt(xv), y1: bottom, x2: xAt(xv), y2: bottom + 4, class: 'axis-edge' }));
          svg.append(svgNode('text', { x: xAt(xv), y: bottom + 17, 'text-anchor': 'middle', class: 'tick' }, xv));
        }
        svg.append(svgNode('text', { x: (left + right) / 2, y: 222, 'text-anchor': 'middle', class: 'axis-title' }, '人均 GDP（万元）'));

        // OLS line
        svg.append(svgNode('line', {
          x1: xAt(3.0), y1: yAt(b0 + b1 * 3.0), x2: xAt(19.5), y2: yAt(b0 + b1 * 19.5),
          stroke: refInk, 'stroke-width': 1.8, 'stroke-dasharray': '5 4'
        }));

        // LOWESS polyline
        const pts = gridLow.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(yLow[i]).toFixed(1)).join(' ');
        svg.append(svgNode('polyline', { points: pts, fill: 'none', stroke: dataInk, 'stroke-width': 2.5 }));

        // Province points + highlight key provinces
        const labelSet = new Set(['上海', '山西', '甘肃', '福建', '天津', '重庆', '辽宁', '广西']);
        for (const p of PROVINCES) {
          const isDropped = p.name === dropName;
          const cx = xAt(p.gdp), cy = yAt(p.happy);
          svg.append(svgNode('circle', {
            cx: cx.toFixed(1), cy: cy.toFixed(1), r: isDropped ? 5.5 : 4.2,
            fill: isDropped ? 'none' : dataInk,
            stroke: isDropped ? refInk : 'var(--plot-paper, #fbfcfa)',
            'stroke-width': isDropped ? 2 : 1.1,
            'stroke-dasharray': isDropped ? '2 2' : 'none',
            opacity: isDropped ? 0.9 : 0.92
          }));
          if (labelSet.has(p.name) && (!small.matches || ['上海', '山西', '甘肃', '广西', '重庆'].includes(p.name))) {
            const dx = p.name === '上海' ? -8 : (p.name === '广西' ? 6 : 6);
            const dy = p.name === '山西' ? -7 : (p.name === '重庆' ? 13 : (p.name === '天津' ? 13 : -5));
            const anc = p.name === '上海' ? 'end' : 'start';
            svg.append(svgNode('text', {
              x: (cx + dx).toFixed(1), y: (cy + dy).toFixed(1),
              'text-anchor': anc, class: isDropped ? 'reference-label' : 'tick', 'font-size': '11.5'
            }, isDropped ? p.name + '(剔)' : p.name));
          }
        }
      } else {
        // KDE comparison of urban vs rural (14 provinces)
        const left = 46, right = width - 18, top = 34, bottom = 186;
        const xMin = 0.58, xMax = 0.98;
        const bwScale = frac / 0.60;
        const std = arr => {
          const m = arr.reduce((s, v) => s + v, 0) / arr.length;
          return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1));
        };
        const bwU = Math.max(0.012, 1.06 * std(uArr) * Math.pow(uArr.length, -0.2) * bwScale);
        const bwR = Math.max(0.012, 1.06 * std(rArr) * Math.pow(rArr.length, -0.2) * bwScale);
        const grid = [];
        for (let i = 0; i <= 90; i++) grid.push(xMin + (i / 90) * (xMax - xMin));
        const dU = kdeEvaluate(uArr, grid, bwU);
        const dR = kdeEvaluate(rArr, grid, bwR);
        const yMax = Math.max(8, Math.max(...dU, ...dR) * 1.15);
        const xAt = x => left + ((x - xMin) / (xMax - xMin)) * (right - left);
        const yAt = y => bottom - (y / yMax) * (bottom - top);

        svg.append(svgNode('text', { x: 8, y: 19, class: 'axis-title' }, small.matches ? '城乡幸福感 KDE' : '城乡省级幸福感比例 KDE 分布对比'));
        svg.append(svgNode('text', { x: width - 8, y: 19, 'text-anchor': 'end', class: 'reference-label' }, '青实线：城镇　赭虚线：农村'));

        svg.append(svgNode('path', { d: 'M ' + left + ' ' + top + ' V ' + bottom + ' H ' + right, fill: 'none', class: 'axis-edge' }));
        for (const f of [0, 0.5, 1]) {
          const yv = f * yMax;
          svg.append(svgNode('line', { x1: left, y1: yAt(yv), x2: right, y2: yAt(yv), class: 'plot-grid' }));
          svg.append(svgNode('text', { x: left - 6, y: yAt(yv) + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(1)));
        }
        for (const xv of [0.60, 0.70, 0.80, 0.90]) {
          svg.append(svgNode('line', { x1: xAt(xv), y1: bottom, x2: xAt(xv), y2: bottom + 4, class: 'axis-edge' }));
          svg.append(svgNode('text', { x: xAt(xv), y: bottom + 17, 'text-anchor': 'middle', class: 'tick' }, xv.toFixed(2)));
        }
        svg.append(svgNode('text', { x: (left + right) / 2, y: 222, 'text-anchor': 'middle', class: 'axis-title' }, '省级幸福感比例（带宽缩放 ' + bwScale.toFixed(2) + '×）'));

        const polyU = [xAt(grid[0]).toFixed(1) + ',' + bottom].concat(grid.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(dU[i]).toFixed(1))).concat([xAt(grid[grid.length - 1]).toFixed(1) + ',' + bottom]).join(' ');
        svg.append(svgNode('polygon', { points: polyU, fill: tintFill, opacity: 0.55 }));
        svg.append(svgNode('polyline', { points: grid.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(dU[i]).toFixed(1)).join(' '), fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));
        svg.append(svgNode('polyline', { points: grid.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(dR[i]).toFixed(1)).join(' '), fill: 'none', stroke: refInk, 'stroke-width': 2.2, 'stroke-dasharray': '5 3' }));

        // Rug ticks
        for (const v of uArr) svg.append(svgNode('line', { x1: xAt(v), y1: bottom - 7, x2: xAt(v), y2: bottom, stroke: dataInk, 'stroke-width': 1.4 }));
        for (const v of rArr) svg.append(svgNode('line', { x1: xAt(v), y1: bottom, x2: xAt(v), y2: bottom + 6, stroke: refInk, 'stroke-width': 1.4 }));
      }
    }

    viewEl.addEventListener('change', renderSwb);
    fracEl.addEventListener('input', renderSwb);
    dropEl.addEventListener('change', renderSwb);
    resetBtn.addEventListener('click', () => { viewEl.value = 'lowess'; fracEl.value = '0.60'; dropEl.value = 'none'; renderSwb(); });
    small.addEventListener('change', renderSwb);
    window.courseLabParams['lab9-swb'] = () => ({
      VIEW_MODE: viewEl.value,
      LOWESS_FRAC: Number(fracEl.value),
      DROP_PROVINCE: dropEl.value
    });
    renderSwb();
  }

  // ==================== Lab 2: Clinical Trial Survival (Kaplan-Meier + Log-rank + RMST) ====================
  if (byId('lab9-survival')) {
    const stratEl = byId('l9-surv-strat');
    const censEl = byId('l9-surv-cens');
    const hrEl = byId('l9-surv-hr');
    const redrawBtn = byId('l9-surv-redraw');
    let seed = 902;
    let curCohort = null;

    const SCENARIOS = {
      ecog:  { g1: 'ECOG 0–1 组（体能较好）', g2: 'ECOG 2–3 组（体能受限）', n1: 56, n2: 34, shape1: 1.25, scale1: 420, shape2: 1.25, baseHr: 1.85 },
      sex:   { g1: '女性患者组',              g2: '男性患者组',              n1: 38, n2: 52, shape1: 1.22, scale1: 480, shape2: 1.22, baseHr: 1.55 },
      age:   { g1: '年龄 ≤ 71 岁组',          g2: '年龄 > 71 岁组',          n1: 62, n2: 28, shape1: 1.20, scale1: 380, shape2: 1.20, baseHr: 1.25 },
      cross: { g1: '新疗法组（早期风险高、长生存优）', g2: '标准对照组（中期稳定、后期衰退）', n1: 45, n2: 45, shape1: 0.72, scale1: 340, shape2: 2.05, baseHr: 1.00 }
    };

    function genWeibull(rng, shape, scale) {
      let u = rng();
      while (u <= 1e-10) u = rng();
      return scale * Math.pow(-Math.log(u), 1 / shape);
    }

    function generateCohort() {
      const key = stratEl.value;
      const cfg = SCENARIOS[key];
      const censRate = Number(censEl.value) / 100;
      const hr = Number(hrEl.value);
      const rng = makeRng(seed + key.charCodeAt(0) * 97 + Math.round(censRate * 1000) * 13 + Math.round(hr * 100) * 7);

      const scale2 = key === 'cross'
        ? cfg.scale1 * (1.15 / Math.pow(hr, 0.35))
        : cfg.scale1 / Math.pow(hr, 1 / cfg.shape2);

      function drawGroup(n, shape, scale) {
        const T = [], E = [];
        for (let i = 0; i < n; i++) {
          const tEvent = Math.min(920, Math.max(12, Math.round(genWeibull(rng, shape, scale))));
          let tObs = tEvent, ev = 1;
          if (censRate > 0 && rng() < censRate * 1.15) {
            const cTime = Math.max(15, Math.round(rng() * Math.min(820, tEvent * 1.35 + 40)));
            if (cTime < tEvent) { tObs = cTime; ev = 0; }
          }
          if (tObs >= 900) { tObs = 900; ev = 0; }
          T.push(tObs); E.push(ev);
        }
        return { T, E };
      }

      const d1 = drawGroup(cfg.n1, cfg.shape1, cfg.scale1);
      const d2 = drawGroup(cfg.n2, cfg.shape2, scale2);
      curCohort = { key, cfg, T1: d1.T, E1: d1.E, T2: d2.T, E2: d2.E };
    }

    function kaplanMeier(T, E) {
      const n = T.length;
      const times = Array.from(new Set(T)).sort((a, b) => a - b);
      let s = 1.0, gw = 0.0;
      const curve = [{ t: 0, s: 1.0, lo: 1.0, hi: 1.0, cens: false }];
      const censMarks = [];
      for (const t of times) {
        let atRisk = 0, d = 0, c = 0;
        for (let i = 0; i < n; i++) {
          if (T[i] >= t) atRisk++;
          if (T[i] === t) { if (E[i] === 1) d++; else c++; }
        }
        if (d > 0 && atRisk > 0) {
          s *= (1 - d / atRisk);
          if (atRisk > d) gw += d / (atRisk * (atRisk - d));
        }
        let lo = s, hi = s;
        if (s > 0 && s < 1 && gw > 0) {
          const seLogLog = Math.sqrt(gw) / Math.abs(Math.log(s));
          lo = Math.pow(s, Math.exp(1.96 * seLogLog));
          hi = Math.pow(s, Math.exp(-1.96 * seLogLog));
        } else if (s === 0) { lo = 0; hi = 0; }
        curve.push({ t, s, lo, hi, cens: c > 0 });
        if (c > 0) censMarks.push({ t, s });
      }
      function atTime(tau) {
        let val = 1.0;
        for (const pt of curve) { if (pt.t <= tau) val = pt.s; else break; }
        return val;
      }
      function medianTime() {
        for (const pt of curve) if (pt.s <= 0.5) return pt.t;
        return null;
      }
      function rmst(tau) {
        let area = 0, prevT = 0, prevS = 1.0;
        for (const pt of curve) {
          if (pt.t >= tau) { area += (tau - prevT) * prevS; return area; }
          area += (pt.t - prevT) * prevS;
          prevT = pt.t; prevS = pt.s;
        }
        area += (tau - prevT) * prevS;
        return area;
      }
      return { curve, censMarks, atTime, medianTime, rmst };
    }

    function weightedLogRank(T1, E1, T2, E2, weightType) {
      const evTimes = Array.from(new Set([
        ...T1.filter((_, i) => E1[i] === 1),
        ...T2.filter((_, i) => E2[i] === 1)
      ])).sort((a, b) => a - b);
      let num = 0, v = 0;
      for (const t of evTimes) {
        let n1 = 0, d1 = 0, n2 = 0, d2 = 0;
        for (let i = 0; i < T1.length; i++) { if (T1[i] >= t) n1++; if (T1[i] === t && E1[i] === 1) d1++; }
        for (let i = 0; i < T2.length; i++) { if (T2[i] >= t) n2++; if (T2[i] === t && E2[i] === 1) d2++; }
        const n = n1 + n2, d = d1 + d2;
        if (n <= 1 || d === 0) continue;
        const e1 = n1 * d / n;
        const varTerm = (n1 * n2 * d * (n - d)) / (n * n * (n - 1));
        const w = weightType === 'breslow' ? n : 1;
        num += w * (d1 - e1);
        v += w * w * varTerm;
      }
      const stat = v > 0 ? (num * num) / v : 0;
      return { stat, p: chi2Df1Tail(stat) };
    }

    function renderSurvival() {
      byId('l9-surv-cens-val').value = censEl.value + '%';
      byId('l9-surv-hr-val').value = Number(hrEl.value).toFixed(2) + '×';
      const { cfg, T1, E1, T2, E2, key } = curCohort;

      const km1 = kaplanMeier(T1, E1);
      const km2 = kaplanMeier(T2, E2);
      const lr = weightedLogRank(T1, E1, T2, E2, 'logrank');
      const br = weightedLogRank(T1, E1, T2, E2, 'breslow');
      const m1 = km1.medianTime(), m2 = km2.medianTime();
      const rmst1 = km1.rmst(365), rmst2 = km2.rmst(365);
      const obsCens = (E1.filter(e => e === 0).length + E2.filter(e => e === 0).length) / (E1.length + E2.length);

      const tbody = byId('l9-surv-table');
      tbody.replaceChildren();
      addRow(tbody, [cfg.g1, 'n = ' + T1.length + '（删失 ' + E1.filter(e => e === 0).length + '）', m1 ? m1 + ' 天' : '未达', (km1.atTime(180) * 100).toFixed(1) + '% / ' + (km1.atTime(365) * 100).toFixed(1) + '%', rmst1.toFixed(1) + ' 天']);
      addRow(tbody, [cfg.g2, 'n = ' + T2.length + '（删失 ' + E2.filter(e => e === 0).length + '）', m2 ? m2 + ' 天' : '未达', (km2.atTime(180) * 100).toFixed(1) + '% / ' + (km2.atTime(365) * 100).toFixed(1) + '%', rmst2.toFixed(1) + ' 天']);
      addRow(tbody, ['Log-rank 检验', '等权（比例风险最优）', ['χ', { tag: 'sup', text: '2' }, { tag: 'sub', text: '1' }, ' = ' + lr.stat.toFixed(3)], 'p = ' + formatP(lr.p), lr.p < 0.05 ? '拒绝同生存曲线' : '未达 5% 显著']);
      addRow(tbody, ['Gehan–Breslow 检验', ['风险集 ', { tag: 'i', text: 'n' }, { tag: 'sub', text: 'j' }, ' 加权（偏重早期）'], ['χ', { tag: 'sup', text: '2' }, { tag: 'sub', text: '1' }, ' = ' + br.stat.toFixed(3)], 'p = ' + formatP(br.p), '1年 RMST 差 ' + (rmst1 - rmst2 >= 0 ? '+' : '') + (rmst1 - rmst2).toFixed(1) + ' 天']);

      const info = '总样本 N = ' + (T1.length + T2.length) + '（实际右删失占比 ' + (obsCens * 100).toFixed(1) + '%）。' +
        '两组中位生存期：' + (m1 ? m1 + ' 天' : '未达中位') + ' vs ' + (m2 ? m2 + ' 天' : '未达中位') +
        '；Log-rank χ² = ' + lr.stat.toFixed(2) + '（p = ' + formatP(lr.p) + '），Breslow χ² = ' + br.stat.toFixed(2) + '（p = ' + formatP(br.p) + '）。' +
        (key === 'cross' ? '交叉风险下早/晚期差值在等权 Log-rank 中正负抵消，而偏重早期的 Breslow 与 RMST 更能捕捉阶段差异！' :
          (obsCens > 0.40 ? '高删失下尾部在险人数锐减，95% log-log 置信带明显扩张，长期生存率估计须格外审慎。' :
            '带删失标记（+）的阶梯曲线完整保留了未发生终点患者的随访信息。'));
      byId('l9-surv-out').textContent = info;

      const { svg, width } = board('l9-surv-plot', info, 234);
      const left = 46, right = width - 18, top = 34, bottom = 188;
      const xMax = 900;
      const xAt = t => left + (Math.min(xMax, t) / xMax) * (right - left);
      const yAt = s => bottom - s * (bottom - top);

      svg.append(svgNode('text', { x: 8, y: 19, class: 'axis-title' }, small.matches ? 'KM 生存曲线与 95% 置信带' : '分层 Kaplan–Meier 生存曲线（含删失 + 与 95% 置信带）'));
      svg.append(svgNode('text', { x: width - 8, y: 19, 'text-anchor': 'end', class: 'reference-label' }, small.matches ? '青：组1　赭：组2' : '青实线：组 1　赭虚线：组 2'));

      svg.append(svgNode('path', { d: 'M ' + left + ' ' + top + ' V ' + bottom + ' H ' + right, fill: 'none', class: 'axis-edge' }));
      for (const yv of [0, 0.25, 0.5, 0.75, 1.0]) {
        svg.append(svgNode('line', { x1: left, y1: yAt(yv), x2: right, y2: yAt(yv), class: yv === 0.5 ? 'reference-rule' : 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 6, y: yAt(yv) + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(2)));
      }
      for (const tv of [0, 180, 365, 540, 730, 900]) {
        svg.append(svgNode('line', { x1: xAt(tv), y1: bottom, x2: xAt(tv), y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: xAt(tv), y: bottom + 17, 'text-anchor': 'middle', class: 'tick' }, tv));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: 224, 'text-anchor': 'middle', class: 'axis-title' }, '随访生存时间 t（天）'));

      function drawStepBand(km, fill, opacity) {
        const up = [], dn = [];
        for (let i = 0; i < km.curve.length; i++) {
          const cur = km.curve[i];
          const nextT = i + 1 < km.curve.length ? km.curve[i + 1].t : xMax;
          up.push(xAt(cur.t).toFixed(1) + ',' + yAt(cur.hi).toFixed(1));
          up.push(xAt(nextT).toFixed(1) + ',' + yAt(cur.hi).toFixed(1));
          dn.push(xAt(cur.t).toFixed(1) + ',' + yAt(cur.lo).toFixed(1));
          dn.push(xAt(nextT).toFixed(1) + ',' + yAt(cur.lo).toFixed(1));
        }
        svg.append(svgNode('polygon', { points: up.concat(dn.reverse()).join(' '), fill, opacity }));
      }
      function drawStepLine(km, stroke, dash) {
        let d = 'M ' + xAt(0).toFixed(1) + ' ' + yAt(1).toFixed(1);
        for (let i = 1; i < km.curve.length; i++) {
          d += ' H ' + xAt(km.curve[i].t).toFixed(1) + ' V ' + yAt(km.curve[i].s).toFixed(1);
        }
        d += ' H ' + xAt(xMax).toFixed(1);
        const attrs = { d, fill: 'none', stroke, 'stroke-width': 2.3 };
        if (dash) attrs['stroke-dasharray'] = dash;
        svg.append(svgNode('path', attrs));
        for (const m of km.censMarks) {
          const cx = xAt(m.t), cy = yAt(m.s);
          svg.append(svgNode('path', { d: 'M ' + (cx - 3).toFixed(1) + ' ' + cy.toFixed(1) + ' h 6 M ' + cx.toFixed(1) + ' ' + (cy - 3).toFixed(1) + ' v 6', stroke, 'stroke-width': 1.25 }));
        }
      }

      drawStepBand(km1, tintFill, 0.55);
      drawStepLine(km1, dataInk, null);
      drawStepLine(km2, refInk, '5 3');
    }

    stratEl.addEventListener('change', () => {
      hrEl.value = SCENARIOS[stratEl.value].baseHr.toFixed(2);
      generateCohort(); renderSurvival();
    });
    censEl.addEventListener('input', () => { generateCohort(); renderSurvival(); });
    hrEl.addEventListener('input', () => { generateCohort(); renderSurvival(); });
    redrawBtn.addEventListener('click', () => { seed += 1; generateCohort(); renderSurvival(); });
    small.addEventListener('change', renderSurvival);
    window.courseLabParams['lab9-survival'] = () => ({
      SCENARIO: stratEl.value,
      T1: curCohort.T1,
      E1: curCohort.E1,
      T2: curCohort.T2,
      E2: curCohort.E2
    });
    generateCohort();
    renderSurvival();
  }
})();
