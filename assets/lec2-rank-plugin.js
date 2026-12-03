(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const svgNS = 'http://www.w3.org/2000/svg';
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const axisInk = 'var(--plot-axis, #53695f)';
  const tieFill = 'var(--plot-tie, #f5e3bb)';
  const winFill = 'var(--plot-win, #d4e8df)';
  const paperInk = 'var(--surface, var(--plot-paper, #fbfcfa))';

  function svgNode(tag, attrs, text) {
    const el = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'font-size') {
        el.style.fontSize = /[a-z%]$/i.test(String(v)) ? String(v) : (v + 'px');
      } else {
        el.setAttribute(k, v);
      }
    }
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function svgTextParts(attrs, parts) {
    const el = svgNode('text', attrs);
    for (const part of parts) {
      if (typeof part === 'string') {
        el.append(document.createTextNode(part));
      } else {
        el.append(svgNode('tspan', {
          'baseline-shift': part.sup ? 'super' : 'sub',
          'font-size': '75%'
        }, part.sup || part.sub));
      }
    }
    return el;
  }

  function createBoard(containerId, title, height) {
    const width = small.matches ? 328 : 560;
    const svg = svgNode('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      role: 'img',
      'aria-label': title,
      class: 'stat-figure'
    });
    svg.append(svgNode('title', {}, title));
    byId(containerId).replaceChildren(svg);
    return { svg, width };
  }

  function addRow(tbody, cells) {
    const tr = tbody.insertRow();
    for (const c of cells) tr.insertCell().textContent = String(c);
  }

  function renderMathSafe(el) {
    if (typeof window.renderCourseMath === 'function') {
      window.renderCourseMath(el);
    }
  }

  function fmtNum(x, digits = 2) {
    const s = Number.isInteger(x) && digits === 0 ? String(x) : x.toFixed(digits);
    return s.startsWith('-') ? '−' + s.slice(1) : s;
  }

  function fmtCompact(x) {
    const s = Number.isInteger(x) ? String(x) : Number(x.toFixed(4)).toString();
    return s.startsWith('-') ? '−' + s.slice(1) : s;
  }

  // ==================== Lab 3: Ranks, Ties & Empirical Quantiles ====================
  if (byId('lab2-rank')) {
    const inputEl = byId('l2-rank-input');
    const pEl = byId('l2-rank-p');
    const pValEl = byId('l2-rank-p-val');
    const p1Btn = byId('l2-rank-p1');
    const p2Btn = byId('l2-rank-p2');
    const p3Btn = byId('l2-rank-p3');

    function parseSample() {
      const raw = inputEl.value.trim();
      const tokens = raw ? raw.split(/[\s,，;；、]+/u).filter(Boolean) : [];
      if (tokens.length === 0 || tokens.length > 20) return null;
      const valid = tokens.every(s => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(Number(s)));
      if (!valid) return null;
      return tokens.map(Number);
    }

    function renderRankLab() {
      const prob = Number(pEl.value);
      pValEl.value = prob.toFixed(2);
      const values = parseSample();
      const plotHost = byId('l2-rank-plot');
      const tbody = byId('l2-rank-table');
      const outEl = byId('l2-rank-out');

      if (!values) {
        plotHost.replaceChildren();
        tbody.replaceChildren();
        outEl.textContent = '请输入 1 至 20 个有限实数（可用逗号或空格分隔），支持负数、小数与重复结值。';
        return;
      }

      const n = values.length;
      const sorted = values.slice().sort((a, b) => a - b);
      const minRanks = values.map(v => sorted.indexOf(v) + 1);
      const maxRanks = values.map(v => sorted.lastIndexOf(v) + 1);
      const avgRanks = values.map((_, i) => (minRanks[i] + maxRanks[i]) / 2);

      // Quantile index k = ceil(n * p)
      const qIdx = Math.max(1, Math.min(n, Math.ceil(n * prob)));
      const qVal = sorted[qIdx - 1];
      const sumAvg = avgRanks.reduce((a, b) => a + b, 0);
      const sumMax = maxRanks.reduce((a, b) => a + b, 0);
      const theorySum = (n * (n + 1)) / 2;

      // Identify tie groups on sorted array
      const groups = [];
      let idx = 0;
      while (idx < n) {
        let j = idx;
        while (j + 1 < n && sorted[j + 1] === sorted[idx]) j++;
        groups.push({ val: sorted[idx], first: idx + 1, last: j + 1, avg: (idx + j) / 2 + 1, count: j - idx + 1 });
        idx = j + 1;
      }
      const tieCount = groups.filter(g => g.count > 1).length;

      // Draw rank position chart
      const { svg, width } = createBoard(
        'l2-rank-plot',
        '排序位置、平均秩与最大秩对比图，以及经验分位数位置',
        214
      );
      const left = 42, right = width - 22;
      const posX = r => n === 1 ? (left + right) / 2 : left + ((r - 1) / (n - 1)) * (right - left);
      const yAvg = 98, yMax = 148;

      svg.append(svgNode('text', {
        x: 12, y: 20, class: 'axis-title', 'font-size': small.matches ? '12' : '13.5'
      }, small.matches ? '排位 1..' + n + '：平均秩 vs 最大秩' : '排序位置 1 至 ' + n + '：结值分组、平均秩与最大秩对比'));
      svg.append(svgTextParts({
        x: right, y: 20, 'text-anchor': 'end', class: 'reference-label',
        'font-size': small.matches ? '11.5' : '13'
      }, ['X', { sub: '(' + qIdx + ')' }, ' = ' + fmtCompact(qVal)]));

      // Horizontal guide tracks
      svg.append(svgNode('line', { x1: left, x2: right, y1: yAvg, y2: yAvg, class: 'plot-grid' }));
      svg.append(svgNode('line', { x1: left, x2: right, y1: yMax, y2: yMax, class: 'plot-grid' }));
      svg.append(svgNode('text', { x: left - 8, y: yAvg + 4, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5' }, '平均'));
      svg.append(svgNode('text', { x: left - 8, y: yMax + 4, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5' }, '最大'));

      // Highlight empirical quantile rank k = ceil(np)
      const qx = posX(qIdx);
      svg.append(svgNode('line', { x1: qx, x2: qx, y1: 38, y2: 174, class: 'reference-rule' }));
      svg.append(svgNode('text', {
        x: Math.min(right - 26, Math.max(left + 26, qx)), y: 50,
        'text-anchor': 'middle', class: 'reference-label', 'font-size': '11.5'
      }, 'p=' + prob.toFixed(2) + ' (k=' + qIdx + ')'));

      // Tie group pills & connectors
      for (const g of groups) {
        const x1 = posX(g.first);
        const x2 = posX(g.last);
        const xa = posX(g.avg);
        if (g.count > 1) {
          svg.append(svgNode('rect', {
            x: x1 - 11, y: yAvg - 14, width: (x2 - x1) + 22, height: 28,
            rx: '14', fill: tieFill, opacity: '0.9'
          }));
          svg.append(svgNode('line', {
            x1: xa, x2: x2, y1: yAvg, y2: yMax,
            stroke: refInk, 'stroke-dasharray': '3 2.5', 'stroke-width': '1.4'
          }));
        }
        // Average rank dot
        svg.append(svgNode('circle', {
          cx: xa, cy: yAvg, r: g.count > 1 ? '5.5' : '4.5', fill: dataInk
        }));
        // Max rank diamond
        const dSize = g.count > 1 ? 5.5 : 4.2;
        svg.append(svgNode('path', {
          d: 'M ' + x2 + ' ' + (yMax - dSize) + ' l ' + dSize + ' ' + dSize + ' -' + dSize + ' ' + dSize + ' -' + dSize + ' -' + dSize + ' z',
          fill: g.count > 1 ? refInk : axisInk
        }));
        // Value label above average rank
        if (n <= 12 || g.count > 1) {
          svg.append(svgNode('text', {
            x: xa, y: yAvg - 18, 'text-anchor': 'middle', fill: 'var(--plot-text)',
            'font-size': small.matches ? '11' : '12', 'font-weight': g.count > 1 ? '650' : '400'
          }, fmtCompact(g.val)));
        }
      }

      // Rank tick axis at bottom
      svg.append(svgNode('line', { x1: left, x2: right, y1: 174, y2: 174, class: 'axis-edge' }));
      const stepTick = n > 12 ? 2 : 1;
      for (let r = 1; r <= n; r += stepTick) {
        const rx = posX(r);
        svg.append(svgNode('line', { x1: rx, x2: rx, y1: 174, y2: 178, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: rx, y: 192, 'text-anchor': 'middle', class: 'tick', 'font-size': '11.5' }, String(r)));
      }
      if (n % stepTick === 0 && stepTick > 1) {
        const rx = posX(n);
        svg.append(svgNode('text', { x: rx, y: 192, 'text-anchor': 'middle', class: 'tick', 'font-size': '11.5' }, String(n)));
      }
      svg.append(svgNode('text', {
        x: 12, y: 206, class: 'tick', 'font-size': small.matches ? '10.5' : '11.5'
      }, small.matches
        ? '圆点：平均秩　菱形：最大秩 nF̂(X)　虚线：经验分位'
        : '圆点：平均秩（总和恒为 n(n+1)/2）　菱形：最大秩 nF̂(X)'));

      // Populate observation table
      tbody.replaceChildren();
      for (let i = 0; i < n; i++) {
        addRow(tbody, [
          'X' + (i + 1),
          fmtCompact(values[i]),
          minRanks[i],
          fmtCompact(avgRanks[i]),
          maxRanks[i],
          maxRanks[i] + '/' + n + ' = ' + (maxRanks[i] / n).toFixed(3)
        ]);
      }

      outEl.textContent =
        '升序次序统计量：{' + sorted.map(fmtCompact).join('，') + '}。' +
        '共检测到 ' + tieCount + ' 组结值；平均秩总和 = ' + fmtCompact(sumAvg) + '（恒等于 n(n+1)/2 = ' + theorySum + '），' +
        '而最大秩总和 = ' + sumMax + '。在分位水平 p = ' + prob.toFixed(2) + ' 处，k = ⌈' + n + '×' + prob.toFixed(2) + '⌉ = ' + qIdx + '，经验分位数 X(' + qIdx + ') = ' + fmtCompact(qVal) + '。';
    }

    inputEl.addEventListener('input', renderRankLab);
    pEl.addEventListener('input', renderRankLab);
    p1Btn.addEventListener('click', () => { inputEl.value = '8, 3, 1, 3, 6'; pEl.value = '0.50'; renderRankLab(); });
    p2Btn.addEventListener('click', () => { inputEl.value = '0.1, 0.3, 0.6, 0.9, 1.1'; pEl.value = '0.40'; renderRankLab(); });
    p3Btn.addEventListener('click', () => { inputEl.value = '2, 5, 2, 5, 5, 9'; pEl.value = '0.50'; renderRankLab(); });
    small.addEventListener('change', renderRankLab);

    window.courseLabParams['lab2-rank'] = () => {
      const values = parseSample();
      return values ? { SAMPLE: values, PROB: Number(pEl.value) } : null;
    };
    renderRankLab();
  }

  // ==================== Lab 4: Outlier Impact on Plug-in Functionals ====================
  if (byId('lab2-plugin')) {
    const basePresets = {
      five: { label: '5 点样本 {1, 2, 3, 4, z}', base: [1, 2, 3, 4], defaultZ: 5 },
      ten: { label: '10 点样本 {1, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, z}', base: [1, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6], defaultZ: 5 }
    };

    const baseEl = byId('l2-plug-base');
    const zEl = byId('l2-plug-z');
    const zValEl = byId('l2-plug-z-val');
    const z5Btn = byId('l2-plug-z5');
    const z10Btn = byId('l2-plug-z10');
    const z50Btn = byId('l2-plug-z50');
    const z100Btn = byId('l2-plug-z100');

    function calcStats(arr) {
      const n = arr.length;
      const sorted = arr.slice().sort((a, b) => a - b);
      const mean = arr.reduce((s, v) => s + v, 0) / n;
      const sumSq = arr.reduce((s, v) => s + (v - mean) * (v - mean), 0);
      const varPlug = sumSq / n;
      const varUnb = n > 1 ? sumSq / (n - 1) : 0;
      const sdPlug = Math.sqrt(varPlug);
      // Left-continuous empirical median F̂_n^{-1}(0.5) = X_{(ceil(n/2))}
      const medLeft = sorted[Math.ceil(n * 0.5) - 1];
      // Gini coefficient (for nonnegative values)
      let gini = 0;
      if (mean > 0 && sorted[0] >= 0) {
        let num = 0;
        for (let i = 0; i < n; i++) num += (2 * (i + 1) - n - 1) * sorted[i];
        gini = num / (n * n * mean);
      }
      return { mean, medLeft, varPlug, varUnb, sdPlug, gini };
    }

    function renderPluginLab() {
      const cfg = basePresets[baseEl.value];
      const z = Number(zEl.value);
      zValEl.value = String(z);

      const curSample = cfg.base.concat([z]);
      const baseSample = cfg.base.concat([5]);
      const cur = calcStats(curSample);
      const ref = calcStats(baseSample);

      // Sensitivity curve across z in [0, 100]
      const { svg, width } = createBoard(
        'l2-plug-plot',
        '移动观测值 z 时均值、中位数与代入标准差的敏感度曲线',
        238
      );
      const left = 48, right = width - 22, top = 42, bottom = 184;
      const zMax = 100;
      const maxY = Math.ceil(Math.max(42, calcStats(cfg.base.concat([100])).sdPlug * 1.08));
      const xAt = zv => left + (zv / zMax) * (right - left);
      const yAt = yv => bottom - (yv / maxY) * (bottom - top);

      // Grid
      const yTicks = [0, Math.round(maxY / 2), maxY];
      for (const yt of yTicks) {
        svg.append(svgNode('line', {
          x1: left, x2: right, y1: yAt(yt), y2: yAt(yt),
          class: yt === 0 ? 'axis-edge' : 'plot-grid'
        }));
        svg.append(svgNode('text', {
          x: left - 8, y: yAt(yt) + 4, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5'
        }, String(yt)));
      }
      svg.append(svgNode('line', { x1: left, x2: left, y1: top, y2: bottom, class: 'axis-edge' }));

      const meanPts = [], medPts = [], sdPts = [];
      for (let zv = 0; zv <= zMax; zv += 2) {
        const st = calcStats(cfg.base.concat([zv]));
        const sx = xAt(zv).toFixed(1);
        meanPts.push(sx + ',' + yAt(st.mean).toFixed(1));
        medPts.push(sx + ',' + yAt(st.medLeft).toFixed(1));
        sdPts.push(sx + ',' + yAt(st.sdPlug).toFixed(1));
      }

      svg.append(svgNode('polyline', {
        points: sdPts.join(' '), fill: 'none', stroke: refInk,
        'stroke-dasharray': '5 3', 'stroke-width': '2.0'
      }));
      svg.append(svgNode('polyline', {
        points: meanPts.join(' '), fill: 'none', stroke: dataInk, 'stroke-width': '2.3'
      }));
      svg.append(svgNode('polyline', {
        points: medPts.join(' '), fill: 'none', stroke: axisInk, 'stroke-width': '2.2'
      }));

      // Vertical reference line at current z
      const zx = xAt(z);
      svg.append(svgNode('line', { x1: zx, x2: zx, y1: top - 4, y2: bottom, class: 'reference-rule' }));
      svg.append(svgNode('circle', { cx: zx, cy: yAt(cur.sdPlug), r: '4.2', fill: refInk }));
      svg.append(svgNode('circle', { cx: zx, cy: yAt(cur.mean), r: '4.4', fill: dataInk }));
      svg.append(svgNode('circle', { cx: zx, cy: yAt(cur.medLeft), r: '4.2', fill: paperInk, stroke: axisInk, 'stroke-width': '2' }));

      // X ticks
      for (const xt of [0, 25, 50, 75, 100]) {
        const px = xAt(xt);
        svg.append(svgNode('line', { x1: px, x2: px, y1: bottom, y2: bottom + 5, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: px, y: bottom + 19, 'text-anchor': 'middle', class: 'tick', 'font-size': '11.5' }, String(xt)));
      }

      // Header & legend
      svg.append(svgNode('text', {
        x: left, y: 20, class: 'axis-title', 'font-size': small.matches ? '12' : '13.5'
      }, '敏感度轨迹：随污染点 z 移动'));
      svg.append(svgNode('text', {
        x: right, y: 20, 'text-anchor': 'end', class: 'reference-label', 'font-size': small.matches ? '11.5' : '13'
      }, 'z = ' + z));

      // Legend top-left open space
      svg.append(svgNode('line', { x1: left + 10, x2: left + 28, y1: top + 14, y2: top + 14, stroke: refInk, 'stroke-dasharray': '5 3', 'stroke-width': '2' }));
      svg.append(svgNode('text', { x: left + 34, y: top + 18, fill: refInk, 'font-size': '11.5', 'font-weight': '600' }, '代入标准差 σ̂'));
      svg.append(svgNode('line', { x1: left + 10, x2: left + 28, y1: top + 32, y2: top + 32, stroke: dataInk, 'stroke-width': '2.3' }));
      svg.append(svgNode('text', { x: left + 34, y: top + 36, fill: dataInk, 'font-size': '11.5', 'font-weight': '600' }, '样本均值 X̄'));
      svg.append(svgNode('line', { x1: left + 10, x2: left + 28, y1: top + 50, y2: top + 50, stroke: axisInk, 'stroke-width': '2.2' }));
      svg.append(svgNode('text', { x: left + 34, y: top + 54, fill: axisInk, 'font-size': '11.5', 'font-weight': '600' }, '经验中位数 m̂'));

      svg.append(svgNode('text', {
        x: right, y: 224, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5'
      }, '自由观测取值 z'));

      // Populate comparison table
      const tbody = byId('l2-plug-table');
      tbody.replaceChildren();
      const fmtDelta = (a, b, d = 2) => {
        const diff = a - b;
        if (Math.abs(diff) < 1e-9) return '0（无变化）';
        return (diff > 0 ? '+' : '−') + Math.abs(diff).toFixed(d);
      };
      addRow(tbody, ['样本均值 \\(\\bar{X}\\)', ref.mean.toFixed(2), cur.mean.toFixed(2), fmtDelta(cur.mean, ref.mean)]);
      addRow(tbody, ['经验中位数 \\(\\widehat{F}_n^{-1}(0.5)\\)', ref.medLeft.toFixed(2), cur.medLeft.toFixed(2), fmtDelta(cur.medLeft, ref.medLeft)]);
      addRow(tbody, ['代入方差 \\(\\widehat{\\sigma}^2\\)（除以 \\(n\\)）', ref.varPlug.toFixed(2), cur.varPlug.toFixed(2), fmtDelta(cur.varPlug, ref.varPlug)]);
      addRow(tbody, ['无偏样本方差 \\(S^2\\)（除以 \\(n-1\\)）', ref.varUnb.toFixed(2), cur.varUnb.toFixed(2), fmtDelta(cur.varUnb, ref.varUnb)]);
      addRow(tbody, ['代入标准差 \\(\\widehat{\\sigma}\\)', ref.sdPlug.toFixed(2), cur.sdPlug.toFixed(2), fmtDelta(cur.sdPlug, ref.sdPlug)]);
      addRow(tbody, ['代入 Gini 系数 \\(\\widehat{G}\\)', ref.gini.toFixed(4), cur.gini.toFixed(4), fmtDelta(cur.gini, ref.gini, 4)]);
      renderMathSafe(tbody);

      const plugOut = byId('l2-plug-out');
      plugOut.textContent =
        cfg.label + '（\\(z = ' + z + '\\)）：均值为 \\(' + cur.mean.toFixed(2) + '\\)，中位数锁定在 \\(' + cur.medLeft.toFixed(2) +
        '\\)，代入方差 \\(\\widehat{\\sigma}^2\\) 为 \\(' + cur.varPlug.toFixed(2) + '\\)（无偏方差 \\(S^2\\) 为 \\(' + cur.varUnb.toFixed(2) + '\\)），Gini 系数为 \\(' + cur.gini.toFixed(4) + '\\)。' +
        (z >= 50 ? '单个极端污染点已把均值大幅拖离主群、将代入方差放大数十至数百倍，而中位数纹丝不动。' : '');
      renderMathSafe(plugOut);
    }

    baseEl.addEventListener('change', renderPluginLab);
    zEl.addEventListener('input', renderPluginLab);
    z5Btn.addEventListener('click', () => { zEl.value = '5'; renderPluginLab(); });
    z10Btn.addEventListener('click', () => { zEl.value = '10'; renderPluginLab(); });
    z50Btn.addEventListener('click', () => { zEl.value = '50'; renderPluginLab(); });
    z100Btn.addEventListener('click', () => { zEl.value = '100'; renderPluginLab(); });
    small.addEventListener('change', renderPluginLab);

    window.courseLabParams['lab2-plugin'] = () => ({
      BASE_SAMPLE: basePresets[baseEl.value].base.slice(),
      OUTLIER_Z: Number(zEl.value)
    });
    renderPluginLab();
  }
})();
