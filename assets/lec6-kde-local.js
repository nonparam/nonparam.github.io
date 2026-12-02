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

  function quantile(sorted, p) {
    const idx = p * (sorted.length - 1);
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] * (hi - idx) + sorted[hi] * (idx - lo);
  }

  function sampleStd(arr) {
    const m = arr.reduce((s, v) => s + v, 0) / arr.length;
    const ss = arr.reduce((s, v) => s + (v - m) * (v - m), 0);
    return Math.sqrt(ss / Math.max(1, arr.length - 1));
  }

  function kernelVal(u, kind) {
    if (kind === 'gaussian') return Math.exp(-0.5 * u * u) / Math.sqrt(2 * Math.PI);
    const au = Math.abs(u);
    if (au > 1) return 0;
    if (kind === 'epanechnikov') return 0.75 * (1 - u * u);
    return 0.5;
  }

  // ==================== Lab 1: Histogram & Kernel Density Estimation ====================
  if (byId('lab6-kde')) {
    const distEl = byId('l6-kde-dist');
    const kernelEl = byId('l6-kde-kernel');
    const hEl = byId('l6-kde-h');
    const binsEl = byId('l6-kde-bins');
    const shiftEl = byId('l6-kde-shift');
    const ruleBtn = byId('l6-kde-rule');
    const redrawBtn = byId('l6-kde-redraw');
    let seed = 601;
    let sample = [];

    const specs = {
      bimodal: {
        name: '双峰混合（例 6–1 比例）',
        xMin: -3.5, xMax: 6.5, ticks: [-3, -1, 1, 3, 5],
        pdf: x => (400 / 550) * normPdf(x, 0, 1) + (150 / 550) * normPdf(x, 4, 0.5),
        draw: rng => rng() < 400 / 550 ? randNormal(rng) : 4 + 0.5 * randNormal(rng)
      },
      skew: {
        name: '右偏混合',
        xMin: -2.5, xMax: 6.0, ticks: [-2, 0, 2, 4, 6],
        pdf: x => 0.65 * normPdf(x, 0, 0.65) + 0.35 * normPdf(x, 1.9, 1.25),
        draw: rng => rng() < 0.65 ? 0.65 * randNormal(rng) : 1.9 + 1.25 * randNormal(rng)
      },
      norm: {
        name: '标准正态 N(0, 1)',
        xMin: -3.8, xMax: 3.8, ticks: [-3, -1.5, 0, 1.5, 3],
        pdf: x => normPdf(x, 0, 1),
        draw: rng => randNormal(rng)
      }
    };

    function genSample() {
      const sp = specs[distEl.value];
      const rng = makeRng(seed);
      const arr = [];
      for (let i = 0; i < 120; i++) arr.push(Number(sp.draw(rng).toFixed(4)));
      sample = arr;
    }

    function ruleBandwidth(kind) {
      const sorted = sample.slice().sort((a, b) => a - b);
      const sd = sampleStd(sample);
      const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
      const sig = Math.min(sd, iqr / 1.34);
      const c = kind === 'epanechnikov' ? 2.34 : (kind === 'uniform' ? 1.84 : 1.06);
      return c * sig * Math.pow(sample.length, -0.2);
    }

    function renderKde() {
      const sp = specs[distEl.value];
      const kind = kernelEl.value;
      const h = Number(hEl.value);
      const bins = Number(binsEl.value);
      const shift = Number(shiftEl.value);
      byId('l6-kde-h-val').value = h.toFixed(2);
      byId('l6-kde-bins-val').value = bins;
      byId('l6-kde-shift-val').value = shift.toFixed(1) + 'w';

      const n = sample.length;
      const sorted = sample.slice().sort((a, b) => a - b);
      const minX = sorted[0], maxX = sorted[n - 1];
      const binW = (maxX - minX) / bins;
      const origin = minX - shift * binW;
      const numBins = Math.ceil((maxX - origin) / binW) + 1;
      const counts = Array(numBins).fill(0);
      for (const x of sample) {
        const idx = Math.min(numBins - 1, Math.max(0, Math.floor((x - origin) / binW)));
        counts[idx] += 1;
      }
      const histHeights = counts.map(c => c / (n * binW));

      // Evaluate KDE and true pdf on dense grid
      const G = 200;
      const dx = (sp.xMax - sp.xMin) / G;
      const xs = [], fTrue = [], fKde = [], fHist = [];
      let iseKde = 0, iseHist = 0, maxY = 0;
      for (let g = 0; g <= G; g++) {
        const x = sp.xMin + g * dx;
        xs.push(x);
        const ft = sp.pdf(x);
        fTrue.push(ft);
        let s = 0;
        for (let i = 0; i < n; i++) s += kernelVal((x - sample[i]) / h, kind);
        const fk = s / (n * h);
        fKde.push(fk);
        let fh = 0;
        if (x >= origin && x < origin + numBins * binW) {
          const idx = Math.floor((x - origin) / binW);
          if (idx >= 0 && idx < numBins) fh = histHeights[idx];
        }
        fHist.push(fh);
        const wt = (g === 0 || g === G) ? 0.5 : 1;
        iseKde += wt * (fk - ft) * (fk - ft) * dx;
        iseHist += wt * (fh - ft) * (fh - ft) * dx;
        if (ft > maxY) maxY = ft;
        if (fk > maxY) maxY = fk;
        if (fh > maxY) maxY = fh;
      }
      maxY = Math.max(0.35, maxY * 1.15);

      const hRule = ruleBandwidth(kind);
      const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
      const fdW = 2 * iqr * Math.pow(n, -1 / 3);
      const fdBins = Math.max(1, Math.ceil((maxX - minX) / fdW));

      // Count local modes of KDE
      let modes = 0;
      for (let g = 2; g < G - 1; g++) {
        if (fKde[g] > fKde[g - 1] && fKde[g] >= fKde[g + 1] && fKde[g] > 0.03) modes++;
      }

      const kLabel = kind === 'epanechnikov' ? 'Epanechnikov 核' : (kind === 'gaussian' ? 'Gauss 核' : '均匀核');
      const tbody = byId('l6-kde-table');
      tbody.replaceChildren();
      addRow(tbody, ['核密度估计（' + kLabel + '）', 'h = ' + h.toFixed(2) + '（规则 ' + hRule.toFixed(2) + '）', iseKde.toFixed(5), '检测到 ' + modes + ' 个峰']);
      addRow(tbody, ['直方图（起点偏移 ' + shift.toFixed(1) + 'w）', '分箱 ' + bins + '（FD 建议 ' + fdBins + '）', iseHist.toFixed(5), '箱宽 w = ' + binW.toFixed(2)]);

      const info = '当前 ' + sp.name + '（n = ' + n + '）：' + kLabel + '（h = ' + h.toFixed(2) + '）对真实密度的积分平方误差 ISE = ' +
        iseKde.toFixed(5) + '，直方图 ISE = ' + iseHist.toFixed(5) + '。' +
        (h < 0.35 * hRule ? '当前带宽明显过小，估计曲线出现大量由抽样噪声引发的假峰（高方差）。' :
          (h > 1.75 * hRule ? '当前带宽偏大，峰谷被过度抹平（高偏差）。' : '当前带宽接近经验法则建议区间，在方差与偏差间取得较好平衡。'));
      byId('l6-kde-out').textContent = info;

      const { svg, width } = board('l6-kde-plot', '直方图与核密度估计对比。' + info, 246);
      const left = 46, right = width - 16, top = 34, bottom = 200;
      const xAt = x => left + ((x - sp.xMin) / (sp.xMax - sp.xMin)) * (right - left);
      const yAt = y => bottom - (y / maxY) * (bottom - top);

      svg.append(svgNode('text', { x: 8, y: 18, class: 'axis-title' }, '概率密度估计'));
      svg.append(svgNode('text', { x: width - 8, y: 18, 'text-anchor': 'end', class: 'reference-label' },
        small.matches ? '实线 KDE · 虚线真密度' : '青实线：KDE　虚线：真实密度　浅块：直方图'));

      // Horizontal grid
      const ySteps = 4;
      for (let k = 0; k <= ySteps; k++) {
        const yv = (maxY * k) / ySteps;
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(2)));
      }

      // Histogram bars
      for (let j = 0; j < numBins; j++) {
        if (histHeights[j] <= 0) continue;
        const x0 = Math.max(sp.xMin, origin + j * binW);
        const x1 = Math.min(sp.xMax, origin + (j + 1) * binW);
        if (x1 <= x0) continue;
        const rx = xAt(x0), rw = Math.max(1, xAt(x1) - rx);
        const ry = yAt(histHeights[j]);
        svg.append(svgNode('rect', {
          x: rx.toFixed(1), y: ry.toFixed(1), width: rw.toFixed(1), height: (bottom - ry).toFixed(1),
          fill: tintFill, opacity: 0.65, stroke: axisInk, 'stroke-width': 0.7
        }));
      }

      // Rug marks along x-axis
      for (let i = 0; i < n; i++) {
        if (sample[i] < sp.xMin || sample[i] > sp.xMax) continue;
        const rx = xAt(sample[i]).toFixed(1);
        svg.append(svgNode('line', { x1: rx, y1: bottom, x2: rx, y2: bottom - 5, stroke: axisInk, 'stroke-width': 0.9, opacity: 0.55 }));
      }

      // True density dashed curve
      const truePts = xs.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(fTrue[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: truePts, fill: 'none', stroke: refInk, 'stroke-width': 1.9, 'stroke-dasharray': '5 3' }));

      // KDE solid curve
      const kdePts = xs.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(fKde[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: kdePts, fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));

      // Axes
      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      for (const tv of sp.ticks) {
        const tx = xAt(tv);
        svg.append(svgNode('line', { x1: tx, y1: bottom, x2: tx, y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: bottom + 18, 'text-anchor': 'middle', class: 'tick' }, tv));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: 238, 'text-anchor': 'middle', class: 'axis-title' }, '观测值 x'));
    }

    distEl.addEventListener('change', () => { genSample(); renderKde(); });
    kernelEl.addEventListener('change', renderKde);
    hEl.addEventListener('input', renderKde);
    binsEl.addEventListener('input', renderKde);
    shiftEl.addEventListener('input', renderKde);
    ruleBtn.addEventListener('click', () => {
      const hr = Math.min(2.2, Math.max(0.15, Math.round(ruleBandwidth(kernelEl.value) * 20) / 20));
      hEl.value = hr.toFixed(2);
      renderKde();
    });
    redrawBtn.addEventListener('click', () => { seed += 1; genSample(); renderKde(); });
    small.addEventListener('change', renderKde);
    window.courseLabParams['lab6-kde'] = () => ({
      SAMPLE: sample,
      KERNEL: kernelEl.value,
      BANDWIDTH: Number(hEl.value),
      BINS: Number(binsEl.value),
      SHIFT: Number(shiftEl.value)
    });
    genSample();
    renderKde();
  }

  // ==================== Lab 2: NW Kernel Regression vs Local Linear + LOOCV ====================
  if (byId('lab6-local')) {
    const funcEl = byId('l6-loc-func');
    const kernelEl = byId('l6-loc-kernel');
    const hEl = byId('l6-loc-h');
    const noiseEl = byId('l6-loc-noise');
    const cvBtn = byId('l6-loc-cv');
    const redrawBtn = byId('l6-loc-redraw');
    let seed = 622;
    let curX = [], curY = [];

    const funcs = {
      slope_sin: { name: '斜坡正弦（例 6–3）', f: x => Math.sin(x) + 0.3 * x },
      sin: { name: '正弦波（例 6–2）', f: x => Math.sin(x) },
      quad_bump: { name: '斜坡单峰', f: x => 0.28 * x + 1.3 * Math.exp(-0.22 * (x - 5) * (x - 5)) }
    };

    function genRegData() {
      const fn = funcs[funcEl.value].f;
      const sigma = Number(noiseEl.value);
      const rng = makeRng(seed);
      const n = 70;
      const xs = [], ys = [];
      for (let i = 0; i < n; i++) {
        const x = Number(((10 * i) / (n - 1)).toFixed(4));
        const y = Number((fn(x) + sigma * randNormal(rng)).toFixed(4));
        xs.push(x);
        ys.push(y);
      }
      curX = xs; curY = ys;
    }

    function evalNW(X, Y, x0, h, kind, excludeIdx) {
      let sw = 0, swy = 0;
      for (let i = 0; i < X.length; i++) {
        if (i === excludeIdx) continue;
        const w = kernelVal((X[i] - x0) / h, kind);
        if (w > 0) { sw += w; swy += w * Y[i]; }
      }
      if (sw <= 1e-14) {
        // Fallback to nearest non-excluded neighbor if compact kernel window is empty
        let bestI = -1, bestD = Infinity;
        for (let i = 0; i < X.length; i++) {
          if (i === excludeIdx) continue;
          const d = Math.abs(X[i] - x0);
          if (d < bestD) { bestD = d; bestI = i; }
        }
        return bestI >= 0 ? Y[bestI] : 0;
      }
      return swy / sw;
    }

    function evalLL(X, Y, x0, h, kind, excludeIdx) {
      let s0 = 0, s1 = 0, s2 = 0, t0 = 0, t1 = 0;
      for (let i = 0; i < X.length; i++) {
        if (i === excludeIdx) continue;
        const d = X[i] - x0;
        const w = kernelVal(d / h, kind);
        if (w > 0) {
          s0 += w; s1 += w * d; s2 += w * d * d;
          t0 += w * Y[i]; t1 += w * d * Y[i];
        }
      }
      const det = s0 * s2 - s1 * s1;
      if (det > 1e-12 * s0 * s0 + 1e-16) {
        return (s2 * t0 - s1 * t1) / det;
      }
      return evalNW(X, Y, x0, h, kind, excludeIdx);
    }

    function computeLoocv(X, Y, h, kind) {
      let errNW = 0, errLL = 0;
      for (let i = 0; i < X.length; i++) {
        const rNW = Y[i] - evalNW(X, Y, X[i], h, kind, i);
        const rLL = Y[i] - evalLL(X, Y, X[i], h, kind, i);
        errNW += rNW * rNW;
        errLL += rLL * rLL;
      }
      return { nw: errNW / X.length, ll: errLL / X.length };
    }

    function findBestH(kind) {
      let bestH = 0.6, bestCV = Infinity;
      const startH = kind === 'epanechnikov' ? 0.35 : 0.20;
      for (let hv = startH; hv <= 1.801; hv += 0.05) {
        const cv = computeLoocv(curX, curY, hv, kind).ll;
        if (cv < bestCV) { bestCV = cv; bestH = hv; }
      }
      return Math.round(bestH * 20) / 20;
    }

    function renderLocal() {
      const fnObj = funcs[funcEl.value];
      const kind = kernelEl.value;
      const h = Number(hEl.value);
      const sigma = Number(noiseEl.value);
      byId('l6-loc-h-val').value = h.toFixed(2);
      byId('l6-loc-noise-val').value = sigma.toFixed(2);

      // Evaluate curves on dense grid
      const G = 140;
      const xg = [], yt = [], yNW = [], yLL = [];
      let seAllNW = 0, seAllLL = 0, seBndNW = 0, seBndLL = 0, nBnd = 0;
      let seMidNW = 0, seMidLL = 0, nMid = 0;
      let yMin = Infinity, yMax = -Infinity;
      for (const yv of curY) { if (yv < yMin) yMin = yv; if (yv > yMax) yMax = yv; }
      for (let g = 0; g <= G; g++) {
        const x = (10 * g) / G;
        const tv = fnObj.f(x);
        const nw = evalNW(curX, curY, x, h, kind, -1);
        const ll = evalLL(curX, curY, x, h, kind, -1);
        xg.push(x); yt.push(tv); yNW.push(nw); yLL.push(ll);
        const eNW = (nw - tv) * (nw - tv), eLL = (ll - tv) * (ll - tv);
        seAllNW += eNW; seAllLL += eLL;
        if (x <= 1.5 || x >= 8.5) { seBndNW += eNW; seBndLL += eLL; nBnd++; }
        else { seMidNW += eNW; seMidLL += eLL; nMid++; }
        for (const v of [tv, nw, ll]) { if (v < yMin) yMin = v; if (v > yMax) yMax = v; }
      }
      const pad = Math.max(0.3, (yMax - yMin) * 0.12);
      yMin -= pad; yMax += pad;

      const rmseAllNW = Math.sqrt(seAllNW / (G + 1));
      const rmseAllLL = Math.sqrt(seAllLL / (G + 1));
      const rmseBndNW = Math.sqrt(seBndNW / Math.max(1, nBnd));
      const rmseBndLL = Math.sqrt(seBndLL / Math.max(1, nBnd));
      const rmseMidNW = Math.sqrt(seMidNW / Math.max(1, nMid));
      const rmseMidLL = Math.sqrt(seMidLL / Math.max(1, nMid));

      // Compute LOOCV curve across h grid
      const hGrid = [];
      const cvNWList = [], cvLLList = [];
      let bestHLL = 0.6, bestCVLL = Infinity, bestHNW = 0.6, bestCVNW = Infinity;
      const startH = kind === 'epanechnikov' ? 0.35 : 0.20;
      for (let hv = startH; hv <= 1.801; hv += 0.08) {
        const res = computeLoocv(curX, curY, hv, kind);
        hGrid.push(hv);
        cvNWList.push(res.nw);
        cvLLList.push(res.ll);
        if (res.ll < bestCVLL) { bestCVLL = res.ll; bestHLL = hv; }
        if (res.nw < bestCVNW) { bestCVNW = res.nw; bestHNW = hv; }
      }
      const curCV = computeLoocv(curX, curY, h, kind);

      const tbody = byId('l6-loc-table');
      tbody.replaceChildren();
      addRow(tbody, ['Nadaraya–Watson（p = 0）', rmseAllNW.toFixed(4), rmseBndNW.toFixed(4), rmseMidNW.toFixed(4), curCV.nw.toFixed(4)]);
      addRow(tbody, ['局部线性回归（p = 1）', rmseAllLL.toFixed(4), rmseBndLL.toFixed(4), rmseMidLL.toFixed(4), curCV.ll.toFixed(4)]);

      const info = fnObj.name + '（\\(h = ' + h.toFixed(2) + '\\)）：边界区 \\([0,1.5]\\cup[8.5,10]\\) 上，NW 的 RMSE 为 ' + rmseBndNW.toFixed(3) +
        '，局部线性 RMSE 为 ' + rmseBndLL.toFixed(3) + '；留一交叉验证最优带宽约 \\(h_{\\mathrm{LL}} \\approx ' + bestHLL.toFixed(2) + '\\)、\\(h_{\\mathrm{NW}} \\approx ' + bestHNW.toFixed(2) + '\\)。';
      const ariaInfo = fnObj.name + '（h = ' + h.toFixed(2) + '）：边界区上 NW 的 RMSE 为 ' + rmseBndNW.toFixed(3) +
        '，局部线性 RMSE 为 ' + rmseBndLL.toFixed(3) + '；留一交叉验证局部线性最优带宽约 ' + bestHLL.toFixed(2) + '、NW 最优带宽约 ' + bestHNW.toFixed(2) + '。';
      const outEl = byId('l6-loc-out');
      outEl.textContent = info;
      if (typeof window.renderCourseMath === 'function') window.renderCourseMath(outEl);

      const { svg, width } = board('l6-loc-plot', 'NW 核回归与局部线性回归拟合曲线及留一交叉验证曲线。' + ariaInfo, 396);
      const left = 50, right = width - 16;

      // Top panel: Regression fit
      const top1 = small.matches ? 52 : 38, bot1 = 204;
      const xAt = x => left + (x / 10) * (right - left);
      const yAt = y => bot1 - ((y - yMin) / (yMax - yMin)) * (bot1 - top1);

      svg.append(svgNode('text', { x: 8, y: 18, class: 'axis-title' }, '回归拟合（阴影为边界区）'));
      svg.append(svgNode('text', {
        x: small.matches ? 8 : width - 8,
        y: small.matches ? 38 : 18,
        'text-anchor': small.matches ? 'start' : 'end',
        class: 'reference-label'
      }, small.matches ? '青实线：局部线性　棕虚线：NW' : '青实线：局部线性　棕虚线：NW　灰点线：真函数'));

      // Boundary shading bands [0, 1.5] and [8.5, 10]
      svg.append(svgNode('rect', { x: xAt(0).toFixed(1), y: top1, width: (xAt(1.5) - xAt(0)).toFixed(1), height: bot1 - top1, fill: tintFill, opacity: 0.42 }));
      svg.append(svgNode('rect', { x: xAt(8.5).toFixed(1), y: top1, width: (xAt(10) - xAt(8.5)).toFixed(1), height: bot1 - top1, fill: tintFill, opacity: 0.42 }));

      for (let k = 0; k <= 4; k++) {
        const yv = yMin + (k / 4) * (yMax - yMin);
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 8, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(1)));
      }
      for (let i = 0; i < curX.length; i++) {
        svg.append(svgNode('circle', { cx: xAt(curX[i]).toFixed(1), cy: yAt(curY[i]).toFixed(1), r: 2.6, fill: axisInk, opacity: 0.48 }));
      }

      const ptStr = arr => xg.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(arr[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: ptStr(yt), fill: 'none', stroke: axisInk, 'stroke-width': 1.7, 'stroke-dasharray': '3 3' }));
      svg.append(svgNode('polyline', { points: ptStr(yNW), fill: 'none', stroke: refInk, 'stroke-width': 2.1, 'stroke-dasharray': '6 3' }));
      svg.append(svgNode('polyline', { points: ptStr(yLL), fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));

      svg.append(svgNode('line', { x1: left, y1: bot1, x2: right, y2: bot1, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top1, x2: left, y2: bot1, class: 'axis-edge' }));
      for (const txv of [0, 2, 4, 6, 8, 10]) {
        const tx = xAt(txv);
        svg.append(svgNode('line', { x1: tx, y1: bot1, x2: tx, y2: bot1 + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: tx, y: bot1 + 20, 'text-anchor': 'middle', class: 'tick' }, txv));
      }

      // Bottom panel: LOOCV(h) curve
      const top2 = 270, bot2 = 348;
      const cvAll = cvNWList.concat(cvLLList);
      const cvMin = Math.min(...cvAll) * 0.92;
      const cvMax = Math.min(Math.max(...cvAll) * 1.05, cvMin * 4.5 + 0.5);
      const hAt = hv => left + ((hv - 0.2) / (1.8 - 0.2)) * (right - left);
      const cAt = cv => bot2 - ((Math.min(cv, cvMax) - cvMin) / Math.max(1e-6, cvMax - cvMin)) * (bot2 - top2);

      svg.append(svgNode('text', { x: 8, y: 248, class: 'axis-title' }, '留一交叉验证 CV(h)'));
      svg.append(svgNode('text', { x: width - 8, y: 248, 'text-anchor': 'end', class: 'reference-label' },
        '当前 h = ' + h.toFixed(2) + '（竖线）'));

      for (let k = 0; k <= 2; k++) {
        const cv = cvMin + (k / 2) * (cvMax - cvMin);
        const py = cAt(cv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 8, y: py + 4, 'text-anchor': 'end', class: 'tick' }, cv.toFixed(2)));
      }
      const cvPt = arr => hGrid.map((hv, i) => hAt(hv).toFixed(1) + ',' + cAt(arr[i]).toFixed(1)).join(' ');
      svg.append(svgNode('polyline', { points: cvPt(cvNWList), fill: 'none', stroke: refInk, 'stroke-width': 1.8, 'stroke-dasharray': '5 3' }));
      svg.append(svgNode('polyline', { points: cvPt(cvLLList), fill: 'none', stroke: dataInk, 'stroke-width': 2.2 }));

      const curHx = hAt(h);
      svg.append(svgNode('line', { x1: curHx.toFixed(1), y1: top2, x2: curHx.toFixed(1), y2: bot2, class: 'reference-rule' }));
      svg.append(svgNode('circle', { cx: curHx.toFixed(1), cy: cAt(curCV.ll).toFixed(1), r: 3.8, fill: dataInk }));
      svg.append(svgNode('circle', { cx: curHx.toFixed(1), cy: cAt(curCV.nw).toFixed(1), r: 3.8, fill: refInk }));

      svg.append(svgNode('line', { x1: left, y1: bot2, x2: right, y2: bot2, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: top2, x2: left, y2: bot2, class: 'axis-edge' }));
      for (const hv of [0.2, 0.6, 1.0, 1.4, 1.8]) {
        const hx = hAt(hv);
        svg.append(svgNode('line', { x1: hx, y1: bot2, x2: hx, y2: bot2 + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: hx, y: bot2 + 21, 'text-anchor': 'middle', class: 'tick' }, hv.toFixed(1)));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: 390, 'text-anchor': 'middle', class: 'axis-title' }, '带宽 h'));
    }

    funcEl.addEventListener('change', () => { genRegData(); renderLocal(); });
    noiseEl.addEventListener('input', () => { genRegData(); renderLocal(); });
    kernelEl.addEventListener('change', renderLocal);
    hEl.addEventListener('input', renderLocal);
    cvBtn.addEventListener('click', () => {
      hEl.value = findBestH(kernelEl.value).toFixed(2);
      renderLocal();
    });
    redrawBtn.addEventListener('click', () => { seed += 1; genRegData(); renderLocal(); });
    small.addEventListener('change', renderLocal);
    window.courseLabParams['lab6-local'] = () => ({
      X: curX,
      Y: curY,
      KERNEL: kernelEl.value,
      BANDWIDTH: Number(hEl.value)
    });
    genRegData();
    renderLocal();
  }
})();
