(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const svgNS = 'http://www.w3.org/2000/svg';
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const axisInk = 'var(--plot-axis, #53695f)';
  const bandFill = 'var(--plot-win, #d4e8df)';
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
    for (const c of cells) {
      const td = tr.insertCell();
      td.textContent = String(c);
    }
  }

  function renderMathSafe(el) {
    if (typeof window.renderCourseMath === 'function') {
      window.renderCourseMath(el);
    }
  }

  function fmtNum(x, digits = 2) {
    const s = x.toFixed(digits);
    return s.startsWith('-') ? '−' + s.slice(1) : s;
  }

  // Deterministic PRNG (Mulberry32)
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Standard normal erf / CDF / inverse CDF
  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }
  function normCdf(x) {
    return 0.5 * (1 + erf(x / Math.SQRT2));
  }

  // ==================== Lab 1: Empirical Distribution Function Steps ====================
  if (byId('lab2-edf')) {
    const presets = {
      three: {
        name: '三点基础样本',
        values: [0.1, 0.4, 1.2],
        min: 0, max: 1.3, focus: 0.4,
        ticks: [0, 0.4, 0.8, 1.2],
        refCdf: null
      },
      five: {
        name: '五点样本（对照 U(0, 1.2)）',
        values: [0.1, 0.3, 0.6, 0.9, 1.1],
        min: 0, max: 1.3, focus: 0.3,
        ticks: [0, 0.3, 0.6, 0.9, 1.2],
        refCdf: { label: 'U(0, 1.2)', fn: x => Math.max(0, Math.min(1, x / 1.2)) }
      },
      ties: {
        name: '五点含结值样本（0.4 重复两次）',
        values: [0.1, 0.4, 0.4, 0.9, 1.2],
        min: 0, max: 1.3, focus: 0.4,
        ticks: [0, 0.4, 0.8, 1.2],
        refCdf: null
      },
      six_ties: {
        name: '六点含负值与结值样本（0.2 重复两次）',
        values: [-0.5, 0.2, 0.2, 0.7, 1.3, 2.1],
        min: -0.8, max: 2.4, focus: 0.2,
        ticks: [-0.5, 0.2, 0.9, 1.6, 2.3],
        refCdf: null
      }
    };

    const setEl = byId('l2-edf-set');
    const xEl = byId('l2-edf-x');
    const xValEl = byId('l2-edf-x-val');
    const leftBtn = byId('l2-edf-left');
    const exactBtn = byId('l2-edf-exact');

    function syncRangeForPreset(resetFocus) {
      const cfg = presets[setEl.value];
      xEl.min = String(cfg.min);
      xEl.max = String(cfg.max);
      xEl.step = '0.01';
      if (resetFocus) xEl.value = cfg.focus.toFixed(2);
    }

    function renderEDF() {
      const cfg = presets[setEl.value];
      const vals = cfg.values.slice().sort((a, b) => a - b);
      const n = vals.length;
      const thr = Number(xEl.value);
      xValEl.value = fmtNum(thr, 2);

      const countLe = vals.filter(v => v <= thr + 1e-9).length;
      const countLt = vals.filter(v => v < thr - 1e-9).length;
      const jumpHere = countLe - countLt;
      const fnVal = countLe / n;
      const fnLeft = countLt / n;

      const { svg, width } = createBoard(
        'l2-edf-plot',
        '经验分布阶梯函数图，当前阈值 ' + thr.toFixed(2) + '，累计比例 ' + countLe + '/' + n,
        228
      );
      const left = 44, right = width - 22, top = 42, bottom = 178;
      const span = cfg.max - cfg.min;
      const xAt = x => left + ((x - cfg.min) / span) * (right - left);
      const yAt = p => bottom - p * (bottom - top);

      // Horizontal gridlines
      for (const p of [0, 0.5, 1]) {
        svg.append(svgNode('line', {
          x1: left, x2: right, y1: yAt(p), y2: yAt(p),
          class: p === 0 ? 'axis-edge' : 'plot-grid'
        }));
        svg.append(svgNode('text', {
          x: left - 8, y: yAt(p) + 4, 'text-anchor': 'end', class: 'tick',
          'font-size': small.matches ? '12' : '13'
        }, String(p)));
      }
      svg.append(svgNode('line', { x1: left, x2: left, y1: top, y2: bottom, class: 'axis-edge' }));

      // Titles
      svg.append(svgNode('text', {
        x: left, y: 20, class: 'axis-title', 'font-size': small.matches ? '12.5' : '13.5'
      }, '累计比例'));
      svg.append(svgTextParts({
        x: right, y: 20, 'text-anchor': 'end', class: 'reference-label',
        'font-size': small.matches ? '12.5' : '13.5'
      }, ['F̂', { sub: String(n) }, '(' + fmtNum(thr, 2) + ') = ' + countLe + '/' + n]));

      // X ticks
      for (const tk of cfg.ticks) {
        const px = xAt(tk);
        svg.append(svgNode('line', { x1: px, x2: px, y1: bottom, y2: bottom + 5, class: 'axis-edge' }));
        svg.append(svgNode('text', {
          x: px, y: bottom + 20, 'text-anchor': 'middle', class: 'tick',
          'font-size': small.matches ? '11.5' : '12.5'
        }, fmtNum(tk, 1)));
      }
      svg.append(svgNode('text', {
        x: right, y: 218, 'text-anchor': 'end', class: 'tick',
        'font-size': small.matches ? '11.5' : '12.5'
      }, '阈值 x'));

      // Optional theoretical reference CDF for five-point preset
      if (cfg.refCdf) {
        const pts = [];
        for (let i = 0; i <= 40; i++) {
          const gx = cfg.min + (span * i) / 40;
          pts.push(xAt(gx).toFixed(1) + ',' + yAt(cfg.refCdf.fn(gx)).toFixed(1));
        }
        svg.append(svgNode('polyline', {
          points: pts.join(' '), fill: 'none', stroke: refInk,
          'stroke-dasharray': '5 4', 'stroke-width': '1.8', opacity: '0.8'
        }));
      }

      // Empirical CDF step curve
      const uniq = [...new Set(vals)];
      let seen = 0;
      let prevX = left;
      for (const v of uniq) {
        const mult = vals.filter(w => w === v).length;
        const vx = xAt(v);
        const y0 = yAt(seen / n);
        seen += mult;
        const y1 = yAt(seen / n);
        svg.append(svgNode('line', { x1: prevX, x2: vx, y1: y0, y2: y0, stroke: dataInk, 'stroke-width': '2.8' }));
        svg.append(svgNode('line', { x1: vx, x2: vx, y1: y0, y2: y1, stroke: dataInk, 'stroke-dasharray': '2 3', 'stroke-width': '1.2', opacity: '0.6' }));
        svg.append(svgNode('circle', { cx: vx, cy: y0, r: '3.4', stroke: dataInk, 'stroke-width': '1.6', fill: paperInk }));
        svg.append(svgNode('circle', { cx: vx, cy: y1, r: mult > 1 ? '4.4' : '3.6', fill: dataInk }));
        if (mult > 1) {
          svg.append(svgNode('text', {
            x: vx + 7, y: (y0 + y1) / 2 + 4, fill: dataInk,
            'font-size': small.matches ? '11' : '12', 'font-weight': '600'
          }, '跳 ' + mult + '/' + n));
        }
        prevX = vx;
      }
      svg.append(svgNode('line', { x1: prevX, x2: right, y1: yAt(1), y2: yAt(1), stroke: dataInk, 'stroke-width': '2.8' }));

      // Active threshold line and point
      const tx = xAt(thr);
      svg.append(svgNode('line', { x1: tx, x2: tx, y1: top - 6, y2: bottom, class: 'reference-rule' }));
      svg.append(svgNode('circle', { cx: tx, cy: yAt(fnVal), r: '5.5', class: 'reference-point' }));

      // Table
      const tbody = byId('l2-edf-table');
      tbody.replaceChildren();
      addRow(tbody, ['当前样本（\\(n = ' + n + '\\)）', '\\(\\{' + vals.map(v => v.toFixed(1)).join(',\\ ') + '\\}\\)']);
      addRow(tbody, ['左极限 \\(\\widehat{F}_n(x^-)\\)', '\\(' + countLt + '/' + n + ' = ' + fnLeft.toFixed(4) + '\\)']);
      addRow(tbody, ['右连续取值 \\(\\widehat{F}_n(x)\\)', '\\(' + countLe + '/' + n + ' = ' + fnVal.toFixed(4) + '\\)']);
      addRow(tbody, ['该点跳跃高度 \\(\\Delta\\widehat{F}_n(x)\\)', '\\(' + jumpHere + '/' + n + ' = ' + (jumpHere / n).toFixed(4) + '\\)' + (jumpHere > 1 ? '（含重复结值）' : jumpHere === 1 ? '（单点观测）' : '（非观测点，无跳跃）')]);
      if (cfg.refCdf) {
        const refV = cfg.refCdf.fn(thr);
        addRow(tbody, ['参考总体 ' + cfg.refCdf.label, '\\(' + refV.toFixed(4) + '\\)（纵向差 \\(' + Math.abs(fnVal - refV).toFixed(4) + '\\)）']);
      }
      renderMathSafe(tbody);

      const edfOut = byId('l2-edf-out');
      edfOut.textContent =
        cfg.name + '：阈值 \\(x = ' + thr.toFixed(2) + '\\) 时，共有 ' + countLe + ' 个观测满足 \\(X_i \\le x\\)，' +
        '故 \\(\\widehat{F}_n(x) = ' + countLe + '/' + n + ' = ' + fnVal.toFixed(3) + '\\)（左极限 \\(' + countLt + '/' + n + '\\)）。' +
        (jumpHere > 0 ? '恰好落在观测点处，按右连续约定取实心点的新高度。' : '阈值未落在观测点上，阶梯保持水平。');
      renderMathSafe(edfOut);
    }

    setEl.addEventListener('change', () => { syncRangeForPreset(true); renderEDF(); });
    xEl.addEventListener('input', renderEDF);
    leftBtn.addEventListener('click', () => {
      const cfg = presets[setEl.value];
      xEl.value = (cfg.focus - 0.01).toFixed(2);
      renderEDF();
    });
    exactBtn.addEventListener('click', () => {
      const cfg = presets[setEl.value];
      xEl.value = cfg.focus.toFixed(2);
      renderEDF();
    });
    small.addEventListener('change', renderEDF);

    window.courseLabParams['lab2-edf'] = () => ({
      SAMPLE: presets[setEl.value].values.slice(),
      THRESHOLD: Number(xEl.value)
    });
    syncRangeForPreset(true);
    renderEDF();
  }

  // ==================== Lab 2: DKW Simultaneous Band & Sample Size ====================
  if (byId('lab2-dkw')) {
    const nEl = byId('l2-dkw-n');
    const nValEl = byId('l2-dkw-n-val');
    const epsEl = byId('l2-dkw-eps');
    const epsValEl = byId('l2-dkw-eps-val');
    const confEl = byId('l2-dkw-conf');
    const distEl = byId('l2-dkw-dist');
    const resampleBtn = byId('l2-dkw-resample');
    const resetBtn = byId('l2-dkw-reset');

    let seed = 2026;

    const distSpecs = {
      norm: {
        label: '标准正态 N(0, 1)',
        xmin: -3.2, xmax: 3.2,
        ticks: [-3, -1.5, 0, 1.5, 3],
        cdf: x => normCdf(x),
        sample: (n, rng) => {
          const out = [];
          while (out.length < n) {
            const u1 = Math.max(1e-12, rng());
            const u2 = rng();
            const r = Math.sqrt(-2 * Math.log(u1));
            out.push(r * Math.cos(2 * Math.PI * u2));
            if (out.length < n) out.push(r * Math.sin(2 * Math.PI * u2));
          }
          return out.sort((a, b) => a - b);
        }
      },
      exp: {
        label: '指数分布 Exp(1)',
        xmin: -0.2, xmax: 4.5,
        ticks: [0, 1, 2, 3, 4],
        cdf: x => x <= 0 ? 0 : 1 - Math.exp(-x),
        sample: (n, rng) => {
          const out = [];
          for (let i = 0; i < n; i++) out.push(-Math.log(Math.max(1e-12, 1 - rng())));
          return out.sort((a, b) => a - b);
        }
      },
      mix: {
        label: '双峰混合正态',
        xmin: -3.6, xmax: 3.6,
        ticks: [-3, -1.5, 0, 1.5, 3],
        cdf: x => 0.5 * normCdf((x + 1.4) / 0.7) + 0.5 * normCdf((x - 1.4) / 0.7),
        sample: (n, rng) => {
          const out = [];
          for (let i = 0; i < n; i++) {
            const u1 = Math.max(1e-12, rng());
            const u2 = rng();
            const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
            const mu = rng() < 0.5 ? -1.4 : 1.4;
            out.push(mu + 0.7 * z);
          }
          return out.sort((a, b) => a - b);
        }
      }
    };

    const zCritMap = { '0.9': 1.64485, '0.95': 1.95996, '0.99': 2.57583 };

    function renderDKW() {
      const n = Number(nEl.value);
      const epsTarget = Number(epsEl.value);
      const conf = Number(confEl.value);
      const alpha = 1 - conf;
      const distKey = distEl.value;
      const spec = distSpecs[distKey];

      nValEl.value = String(n);
      epsValEl.value = epsTarget.toFixed(2);

      const rng = mulberry32(seed);
      const xs = spec.sample(n, rng);

      // Compute exact supremum D_n = sup_x |F̂_n(x) - F(x)|
      let dMax = 0, dX = xs[0], dF = 0, dE = 0;
      for (let i = 0; i < n; i++) {
        const fx = spec.cdf(xs[i]);
        const hi = (i + 1) / n;
        const lo = i / n;
        if (Math.abs(hi - fx) > dMax) { dMax = Math.abs(hi - fx); dX = xs[i]; dF = fx; dE = hi; }
        if (Math.abs(lo - fx) > dMax) { dMax = Math.abs(lo - fx); dX = xs[i]; dF = fx; dE = lo; }
      }

      const epsBand = Math.sqrt(Math.log(2 / alpha) / (2 * n));
      const boundTarget = Math.min(1, 2 * Math.exp(-2 * n * epsTarget * epsTarget));
      const nReq = Math.ceil(Math.log(2 / alpha) / (2 * epsTarget * epsTarget));
      const zCrit = zCritMap[String(conf)] || 1.95996;
      const cltHalfMid = zCrit * Math.sqrt(0.25 / n);
      const nCltMid = Math.ceil((zCrit * zCrit * 0.25) / (epsTarget * epsTarget));
      const covered = dMax <= epsBand + 1e-12;

      const { svg, width } = createBoard(
        'l2-dkw-plot',
        spec.label + '，n = ' + n + ' 时的经验分布函数与 ' + Math.round(conf * 100) + '% DKW 同时置信带',
        244
      );
      const left = 44, right = width - 20, top = 46, bottom = 190;
      const span = spec.xmax - spec.xmin;
      const xAt = x => left + ((Math.max(spec.xmin, Math.min(spec.xmax, x)) - spec.xmin) / span) * (right - left);
      const yAt = p => bottom - Math.max(0, Math.min(1, p)) * (bottom - top);

      // DKW band polygon along dense grid
      const steps = 80;
      const upPts = [], loPts = [], truePts = [];
      let ptr = 0;
      for (let j = 0; j <= steps; j++) {
        const gx = spec.xmin + (span * j) / steps;
        while (ptr < n && xs[ptr] <= gx) ptr++;
        const fn = ptr / n;
        upPts.push(xAt(gx).toFixed(1) + ',' + yAt(Math.min(1, fn + epsBand)).toFixed(1));
        loPts.push(xAt(gx).toFixed(1) + ',' + yAt(Math.max(0, fn - epsBand)).toFixed(1));
        truePts.push(xAt(gx).toFixed(1) + ',' + yAt(spec.cdf(gx)).toFixed(1));
      }
      svg.append(svgNode('polygon', {
        points: upPts.concat(loPts.reverse()).join(' '),
        fill: bandFill, opacity: '0.88'
      }));

      // Grid & axes
      for (const p of [0, 0.5, 1]) {
        svg.append(svgNode('line', {
          x1: left, x2: right, y1: yAt(p), y2: yAt(p),
          class: p === 0 ? 'axis-edge' : 'plot-grid'
        }));
        svg.append(svgNode('text', {
          x: left - 8, y: yAt(p) + 4, 'text-anchor': 'end', class: 'tick',
          'font-size': small.matches ? '11.5' : '12.5'
        }, String(p)));
      }
      svg.append(svgNode('line', { x1: left, x2: left, y1: top, y2: bottom, class: 'axis-edge' }));

      // Step EDF polyline
      const edfPts = [xAt(spec.xmin).toFixed(1) + ',' + yAt(0).toFixed(1)];
      for (let i = 0; i < n; i++) {
        const sx = xAt(xs[i]).toFixed(1);
        edfPts.push(sx + ',' + yAt(i / n).toFixed(1));
        edfPts.push(sx + ',' + yAt((i + 1) / n).toFixed(1));
      }
      edfPts.push(xAt(spec.xmax).toFixed(1) + ',' + yAt(1).toFixed(1));

      svg.append(svgNode('polyline', {
        points: truePts.join(' '), fill: 'none', stroke: axisInk,
        'stroke-dasharray': '5 3', 'stroke-width': '1.8'
      }));
      svg.append(svgNode('polyline', {
        points: edfPts.join(' '), fill: 'none', stroke: dataInk, 'stroke-width': '2.1'
      }));

      // Max deviation vertical marker
      const dxPx = xAt(dX);
      svg.append(svgNode('line', {
        x1: dxPx, x2: dxPx, y1: yAt(dF), y2: yAt(dE),
        stroke: refInk, 'stroke-width': '2.4'
      }));
      svg.append(svgNode('circle', { cx: dxPx, cy: yAt(dE), r: '3.6', fill: refInk }));
      svg.append(svgNode('circle', { cx: dxPx, cy: yAt(dF), r: '3.2', fill: paperInk, stroke: refInk, 'stroke-width': '1.6' }));

      // X ticks
      for (const tk of spec.ticks) {
        const px = xAt(tk);
        svg.append(svgNode('line', { x1: px, x2: px, y1: bottom, y2: bottom + 5, class: 'axis-edge' }));
        svg.append(svgNode('text', {
          x: px, y: bottom + 19, 'text-anchor': 'middle', class: 'tick',
          'font-size': small.matches ? '11.5' : '12.5'
        }, fmtNum(tk, tk % 1 === 0 ? 0 : 1)));
      }

      // Header labels
      svg.append(svgNode('text', {
        x: left, y: 20, class: 'axis-title', 'font-size': small.matches ? '12' : '13.5'
      }, small.matches ? spec.label + ' (n=' + n + ')' : spec.label + ' · 经验分布与 ' + Math.round(conf * 100) + '% DKW 置信带'));
      svg.append(svgTextParts({
        x: right, y: 20, 'text-anchor': 'end', class: 'reference-label',
        'font-size': small.matches ? '11.5' : '13'
      }, ['D', { sub: 'n' }, ' = ' + dMax.toFixed(3) + ' / ε', { sub: 'n' }, ' = ' + epsBand.toFixed(3)]));

      // Footer note inside SVG with comfortable bottom padding (y = 229 inside H = 244)
      svg.append(svgNode('text', {
        x: small.matches ? 10 : left, y: 229, class: 'tick', 'font-size': small.matches ? '10.5' : '12'
      }, small.matches
        ? '浅带：DKW ' + Math.round(conf * 100) + '% 带　实线：经验分布　虚线：真实分布'
        : '浅带：DKW ' + Math.round(conf * 100) + '% 同时带　实线：经验分布　虚线：真实分布'));

      // Update summary table
      const tbody = byId('l2-dkw-table');
      tbody.replaceChildren();
      addRow(tbody, ['当前样本最大偏差 \\(D_n\\)', '\\(' + dMax.toFixed(4) + '\\)', '发生于 \\(x = ' + dX.toFixed(2) + '\\)']);
      addRow(tbody, ['当前 DKW 同时带半宽 \\(\\varepsilon_n\\)', '\\(\\pm ' + epsBand.toFixed(4) + '\\)', covered ? '真实曲线全程落入带内' : '出现极小概率越界（抽样波动）']);
      addRow(tbody, ['中位处逐点 CLT 半宽（\\(F = 0.5\\)）', '\\(\\pm ' + cltHalfMid.toFixed(4) + '\\)', '窄于同时带，仅保证单点覆盖']);
      addRow(tbody, ['超目标误差 \\(\\varepsilon = ' + epsTarget.toFixed(2) + '\\) 概率上界', '\\(' + boundTarget.toFixed(4) + '\\)', '公式 \\(\\min(1,\\,2e^{-2n\\varepsilon^2})\\)']);
      addRow(tbody, ['满足 \\((\\varepsilon = ' + epsTarget.toFixed(2) + ',\\,' + Math.round(conf * 100) + '\\%)\\) 充分样本量', '\\(n \\ge ' + nReq + '\\)', '同半宽逐点中位区间需 \\(n \\ge ' + nCltMid + '\\)']);
      renderMathSafe(tbody);

      const dkwOut = byId('l2-dkw-out');
      dkwOut.textContent =
        '在 ' + spec.label + '（\\(n = ' + n + '\\)，种子 ' + seed + '）下，实测最大偏差 \\(D_n = ' + dMax.toFixed(4) + '\\)，' +
        Math.round(conf * 100) + '% DKW 置信带半宽 \\(\\varepsilon_n = ' + epsBand.toFixed(4) + '\\)。' +
        '若要求整条曲线误差不超过 \\(' + epsTarget.toFixed(2) + '\\)（置信水平 ' + Math.round(conf * 100) + '%），DKW 充分样本量为 \\(n \\ge ' + nReq + '\\)。';
      renderMathSafe(dkwOut);
    }

    nEl.addEventListener('input', renderDKW);
    epsEl.addEventListener('input', renderDKW);
    confEl.addEventListener('change', renderDKW);
    distEl.addEventListener('change', renderDKW);
    resampleBtn.addEventListener('click', () => { seed += 1; renderDKW(); });
    resetBtn.addEventListener('click', () => {
      nEl.value = '100';
      epsEl.value = '0.10';
      confEl.value = '0.95';
      distEl.value = 'norm';
      seed = 2026;
      renderDKW();
    });
    small.addEventListener('change', renderDKW);

    window.courseLabParams['lab2-dkw'] = () => ({
      N: Number(nEl.value),
      EPSILON: Number(epsEl.value),
      CONFIDENCE: Number(confEl.value),
      DIST: distEl.value,
      SEED: seed
    });
    renderDKW();
  }
})();
