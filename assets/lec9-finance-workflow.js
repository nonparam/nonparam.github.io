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

  function randStudentT(rng, df) {
    // Integer df chi-square sum for crisp determinism
    const d = Math.max(3, Math.round(df));
    let chi2 = 0;
    for (let i = 0; i < d; i++) {
      const z = randNormal(rng);
      chi2 += z * z;
    }
    return randNormal(rng) / Math.sqrt(chi2 / d);
  }

  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }
  function normCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
  function normPdf(x, mu, sd) {
    const z = (x - mu) / sd;
    return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
  }

  function quantile(sorted, q) {
    const n = sorted.length;
    const pos = q * (n - 1);
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function meanStdSkewKurt(arr) {
    const n = arr.length;
    const mu = arr.reduce((s, v) => s + v, 0) / n;
    let m2 = 0, m3 = 0, m4 = 0;
    for (const v of arr) {
      const d = v - mu;
      const d2 = d * d;
      m2 += d2; m3 += d2 * d; m4 += d2 * d2;
    }
    const vPop = m2 / n;
    const sd = Math.sqrt(m2 / (n - 1));
    const skew = vPop > 0 ? (m3 / n) / Math.pow(vPop, 1.5) : 0;
    const exKurt = vPop > 0 ? (m4 / n) / (vPop * vPop) - 3 : 0;
    return { mu, sd, skew, exKurt };
  }

  function kdeVal(data, x, bw) {
    let s = 0;
    for (let i = 0; i < data.length; i++) {
      const z = (x - data[i]) / bw;
      s += Math.exp(-0.5 * z * z);
    }
    return s / (data.length * bw * Math.sqrt(2 * Math.PI));
  }

  function kdeCdf(data, x, bw) {
    let s = 0;
    for (let i = 0; i < data.length; i++) s += normCdf((x - data[i]) / bw);
    return s / data.length;
  }

  function kdeQuantile(data, q, bw, loInit, hiInit) {
    let lo = loInit, hi = hiInit;
    for (let it = 0; it < 42; it++) {
      const mid = 0.5 * (lo + hi);
      if (kdeCdf(data, mid, bw) < q) lo = mid; else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  function ksTwoSample(a, b) {
    const sa = a.slice().sort((x, y) => x - y);
    const sb = b.slice().sort((x, y) => x - y);
    const na = sa.length, nb = sb.length;
    let ia = 0, ib = 0, d = 0;
    while (ia < na && ib < nb) {
      const v = Math.min(sa[ia], sb[ib]);
      while (ia < na && sa[ia] <= v) ia++;
      while (ib < nb && sb[ib] <= v) ib++;
      const gap = Math.abs(ia / na - ib / nb);
      if (gap > d) d = gap;
    }
    const en = Math.sqrt((na * nb) / (na + nb));
    const lam = (en + 0.12 + 0.11 / en) * d;
    let p = 0;
    for (let k = 1; k <= 80; k++) {
      const term = 2 * (k % 2 === 1 ? 1 : -1) * Math.exp(-2 * k * k * lam * lam);
      p += term;
      if (Math.abs(term) < 1e-12) break;
    }
    return { d, p: Math.min(1, Math.max(1e-12, p)) };
  }

  // ==================== Lab 3: Fat-tailed Returns, VaR & Expected Shortfall ====================
  if (byId('lab9-var')) {
    const presetEl = byId('l9-var-preset');
    const alphaEl = byId('l9-var-alpha');
    const dfEl = byId('l9-var-df');
    const skewEl = byId('l9-var-skew');
    const redrawBtn = byId('l9-var-redraw');
    let seed = 903;
    let curReturns = [];

    const PRESETS = {
      sp500:      { label: '标普 500 特征（左偏厚尾）',    vol: 0.0115, df: 4,  skew: -0.45 },
      xle:        { label: '能源 ETF 特征（极端厚尾）',    vol: 0.0175, df: 3,  skew: -0.40 },
      crisis2020: { label: '2020 危机冲击态（剧烈左偏）', vol: 0.0290, df: 3,  skew: -0.75 },
      ief:        { label: '7–10 年美债 ETF（近正态防御）', vol: 0.0042, df: 28, skew:  0.00 }
    };

    function generateReturns() {
      const pKey = presetEl.value;
      const cfg = PRESETS[pKey];
      const df = Number(dfEl.value);
      const skewParam = Number(skewEl.value);
      const rng = makeRng(seed + pKey.charCodeAt(0) * 131 + df * 19 + Math.round((skewParam + 2) * 100) * 7);
      const n = 220;
      const tScale = df > 2 ? Math.sqrt((df - 2) / df) : 0.7;
      const arr = [];
      for (let i = 0; i < n; i++) {
        let z = randStudentT(rng, df) * tScale;
        // Asymmetric tail stretch for realistic negative skewness
        if (skewParam < 0 && z < 0) z *= (1 + Math.abs(skewParam) * 0.55);
        else if (skewParam > 0 && z > 0) z *= (1 + skewParam * 0.55);
        const r = 0.0003 + cfg.vol * z;
        arr.push(Number(r.toFixed(5)));
      }
      curReturns = arr;
    }

    function renderVarLab() {
      const conf = Number(alphaEl.value);
      const tailQ = 1 - conf;
      const df = Number(dfEl.value);
      const skewParam = Number(skewEl.value);
      byId('l9-var-df-val').value = 'ν = ' + df;
      byId('l9-var-skew-val').value = (skewParam >= 0 ? '+' : '') + skewParam.toFixed(2);

      const n = curReturns.length;
      const sorted = curReturns.slice().sort((a, b) => a - b);
      const { mu, sd, skew, exKurt } = meanStdSkewKurt(curReturns);

      // 1. Parametric Normal VaR & CVaR (positive loss convention)
      const zAlpha = conf === 0.99 ? -2.326348 : -1.644854;
      const varParam = -(mu + zAlpha * sd);
      const phiZ = Math.exp(-0.5 * zAlpha * zAlpha) / Math.sqrt(2 * Math.PI);
      const cvarParam = -(mu - sd * phiZ / tailQ);

      // 2. Historical Simulation VaR & CVaR (ES)
      const qHist = quantile(sorted, tailQ);
      const varHist = -qHist;
      const tailObs = sorted.filter(r => r <= qHist);
      const cvarHist = -(tailObs.reduce((s, v) => s + v, 0) / tailObs.length);

      // 3. Gaussian KDE VaR (Silverman rule bandwidth)
      const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
      const bw = Math.max(1e-4, 0.9 * Math.min(sd, iqr / 1.34) * Math.pow(n, -0.2));
      const qKde = kdeQuantile(curReturns, tailQ, bw, sorted[0] - 4 * bw, sorted[n - 1] + 4 * bw);
      const varKde = -qKde;

      // 4. Cornish-Fisher VaR
      const zCF = zAlpha + ((zAlpha * zAlpha - 1) * skew) / 6 +
        ((zAlpha * zAlpha * zAlpha - 3 * zAlpha) * exKurt) / 24 -
        ((2 * zAlpha * zAlpha * zAlpha - 5 * zAlpha) * skew * skew) / 36;
      const varCF = -(mu + zCF * sd);

      // Jarque-Bera statistic
      const jb = (n / 6) * (skew * skew + (exKurt * exKurt) / 4);
      const jbP = Math.exp(-0.5 * jb);

      // Empirical exceedance rates against each VaR threshold
      const exParam = curReturns.filter(r => r < -varParam).length / n;
      const exHist = curReturns.filter(r => r < -varHist).length / n;
      const exKde = curReturns.filter(r => r < -varKde).length / n;
      const exCF = curReturns.filter(r => r < -varCF).length / n;

      const tbody = byId('l9-var-table');
      tbody.replaceChildren();
      addRow(tbody, ['参数正态法', (varParam * 100).toFixed(2) + '%', (cvarParam * 100).toFixed(2) + '%', (exParam * 100).toFixed(2) + '%（名义 ' + (tailQ * 100).toFixed(0) + '%）']);
      addRow(tbody, ['历史模拟法（非参数）', (varHist * 100).toFixed(2) + '%', (cvarHist * 100).toFixed(2) + '%', (exHist * 100).toFixed(2) + '%']);
      addRow(tbody, ['核密度平滑（KDE）', (varKde * 100).toFixed(2) + '%', '—', (exKde * 100).toFixed(2) + '%']);
      addRow(tbody, ['Cornish–Fisher 校正', (varCF * 100).toFixed(2) + '%', '—', (exCF * 100).toFixed(2) + '%']);

      const underPct = varHist > 0 ? ((varHist - varParam) / varHist) * 100 : 0;
      const info = '样本量 n = ' + n + '，样本偏度 = ' + skew.toFixed(2) + '，超额峰度 = ' + exKurt.toFixed(2) +
        '（Jarque–Bera = ' + jb.toFixed(1) + '，p ' + (jbP < 1e-4 ? '< 0.0001' : '= ' + jbP.toFixed(4)) + '）。' +
        '在 ' + Math.round(conf * 100) + '% 水平下，历史 VaR = ' + (varHist * 100).toFixed(2) + '%，历史 CVaR (ES) = ' + (cvarHist * 100).toFixed(2) + '%；' +
        (varCF > varHist * 1.35 ? '注意：极高峰度下 Cornish–Fisher 展开式发生显著过冲（' + (varCF * 100).toFixed(2) + '%），高分位处须与历史模拟或 KDE 方法联合校验！' :
          (underPct > 8 ? '正态参数法相对历史模拟低估了约 ' + underPct.toFixed(1) + '% 的尾部风险。' :
            '近正态防御资产下，参数法与非参数方法结论高度贴合。'));
      byId('l9-var-out').textContent = info;

      const { svg, width } = board('l9-var-plot', info, 232);
      const left = 46, right = width - 18, top = 34, bottom = 186;
      const span = Math.max(4.4 * sd, Math.abs(sorted[0]) * 1.12, varCF * 1.08);
      const xMin = -span, xMax = Math.max(3.6 * sd, sorted[n - 1] * 1.08);
      const grid = [];
      for (let i = 0; i <= 110; i++) grid.push(xMin + (i / 110) * (xMax - xMin));
      const dKde = grid.map(x => kdeVal(curReturns, x, bw));
      const dNorm = grid.map(x => normPdf(x, mu, sd));
      const yMax = Math.max(...dKde, ...dNorm) * 1.16;
      const xAt = x => left + ((Math.max(xMin, Math.min(xMax, x)) - xMin) / (xMax - xMin)) * (right - left);
      const yAt = y => bottom - (y / yMax) * (bottom - top);

      svg.append(svgNode('text', { x: 8, y: 19, class: 'axis-title' }, small.matches ? '日收益率 KDE vs 正态' : '日收益率分布：核密度（实线）vs 正态拟合（虚线）'));
      svg.append(svgNode('text', { x: width - 8, y: 19, 'text-anchor': 'end', class: 'reference-label' }, Math.round(conf * 100) + '% 左尾风险区'));

      svg.append(svgNode('path', { d: 'M ' + left + ' ' + top + ' V ' + bottom + ' H ' + right, fill: 'none', class: 'axis-edge' }));

      // Shaded left tail below -varHist
      const tailPts = [xAt(xMin).toFixed(1) + ',' + bottom];
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] <= -varHist) tailPts.push(xAt(grid[i]).toFixed(1) + ',' + yAt(dKde[i]).toFixed(1));
      }
      tailPts.push(xAt(-varHist).toFixed(1) + ',' + yAt(kdeVal(curReturns, -varHist, bw)).toFixed(1));
      tailPts.push(xAt(-varHist).toFixed(1) + ',' + bottom);
      svg.append(svgNode('polygon', { points: tailPts.join(' '), fill: refInk, opacity: 0.25 }));

      // Normal & KDE curves
      svg.append(svgNode('polyline', {
        points: grid.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(dNorm[i]).toFixed(1)).join(' '),
        fill: 'none', stroke: axisInk, 'stroke-width': 1.8, 'stroke-dasharray': '5 3'
      }));
      svg.append(svgNode('polyline', {
        points: grid.map((x, i) => xAt(x).toFixed(1) + ',' + yAt(dKde[i]).toFixed(1)).join(' '),
        fill: 'none', stroke: dataInk, 'stroke-width': 2.4
      }));

      // Vertical markers: Param VaR, Hist VaR, Hist CVaR
      const marks = [
        { x: -varParam, label: '正态VaR', color: axisInk, yLbl: top + 14, dash: '2 2' },
        { x: -varHist,  label: '历史VaR', color: dataInk, yLbl: top + 30, dash: 'none' },
        { x: -cvarHist, label: '历史CVaR', color: refInk, yLbl: top + 46, dash: '4 2' }
      ];
      for (const m of marks) {
        const px = xAt(m.x);
        svg.append(svgNode('line', { x1: px, y1: top, x2: px, y2: bottom, stroke: m.color, 'stroke-width': 1.6, 'stroke-dasharray': m.dash }));
        const alignRight = px > left + 62;
        svg.append(svgNode('text', {
          x: alignRight ? px - 4 : px + 4, y: m.yLbl,
          'text-anchor': alignRight ? 'end' : 'start',
          fill: m.color, 'font-size': '11.5', 'font-weight': '600'
        }, m.label));
      }

      // X ticks
      const step = span > 0.08 ? 0.04 : (span > 0.04 ? 0.02 : 0.01);
      for (let v = -Math.floor(span / step) * step; v <= xMax; v += step) {
        if (Math.abs(v) < 1e-9) v = 0;
        const px = xAt(v);
        if (px < left + 12 || px > right - 12) continue;
        svg.append(svgNode('line', { x1: px, y1: bottom, x2: px, y2: bottom + 4, class: 'axis-edge' }));
        svg.append(svgNode('text', { x: px, y: bottom + 17, 'text-anchor': 'middle', class: 'tick' }, (v * 100).toFixed(0) + '%'));
      }
      svg.append(svgNode('text', { x: (left + right) / 2, y: 222, 'text-anchor': 'middle', class: 'axis-title' }, '日收益率 r（%）'));
    }

    presetEl.addEventListener('change', () => {
      const cfg = PRESETS[presetEl.value];
      dfEl.value = String(cfg.df);
      skewEl.value = cfg.skew.toFixed(2);
      generateReturns(); renderVarLab();
    });
    alphaEl.addEventListener('change', renderVarLab);
    dfEl.addEventListener('input', () => { generateReturns(); renderVarLab(); });
    skewEl.addEventListener('input', () => { generateReturns(); renderVarLab(); });
    redrawBtn.addEventListener('click', () => { seed += 1; generateReturns(); renderVarLab(); });
    small.addEventListener('change', renderVarLab);
    window.courseLabParams['lab9-var'] = () => ({
      ASSET_LABEL: PRESETS[presetEl.value].label,
      CONF_LEVEL: Number(alphaEl.value),
      RETURNS: curReturns
    });
    generateReturns();
    renderVarLab();
  }

  // ==================== Lab 4: Rolling Volatility Regimes, KS Changepoints & Empirical Copula ====================
  if (byId('lab9-regime')) {
    const viewEl = byId('l9-reg-view');
    const winEl = byId('l9-reg-win');
    const shockEl = byId('l9-reg-shock');
    const redrawBtn = byId('l9-reg-redraw');
    let seed = 904;
    let curA = [], curB = [];

    function generatePairSeries() {
      const shock = Number(shockEl.value);
      const rng = makeRng(seed + Math.round(shock * 100) * 37);
      const n = 180;
      const rA = [], rB = [];
      // 3 regimes: [0..69] calm, [70..119] crisis shock (higher vol + downside co-crash), [120..179] recovery
      for (let t = 0; t < n; t++) {
        const isCrisis = t >= 70 && t < 120;
        const vol = isCrisis ? 0.010 * shock : 0.0095;
        const drift = isCrisis ? -0.0018 * (shock - 0.6) : 0.0005;
        const rho = isCrisis ? Math.min(0.88, 0.52 + 0.11 * shock) : 0.48;
        const z1 = randNormal(rng);
        const z2 = rho * z1 + Math.sqrt(1 - rho * rho) * randNormal(rng);
        // Add asymmetric downside crash factor in crisis for lower tail dependence
        const crash = (isCrisis && rng() < 0.22) ? -Math.abs(randNormal(rng)) * 0.011 * shock : 0;
        rA.push(Number((drift + vol * z1 + crash).toFixed(5)));
        rB.push(Number((drift + vol * 1.05 * z2 + crash * 0.92).toFixed(5)));
      }
      curA = rA; curB = rB;
    }

    function rankUniform(arr) {
      const n = arr.length;
      const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
      const u = Array(n);
      for (let k = 0; k < n; k++) u[idx[k].i] = (k + 1) / (n + 1);
      return u;
    }

    function kendallTau(x, y) {
      const n = x.length;
      let conc = 0, disc = 0;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const p = (x[i] - x[j]) * (y[i] - y[j]);
          if (p > 0) conc++; else if (p < 0) disc++;
        }
      }
      return (conc - disc) / (0.5 * n * (n - 1));
    }

    function renderRegimeLab() {
      const view = viewEl.value;
      const W = Number(winEl.value);
      const shock = Number(shockEl.value);
      byId('l9-reg-win-val').value = W + ' 日';
      byId('l9-reg-shock-val').value = shock.toFixed(1) + '×';

      const n = curA.length;
      // Rolling 95% Hist VaR & CVaR on Asset A (financial sector)
      const rollVar = [], rollCvar = [];
      for (let t = W; t < n; t++) {
        const slice = curA.slice(t - W, t).sort((a, b) => a - b);
        const q = quantile(slice, 0.05);
        const tail = slice.filter(v => v <= q);
        rollVar.push({ t, v: -q });
        rollCvar.push({ t, v: -(tail.reduce((s, v) => s + v, 0) / tail.length) });
      }
      // Sliding two-sample KS between [t-W, t) and [t, t+W) on returns (distribution & volatility shift)
      const ksTrack = [];
      let bestKs = { t: W, d: 0, p: 1 };
      for (let t = W; t <= n - W; t++) {
        const res = ksTwoSample(curA.slice(t - W, t), curA.slice(t, t + W));
        const nlp = -Math.log10(res.p);
        ksTrack.push({ t, d: res.d, p: res.p, nlp });
        if (res.d > bestKs.d) bestKs = { t, d: res.d, p: res.p };
      }

      // Empirical Copula metrics on (curA, curB)
      const uA = rankUniform(curA), uB = rankUniform(curB);
      const tau = kendallTau(curA, curB);
      const qTail = 0.15;
      let nLow = 0, nHigh = 0, cLow = 0, cHigh = 0;
      for (let i = 0; i < n; i++) {
        if (uA[i] <= qTail) { nLow++; if (uB[i] <= qTail) cLow++; }
        if (uA[i] >= 1 - qTail) { nHigh++; if (uB[i] >= 1 - qTail) cHigh++; }
      }
      const lamL = nLow > 0 ? cLow / nLow : 0;
      const lamU = nHigh > 0 ? cHigh / nHigh : 0;

      // Calm vs Crisis Pearson correlation jump
      const corrSlice = (a, b, s, e) => {
        const x = a.slice(s, e), y = b.slice(s, e);
        const mx = x.reduce((p, v) => p + v, 0) / x.length;
        const my = y.reduce((p, v) => p + v, 0) / y.length;
        let num = 0, dx = 0, dy = 0;
        for (let i = 0; i < x.length; i++) { num += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
        return num / Math.sqrt(dx * dy);
      };
      const rhoCalm = corrSlice(curA, curB, 0, 70);
      const rhoCrisis = corrSlice(curA, curB, 70, 120);

      const peakVar = Math.max(...rollVar.map(x => x.v));
      const peakCvar = Math.max(...rollCvar.map(x => x.v));

      const tbody = byId('l9-reg-table');
      tbody.replaceChildren();
      addRow(tbody, ['滚动 95% 风险峰值', 'VaR = ' + (peakVar * 100).toFixed(2) + '%', 'CVaR = ' + (peakCvar * 100).toFixed(2) + '%', '窗口 W = ' + W + ' 日']);
      addRow(tbody, ['滑动 KS 最强变点', 't = 第 ' + bestKs.t + ' 日（真实切换 70/120）', 'D = ' + bestKs.d.toFixed(3), 'p = ' + (bestKs.p < 1e-4 ? bestKs.p.toExponential(1) : bestKs.p.toFixed(4))]);
      addRow(tbody, ['经验 Copula 尾部依赖', ['下尾 λ', { tag: 'sub', text: 'L' }, '(15%) = ' + lamL.toFixed(3)], ['上尾 λ', { tag: 'sub', text: 'U' }, '(15%) = ' + lamU.toFixed(3)], 'Kendall τ = ' + tau.toFixed(3)]);
      addRow(tbody, ['危机传染相关跃升', '平稳期 r = ' + rhoCalm.toFixed(3), '危机期 r = ' + rhoCrisis.toFixed(3), 'Δr = ' + (rhoCrisis - rhoCalm >= 0 ? '+' : '') + (rhoCrisis - rhoCalm).toFixed(3)]);

      let info;
      if (view === 'changepoint') {
        info = '在 t = 70–120 日注入 ' + shock.toFixed(1) + '× 危机波动冲击。滑动两样本 KS 统计量在 t = ' + bestKs.t + ' 日达到峰值 D = ' + bestKs.d.toFixed(3) +
          '（p = ' + (bestKs.p < 1e-4 ? bestKs.p.toExponential(1) : bestKs.p.toFixed(4)) + '），滚动 95% CVaR 攀升至 ' + (peakCvar * 100).toFixed(2) + '%。';
        byId('l9-reg-out').textContent = info;
      } else {
        const deltaStr = (rhoCrisis - rhoCalm >= 0 ? '+' : '') + (rhoCrisis - rhoCalm).toFixed(2);
        const tailSuffix = '，危机期相关性由 ' + rhoCalm.toFixed(2) + ' 跃升至 ' + rhoCrisis.toFixed(2) + '（Δr = ' + deltaStr + '），重现市场暴跌时的非对称风险传染。';
        info = '经秩变换至 [0,1]² 单位正方形后剥离边际分布：下尾经验依赖系数 = ' + lamL.toFixed(3) + ' vs 上尾经验依赖系数 = ' + lamU.toFixed(3) + tailSuffix;
        appendRich(byId('l9-reg-out'), [
          '经秩变换至 [0,1]', { tag: 'sup', text: '2' }, ' 单位正方形后剥离边际分布：下尾联动 λ', { tag: 'sub', text: 'L' }, ' = ' + lamL.toFixed(3) + ' vs 上尾 λ', { tag: 'sub', text: 'U' }, ' = ' + lamU.toFixed(3) + tailSuffix
        ]);
      }

      const { svg, width } = board('l9-reg-plot', info, 242);
      if (view === 'changepoint') {
        const left = 48, right = width - 18, top1 = 30, bot1 = 122, top2 = 148, bot2 = 204;
        const xAt = t => left + (t / (n - 1)) * (right - left);

        svg.append(svgNode('text', { x: 8, y: 18, class: 'axis-title' }, small.matches ? '滚动 95% VaR / CVaR' : '上：滚动 95% VaR（青）与 CVaR（赭）　下：滑动 KS 变点统计量'));
        // Shade true crisis window [70, 120]
        svg.append(svgNode('rect', { x: xAt(70), y: top1, width: xAt(120) - xAt(70), height: bot1 - top1, fill: tintFill, opacity: 0.45 }));
        svg.append(svgNode('rect', { x: xAt(70), y: top2, width: xAt(120) - xAt(70), height: bot2 - top2, fill: tintFill, opacity: 0.45 }));

        // Top panel: rolling VaR & CVaR
        const yMax1 = Math.max(0.05, peakCvar * 1.15);
        const y1 = v => bot1 - (v / yMax1) * (bot1 - top1);
        svg.append(svgNode('path', { d: 'M ' + left + ' ' + top1 + ' V ' + bot1 + ' H ' + right, fill: 'none', class: 'axis-edge' }));
        svg.append(svgNode('text', { x: left - 5, y: top1 + 6, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5' }, (yMax1 * 100).toFixed(0) + '%'));
        svg.append(svgNode('text', { x: left - 5, y: bot1 + 3, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5' }, '0%'));
        svg.append(svgNode('polyline', { points: rollVar.map(p => xAt(p.t).toFixed(1) + ',' + y1(p.v).toFixed(1)).join(' '), fill: 'none', stroke: dataInk, 'stroke-width': 2.2 }));
        svg.append(svgNode('polyline', { points: rollCvar.map(p => xAt(p.t).toFixed(1) + ',' + y1(p.v).toFixed(1)).join(' '), fill: 'none', stroke: refInk, 'stroke-width': 2.0, 'stroke-dasharray': '5 3' }));
        svg.append(svgNode('text', { x: xAt(95), y: top1 + 13, 'text-anchor': 'middle', class: 'tick', 'font-size': '11' }, '危机区间'));

        // Bottom panel: sliding KS D_t
        const yMax2 = Math.max(0.45, bestKs.d * 1.18);
        const y2 = v => bot2 - (v / yMax2) * (bot2 - top2);
        const crit1pct = 1.63 * Math.sqrt(2 / W);
        svg.append(svgNode('path', { d: 'M ' + left + ' ' + top2 + ' V ' + bot2 + ' H ' + right, fill: 'none', class: 'axis-edge' }));
        svg.append(svgNode('text', { x: left - 5, y: top2 + 6, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5' }, yMax2.toFixed(2)));
        svg.append(svgNode('text', { x: left - 5, y: bot2 + 3, 'text-anchor': 'end', class: 'tick', 'font-size': '11.5' }, '0'));
        if (crit1pct < yMax2) {
          svg.append(svgNode('line', { x1: left, y1: y2(crit1pct), x2: right, y2: y2(crit1pct), class: 'reference-rule' }));
          svg.append(svgNode('text', { x: right - 2, y: y2(crit1pct) - 4, 'text-anchor': 'end', class: 'reference-label', 'font-size': '11' }, '1% 临界线'));
        }
        svg.append(svgNode('polyline', { points: ksTrack.map(p => xAt(p.t).toFixed(1) + ',' + y2(p.d).toFixed(1)).join(' '), fill: 'none', stroke: dataInk, 'stroke-width': 2.2 }));
        svg.append(svgNode('circle', { cx: xAt(bestKs.t), cy: y2(bestKs.d), r: 4.5, fill: refInk }));
        svg.append(svgNode('line', { x1: xAt(bestKs.t), y1: top1, x2: xAt(bestKs.t), y2: bot2, stroke: refInk, 'stroke-width': 1.3, 'stroke-dasharray': '3 3' }));

        for (const tv of [0, 40, 70, 120, 179]) {
          svg.append(svgNode('text', { x: xAt(tv), y: bot2 + 16, 'text-anchor': 'middle', class: 'tick' }, tv));
        }
        svg.append(svgNode('text', { x: (left + right) / 2, y: 235, 'text-anchor': 'middle', class: 'axis-title' }, '交易日 t'));
      } else {
        // Empirical Copula scatter on [0,1]x[0,1]
        const size = Math.min(182, width - 120);
        const left = Math.round((width - size) / 2);
        const top = 30, bottom = top + size, right = left + size;
        const xAt = u => left + u * size;
        const yAt = v => bottom - v * size;

        svg.append(svgNode('text', { x: 8, y: 18, class: 'axis-title' }, small.matches ? '经验 Copula 伪观测' : '经验 Copula 伪观测 (U, V)：下尾联动 vs 上尾联动'));
        const tailHdr = svgNode('text', { x: width - 8, y: 18, 'text-anchor': 'end', class: 'reference-label' });
        tailHdr.append(
          document.createTextNode('λ'),
          svgNode('tspan', { 'baseline-shift': 'sub', 'font-size': '75%' }, 'L'),
          document.createTextNode('=' + lamL.toFixed(2) + ' vs λ'),
          svgNode('tspan', { 'baseline-shift': 'sub', 'font-size': '75%' }, 'U'),
          document.createTextNode('=' + lamU.toFixed(2))
        );
        svg.append(tailHdr);

        // Lower & upper tail 15% boxes
        const qBox = qTail * size;
        svg.append(svgNode('rect', { x: left, y: bottom - qBox, width: qBox, height: qBox, fill: refInk, opacity: 0.22, stroke: refInk, 'stroke-width': 1.2, 'stroke-dasharray': '3 2' }));
        svg.append(svgNode('rect', { x: right - qBox, y: top, width: qBox, height: qBox, fill: tintFill, opacity: 0.65, stroke: dataInk, 'stroke-width': 1.2, 'stroke-dasharray': '3 2' }));
        svg.append(svgNode('rect', { x: left, y: top, width: size, height: size, fill: 'none', class: 'axis-edge' }));

        for (let i = 0; i < n; i++) {
          const isCrisis = i >= 70 && i < 120;
          svg.append(svgNode('circle', {
            cx: xAt(uA[i]).toFixed(1), cy: yAt(uB[i]).toFixed(1),
            r: isCrisis ? 3.5 : 2.7,
            fill: isCrisis ? refInk : dataInk,
            opacity: isCrisis ? 0.85 : 0.65
          }));
        }
        svg.append(svgNode('text', { x: left + 3, y: bottom - qBox - 4, class: 'reference-label', 'font-size': '11.5' }, '下尾 [0, 0.15]²'));
        svg.append(svgNode('text', { x: right - 3, y: top + qBox + 13, 'text-anchor': 'end', fill: dataInk, 'font-size': '11.5', 'font-weight': '600' }, '上尾 [0.85, 1]²'));
        for (const tv of [0, 0.5, 1]) {
          svg.append(svgNode('text', { x: xAt(tv), y: bottom + 16, 'text-anchor': 'middle', class: 'tick' }, tv));
          svg.append(svgNode('text', { x: left - 7, y: yAt(tv) + 4, 'text-anchor': 'end', class: 'tick' }, tv));
        }
        svg.append(svgNode('text', { x: (left + right) / 2, y: 235, 'text-anchor': 'middle', class: 'axis-title' }, '资产 A 经验分位 U（赭点：危机期；青点：平稳期）'));
      }
    }

    viewEl.addEventListener('change', renderRegimeLab);
    winEl.addEventListener('input', renderRegimeLab);
    shockEl.addEventListener('input', () => { generatePairSeries(); renderRegimeLab(); });
    redrawBtn.addEventListener('click', () => { seed += 1; generatePairSeries(); renderRegimeLab(); });
    small.addEventListener('change', renderRegimeLab);
    window.courseLabParams['lab9-regime'] = () => ({
      VIEW_MODE: viewEl.value,
      WINDOW: Number(winEl.value),
      R_A: curA,
      R_B: curB
    });
    generatePairSeries();
    renderRegimeLab();
  }
})();
