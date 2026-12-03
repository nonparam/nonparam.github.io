(() => {
  'use strict';
  const byId = id => document.getElementById(id);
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

  function fmtTick(v) {
    const av = Math.abs(v);
    if (av < 1e-9) return '0';
    if (av >= 1000) return fmtMinus(Math.round(v));
    if (av >= 100) return fmtMinus(v.toFixed(0));
    if (av >= 10) return fmtMinus(v.toFixed(1).replace(/\.0$/, ''));
    return fmtMinus(v.toFixed(1));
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

  // Deterministic PRNG (Mulberry32) + Box-Muller standard normal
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

  function mean(arr) {
    return arr.reduce((s, v) => s + v, 0) / arr.length;
  }

  function median(arr) {
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
  }

  function quantile(sorted, p) {
    const idx = p * (sorted.length - 1);
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] * (hi - idx) + sorted[hi] * (idx - lo);
  }

  function sampleStd(arr) {
    const m = mean(arr);
    const ss = arr.reduce((s, v) => s + (v - m) * (v - m), 0);
    return Math.sqrt(ss / Math.max(1, arr.length - 1));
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

  function pearsonAndOls(xs, ys) {
    const mx = mean(xs), my = mean(ys);
    let sxx = 0, syy = 0, sxy = 0;
    for (let i = 0; i < xs.length; i++) {
      const dx = xs[i] - mx, dy = ys[i] - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }
    const r = (sxx > 0 && syy > 0) ? sxy / Math.sqrt(sxx * syy) : 0;
    const slope = sxx > 0 ? sxy / sxx : 0;
    const intercept = my - slope * mx;
    return { r, slope, intercept };
  }

  function normPdf(x, mu, sd) {
    const z = (x - mu) / sd;
    return Math.exp(-0.5 * z * z) / (Math.sqrt(2 * Math.PI) * sd);
  }

  // ==================== Lab 0.1: Robustness & Rank Magic ====================
  if (byId('lab0-rank')) {
    const modeEl = byId('l0-rank-mode');
    const ampEl = byId('l0-rank-amp');
    const ampLabelEl = byId('l0-rank-amp-label');
    const ampValEl = byId('l0-rank-amp-val');
    const resetBtn = byId('l0-rank-reset');
    const N = 16;

    // Pre-generate deterministic base arrays for each scenario
    const rngMono = makeRng(202601);
    const monoX = [];
    const monoZ = [];
    for (let i = 0; i < N; i++) {
      const xi = Number((0.2 + (3.4 * i) / (N - 1) + 0.04 * randNormal(rngMono)).toFixed(4));
      monoX.push(xi);
    }
    for (let i = 0; i < N; i++) {
      monoZ.push(monoX[i] + 0.16 * randNormal(rngMono));
    }

    const rngOut = makeRng(202602);
    const outX = [];
    const outYBase = [];
    for (let i = 0; i < N; i++) {
      const xi = Number((1.0 + (9.0 * i) / (N - 1)).toFixed(3));
      outX.push(xi);
      outYBase.push(Number((2.0 + 1.5 * xi + 0.75 * randNormal(rngOut)).toFixed(3)));
    }

    const rngLin = makeRng(202603);
    const linX = [];
    const linEps = [];
    for (let i = 0; i < N; i++) {
      linX.push(Number((1.0 + (9.0 * i) / (N - 1)).toFixed(3)));
      linEps.push(randNormal(rngLin));
    }

    const modeMeta = {
      mono: {
        label: '指数曲率系数',
        min: '0.2', max: '2.5', step: '0.1', def: '1.4',
        fmt: v => v.toFixed(1),
        paramName: 'curvature_k'
      },
      outlier: {
        label: '离群点纵向偏移',
        min: '0', max: '80', step: '2', def: '44',
        fmt: v => '+' + Math.round(v),
        paramName: 'outlier_shift'
      },
      linear: {
        label: '观测噪声强度',
        min: '0.2', max: '2.4', step: '0.2', def: '0.8',
        fmt: v => v.toFixed(1),
        paramName: 'noise_sd'
      }
    };

    function applyModeDefaults() {
      const m = modeMeta[modeEl.value];
      ampLabelEl.textContent = m.label;
      ampEl.min = m.min;
      ampEl.max = m.max;
      ampEl.step = m.step;
      ampEl.value = m.def;
    }

    function currentData() {
      const mode = modeEl.value;
      const amp = Number(ampEl.value);
      let xs, ys;
      if (mode === 'mono') {
        xs = monoX.slice();
        ys = monoZ.map(z => Number(Math.exp(amp * z).toFixed(3)));
      } else if (mode === 'outlier') {
        xs = outX.slice();
        ys = outYBase.slice();
        ys[0] = Number((outYBase[0] + amp).toFixed(3));
      } else {
        xs = linX.slice();
        ys = linX.map((x, i) => Number((2.0 + 1.4 * x + amp * linEps[i]).toFixed(3)));
      }
      return { mode, amp, xs, ys };
    }

    function drawScatterPanel(svg, box, xs, ys, opts) {
      const { xMin, xMax, yMin, yMax, titleParts, xLabelParts, showTicks, highlightIdx, ols, isRank, onDragDelta } = opts;
      const { l, r, t, b } = box;
      const xSpan = Math.max(1e-6, xMax - xMin);
      const ySpan = Math.max(1e-6, yMax - yMin);
      const sx = v => l + ((v - xMin) / xSpan) * (r - l);
      const sy = v => b - ((v - yMin) / ySpan) * (b - t);

      svg.append(svgTextParts({
        x: opts.titleX,
        y: opts.titleY,
        class: 'axis-title',
        style: 'font-size:' + (small.matches ? '12.5px' : '13.5px')
      }, titleParts));

      if (opts.subText) {
        svg.append(svgNode('text', {
          x: opts.subX,
          y: opts.subY,
          'text-anchor': opts.subAnchor || 'start',
          class: 'reference-label',
          style: 'font-size:' + (small.matches ? '11px' : '11.5px')
        }, opts.subText));
      }

      // Grid & frame
      const yTicks = isRank ? [1, 8, N] : [yMin, 0.5 * (yMin + yMax), yMax];
      for (const yv of yTicks) {
        const py = sy(yv);
        svg.append(svgNode('line', { x1: l, y1: py, x2: r, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', {
          x: l - 6, y: py + 4, 'text-anchor': 'end', class: 'tick', style: 'font-size:11.5px'
        }, isRank ? String(yv) : fmtTick(yv)));
      }

      svg.append(svgNode('rect', { x: l, y: t, width: r - l, height: b - t, fill: 'none', class: 'axis-edge' }));

      // OLS dashed line clipped to panel y-range
      if (ols) {
        const segPts = [];
        for (let g = 0; g <= 40; g++) {
          const xv = xMin + (g / 40) * xSpan;
          const yv = ols.intercept + ols.slope * xv;
          if (yv >= yMin && yv <= yMax) {
            segPts.push(sx(xv).toFixed(1) + ',' + sy(yv).toFixed(1));
          }
        }
        if (segPts.length >= 2) {
          svg.append(svgNode('polyline', {
            points: segPts.join(' '),
            fill: 'none',
            class: 'reference-rule'
          }));
        }
      }

      // Points
      for (let i = 0; i < xs.length; i++) {
        if (i === highlightIdx) continue;
        const c = svgNode('circle', {
          cx: sx(xs[i]).toFixed(1),
          cy: sy(ys[i]).toFixed(1),
          r: 3.8,
          fill: dataInk,
          opacity: 0.85
        });
        c.append(svgNode('title', {}, isRank
          ? '第 ' + (i + 1) + ' 例：秩 (' + xs[i] + ', ' + ys[i] + ')'
          : '第 ' + (i + 1) + ' 例：(' + xs[i].toFixed(2) + ', ' + ys[i].toFixed(2) + ')'));
        svg.append(c);
      }

      // Highlighted outlier point (draggable vertically in original panel)
      if (highlightIdx !== null && highlightIdx >= 0) {
        const cx = sx(xs[highlightIdx]);
        const cy = sy(ys[highlightIdx]);
        svg.append(svgNode('circle', {
          cx: cx.toFixed(1), cy: cy.toFixed(1), r: 8.5,
          fill: 'none', stroke: refInk, 'stroke-width': 1.5, 'stroke-dasharray': '3 2', opacity: 0.8
        }));
        const dot = svgNode('circle', {
          cx: cx.toFixed(1), cy: cy.toFixed(1), r: 5.2,
          fill: refInk, stroke: paperFill, 'stroke-width': 1.8
        });
        dot.append(svgNode('title', {}, isRank
          ? '离群观测在秩空间的位置：(' + xs[highlightIdx] + ', ' + ys[highlightIdx] + ')'
          : '离群观测：(' + xs[highlightIdx].toFixed(2) + ', ' + ys[highlightIdx].toFixed(2) + ')，可上下拖曳'));
        svg.append(dot);

        if (onDragDelta) {
          const hit = svgNode('circle', {
            cx: cx.toFixed(1), cy: cy.toFixed(1), r: 15,
            fill: 'transparent', style: 'cursor:ns-resize;touch-action:none'
          });
          hit.addEventListener('pointerdown', ev => {
            ev.preventDefault();
            hit.setPointerCapture(ev.pointerId);
            const move = mev => {
              const rect = svg.getBoundingClientRect();
              const vb = svg.viewBox.baseVal;
              const pySvg = ((mev.clientY - rect.top) / rect.height) * vb.height;
              const yVal = yMin + ((b - pySvg) / (b - t)) * ySpan;
              const rawDelta = yVal - outYBase[0];
              const clamped = Math.max(0, Math.min(80, Math.round(rawDelta / 2) * 2));
              onDragDelta(clamped, false);
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              onDragDelta(Number(ampEl.value), true);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
          });
          svg.append(hit);
        }
      }

      // X ticks & title
      const xTicks = isRank ? [1, 8, N] : showTicks;
      for (const xv of xTicks) {
        const px = sx(xv);
        svg.append(svgNode('line', { x1: px, y1: b, x2: px, y2: b + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', {
          x: px, y: b + 17, 'text-anchor': 'middle', class: 'tick', style: 'font-size:11.5px'
        }, isRank ? String(xv) : fmtTick(xv)));
      }
      svg.append(svgTextParts({
        x: (l + r) / 2, y: b + 36, 'text-anchor': 'middle', class: 'axis-title', style: 'font-size:12px'
      }, xLabelParts));
    }

    function renderRankLab() {
      const { mode, amp, xs, ys } = currentData();
      ampValEl.value = modeMeta[mode].fmt(amp);

      const rx = averageRanks(xs);
      const ry = averageRanks(ys);
      const origStats = pearsonAndOls(xs, ys);
      const rankStats = pearsonAndOls(rx, ry);
      const meanY = mean(ys);
      const medY = median(ys);

      // Comparison table
      const tbody = byId('l0-rank-table');
      tbody.replaceChildren();
      addRow(tbody, [
        'Pearson 线性相关系数 \\(r\\)',
        fmtMinus(origStats.r.toFixed(4)),
        mode === 'mono'
          ? '对非线性弯曲敏感，曲率增大时明显偏低'
          : (mode === 'outlier'
            ? (amp >= 20 ? '已被单个极端点严重拉偏（斜率 ' + fmtMinus(origStats.slope.toFixed(2)) + '）' : '无极端点时精准刻画线性强度')
            : '正态线性下渐近方差最小，效率最高')
      ]);
      addRow(tbody, [
        'Spearman 秩相关系数 \\(\\rho_S\\)',
        fmtMinus(rankStats.r.toFixed(4)),
        mode === 'mono'
          ? '严格单调变换完全保序，\\(\\rho_S\\) 恒定不变'
          : (mode === 'outlier'
            ? (amp >= 20 ? '离群点秩次最高只到 16，继续拉高不再变化' : '在秩空间稳健保持正单调趋势')
            : '与 Pearson \\(r\\) 高度接近，效率损失极小')
      ]);
      addRow(tbody, [
        '\\(Y\\) 样本均值 \\(\\bar{Y}\\)',
        fmtMinus(meanY.toFixed(2)),
        mode === 'outlier' ? '随单个离群值线性漂移（崩溃点为 \\(0\\)）'
          : (mode === 'mono' ? '受右侧大数值强力牵引，远高于中位数' : '与中位数基本重合')
      ]);
      addRow(tbody, [
        '\\(Y\\) 样本中位数 \\(\\operatorname{med}(Y)\\)',
        fmtMinus(medY.toFixed(2)),
        mode === 'outlier' ? '仅依赖中间次序，单个极端点无法撼动'
          : (mode === 'mono' ? '稳健反映典型水平，不受尾部爆炸牵引' : '对称分布下与样本均值一致')
      ]);
      renderMathSafe(tbody);

      // Summary sentence
      const outEl = byId('l0-rank-out');
      let msg = '';
      if (mode === 'mono') {
        msg = '单调非线性（指数曲率 \\(k = ' + amp.toFixed(1) + '\\)）：Pearson \\(r = ' + origStats.r.toFixed(4) +
          '\\)，而 Spearman 秩相关始终锁定 \\(\\rho_S = ' + rankStats.r.toFixed(4) +
          '\\)；同时 \\(\\bar{Y} = ' + meanY.toFixed(2) + '\\) 远高于中位数 \\(' + medY.toFixed(2) +
          '\\)。无论曲率怎么增大，右图秩空间散点纹丝不动。';
      } else if (mode === 'outlier') {
        msg = '含离群点（偏移 \\(+' + Math.round(amp) + '\\)，\\(Y_1 = ' + ys[0].toFixed(2) + '\\)）：Pearson \\(r = ' +
          origStats.r.toFixed(4) + '\\)（OLS 斜率 \\(' + origStats.slope.toFixed(2) + '\\)），Spearman \\(\\rho_S = ' +
          rankStats.r.toFixed(4) + '\\)，均值 \\(\\bar{Y} = ' + meanY.toFixed(2) + '\\) 对比中位数 \\(' + medY.toFixed(2) + '\\)。' +
          (amp >= 20 ? '当离群点高于其余观测后，继续上拉至 80，\\(\\rho_S\\) 与中位数均不再移动，而 \\(r\\) 甚至翻转为负。' :
            '试着把滑块向右拖到 +40 以上，或直接上下拖曳左图中的赭色点，观察线性相关如何崩溃。');
      } else {
        msg = '强正态线性（噪声 \\(\\sigma = ' + amp.toFixed(1) + '\\)）：Pearson \\(r = ' + origStats.r.toFixed(4) +
          '\\) 与 Spearman \\(\\rho_S = ' + rankStats.r.toFixed(4) + '\\) 非常接近，均值 \\(' + meanY.toFixed(2) +
          '\\) 与中位数 \\(' + medY.toFixed(2) + '\\) 一致——在参数假设成立时，秩方法几乎不损失效率。';
      }
      outEl.textContent = msg;
      renderMathSafe(outEl);

      // Dual-view SVG
      const isNarrow = small.matches;
      const height = isNarrow ? 484 : 276;
      const aria = '原始空间散点与秩空间散点双视图对比。当前 Pearson 相关 ' + origStats.r.toFixed(3) +
        '，Spearman 秩相关 ' + rankStats.r.toFixed(3) + '。';
      const { svg, width } = board('l0-rank-plot', aria, height);

      const xMinData = Math.min(...xs), xMaxData = Math.max(...xs);
      const xPad = 0.08 * (xMaxData - xMinData);
      const xMin = xMinData - xPad, xMax = xMaxData + xPad;
      const yMinData = Math.min(...ys), yMaxData = Math.max(...ys);
      const yFixedMax = mode === 'outlier' ? Math.max(90, yMaxData + 4) : yMaxData + 0.10 * Math.max(1, yMaxData - yMinData);
      const yFixedMin = mode === 'outlier' ? 0 : Math.min(0, yMinData - 0.08 * Math.max(1, yMaxData - yMinData));
      const xTicks = [xMinData, 0.5 * (xMinData + xMaxData), xMaxData];

      const leftBox = isNarrow
        ? { l: 52, r: width - 18, t: 60, b: 192 }
        : { l: 52, r: 254, t: 62, b: 218 };
      const rightBox = isNarrow
        ? { l: 52, r: width - 18, t: 298, b: 426 }
        : { l: 326, r: width - 22, t: 62, b: 218 };

      const dragCb = mode === 'outlier'
        ? (newDelta, emitChange) => {
            ampEl.value = String(newDelta);
            renderRankLab();
            if (emitChange) ampEl.dispatchEvent(new Event('change', { bubbles: true }));
          }
        : null;

      drawScatterPanel(svg, leftBox, xs, ys, {
        xMin, xMax, yMin: yFixedMin, yMax: yFixedMax,
        titleParts: ['原始空间 (X', { sub: 'i' }, ', Y', { sub: 'i' }, ')'],
        titleX: 10, titleY: 20,
        subText: mode === 'outlier' ? '虚线：OLS · 可上下拖曳赭点' : '虚线：最小二乘（OLS）拟合线',
        subX: 10, subY: 42, subAnchor: 'start',
        xLabelParts: ['原始变量 X（r = ' + fmtMinus(origStats.r.toFixed(3)) + '）'],
        showTicks: xTicks,
        highlightIdx: mode === 'outlier' ? 0 : null,
        ols: origStats,
        isRank: false,
        onDragDelta: dragCb
      });

      drawScatterPanel(svg, rightBox, rx, ry, {
        xMin: 0.4, xMax: N + 0.6, yMin: 0.4, yMax: N + 0.6,
        titleParts: ['秩空间 (rank X', { sub: 'i' }, ', rank Y', { sub: 'i' }, ')'],
        titleX: isNarrow ? 10 : 292,
        titleY: isNarrow ? 258 : 20,
        subText: '虚线：秩空间线性趋势',
        subX: isNarrow ? 10 : 292,
        subY: isNarrow ? 280 : 42,
        subAnchor: 'start',
        xLabelParts: ['X 的秩次（ρ', { sub: 'S' }, ' = ' + fmtMinus(rankStats.r.toFixed(3)) + '）'],
        showTicks: [1, 8, N],
        highlightIdx: mode === 'outlier' ? 0 : null,
        ols: rankStats,
        isRank: true,
        onDragDelta: null
      });
    }

    modeEl.addEventListener('change', () => {
      applyModeDefaults();
      renderRankLab();
    });
    ampEl.addEventListener('input', renderRankLab);
    resetBtn.addEventListener('click', () => {
      applyModeDefaults();
      renderRankLab();
    });
    small.addEventListener('change', renderRankLab);

    window.courseLabParams['lab0-rank'] = () => {
      const { mode, amp, xs, ys } = currentData();
      return {
        SCENARIO: mode,
        PARAM_NAME: modeMeta[mode].paramName,
        PARAM_VALUE: amp,
        X: xs,
        Y: ys
      };
    };

    applyModeDefaults();
    renderRankLab();
  }

  // ==================== Lab 0.2: KDE Bumps & Bias-Variance Tradeoff ====================
  if (byId('lab0-kde')) {
    const distEl = byId('l0-kde-dist');
    const hEl = byId('l0-kde-h');
    const hValEl = byId('l0-kde-h-val');
    const bumpsEl = byId('l0-kde-bumps');
    const silBtn = byId('l0-kde-silverman');
    const N = 26;

    const specs = {
      bimodal: {
        name: '双峰混合（收入/两群异质）',
        seed: 340,
        xMin: -0.4, xMax: 7.8, ticks: [0, 2, 4, 6],
        draw: rng => rng() < 0.56 ? (1.9 + 0.52 * randNormal(rng)) : (5.3 + 0.58 * randNormal(rng)),
        pdf: x => 0.56 * normPdf(x, 1.9, 0.52) + 0.44 * normPdf(x, 5.3, 0.58)
      },
      skew: {
        name: '右偏重尾（对数正态）',
        seed: 448,
        xMin: -0.8, xMax: 7.2, ticks: [0, 2, 4, 6],
        draw: rng => Math.exp(0.55 + 0.58 * randNormal(rng)),
        pdf: x => x <= 0 ? 0 : Math.exp(-0.5 * ((Math.log(x) - 0.55) / 0.58) ** 2) / (x * 0.58 * Math.sqrt(2 * Math.PI))
      },
      normal: {
        name: '单峰正态',
        seed: 300,
        xMin: -0.4, xMax: 7.4, ticks: [0, 2, 4, 6],
        draw: rng => 3.5 + 1.05 * randNormal(rng),
        pdf: x => normPdf(x, 3.5, 1.05)
      }
    };

    const cachedSamples = {};
    for (const [key, sp] of Object.entries(specs)) {
      const rng = makeRng(sp.seed);
      const arr = [];
      for (let i = 0; i < N; i++) arr.push(Number(sp.draw(rng).toFixed(4)));
      cachedSamples[key] = arr;
    }

    function silvermanH(sample) {
      const sorted = sample.slice().sort((a, b) => a - b);
      const sd = sampleStd(sample);
      const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
      const sig = Math.min(sd, iqr / 1.34);
      return 0.9 * sig * Math.pow(sample.length, -0.2);
    }

    function renderKdeLab() {
      const key = distEl.value;
      const sp = specs[key];
      const sample = cachedSamples[key];
      const h = Number(hEl.value);
      const showBumps = bumpsEl.checked;
      hValEl.value = h.toFixed(2);

      const muHat = mean(sample);
      const sdHat = sampleStd(sample);
      const hSil = silvermanH(sample);

      const G = 240;
      const dx = (sp.xMax - sp.xMin) / G;
      const xs = [], fKde = [], fNorm = [], fTrue = [];
      let iseKde = 0, iseNorm = 0, l1Diff = 0, maxY = 0;
      for (let g = 0; g <= G; g++) {
        const x = sp.xMin + g * dx;
        xs.push(x);
        let sumK = 0;
        for (let i = 0; i < N; i++) {
          const u = (x - sample[i]) / h;
          sumK += Math.exp(-0.5 * u * u);
        }
        const fk = sumK / (N * h * Math.sqrt(2 * Math.PI));
        const fn = normPdf(x, muHat, sdHat);
        const ft = sp.pdf(x);
        fKde.push(fk);
        fNorm.push(fn);
        fTrue.push(ft);
        const wt = (g === 0 || g === G) ? 0.5 : 1;
        iseKde += wt * (fk - ft) * (fk - ft) * dx;
        iseNorm += wt * (fn - ft) * (fn - ft) * dx;
        l1Diff += wt * Math.abs(fk - fn) * dx;
        if (fk > maxY) maxY = fk;
        if (fn > maxY) maxY = fn;
      }
      maxY = Math.max(0.32, maxY * 1.15);

      let modes = 0;
      let peakY = 0;
      for (let g = 2; g < G - 1; g++) {
        if (fKde[g] > peakY) peakY = fKde[g];
        if (fKde[g] > fKde[g - 1] && fKde[g] >= fKde[g + 1] && fKde[g] > 0.025) modes++;
      }

      const ratio = h / hSil;
      let statusLabel, statusDesc;
      if (ratio < 0.58) {
        statusLabel = '欠平滑（高方差）';
        statusDesc = '单点小凸包过窄，叠加曲线被抽样噪声扯出多处尖刺假峰';
      } else if (ratio > 1.55) {
        statusLabel = '过平滑（高偏差）';
        statusDesc = key === 'bimodal'
          ? '单点小凸包过宽，两群峰谷被过度展平为单峰'
          : '单点小凸包过宽，峰值被显著压低、尾部过度扩张';
      } else {
        statusLabel = '适中（偏差–方差平衡）';
        statusDesc = key === 'bimodal'
          ? '清晰呈现双峰异质结构，兼顾局部形态与平滑度'
          : (key === 'skew' ? '准确刻画左陡右缓的偏态长尾' : '与对称单峰正态曲线高度贴合');
      }

      const tbody = byId('l0-kde-table');
      tbody.replaceChildren();
      addRow(tbody, [
        '当前带宽与平滑状态',
        '\\(h = ' + h.toFixed(2) + '\\)（Silverman \\(' + hSil.toFixed(2) + '\\)）',
        statusLabel + '：' + statusDesc
      ]);
      addRow(tbody, [
        'KDE 检出峰数与峰值',
        modes + ' 个峰（峰值密度 ' + peakY.toFixed(3) + '）',
        key === 'bimodal'
          ? (modes === 2 ? '准确捕捉两群双峰结构' : (modes > 2 ? '存在由小带宽导致的噪声假峰' : '双峰特征已被大带宽抹平'))
          : (modes === 1 ? '正确识别单峰形态' : '出现多余噪声次峰，可适度增大带宽')
      ]);
      addRow(tbody, [
        'KDE 相对真实密度的积分平方误差',
        '\\(\\mathrm{ISE}_{\\mathrm{KDE}} = ' + iseKde.toFixed(4) + '\\)',
        iseKde < iseNorm
          ? '低于强行正态拟合（\\(' + iseNorm.toFixed(4) + '\\)），非参数更忠实于数据'
          : (key === 'normal' ? '正态总体下参数模型略有效率优势（\\(' + iseNorm.toFixed(4) + '\\)）'
            : '当前带宽偏离最优区间，点击 Silverman 按钮观察误差回落')
      ]);
      addRow(tbody, [
        '参数正态拟合 \\(N(\\hat\\mu, \\hat\\sigma^2)\\)',
        '\\(\\hat\\mu = ' + muHat.toFixed(2) + ',\\ \\hat\\sigma = ' + sdHat.toFixed(2) + '\\)',
        '与当前 KDE 的总变差差异 \\(\\int|\\hat f_h - \\hat f_{\\mathcal{N}}| = ' + l1Diff.toFixed(3) + '\\)'
      ]);
      renderMathSafe(tbody);

      const outEl = byId('l0-kde-out');
      outEl.textContent = sp.name + '（\\(n = ' + N + '\\)）：当前带宽 \\(h = ' + h.toFixed(2) + '\\) 处于「' + statusLabel +
        '」，检出 ' + modes + ' 个峰；KDE 对真实密度的积分平方误差 \\(\\mathrm{ISE} = ' + iseKde.toFixed(4) +
        '\\)，而强行按均值方差拟合的正态曲线 \\(\\mathrm{ISE} = ' + iseNorm.toFixed(4) + '\\)。' +
        (key === 'bimodal' ? '强行正态假设把两群人硬揉成一个虚幻的“平均单峰”，而每个样本点放一个高斯小凸包叠加的 KDE 无需预设形状即可自动看见双峰。'
          : (key === 'skew' ? '参数正态曲线对称地把大量概率质量错误泄漏到负半轴，而 KDE 自动贴合右偏长尾。'
            : '当真实总体本身就是单峰正态时，适中带宽下的 KDE 与参数正态曲线高度一致。'));
      renderMathSafe(outEl);

      // Draw SVG
      const isNarrow = small.matches;
      const height = 282;
      const aria = '核密度估计与单点高斯核小凸包对比图。当前分布' + sp.name + '，带宽 ' + h.toFixed(2) +
        '，状态' + statusLabel + '，检出 ' + modes + ' 个峰。';
      const { svg, width } = board('l0-kde-plot', aria, height);
      const left = isNarrow ? 44 : 48;
      const right = width - 16;
      const top = 62;
      const bottom = height - 54;
      const xAt = x => left + ((x - sp.xMin) / (sp.xMax - sp.xMin)) * (right - left);
      const yAt = y => bottom - (y / maxY) * (bottom - top);

      // Header & legend (explicit style font-size to override .stat-figure text 14px)
      svg.append(svgNode('text', {
        x: 10, y: 20, class: 'axis-title', style: 'font-size:' + (isNarrow ? '12.5px' : '13.5px')
      }, isNarrow ? '核密度估计与小凸包' : '核密度估计（KDE）：“小凸包叠加”'));
      svg.append(svgNode('text', {
        x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label', style: 'font-size:' + (isNarrow ? '11px' : '12px')
      }, 'h = ' + h.toFixed(2) + '（建议 ' + hSil.toFixed(2) + '）'));

      // Row 2 swatch legend
      let lx = 10;
      const ly = 42;
      const legStyle = 'font-size:' + (isNarrow ? '10.5px' : '11.5px');
      svg.append(svgNode('line', { x1: lx, y1: ly - 4, x2: lx + 16, y2: ly - 4, stroke: dataInk, 'stroke-width': 2.4 }));
      svg.append(svgNode('text', { x: lx + 20, y: ly, class: 'tick', style: legStyle }, 'KDE 叠加曲线'));
      lx += isNarrow ? 96 : 114;
      svg.append(svgNode('line', { x1: lx, y1: ly - 4, x2: lx + 16, y2: ly - 4, stroke: refInk, 'stroke-width': 2.0, 'stroke-dasharray': '5 3' }));
      svg.append(svgNode('text', { x: lx + 20, y: ly, class: 'tick', style: legStyle }, '参数正态拟合'));
      if (showBumps) {
        lx += isNarrow ? 94 : 114;
        svg.append(svgNode('line', { x1: lx, y1: ly - 4, x2: lx + 14, y2: ly - 4, stroke: dataInk, 'stroke-width': 1.1, 'stroke-dasharray': '2 2', opacity: 0.75 }));
        svg.append(svgNode('text', { x: lx + 18, y: ly, class: 'tick', style: legStyle }, isNarrow ? '单点核' : '单点高斯核小凸包'));
      }

      // Horizontal grid & Y ticks
      for (let k = 0; k <= 4; k++) {
        const yv = (maxY * k) / 4;
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', {
          x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick', style: 'font-size:11.5px'
        }, yv.toFixed(2)));
      }

      // Subtle shaded area under KDE
      const areaPts = [xAt(sp.xMin).toFixed(1) + ',' + bottom.toFixed(1)]
        .concat(xs.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(fKde[i]).toFixed(1)))
        .concat([xAt(sp.xMax).toFixed(1) + ',' + bottom.toFixed(1)]);
      svg.append(svgNode('polygon', { points: areaPts.join(' '), fill: tintFill, opacity: 0.35 }));

      // Scaled single-point Gaussian kernel bumps: (1 / (n * h)) * phi((x - X_i) / h)
      if (showBumps) {
        const halfWin = 3.2 * h;
        const bumpSteps = 26;
        for (let i = 0; i < N; i++) {
          const xi = sample[i];
          const lo = Math.max(sp.xMin, xi - halfWin);
          const hi = Math.min(sp.xMax, xi + halfWin);
          if (hi <= lo) continue;
          const pts = [];
          for (let s = 0; s <= bumpSteps; s++) {
            const xv = lo + (s / bumpSteps) * (hi - lo);
            const u = (xv - xi) / h;
            const yv = Math.exp(-0.5 * u * u) / (N * h * Math.sqrt(2 * Math.PI));
            pts.push(xAt(xv).toFixed(1) + ',' + yAt(yv).toFixed(1));
          }
          svg.append(svgNode('polyline', {
            points: pts.join(' '),
            fill: 'none',
            stroke: dataInk,
            'stroke-width': 1.05,
            'stroke-dasharray': '2.5 2.5',
            opacity: 0.5
          }));
        }
      }

      // Rug marks along x-axis
      for (let i = 0; i < N; i++) {
        const xi = sample[i];
        if (xi < sp.xMin || xi > sp.xMax) continue;
        const rx = xAt(xi).toFixed(1);
        const rug = svgNode('line', {
          x1: rx, y1: bottom, x2: rx, y2: bottom - 7,
          stroke: axisInk, 'stroke-width': 1.3, opacity: 0.78
        });
        rug.append(svgNode('title', {}, '样本点 X = ' + xi.toFixed(3)));
        svg.append(rug);
      }

      // Parametric Normal fit dashed curve
      const normPts = xs.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(fNorm[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', {
        points: normPts, fill: 'none', stroke: refInk, 'stroke-width': 2.0, 'stroke-dasharray': '6 4'
      }));

      // KDE solid curve
      const kdePts = xs.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(fKde[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', {
        points: kdePts, fill: 'none', stroke: dataInk, 'stroke-width': 2.5
      }));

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
      svg.append(svgTextParts({
        x: (left + right) / 2, y: height - 16, 'text-anchor': 'middle', class: 'axis-title', style: 'font-size:' + (isNarrow ? '11.5px' : '12.5px')
      }, [isNarrow ? '观测值 x（底部须：n = ' + N + ' 样本）' : '观测值 x（底部刻度须为 n = ' + N + ' 个样本点）']));
    }

    distEl.addEventListener('change', () => {
      const hRec = Math.min(1.5, Math.max(0.1, Math.round(silvermanH(cachedSamples[distEl.value]) * 20) / 20));
      hEl.value = hRec.toFixed(2);
      renderKdeLab();
    });
    hEl.addEventListener('input', renderKdeLab);
    bumpsEl.addEventListener('change', renderKdeLab);
    silBtn.addEventListener('click', () => {
      const hRec = Math.min(1.5, Math.max(0.1, Math.round(silvermanH(cachedSamples[distEl.value]) * 20) / 20));
      hEl.value = hRec.toFixed(2);
      renderKdeLab();
    });
    small.addEventListener('change', renderKdeLab);

    window.courseLabParams['lab0-kde'] = () => ({
      DIST: distEl.value,
      SAMPLE: cachedSamples[distEl.value],
      BANDWIDTH: Number(hEl.value),
      SHOW_BUMPS: bumpsEl.checked
    });

    renderKdeLab();
  }
})();
