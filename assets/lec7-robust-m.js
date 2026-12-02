(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const mutedInk = 'var(--plot-axis, #53695f)';
  const gridInk = 'var(--plot-grid, #cbd7d2)';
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

  function stdNormPdf(z) {
    return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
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

  function quadSimp(fn, lo, hi, steps) {
    const n = steps % 2 === 0 ? steps : steps + 1;
    const h = (hi - lo) / n;
    let sum = fn(lo) + fn(hi);
    for (let i = 1; i < n; i++) {
      sum += (i % 2 === 0 ? 2 : 4) * fn(lo + i * h);
    }
    return (h / 3) * sum;
  }

  function mean(arr) {
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function median(arr) {
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
  }

  function madScale(arr) {
    const med = median(arr);
    const dev = arr.map(v => Math.abs(v - med));
    return Math.max(1.4826 * median(dev), 1e-6);
  }

  function trimmedMean(arr, alpha) {
    const s = arr.slice().sort((a, b) => a - b);
    const k = Math.floor(alpha * s.length);
    const slice = s.slice(k, s.length - k);
    return slice.length ? mean(slice) : median(s);
  }

  function winsorizedMean(arr, alpha) {
    const s = arr.slice().sort((a, b) => a - b);
    const k = Math.floor(alpha * s.length);
    if (k === 0) return mean(s);
    const lo = s[k], hi = s[s.length - 1 - k];
    let sum = 0;
    for (let i = 0; i < s.length; i++) {
      sum += i < k ? lo : (i >= s.length - k ? hi : s[i]);
    }
    return sum / s.length;
  }

  function huberLocation(arr, c, fixedScale) {
    let mu = median(arr);
    const s = fixedScale > 0 ? fixedScale : madScale(arr);
    for (let it = 0; it < 40; it++) {
      let wSum = 0, wxSum = 0;
      for (let i = 0; i < arr.length; i++) {
        const u = (arr[i] - mu) / s;
        const au = Math.abs(u);
        const w = au <= c ? 1 : c / au;
        wSum += w;
        wxSum += w * arr[i];
      }
      const next = wxSum / wSum;
      if (Math.abs(next - mu) < 1e-10) { mu = next; break; }
      mu = next;
    }
    return mu;
  }

  // ==================== Lab 1: Single Outlier IF / SC & Contamination Breakdown ====================
  if (byId('lab7-if')) {
    const viewEl = byId('l7-if-view');
    const xOutEl = byId('l7-if-xout');
    const kEl = byId('l7-if-k');
    const alphaEl = byId('l7-if-alpha');
    const cEl = byId('l7-if-c');
    const resetBtn = byId('l7-if-reset');

    // Deterministic N(0,1) baseline sample of size 40, standardized to mean 0, sd 1
    const baseRaw = (() => {
      const rng = mulberry32(202607);
      const pts = [];
      for (let i = 0; i < 40; i++) {
        const u1 = Math.max(1e-9, rng()), u2 = rng();
        pts.push(Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2));
      }
      const m = mean(pts);
      const sd = Math.sqrt(pts.reduce((acc, v) => acc + (v - m) ** 2, 0) / pts.length);
      return pts.map(v => Number(((v - m) / sd).toFixed(3)));
    })();

    const cleanStats = {
      mean: mean(baseRaw),
      med: median(baseRaw),
      scale: madScale(baseRaw)
    };

    function getContaminated(k, xOut) {
      const arr = baseRaw.slice();
      for (let i = 0; i < k; i++) arr[i] = xOut;
      return arr;
    }

    function gaussianTheory(alpha, c) {
      const zc = normInv(1 - alpha);
      const fc = stdNormPdf(zc);
      const intX2 = quadSimp(z => z * z * stdNormPdf(z), -zc, zc, 120);
      const vTrim = (intX2 + 2 * alpha * zc * zc) / ((1 - 2 * alpha) ** 2);
      const vWin = intX2 + 2 * alpha * (zc + alpha / fc) ** 2;
      const aHub = 2 * normCdf(c) - 1;
      const bHub = quadSimp(z => Math.min(Math.abs(z), c) ** 2 * stdNormPdf(z), -8, 8, 160);
      const vHub = bHub / (aHub * aHub);
      return {
        mean: { ges: '∞', lss: '1.00', bp: '0%', are: '100.0%' },
        trim: {
          ges: (zc / (1 - 2 * alpha)).toFixed(2),
          lss: (1 / (1 - 2 * alpha)).toFixed(2),
          bp: (alpha * 100).toFixed(0) + '%',
          are: (100 / vTrim).toFixed(1) + '%'
        },
        win: {
          ges: (zc + alpha / fc).toFixed(2),
          lss: '∞（±c 跳跃）',
          bp: (alpha * 100).toFixed(0) + '%',
          are: (100 / vWin).toFixed(1) + '%'
        },
        huber: {
          ges: (c / aHub).toFixed(2),
          lss: (1 / aHub).toFixed(2),
          bp: '50%（位置）',
          are: (100 / vHub).toFixed(1) + '%'
        },
        med: {
          ges: (1 / (2 * stdNormPdf(0))).toFixed(2),
          lss: '∞（中心跳跃）',
          bp: '50%',
          are: '63.7%'
        }
      };
    }

    function renderIfLab() {
      const mode = viewEl.value;
      const xOut = Number(xOutEl.value);
      const k = Number(kEl.value);
      const alpha = Number(alphaEl.value);
      const c = Number(cEl.value);
      const n = baseRaw.length;
      const eps = k / n;

      byId('l7-if-xout-val').value = xOut.toFixed(1);
      byId('l7-if-k-val').value = k + ' / ' + n + '（' + (eps * 100).toFixed(1) + '%）';
      byId('l7-if-alpha-val').value = (alpha * 100).toFixed(0) + '%';
      byId('l7-if-c-val').value = c.toFixed(2);

      const cur = getContaminated(k, xOut);
      const cTrim = trimmedMean(baseRaw, alpha);
      const cWin = winsorizedMean(baseRaw, alpha);
      const cHub = huberLocation(baseRaw, c, 0);

      const est = {
        mean: mean(cur),
        trim: trimmedMean(cur, alpha),
        win: winsorizedMean(cur, alpha),
        huber: huberLocation(cur, c, 0),
        med: median(cur)
      };
      const delta = {
        mean: est.mean - cleanStats.mean,
        trim: est.trim - cTrim,
        win: est.win - cWin,
        huber: est.huber - cHub,
        med: est.med - cleanStats.med
      };

      const th = gaussianTheory(alpha, c);
      const tbody = byId('l7-if-table');
      tbody.replaceChildren();
      const rows = [
        ['样本均值', est.mean, delta.mean, th.mean],
        [(alpha * 100).toFixed(0) + '% 修剪均值', est.trim, delta.trim, th.trim],
        [(alpha * 100).toFixed(0) + '% 缩尾均值', est.win, delta.win, th.win],
        ['Huber M (c=' + c.toFixed(2) + ')', est.huber, delta.huber, th.huber],
        ['样本中位数', est.med, delta.med, th.med]
      ];
      for (const [label, val, diff, t] of rows) {
        addRow(tbody, [
          label,
          val.toFixed(3),
          (diff >= 0 ? '+' : '') + diff.toFixed(3),
          t.ges,
          t.bp,
          t.are
        ]);
      }

      const info = mode === 'sc'
        ? '灵敏度曲线视角（单点附加于 x = ' + xOut.toFixed(1) + '）：均值线性无界增长；修剪均值、Huber 与中位数均被截断在有限平台上；缩尾均值虽有界但在分位边界存在跳跃。当前污染 ' + k + ' 点后均值偏移 ' + (delta.mean >= 0 ? '+' : '') + delta.mean.toFixed(2) + '，中位数偏移 ' + (delta.med >= 0 ? '+' : '') + delta.med.toFixed(2) + '。'
        : '全局崩溃轨迹视角（污染值固定为 ' + xOut.toFixed(1) + '，当前 ε = ' + (eps * 100).toFixed(1) + '%）：均值在 ε = 2.5%（1 点）立即偏离；' + (alpha * 100).toFixed(0) + '% 修剪均值在污染超过 ' + (alpha * 100).toFixed(0) + '% 时发生崩溃；中位数与位置 Huber 稳守至近 50%。';
      byId('l7-if-out').textContent = info;

      const { svg, width } = board('l7-if-plot', info, 268);
      const left = small.matches ? 46 : 56;
      const right = width - 16;
      const top = 38;
      const bottom = 224;

      if (mode === 'sc') {
        const xs = [];
        for (let x = -6; x <= 20; x += 0.5) xs.push(x);
        const base39 = baseRaw.slice(1);
        const m39 = mean(base39), t39 = trimmedMean(base39, alpha);
        const w39 = winsorizedMean(base39, alpha), h39 = huberLocation(base39, c, 0);
        const med39 = median(base39);

        const series = [
          { name: '均值', color: mutedInk, dash: '5 3', w: 1.7, vals: [] },
          { name: '缩尾', color: refInk, dash: '2 3', w: 1.7, vals: [] },
          { name: '修剪', color: refInk, dash: '', w: 2.0, vals: [] },
          { name: 'Huber', color: dataInk, dash: '', w: 2.3, vals: [] },
          { name: '中位数', color: dataInk, dash: '6 3', w: 1.8, vals: [] }
        ];
        for (const x of xs) {
          const s40 = base39.concat([x]);
          series[0].vals.push(40 * (mean(s40) - m39));
          series[1].vals.push(40 * (winsorizedMean(s40, alpha) - w39));
          series[2].vals.push(40 * (trimmedMean(s40, alpha) - t39));
          series[3].vals.push(40 * (huberLocation(s40, c, 0) - h39));
          series[4].vals.push(40 * (median(s40) - med39));
        }

        const yMin = -4.5, yMax = 7.5;
        const xAt = x => left + ((x - (-6)) / 26) * (right - left);
        const yAt = y => bottom - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * (bottom - top);

        svg.append(svgNode('text', { x: 10, y: 20, class: 'axis-title' }, '单点敏感度曲线 SC(x)（截窗 [−4.5, 7.5]）'));
        svg.append(svgNode('text', { x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label' }, small.matches ? '实绿:Huber 实褐:修剪' : '绿实线:Huber  绿虚线:中位数  褐实线:修剪  灰虚线:均值'));

        for (const gy of [-4, -2, 0, 2, 4, 6]) {
          const py = yAt(gy);
          svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: gy === 0 ? 'axis-edge' : 'plot-grid' }));
          svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, gy));
        }
        for (const gx of [-5, 0, 5, 10, 15, 20]) {
          const px = xAt(gx);
          svg.append(svgNode('line', { x1: px, y1: bottom, x2: px, y2: bottom + 5, class: 'axis-edge' }));
          svg.append(svgNode('text', { x: px, y: bottom + 19, 'text-anchor': 'middle', class: 'tick' }, gx));
        }
        svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
        svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));

        for (const s of series) {
          let d = '';
          for (let i = 0; i < xs.length; i++) {
            const px = xAt(xs[i]).toFixed(1), py = yAt(s.vals[i]).toFixed(1);
            d += (i === 0 ? 'M' : 'L') + px + ' ' + py;
          }
          const attrs = { d, fill: 'none', stroke: s.color, 'stroke-width': s.w };
          if (s.dash) attrs['stroke-dasharray'] = s.dash;
          svg.append(svgNode('path', attrs));
        }

        const clampedX = Math.max(-6, Math.min(20, xOut));
        const pxOut = xAt(clampedX);
        svg.append(svgNode('line', { x1: pxOut, y1: top, x2: pxOut, y2: bottom, class: 'reference-rule' }));
        const lblAnchor = clampedX > 13 ? 'end' : 'start';
        const lblDx = clampedX > 13 ? -6 : 6;
        svg.append(svgNode('text', { x: pxOut + lblDx, y: top + 14, 'text-anchor': lblAnchor, class: 'reference-label' }, 'x=' + xOut.toFixed(1)));
        svg.append(svgNode('text', { x: (left + right) / 2, y: 261, 'text-anchor': 'middle', class: 'axis-title' }, '污染点位置 x'));
      } else {
        // Breakdown curve: estimate vs contamination fraction eps = j/40 for j = 0..20
        const ks = [];
        for (let j = 0; j <= 20; j++) ks.push(j);
        const series = [
          { name: '均值', color: mutedInk, dash: '5 3', w: 1.8, vals: [] },
          { name: '修剪均值', color: refInk, dash: '', w: 2.1, vals: [] },
          { name: 'Huber M', color: dataInk, dash: '', w: 2.3, vals: [] },
          { name: '中位数', color: dataInk, dash: '6 3', w: 1.9, vals: [] }
        ];
        for (const j of ks) {
          const sj = getContaminated(j, xOut);
          series[0].vals.push(mean(sj));
          series[1].vals.push(trimmedMean(sj, alpha));
          series[2].vals.push(huberLocation(sj, c, 0));
          series[3].vals.push(median(sj));
        }
        const allVals = series.flatMap(s => s.vals);
        let yMin = Math.min(-1, ...allVals);
        let yMax = Math.max(1, ...allVals);
        const pad = Math.max(0.5, (yMax - yMin) * 0.1);
        yMin -= pad;
        yMax += pad;

        const xAt = j => left + (j / 20) * (right - left);
        const yAt = y => bottom - ((y - yMin) / (yMax - yMin)) * (bottom - top);

        svg.append(svgNode('text', { x: 10, y: 20, class: 'axis-title' }, '随污染比例 ε 增大的崩溃轨迹'));
        svg.append(svgNode('text', { x: width - 10, y: 20, 'text-anchor': 'end', class: 'reference-label' }, small.matches ? '绿:Huber/中位 褐:修剪' : '绿实线:Huber  绿虚线:中位数  褐实线:修剪  灰虚线:均值'));

        // Theoretical trim breakdown vertical band
        const alphaPx = xAt(alpha * n);
        svg.append(svgNode('line', { x1: alphaPx, y1: top, x2: alphaPx, y2: bottom, stroke: refInk, 'stroke-dasharray': '2 3', 'stroke-width': 1.2, opacity: 0.7 }));
        const bpLbl = svgNode('text', { x: alphaPx + 4, y: bottom - 8, class: 'tick', 'font-size': 12 });
        bpLbl.append(document.createTextNode('ε'), svgNode('tspan', { 'baseline-shift': 'super', 'font-size': '75%' }, '*'), document.createTextNode('=α'));
        svg.append(bpLbl);

        for (let t = 0; t <= 4; t++) {
          const yv = yMin + (t / 4) * (yMax - yMin);
          const py = yAt(yv);
          svg.append(svgNode('line', { x1: left, y1: py, x2: right, y2: py, class: 'plot-grid' }));
          svg.append(svgNode('text', { x: left - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, yv.toFixed(1)));
        }
        for (const j of [0, 4, 8, 12, 16, 20]) {
          const px = xAt(j);
          svg.append(svgNode('line', { x1: px, y1: bottom, x2: px, y2: bottom + 5, class: 'axis-edge' }));
          svg.append(svgNode('text', { x: px, y: bottom + 19, 'text-anchor': 'middle', class: 'tick' }, (j * 2.5).toFixed(0) + '%'));
        }
        svg.append(svgNode('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis-edge' }));
        svg.append(svgNode('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis-edge' }));

        for (const s of series) {
          let d = '';
          for (let i = 0; i < ks.length; i++) {
            const px = xAt(ks[i]).toFixed(1), py = yAt(s.vals[i]).toFixed(1);
            d += (i === 0 ? 'M' : 'L') + px + ' ' + py;
          }
          const attrs = { d, fill: 'none', stroke: s.color, 'stroke-width': s.w };
          if (s.dash) attrs['stroke-dasharray'] = s.dash;
          svg.append(svgNode('path', attrs));
        }

        const curPx = xAt(k);
        svg.append(svgNode('line', { x1: curPx, y1: top, x2: curPx, y2: bottom, class: 'reference-rule' }));
        svg.append(svgNode('circle', { cx: curPx, cy: yAt(est.huber), r: 4, fill: dataInk }));
        svg.append(svgNode('circle', { cx: curPx, cy: yAt(est.trim), r: 4, fill: refInk }));
        svg.append(svgNode('text', { x: (left + right) / 2, y: 261, 'text-anchor': 'middle', class: 'axis-title' }, '污染比例 ε = k / 40'));
      }
    }

    viewEl.addEventListener('change', renderIfLab);
    xOutEl.addEventListener('input', renderIfLab);
    kEl.addEventListener('input', () => {
      if (Number(kEl.value) > 1 && viewEl.value === 'sc') viewEl.value = 'bp';
      renderIfLab();
    });
    alphaEl.addEventListener('input', renderIfLab);
    cEl.addEventListener('input', renderIfLab);
    resetBtn.addEventListener('click', () => {
      viewEl.value = 'sc';
      xOutEl.value = '12';
      kEl.value = '1';
      alphaEl.value = '0.10';
      cEl.value = '1.35';
      renderIfLab();
    });
    small.addEventListener('change', renderIfLab);
    window.courseLabParams['lab7-if'] = () => ({
      BASE_SAMPLE: baseRaw,
      K_OUT: Number(kEl.value),
      X_OUT: Number(xOutEl.value),
      ALPHA: Number(alphaEl.value),
      HUBER_C: Number(cEl.value)
    });
    renderIfLab();
  }

  // ==================== Lab 2: Loss rho, Score psi, Weight w & Gaussian ARE ====================
  if (byId('lab7-loss')) {
    const famEl = byId('l7-loss-family');
    const cEl = byId('l7-loss-c');
    const u0El = byId('l7-loss-u0');
    const preset95Btn = byId('l7-loss-p95');

    const defaultC = { huber: 1.345, tukey: 4.685, cauchy: 2.385 };

    function evalLoss(fam, u, c) {
      const au = Math.abs(u);
      if (fam === 'ols') return { rho: 0.5 * u * u, psi: u, dpsi: 1, w: 1 };
      if (fam === 'lad') return { rho: au, psi: u === 0 ? 0 : Math.sign(u), dpsi: 0, w: au > 1e-9 ? 1 / au : Infinity };
      if (fam === 'huber') {
        const rho = au <= c ? 0.5 * u * u : c * au - 0.5 * c * c;
        const psi = au <= c ? u : c * Math.sign(u);
        const dpsi = au <= c ? 1 : 0;
        const w = au <= c ? 1 : c / au;
        return { rho, psi, dpsi, w };
      }
      if (fam === 'tukey') {
        const v = u / c;
        if (au <= c) {
          const m = 1 - v * v;
          return {
            rho: (c * c / 6) * (1 - m * m * m),
            psi: u * m * m,
            dpsi: m * (1 - 5 * v * v),
            w: m * m
          };
        }
        return { rho: c * c / 6, psi: 0, dpsi: 0, w: 0 };
      }
      // Cauchy
      const v2 = (u / c) ** 2;
      return {
        rho: 0.5 * c * c * Math.log(1 + v2),
        psi: u / (1 + v2),
        dpsi: (1 - v2) / ((1 + v2) ** 2),
        w: 1 / (1 + v2)
      };
    }

    function computeGaussianAre(fam, c) {
      if (fam === 'ols') return 1.0;
      if (fam === 'lad') return 2 / Math.PI;
      if (fam === 'huber') {
        const A = 2 * normCdf(c) - 1;
        const B = quadSimp(z => evalLoss('huber', z, c).psi ** 2 * stdNormPdf(z), -8, 8, 160);
        return A > 0 ? (A * A) / B : 0;
      }
      if (fam === 'tukey') {
        const lim = Math.min(8, c);
        const A = quadSimp(z => evalLoss('tukey', z, c).dpsi * stdNormPdf(z), -lim, lim, 160);
        const B = quadSimp(z => evalLoss('tukey', z, c).psi ** 2 * stdNormPdf(z), -lim, lim, 160);
        return (A > 0 && B > 0) ? (A * A) / B : 0;
      }
      const A = quadSimp(z => evalLoss('cauchy', z, c).dpsi * stdNormPdf(z), -8, 8, 180);
      const B = quadSimp(z => evalLoss('cauchy', z, c).psi ** 2 * stdNormPdf(z), -8, 8, 180);
      return (A > 0 && B > 0) ? (A * A) / B : 0;
    }

    function renderLossLab() {
      const fam = famEl.value;
      const c = Number(cEl.value);
      const u0 = Number(u0El.value);
      byId('l7-loss-c-val').value = c.toFixed(3);
      byId('l7-loss-u0-val').value = u0.toFixed(2);

      const famName = fam === 'huber' ? 'Huber' : (fam === 'tukey' ? 'Tukey 双权' : 'Cauchy');
      const valActive = evalLoss(fam, u0, c);
      const areActive = computeGaussianAre(fam, c);

      const tbody = byId('l7-loss-table');
      tbody.replaceChildren();
      const entries = [
        { key: 'ols', name: 'OLS（平方损失）', cStr: '—', cVal: 1, conv: '严格凸', rej: '∞' },
        { key: 'lad', name: 'LAD（绝对偏差）', cStr: '—', cVal: 1, conv: '凸（零点不可微）', rej: '∞' },
        { key: 'huber', name: 'Huber 损失', cStr: fam === 'huber' ? c.toFixed(3) + ' ★' : '1.345', cVal: fam === 'huber' ? c : 1.345, conv: '凸（全局极小）', rej: '∞（单调有界）' },
        { key: 'tukey', name: 'Tukey 双权损失', cStr: fam === 'tukey' ? c.toFixed(3) + ' ★' : '4.685', cVal: fam === 'tukey' ? c : 4.685, conv: '非凸（需稳健初值）', rej: (fam === 'tukey' ? c : 4.685).toFixed(2) + '（硬拒绝）' },
        { key: 'cauchy', name: 'Cauchy 损失', cStr: fam === 'cauchy' ? c.toFixed(3) + ' ★' : '2.385', cVal: fam === 'cauchy' ? c : 2.385, conv: '非凸（光滑再降）', rej: '∞（渐近趋零）' }
      ];
      for (const e of entries) {
        const v = evalLoss(e.key, u0, e.cVal);
        const are = computeGaussianAre(e.key, e.cVal);
        addRow(tbody, [
          e.name,
          e.cStr,
          (are * 100).toFixed(1) + '%',
          v.psi.toFixed(3),
          Number.isFinite(v.w) ? v.w.toFixed(3) : '∞',
          e.rej
        ]);
      }

      const info = famName + '（c = ' + c.toFixed(3) + '）在标准正态误差下的渐近相对效率为 ' + (areActive * 100).toFixed(1) + '%；在探针残差 u₀ = ' + u0.toFixed(2) + ' 处，得分 ψ(u₀) = ' + valActive.psi.toFixed(3) + '，IRLS 权重 w(u₀) = ' + valActive.w.toFixed(3) + (fam === 'tukey' && u0 > c ? '（已越过拒绝点 c，权重直接归零！）' : '。');
      byId('l7-loss-out').textContent = info;

      const isNarrow = small.matches;
      const { svg, width } = board('l7-loss-plot', info, isNarrow ? 390 : 244);

      function drawPanel(ox, oy, pw, ph, mode) {
        const pLeft = ox + 42, pRight = ox + pw - 14;
        const pTop = oy + 28, pBot = oy + ph - 34;
        const title = mode === 'psi' ? '得分函数 ψ(u)' : 'IRLS 权重函数 w(u) = ψ(u)/u';
        svg.append(svgNode('text', { x: ox + 8, y: oy + 16, class: 'axis-title' }, title));

        if (mode === 'psi') {
          const xMin = -6, xMax = 6, yMin = -3.2, yMax = 3.2;
          const xAt = u => pLeft + ((u - xMin) / (xMax - xMin)) * (pRight - pLeft);
          const yAt = y => pBot - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * (pBot - pTop);
          for (const gy of [-3, -1.5, 0, 1.5, 3]) {
            const py = yAt(gy);
            svg.append(svgNode('line', { x1: pLeft, y1: py, x2: pRight, y2: py, class: gy === 0 ? 'axis-edge' : 'plot-grid' }));
            svg.append(svgNode('text', { x: pLeft - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, gy));
          }
          svg.append(svgNode('line', { x1: xAt(0), y1: pTop, x2: xAt(0), y2: pBot, class: 'axis-edge' }));
          for (const gx of [-6, -3, 0, 3, 6]) {
            const px = xAt(gx);
            svg.append(svgNode('line', { x1: px, y1: pBot, x2: px, y2: pBot + 4, class: 'axis-edge' }));
            svg.append(svgNode('text', { x: px, y: pBot + 17, 'text-anchor': 'middle', class: 'tick' }, gx));
          }
          svg.append(svgNode('line', { x1: pLeft, y1: pBot, x2: pRight, y2: pBot, class: 'axis-edge' }));

          // OLS reference clipped to [-3.2, 3.2]
          svg.append(svgNode('line', { x1: xAt(-3.2), y1: yAt(-3.2), x2: xAt(3.2), y2: yAt(3.2), stroke: mutedInk, 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }));
          // Active psi
          let d = '';
          for (let i = 0; i <= 120; i++) {
            const u = xMin + (i / 120) * (xMax - xMin);
            const y = evalLoss(fam, u, c).psi;
            d += (i === 0 ? 'M' : 'L') + xAt(u).toFixed(1) + ' ' + yAt(y).toFixed(1);
          }
          svg.append(svgNode('path', { d, fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));
          // Probe
          const px0 = xAt(u0), py0 = yAt(valActive.psi);
          svg.append(svgNode('line', { x1: px0, y1: pTop, x2: px0, y2: pBot, class: 'reference-rule' }));
          svg.append(svgNode('circle', { cx: px0, cy: py0, r: 4.5, class: 'reference-point' }));
          svg.append(svgNode('text', { x: (pLeft + pRight) / 2, y: oy + ph - 4, 'text-anchor': 'middle', class: 'tick' }, '标准化残差 u'));
        } else {
          const xMin = 0, xMax = 6, yMin = 0, yMax = 1.12;
          const xAt = u => pLeft + ((u - xMin) / (xMax - xMin)) * (pRight - pLeft);
          const yAt = y => pBot - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * (pBot - pTop);
          for (const gy of [0, 0.25, 0.5, 0.75, 1.0]) {
            const py = yAt(gy);
            svg.append(svgNode('line', { x1: pLeft, y1: py, x2: pRight, y2: py, class: gy === 0 ? 'axis-edge' : 'plot-grid' }));
            svg.append(svgNode('text', { x: pLeft - 6, y: py + 4, 'text-anchor': 'end', class: 'tick' }, gy.toFixed(2)));
          }
          for (const gx of [0, 1.5, 3, 4.5, 6]) {
            const px = xAt(gx);
            svg.append(svgNode('line', { x1: px, y1: pBot, x2: px, y2: pBot + 4, class: 'axis-edge' }));
            svg.append(svgNode('text', { x: px, y: pBot + 17, 'text-anchor': 'middle', class: 'tick' }, gx));
          }
          svg.append(svgNode('line', { x1: pLeft, y1: pTop, x2: pLeft, y2: pBot, class: 'axis-edge' }));
          svg.append(svgNode('line', { x1: pLeft, y1: pBot, x2: pRight, y2: pBot, class: 'axis-edge' }));

          // OLS weight w = 1
          svg.append(svgNode('line', { x1: pLeft, y1: yAt(1), x2: pRight, y2: yAt(1), stroke: mutedInk, 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }));
          // Fill under active weight
          let dLine = '', dArea = 'M' + xAt(0).toFixed(1) + ' ' + yAt(0).toFixed(1);
          for (let i = 0; i <= 120; i++) {
            const u = (i / 120) * xMax;
            const w = evalLoss(fam, u, c).w;
            const px = xAt(u).toFixed(1), py = yAt(w).toFixed(1);
            dLine += (i === 0 ? 'M' : 'L') + px + ' ' + py;
            dArea += 'L' + px + ' ' + py;
          }
          dArea += 'L' + xAt(xMax).toFixed(1) + ' ' + yAt(0).toFixed(1) + 'Z';
          svg.append(svgNode('path', { d: dArea, fill: tintFill, opacity: 0.45 }));
          svg.append(svgNode('path', { d: dLine, fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));
          const px0 = xAt(u0), py0 = yAt(valActive.w);
          svg.append(svgNode('line', { x1: px0, y1: pTop, x2: px0, y2: pBot, class: 'reference-rule' }));
          svg.append(svgNode('circle', { cx: px0, cy: py0, r: 4.5, class: 'reference-point' }));
          svg.append(svgNode('text', { x: (pLeft + pRight) / 2, y: oy + ph - 4, 'text-anchor': 'middle', class: 'tick' }, '绝对标准化残差 |u|'));
        }
      }

      if (isNarrow) {
        drawPanel(0, 0, width, 192, 'psi');
        drawPanel(0, 196, width, 192, 'w');
      } else {
        drawPanel(0, 0, 276, 240, 'psi');
        drawPanel(284, 0, 276, 240, 'w');
      }
    }

    famEl.addEventListener('change', () => {
      cEl.value = String(defaultC[famEl.value]);
      renderLossLab();
    });
    cEl.addEventListener('input', renderLossLab);
    u0El.addEventListener('input', renderLossLab);
    preset95Btn.addEventListener('click', () => {
      cEl.value = String(defaultC[famEl.value]);
      renderLossLab();
    });
    small.addEventListener('change', renderLossLab);
    window.courseLabParams['lab7-loss'] = () => ({
      FAMILY: famEl.value,
      C_VAL: Number(cEl.value),
      U0: Number(u0El.value)
    });
    renderLossLab();
  }
})();
