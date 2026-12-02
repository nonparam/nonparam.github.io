(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const mutedInk = 'var(--plot-axis, #53695f)';
  const tintFill = 'var(--plot-tint, #daeacb)';

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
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

  function addRow(body, values) {
    const row = body.insertRow();
    for (const val of values) row.insertCell().textContent = String(val);
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function median(arr) {
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
  }

  function madScale(resid) {
    const med = median(resid);
    return Math.max(1.4826 * median(resid.map(r => Math.abs(r - med))), 1e-6);
  }

  function wls2(x, y, w) {
    let sw = 0, swx = 0, swy = 0, swxx = 0, swxy = 0;
    for (let i = 0; i < x.length; i++) {
      const wi = w ? w[i] : 1;
      sw += wi;
      swx += wi * x[i];
      swy += wi * y[i];
      swxx += wi * x[i] * x[i];
      swxy += wi * x[i] * y[i];
    }
    const det = sw * swxx - swx * swx;
    if (Math.abs(det) < 1e-12) return [swy / Math.max(sw, 1e-12), 0];
    return [(swxx * swy - swx * swxy) / det, (sw * swxy - swx * swy) / det];
  }

  function residuals(x, y, beta) {
    const r = new Array(x.length);
    for (let i = 0; i < x.length; i++) r[i] = y[i] - (beta[0] + beta[1] * x[i]);
    return r;
  }

  function huberWeights(u, c) {
    return u.map(v => {
      const a = Math.abs(v);
      return a <= c ? 1 : c / a;
    });
  }

  function tukeyRho(u, c) {
    const v = u / c;
    if (Math.abs(v) > 1) return 1;
    const m = 1 - v * v;
    return 1 - m * m * m;
  }

  function tukeyWeight(u, c) {
    const v = u / c;
    if (Math.abs(v) >= 1) return 0;
    const m = 1 - v * v;
    return m * m;
  }

  function sScale(resid, c, b) {
    const absR = resid.map(Math.abs);
    let lo = Math.max(median(absR) / 10, 1e-6);
    let hi = Math.max(Math.sqrt(resid.reduce((s, v) => s + v * v, 0) / resid.length), lo * 2);
    const meanRho = s => {
      let sum = 0;
      for (let i = 0; i < resid.length; i++) sum += tukeyRho(resid[i] / s, c);
      return sum / resid.length - b;
    };
    while (meanRho(hi) > 0 && hi < 1e5) hi *= 2;
    for (let it = 0; it < 36; it++) {
      const mid = 0.5 * (lo + hi);
      if (meanRho(mid) > 0) lo = mid; else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  function huberIrls(x, y, c) {
    let beta = wls2(x, y, null);
    let iters = 0;
    for (let it = 0; it < 60; it++) {
      iters = it + 1;
      const r = residuals(x, y, beta);
      const s = madScale(r);
      const w = huberWeights(r.map(v => v / s), c);
      const next = wls2(x, y, w);
      if (Math.hypot(next[0] - beta[0], next[1] - beta[1]) < 1e-9) { beta = next; break; }
      beta = next;
    }
    const r = residuals(x, y, beta);
    const s = madScale(r);
    const w = huberWeights(r.map(v => v / s), c);
    return { beta, resid: r, scale: s, weights: w, iters };
  }

  function tukeyFromOls(x, y, c) {
    let beta = wls2(x, y, null);
    let iters = 0;
    for (let it = 0; it < 60; it++) {
      iters = it + 1;
      const r = residuals(x, y, beta);
      const s = madScale(r);
      const w = r.map(v => Math.max(tukeyWeight(v / s, c), 1e-8));
      const next = wls2(x, y, w);
      if (Math.hypot(next[0] - beta[0], next[1] - beta[1]) < 1e-9) { beta = next; break; }
      beta = next;
    }
    const r = residuals(x, y, beta);
    const s = madScale(r);
    const w = r.map(v => tukeyWeight(v / s, c));
    return { beta, resid: r, scale: s, weights: w, iters };
  }

  function mmEstimate(x, y) {
    const c0 = 1.548, b = 0.5, c1 = 4.685;
    let bestScale = Infinity, bestBeta = wls2(x, y, null);
    const n = x.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(x[i] - x[j]) < 1e-9) continue;
        const sl = (y[j] - y[i]) / (x[j] - x[i]);
        const ic = y[i] - sl * x[i];
        const sc = sScale(residuals(x, y, [ic, sl]), c0, b);
        if (sc < bestScale) { bestScale = sc; bestBeta = [ic, sl]; }
      }
    }
    let betaS = bestBeta.slice();
    for (let it = 0; it < 30; it++) {
      const r = residuals(x, y, betaS);
      const sc = sScale(r, c0, b);
      const w = r.map(v => Math.max(tukeyWeight(v / sc, c0), 1e-8));
      const next = wls2(x, y, w);
      if (Math.hypot(next[0] - betaS[0], next[1] - betaS[1]) < 1e-9) { betaS = next; break; }
      betaS = next;
    }
    const scaleS = sScale(residuals(x, y, betaS), c0, b);
    let beta = betaS.slice();
    let iters = 0;
    for (let it = 0; it < 60; it++) {
      iters = it + 1;
      const r = residuals(x, y, beta);
      const w = r.map(v => Math.max(tukeyWeight(v / scaleS, c1), 1e-8));
      const next = wls2(x, y, w);
      if (Math.hypot(next[0] - beta[0], next[1] - beta[1]) < 1e-9) { beta = next; break; }
      beta = next;
    }
    const r = residuals(x, y, beta);
    const w = r.map(v => tukeyWeight(v / scaleS, c1));
    return { beta, betaS, scale: scaleS, resid: r, weights: w, iters };
  }

  function hatValues(x) {
    const n = x.length;
    const mx = x.reduce((s, v) => s + v, 0) / n;
    const sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0);
    return x.map(v => 1 / n + (sxx > 1e-12 ? ((v - mx) ** 2) / sxx : 0));
  }

  // ==================== Lab 3: Vertical Outliers & High-Leverage Points (OLS vs Huber vs Tukey vs MM) ====================
  if (byId('lab7-irls')) {
    const presetEl = byId('l7-reg-preset');
    const oxEl = byId('l7-reg-ox');
    const oyEl = byId('l7-reg-oy');
    const cEl = byId('l7-reg-c');
    const resetBtn = byId('l7-reg-reset');

    // Clean bulk for Example 7-5 mixed contamination preset (np.random.default_rng(2026))
    const mixedCleanX = [-2.5, -2.2059, -1.9118, -1.6176, -1.3235, -1.0294, -0.7353, -0.4412, -0.1471, 0.1471, 0.4412, 0.7353, 1.0294, 1.3235, 1.6176, 1.9118, 2.2059, 2.5];
    const mixedCleanY = [-4.3569, -3.3035, -3.6769, -1.6072, -1.3598, -1.1902, -0.611, 0.2544, 0.5854, 1.1925, 2.2064, 2.7022, 3.03, 3.6086, 4.3077, 4.5472, 5.2301, 6.2467];
    const mixedVertX = [-1.7, 0.2, 1.4];
    const mixedVertY = [5.5, -2.0, 7.0];
    const mixedLevDx = [-1.4, -0.4, 0.6, 1.1];
    const mixedLevDy = [-0.6, -0.1, 0.3, 0.6];

    const presets = {
      vertical: {
        cleanX: [-1.0, -0.6, -0.2, 0.1, 0.5, 0.9, 1.3, 1.7],
        cleanY: [-0.9, -0.1, 0.6, 1.1, 2.0, 2.7, 3.6, 4.5],
        defaultOx: 0.8,
        defaultOy: 7.8
      },
      leverage: {
        cleanX: [-1.0, -0.5, 0.0, 0.4, 0.9, 1.3, 1.8],
        cleanY: [-1.0, 0.1, 1.1, 1.9, 2.8, 3.6, 4.8],
        defaultOx: 8.0,
        defaultOy: 14.0
      },
      mixed: {
        cleanX: mixedCleanX,
        cleanY: mixedCleanY,
        defaultOx: 7.4,
        defaultOy: 7.6
      }
    };

    function buildData() {
      const mode = presetEl.value;
      const ox = Number(oxEl.value);
      const oy = Number(oyEl.value);
      const p = presets[mode];
      if (mode === 'mixed') {
        const lx = mixedLevDx.map(d => Number((ox + d).toFixed(3)));
        const ly = mixedLevDy.map(d => Number((oy + d).toFixed(3)));
        return {
          mode,
          x: p.cleanX.concat(mixedVertX, lx),
          y: p.cleanY.concat(mixedVertY, ly),
          cleanCount: p.cleanX.length,
          targetIdx: p.cleanX.length + mixedVertX.length + 2
        };
      }
      return {
        mode,
        x: p.cleanX.concat([ox]),
        y: p.cleanY.concat([oy]),
        cleanCount: p.cleanX.length,
        targetIdx: p.cleanX.length
      };
    }

    function renderIrlsLab() {
      const c = Number(cEl.value);
      const ox = Number(oxEl.value);
      const oy = Number(oyEl.value);
      byId('l7-reg-ox-val').value = ox.toFixed(1);
      byId('l7-reg-oy-val').value = oy.toFixed(1);
      byId('l7-reg-c-val').value = c.toFixed(3);

      const { mode, x, y, cleanCount, targetIdx } = buildData();
      const bClean = wls2(x.slice(0, cleanCount), y.slice(0, cleanCount), null);
      const bOls = wls2(x, y, null);
      const rOls = residuals(x, y, bOls);
      const hVals = hatValues(x);
      const hTarget = hVals[targetIdx];

      const hub = huberIrls(x, y, c);
      const tuk = tukeyFromOls(x, y, 4.685);
      const mm = mmEstimate(x, y);

      const tbody = byId('l7-reg-table');
      tbody.replaceChildren();
      addRow(tbody, ['主体样本基准（无污染）', bClean[0].toFixed(3), bClean[1].toFixed(3), '—', '—', '—']);
      addRow(tbody, ['普通最小二乘 OLS', bOls[0].toFixed(3), bOls[1].toFixed(3), rOls[targetIdx].toFixed(3), '1.000', '1']);
      addRow(tbody, ['Huber M (c=' + c.toFixed(2) + ')', hub.beta[0].toFixed(3), hub.beta[1].toFixed(3), hub.resid[targetIdx].toFixed(3), hub.weights[targetIdx].toFixed(3), String(hub.iters)]);
      addRow(tbody, ['Tukey M（OLS 初值）', tuk.beta[0].toFixed(3), tuk.beta[1].toFixed(3), tuk.resid[targetIdx].toFixed(3), tuk.weights[targetIdx].toFixed(3), String(tuk.iters)]);
      addRow(tbody, ['MM 估计（S 初值+Tukey）', mm.beta[0].toFixed(3), mm.beta[1].toFixed(3), mm.resid[targetIdx].toFixed(3), mm.weights[targetIdx].toFixed(3), String(mm.iters)]);

      const info = '异常点杠杆值 h = ' + hTarget.toFixed(3) + '（平均杠杆 ' + (2 / x.length).toFixed(3) + '）。主体斜率 ' + bClean[1].toFixed(3) + '；OLS 斜率 ' + bOls[1].toFixed(3) + '，Huber 斜率 ' + hub.beta[1].toFixed(3) + '（异常点权重 ' + hub.weights[targetIdx].toFixed(3) + '），MM 斜率 ' + mm.beta[1].toFixed(3) + '（异常点权重 ' + mm.weights[targetIdx].toFixed(3) + '）。' + (hTarget > 0.45 && hub.weights[targetIdx] > 0.7 ? '高杠杆点伪装成小残差，让 Huber 仍给它近满权重，而 MM 借助高崩溃点 S 初值将其识破！' : '');
      byId('l7-reg-out').textContent = info;

      const { svg, width } = board('l7-reg-plot', info, 276);
      const left = small.matches ? 46 : 54;
      const right = width - 16;
      const top = 38;
      const bottom = 230;

      const xMin = Math.min(-2.8, ...x) - 0.5;
      const xMax = Math.max(3.0, ...x) + 0.6;
      const allLinesY = [];
      for (const b of [bClean, bOls, hub.beta, mm.beta]) {
        allLinesY.push(b[0] + b[1] * xMin, b[0] + b[1] * xMax);
      }
      let yMin = Math.min(...y, ...allLinesY.filter(v => v > -18 && v < 28)) - 1.0;
      let yMax = Math.max(...y, ...allLinesY.filter(v => v > -18 && v < 28)) + 1.2;
      yMin = Math.max(yMin, -12);
      yMax = Math.min(yMax, 24);

      const xAt = xv => left + ((xv - xMin) / (xMax - xMin)) * (right - left);
      const yAt = yv => bottom - ((Math.max(yMin, Math.min(yMax, yv)) - yMin) / (yMax - yMin)) * (bottom - top);

      svg.append(svgNode('text', { x: 10, y: 20, class: 'axis-title' }, '线性回归拟合对比'));
      svg.append(svgNode('text', { x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label' }, small.matches ? '绿实:MM 褐虚:Huber 灰点:OLS' : '绿实线:MM  褐点划线:Huber  灰虚线:OLS  细虚线:无污染基准'));

      for (let t = 0; t <= 4; t++) {
        const yv = yMin + (t / 4) * (yMax - yMin);
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(0)));
      }
      for (let t = 0; t <= 4; t++) {
        const xv = xMin + (t / 4) * (xMax - xMin);
        const px = xAt(xv);
        svg.append(svgNode('line', { x1: px, y1: bottom, x2: px, y2: bottom + 5, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: px, y: bottom + 19, 'text-anchor': 'middle', class: 'tick' }, xv.toFixed(1)));
      }
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));

      function drawFitLine(beta, stroke, dash, sw, op) {
        let d = '';
        let started = false;
        for (let i = 0; i <= 80; i++) {
          const xv = xMin + (i / 80) * (xMax - xMin);
          const yv = beta[0] + beta[1] * xv;
          if (yv < yMin - 0.5 || yv > yMax + 0.5) { started = false; continue; }
          d += (started ? 'L' : 'M') + xAt(xv).toFixed(1) + ' ' + yAt(yv).toFixed(1);
          started = true;
        }
        if (!d) return;
        const attrs = { d, fill: 'none', stroke, 'stroke-width': sw, opacity: op };
        if (dash) attrs['stroke-dasharray'] = dash;
        svg.append(svgNode('path', attrs));
      }

      drawFitLine(bClean, dataInk, '2 3', 1.4, 0.55);
      drawFitLine(bOls, mutedInk, '5 3', 2.0, 0.9);
      drawFitLine(hub.beta, refInk, '7 3 2 3', 2.2, 0.95);
      drawFitLine(mm.beta, dataInk, '', 2.5, 1.0);

      for (let i = 0; i < x.length; i++) {
        const px = xAt(x[i]), py = yAt(y[i]);
        if (i < cleanCount) {
          svg.append(svgNode('circle', { cx: px, cy: py, r: 4.2, fill: dataInk, opacity: 0.85 }));
        } else {
          // Cross marker for contaminated point
          const s = 5.2;
          svg.append(svgNode('path', {
            d: 'M ' + (px - s) + ' ' + (py - s) + ' L ' + (px + s) + ' ' + (py + s) + ' M ' + (px + s) + ' ' + (py - s) + ' L ' + (px - s) + ' ' + (py + s),
            stroke: refInk, 'stroke-width': 2.3, 'stroke-linecap': 'round'
          }));
        }
      }

      // Annotate target outlier Huber & MM weights
      const tx = xAt(x[targetIdx]), ty = yAt(y[targetIdx]);
      const anchor = tx > (left + right) * 0.62 ? 'end' : 'start';
      const dx = anchor === 'end' ? -9 : 9;
      const dy = ty < top + 24 ? 16 : -10;
      const wtLbl = svgNode('text', { x: tx + dx, y: ty + dy, 'text-anchor': anchor, class: 'reference-label', 'font-size': 12.5 });
      wtLbl.append(
        document.createTextNode('w'),
        svgNode('tspan', { 'baseline-shift': 'sub', 'font-size': '75%' }, 'Huber'),
        document.createTextNode('=' + hub.weights[targetIdx].toFixed(2) + ', w'),
        svgNode('tspan', { 'baseline-shift': 'sub', 'font-size': '75%' }, 'MM'),
        document.createTextNode('=' + mm.weights[targetIdx].toFixed(2))
      );
      svg.append(wtLbl);
      svg.append(svgNode('text', { x: (left + right) / 2, y: 268, 'text-anchor': 'middle', class: 'axis-title' }, '解释变量 x'));
    }

    function applyPreset() {
      const p = presets[presetEl.value];
      oxEl.value = String(p.defaultOx);
      oyEl.value = String(p.defaultOy);
      renderIrlsLab();
    }

    presetEl.addEventListener('change', applyPreset);
    oxEl.addEventListener('input', renderIrlsLab);
    oyEl.addEventListener('input', renderIrlsLab);
    cEl.addEventListener('input', renderIrlsLab);
    resetBtn.addEventListener('click', () => {
      cEl.value = '1.345';
      applyPreset();
    });
    small.addEventListener('change', renderIrlsLab);
    window.courseLabParams['lab7-irls'] = () => {
      const { x, y, cleanCount } = buildData();
      return {
        X_DATA: x.map(v => Number(v.toFixed(3))),
        Y_DATA: y.map(v => Number(v.toFixed(3))),
        CLEAN_COUNT: cleanCount,
        HUBER_C: Number(cEl.value)
      };
    };
    renderIrlsLab();
  }

  // ==================== Lab 4: Quantile Regression & Heteroscedasticity ====================
  if (byId('lab7-qr')) {
    const tauEl = byId('l7-qr-tau');
    const gammaEl = byId('l7-qr-gamma');
    const errEl = byId('l7-qr-err');
    const redrawBtn = byId('l7-qr-redraw');
    let seed = 7041;

    function sampleData(gamma, errMode, curSeed) {
      const rng = mulberry32(curSeed);
      const n = 72;
      const x = [], y = [];
      const randNorm = () => {
        const u1 = Math.max(1e-9, rng()), u2 = rng();
        return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      };
      for (let i = 0; i < n; i++) {
        const xi = Number((0.15 + 5.7 * ((i + 0.35 + 0.3 * rng()) / n)).toFixed(3));
        const sig = 0.35 + gamma * xi;
        let eps = 0;
        if (errMode === 'normal') {
          eps = randNorm();
        } else if (errMode === 't3') {
          const z = randNorm();
          const chi3 = randNorm() ** 2 + randNorm() ** 2 + randNorm() ** 2;
          eps = z / Math.sqrt(chi3 / 3) * 0.72;
        } else if (errMode === 'skew') {
          eps = (-Math.log(Math.max(1e-9, 1 - rng())) - Math.LN2) * 0.95;
        } else {
          eps = randNorm();
        }
        let yi = 1.0 + 1.5 * xi + sig * eps;
        if (errMode === 'outlier' && i >= n - 5) {
          yi += 11.5 + 1.8 * rng();
        }
        x.push(xi);
        y.push(Number(yi.toFixed(3)));
      }
      return { x, y };
    }

    function quantileExact(arr, tau) {
      const s = arr.slice().sort((a, b) => a - b);
      const idx = Math.min(s.length - 1, Math.max(0, Math.floor(tau * s.length)));
      return s[idx];
    }

    function checkLossSum(x, y, b0, b1, tau) {
      let sum = 0;
      for (let i = 0; i < x.length; i++) {
        const u = y[i] - b0 - b1 * x[i];
        sum += u >= 0 ? tau * u : (tau - 1) * u;
      }
      return sum;
    }

    // Exact 2D Quantile Regression via 1D convex profile g(b1) = min_{b0} sum rho_tau(y - b0 - b1 x)
    function fitQuantReg2D(x, y, tau) {
      const bOls = wls2(x, y, null);
      const evalSlope = b1 => {
        const res = x.map((xi, i) => y[i] - b1 * xi);
        const b0 = quantileExact(res, tau);
        return { loss: checkLossSum(x, y, b0, b1, tau), b0, b1 };
      };
      // Bracket minimum slope
      let lo = bOls[1] - 4.0, hi = bOls[1] + 4.0;
      const phi = (Math.sqrt(5) - 1) / 2;
      let x1 = hi - phi * (hi - lo), x2 = lo + phi * (hi - lo);
      let f1 = evalSlope(x1), f2 = evalSlope(x2);
      for (let it = 0; it < 55; it++) {
        if (f1.loss > f2.loss) {
          lo = x1; x1 = x2; f1 = f2;
          x2 = lo + phi * (hi - lo); f2 = evalSlope(x2);
        } else {
          hi = x2; x2 = x1; f2 = f1;
          x1 = hi - phi * (hi - lo); f1 = evalSlope(x1);
        }
      }
      const best = f1.loss < f2.loss ? f1 : f2;
      let below = 0;
      for (let i = 0; i < x.length; i++) {
        if (y[i] < best.b0 + best.b1 * x[i] - 1e-9) below++;
      }
      return { beta: [best.b0, best.b1], loss: best.loss, belowFrac: below / x.length };
    }

    let currentData = sampleData(0.7, 'normal', seed);

    function renderQrLab() {
      const tau = Number(tauEl.value);
      const gamma = Number(gammaEl.value);
      const errMode = errEl.value;
      byId('l7-qr-tau-val').value = tau.toFixed(2);
      byId('l7-qr-gamma-val').value = gamma.toFixed(2);

      currentData = sampleData(gamma, errMode, seed);
      const { x, y } = currentData;

      const bOls = wls2(x, y, null);
      const q10 = fitQuantReg2D(x, y, 0.10);
      const q50 = fitQuantReg2D(x, y, 0.50);
      const q90 = fitQuantReg2D(x, y, 0.90);
      const qCur = fitQuantReg2D(x, y, tau);

      const tbody = byId('l7-qr-table');
      tbody.replaceChildren();
      addRow(tbody, ['分位数 τ = 0.10（下尾）', q10.beta[0].toFixed(3), q10.beta[1].toFixed(3), (q10.belowFrac * 100).toFixed(1) + '%', q10.loss.toFixed(2)]);
      addRow(tbody, ['当前分位数 τ = ' + tau.toFixed(2) + ' ★', qCur.beta[0].toFixed(3), qCur.beta[1].toFixed(3), (qCur.belowFrac * 100).toFixed(1) + '%', qCur.loss.toFixed(2)]);
      addRow(tbody, ['中位数回归 τ = 0.50（LAD）', q50.beta[0].toFixed(3), q50.beta[1].toFixed(3), (q50.belowFrac * 100).toFixed(1) + '%', q50.loss.toFixed(2)]);
      addRow(tbody, ['分位数 τ = 0.90（上尾）', q90.beta[0].toFixed(3), q90.beta[1].toFixed(3), (q90.belowFrac * 100).toFixed(1) + '%', q90.loss.toFixed(2)]);
      addRow(tbody, ['均值回归 OLS', bOls[0].toFixed(3), bOls[1].toFixed(3), '—', '—']);

      const spreadSlope = q90.beta[1] - q10.beta[1];
      const info = '异方差斜率 γ = ' + gamma.toFixed(2) + ' 时，τ 从 0.10 升至 0.90 使回归斜率从 ' + q10.beta[1].toFixed(2) + ' 增至 ' + q90.beta[1].toFixed(2) + '（斜率跨度 ' + spreadSlope.toFixed(2) + '）；当前 τ = ' + tau.toFixed(2) + ' 直线下方约含 ' + (qCur.belowFrac * 100).toFixed(1) + '% 样本。' + (errMode === 'outlier' ? '上尾异常点显著拉高了 OLS 斜率（' + bOls[1].toFixed(2) + '），而中位数回归（' + q50.beta[1].toFixed(2) + '）几乎不受扰动。' : '');
      byId('l7-qr-out').textContent = info;

      const { svg, width } = board('l7-qr-plot', info, 276);
      const left = small.matches ? 46 : 54;
      const right = width - 16;
      const top = 38;
      const bottom = 230;

      const xMin = 0, xMax = 6.2;
      const yMin = Math.min(-2, ...y) - 0.8;
      const yMax = Math.max(14, ...y) + 1.0;
      const xAt = xv => left + ((xv - xMin) / (xMax - xMin)) * (right - left);
      const yAt = yv => bottom - ((Math.max(yMin, Math.min(yMax, yv)) - yMin) / (yMax - yMin)) * (bottom - top);

      svg.append(svgNode('text', { x: 10, y: 20, class: 'axis-title' }, '条件分位数扇形直线与 OLS 均值线'));
      svg.append(svgNode('text', { x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label' }, small.matches ? '褐实:当前τ 绿虚:OLS' : '褐实线:当前 τ  绿虚线:OLS  浅带:τ=0.1–0.9 区间'));

      for (let t = 0; t <= 4; t++) {
        const yv = yMin + (t / 4) * (yMax - yMin);
        const py = yAt(yv);
        svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
        svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(0)));
      }
      for (const gx of [0, 1.5, 3, 4.5, 6]) {
        const px = xAt(gx);
        svg.append(svgNode('line', { x1: px, y1: bottom, x2: px, y2: bottom + 5, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: px, y: bottom + 19, 'text-anchor': 'middle', class: 'tick' }, gx));
      }
      svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
      svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));

      // Shaded 10% - 90% quantile band
      const bandD = 'M' + xAt(0).toFixed(1) + ' ' + yAt(q10.beta[0]).toFixed(1) +
        'L' + xAt(6).toFixed(1) + ' ' + yAt(q10.beta[0] + 6 * q10.beta[1]).toFixed(1) +
        'L' + xAt(6).toFixed(1) + ' ' + yAt(q90.beta[0] + 6 * q90.beta[1]).toFixed(1) +
        'L' + xAt(0).toFixed(1) + ' ' + yAt(q90.beta[0]).toFixed(1) + 'Z';
      svg.append(svgNode('path', { d: bandD, fill: tintFill, opacity: 0.42 }));

      // Scatter points
      for (let i = 0; i < x.length; i++) {
        const isOut = errMode === 'outlier' && i >= x.length - 5;
        svg.append(svgNode('circle', {
          cx: xAt(x[i]), cy: yAt(y[i]),
          r: isOut ? 4.2 : 3.1,
          fill: isOut ? refInk : dataInk,
          opacity: isOut ? 0.95 : 0.58
        }));
      }

      // Lines: 0.1, 0.9, OLS, active tau
      const drawLine = (beta, stroke, dash, sw) => {
        const attrs = {
          x1: xAt(0), y1: yAt(beta[0]),
          x2: xAt(6), y2: yAt(beta[0] + 6 * beta[1]),
          stroke, 'stroke-width': sw
        };
        if (dash) attrs['stroke-dasharray'] = dash;
        svg.append(svgNode('line', attrs));
      };
      drawLine(q10.beta, mutedInk, '2 3', 1.4);
      drawLine(q90.beta, mutedInk, '2 3', 1.4);
      drawLine(bOls, dataInk, '6 3', 2.0);
      drawLine(qCur.beta, refInk, '', 2.7);

      // Right-end label for active tau
      const endY = Math.max(top + 14, Math.min(bottom - 8, yAt(qCur.beta[0] + 6 * qCur.beta[1]) - 6));
      svg.append(svgNode('text', { x: xAt(6) - 4, y: endY, 'text-anchor': 'end', class: 'reference-label', 'font-size': 12.5 }, 'τ=' + tau.toFixed(2)));
      svg.append(svgNode('text', { x: (left + right) / 2, y: 268, 'text-anchor': 'middle', class: 'axis-title' }, '解释变量 x'));
    }

    tauEl.addEventListener('input', renderQrLab);
    gammaEl.addEventListener('input', renderQrLab);
    errEl.addEventListener('change', renderQrLab);
    redrawBtn.addEventListener('click', () => { seed += 137; renderQrLab(); });
    for (const btn of document.querySelectorAll('[data-l7-tau]')) {
      btn.addEventListener('click', () => {
        tauEl.value = btn.dataset.l7Tau;
        renderQrLab();
      });
    }
    small.addEventListener('change', renderQrLab);
    window.courseLabParams['lab7-qr'] = () => ({
      X_DATA: currentData.x,
      Y_DATA: currentData.y,
      TAU: Number(tauEl.value)
    });
    renderQrLab();
  }
})();
