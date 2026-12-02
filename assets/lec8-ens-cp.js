(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const small = matchMedia('(max-width:560px)');
  const dataInk = 'var(--plot-data, #17655e)';
  const refInk = 'var(--plot-reference, #80500f)';
  const mutedInk = 'var(--plot-axis, #53695f)';
  const gridInk = 'var(--plot-grid, #cbd7d2)';
  const tintFill = 'var(--plot-tint, #daeacb)';
  const paperInk = 'var(--plot-paper, #fbfcfa)';
  const textInk = 'var(--plot-text, #293f3a)';

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgRichText(attrs, parts) {
    const node = svgNode('text', attrs);
    for (const part of parts) {
      if (typeof part === 'string') {
        node.append(document.createTextNode(part));
      } else if (part.sub !== undefined) {
        node.append(svgNode('tspan', { 'baseline-shift': 'sub', 'font-size': '75%' }, part.sub));
      } else if (part.sup !== undefined) {
        node.append(svgNode('tspan', { 'baseline-shift': 'super', 'font-size': '75%' }, part.sup));
      }
    }
    return node;
  }

  function renderMathSafe(el) {
    if (el && typeof window.renderCourseMath === 'function') window.renderCourseMath(el);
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

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randNorm(rng) {
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  // ==================== Lab 3: CART vs Bagging vs Random Forest vs GBDT ====================
  if (byId('lab8-ensemble')) {
    const methodEl = byId('l8-ens-method');
    const nEstEl = byId('l8-ens-n');
    const depthEl = byId('l8-ens-depth');
    const lrEl = byId('l8-ens-lr');
    const noiseEl = byId('l8-ens-noise');
    const redrawBtn = byId('l8-ens-redraw');
    let seed = 20260803;

    // 4D nonlinear target where x0 drives main wave + x1 adds nonlinear bump + x2, x3 are correlated/noise
    function trueFn(x) {
      return 1.25 * Math.sin(1.65 * x[0]) + 0.40 * Math.cos(3.1 * x[0]) + 0.55 * (x[1] * x[1] - 0.33);
    }

    function genEnsData(noise, s) {
      const rng = mulberry32(s);
      const make = n => {
        const X = [], y = [];
        for (let i = 0; i < n; i++) {
          const x0 = -2.4 + 4.8 * rng();
          const x1 = -1.0 + 2.0 * rng();
          const x2 = 0.5 * x0 + 0.6 * randNorm(rng);
          const x3 = -1.0 + 2.0 * rng();
          const row = [x0, x1, x2, x3];
          X.push(row);
          y.push(trueFn(row) + noise * randNorm(rng));
        }
        return { X, y };
      };
      return { train: make(72), test: make(180) };
    }

    // Fast CART regression tree supporting feature subsampling mtry
    function buildTree(X, y, indices, maxDepth, mtry, rng, depth = 0) {
      const n = indices.length;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += y[indices[i]];
      const mean = sum / n;
      if (depth >= maxDepth || n < 5) return { leaf: true, value: mean };

      const p = X[0].length;
      const feats = Array.from({ length: p }, (_, j) => j);
      if (mtry < p) {
        for (let i = p - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = feats[i]; feats[i] = feats[j]; feats[j] = tmp;
        }
        feats.length = mtry;
      }

      let bestGain = 1e-9, bestFeat = -1, bestThr = 0;
      const parentSse = indices.reduce((s, idx) => s + (y[idx] - mean) ** 2, 0);

      for (const f of feats) {
        const pairs = indices.map(idx => ({ v: X[idx][f], y: y[idx] })).sort((a, b) => a.v - b.v);
        let lSum = 0, lCnt = 0;
        for (let i = 0; i < n - 1; i++) {
          lSum += pairs[i].y;
          lCnt++;
          if (pairs[i + 1].v - pairs[i].v < 1e-9) continue;
          if (lCnt < 2 || n - lCnt < 2) continue;
          const rSum = sum - lSum, rCnt = n - lCnt;
          // Maximize SSB = lSum^2/lCnt + rSum^2/rCnt - sum^2/n (ANOVA equivalence!)
          const gain = (lSum * lSum) / lCnt + (rSum * rSum) / rCnt - (sum * sum) / n;
          if (gain > bestGain) {
            bestGain = gain;
            bestFeat = f;
            bestThr = 0.5 * (pairs[i].v + pairs[i + 1].v);
          }
        }
      }

      if (bestFeat === -1 || bestGain < 1e-6 * parentSse) return { leaf: true, value: mean };
      const leftIdx = [], rightIdx = [];
      for (const idx of indices) {
        if (X[idx][bestFeat] <= bestThr) leftIdx.push(idx);
        else rightIdx.push(idx);
      }
      return {
        leaf: false,
        feat: bestFeat,
        thr: bestThr,
        left: buildTree(X, y, leftIdx, maxDepth, mtry, rng, depth + 1),
        right: buildTree(X, y, rightIdx, maxDepth, mtry, rng, depth + 1)
      };
    }

    function predictTree(node, row) {
      let cur = node;
      while (!cur.leaf) cur = row[cur.feat] <= cur.thr ? cur.left : cur.right;
      return cur.value;
    }

    function mse(yTrue, yPred) {
      let s = 0;
      for (let i = 0; i < yTrue.length; i++) s += (yTrue[i] - yPred[i]) ** 2;
      return s / yTrue.length;
    }

    function renderEnsLab() {
      const method = methodEl.value;
      const nEst = Number(nEstEl.value);
      const maxDepth = Number(depthEl.value);
      const lr = Number(lrEl.value);
      const noise = Number(noiseEl.value);

      byId('l8-ens-n-val').value = String(nEst);
      byId('l8-ens-depth-val').value = String(maxDepth);
      byId('l8-ens-lr-val').value = lr.toFixed(2);
      byId('l8-ens-noise-val').value = noise.toFixed(2);

      const { train, test } = genEnsData(noise, seed);
      const nTr = train.y.length, nTe = test.y.length;
      const allIdx = Array.from({ length: nTr }, (_, i) => i);
      const rng = mulberry32(seed + 777);

      // 1. Single CART tree
      const singleTree = buildTree(train.X, train.y, allIdx, maxDepth, 4, rng);
      const trSingle = train.X.map(r => predictTree(singleTree, r));
      const teSingle = test.X.map(r => predictTree(singleTree, r));
      const singleTrMse = mse(train.y, trSingle);
      const singleTeMse = mse(test.y, teSingle);

      // Grid along x0 slice (with x1=0, x2=0.5*x0, x3=0)
      const gridN = 84;
      const gridX = Array.from({ length: gridN }, (_, g) => {
        const x0 = -2.4 + (4.8 * g) / (gridN - 1);
        return [x0, 0, 0.5 * x0, 0];
      });
      const gridTrue = gridX.map(trueFn);
      const gridSingle = gridX.map(r => predictTree(singleTree, r));

      const maxM = 50;
      // 2. Bagging (mtry = 4) and 3. Random Forest (mtry = 2)
      const bagTrSum = new Float64Array(nTr), bagTeSum = new Float64Array(nTe), bagGrid = new Float64Array(gridN);
      const rfTrSum = new Float64Array(nTr), rfTeSum = new Float64Array(nTe), rfGrid = new Float64Array(gridN);
      const bagCurve = [], rfCurve = [];
      let bagTrCur = 0, bagTeCur = 0, rfTrCur = 0, rfTeCur = 0;
      let bagGridCur = new Float64Array(gridN), rfGridCur = new Float64Array(gridN);

      for (let b = 1; b <= maxM; b++) {
        const boot = Array.from({ length: nTr }, () => Math.floor(rng() * nTr));
        const tBag = buildTree(train.X, train.y, boot, maxDepth, 4, rng);
        const tRf = buildTree(train.X, train.y, boot, maxDepth, 2, rng);
        for (let i = 0; i < nTr; i++) {
          bagTrSum[i] += predictTree(tBag, train.X[i]);
          rfTrSum[i] += predictTree(tRf, train.X[i]);
        }
        for (let i = 0; i < nTe; i++) {
          bagTeSum[i] += predictTree(tBag, test.X[i]);
          rfTeSum[i] += predictTree(tRf, test.X[i]);
        }
        for (let g = 0; g < gridN; g++) {
          bagGrid[g] += predictTree(tBag, gridX[g]);
          rfGrid[g] += predictTree(tRf, gridX[g]);
        }
        const bagTeM = mse(test.y, Array.from(bagTeSum, v => v / b));
        const rfTeM = mse(test.y, Array.from(rfTeSum, v => v / b));
        bagCurve.push(bagTeM);
        rfCurve.push(rfTeM);
        if (b === nEst) {
          bagTrCur = mse(train.y, Array.from(bagTrSum, v => v / b));
          bagTeCur = bagTeM;
          rfTrCur = mse(train.y, Array.from(rfTrSum, v => v / b));
          rfTeCur = rfTeM;
          bagGridCur = Float64Array.from(bagGrid, v => v / b);
          rfGridCur = Float64Array.from(rfGrid, v => v / b);
        }
      }

      // 4. GBDT (Algorithm 8–6, squared loss -> negative gradient = residual)
      const yMean = train.y.reduce((s, v) => s + v, 0) / nTr;
      const gbTr = new Float64Array(nTr).fill(yMean);
      const gbTe = new Float64Array(nTe).fill(yMean);
      const gbGrid = new Float64Array(gridN).fill(yMean);
      const gbCurve = [];
      let gbTrCur = 0, gbTeCur = 0;
      let gbGridCur = new Float64Array(gridN);

      for (let m = 1; m <= maxM; m++) {
        const resid = train.y.map((yi, i) => yi - gbTr[i]);
        const tGb = buildTree(train.X, resid, allIdx, Math.min(maxDepth, 4), 4, rng);
        for (let i = 0; i < nTr; i++) gbTr[i] += lr * predictTree(tGb, train.X[i]);
        for (let i = 0; i < nTe; i++) gbTe[i] += lr * predictTree(tGb, test.X[i]);
        for (let g = 0; g < gridN; g++) gbGrid[g] += lr * predictTree(tGb, gridX[g]);
        const gbTeM = mse(test.y, gbTe);
        gbCurve.push(gbTeM);
        if (m === nEst) {
          gbTrCur = mse(train.y, gbTr);
          gbTeCur = gbTeM;
          gbGridCur = Float64Array.from(gbGrid);
        }
      }

      // Table
      const tbody = byId('l8-ens-table');
      tbody.replaceChildren();
      addRow(tbody, ['单棵 CART 树（最大深度 ' + maxDepth + '）', singleTrMse.toFixed(3), singleTeMse.toFixed(3), '低偏差、高方差（阶梯剧烈波动）']);
      addRow(tbody, ['Bagging（\\(B=' + nEst + ',\\,m=4\\)）', bagTrCur.toFixed(3), bagTeCur.toFixed(3), '自助平均显著平滑方差']);
      addRow(tbody, ['随机森林（\\(B=' + nEst + ',\\,m=2\\)）', rfTrCur.toFixed(3), rfTeCur.toFixed(3), '特征子采样进一步降低树间相关性']);
      addRow(tbody, ['梯度提升树（\\(M=' + nEst + ',\\,\\nu=' + lr.toFixed(2) + '\\)）', gbTrCur.toFixed(3), gbTeCur.toFixed(3), '串行拟合伪残差快速降偏差']);
      renderMathSafe(tbody);

      const bestTe = Math.min(singleTeMse, bagTeCur, rfTeCur, gbTeCur);
      const bestName = bestTe === gbTeCur ? '梯度提升树' : (bestTe === rfTeCur ? '随机森林' : (bestTe === bagTeCur ? 'Bagging' : '单棵树'));
      const overfitWarn = gbTeCur > Math.min(...gbCurve.slice(0, nEst)) * 1.06 ? '注意：当前步长 \\(\\nu\\) 或轮数偏大，GBDT 测试误差已出现轻微反弹（过拟合迹象）。' : 'Bagging 与随机森林测试误差随树数平稳收敛，GBDT 沿负梯度方向逐步压低残差。';
      const msg = '在树数量 \\(B/M = ' + nEst + '\\)、最大深度 ' + maxDepth + '、噪声 \\(\\sigma = ' + noise.toFixed(2) + '\\) 下，测试 MSE 最优方法为 ' + bestName + '（' + bestTe.toFixed(3) + '，单棵树为 ' + singleTeMse.toFixed(3) + '）。' + overfitWarn;
      const outEl = byId('l8-ens-out');
      outEl.textContent = msg;
      renderMathSafe(outEl);

      // Dual-region SVG (Top: fitted curve along x1 slice; Bottom: Test MSE vs number of trees)
      const height = small.matches ? 360 : 352;
      const { svg, width } = board('l8-ens-plot', '集成学习拟合曲线与测试误差随树数量变化曲线', height);

      // Top panel: x1 in [-2.4, 2.4]
      const tX0 = 44, tX1 = width - 16, tY0 = 30, tY1 = 166;
      const xAt0 = v => tX0 + ((v + 2.4) / 4.8) * (tX1 - tX0);
      const yAt0 = v => tY1 - ((Math.max(-2.6, Math.min(2.6, v)) + 2.6) / 5.2) * (tY1 - tY0);

      svg.append(svgRichText({ x: tX0, y: 20, class: 'axis-title', 'font-size': 13 }, ['主特征 x', { sub: '1' }, ' 切片拟合曲线（虚线为真实函数 f', { sup: '*' }, '）']));
      svg.append(svgNode('rect', { x: tX0, y: tY0, width: tX1 - tX0, height: tY1 - tY0, fill: 'none', stroke: gridInk, 'stroke-width': 1 }));
      svg.append(svgNode('line', { x1: tX0, y1: yAt0(0), x2: tX1, y2: yAt0(0), class: 'plot-grid' }));

      // Training points (projected on x0)
      for (let i = 0; i < nTr; i++) {
        svg.append(svgNode('circle', {
          cx: xAt0(train.X[i][0]).toFixed(1),
          cy: yAt0(train.y[i]).toFixed(1),
          r: 2.2,
          fill: mutedInk,
          opacity: 0.35
        }));
      }

      const pathFrom = arr => arr.map((v, g) => (g === 0 ? 'M ' : 'L ') + xAt0(gridX[g][0]).toFixed(1) + ' ' + yAt0(v).toFixed(1)).join(' ');
      svg.append(svgNode('path', { d: pathFrom(gridTrue), fill: 'none', stroke: mutedInk, 'stroke-width': 1.5, 'stroke-dasharray': '5 3' }));
      if (method === 'tree' || method === 'all') {
        svg.append(svgNode('path', { d: pathFrom(gridSingle), fill: 'none', stroke: mutedInk, 'stroke-width': 1.4, opacity: 0.75 }));
      }
      if (method === 'bagging' || method === 'all') {
        svg.append(svgNode('path', { d: pathFrom(Array.from(bagGridCur)), fill: 'none', stroke: '#53787a', 'stroke-width': 1.8, 'stroke-dasharray': '3 2' }));
      }
      if (method === 'rf' || method === 'all') {
        svg.append(svgNode('path', { d: pathFrom(Array.from(rfGridCur)), fill: 'none', stroke: dataInk, 'stroke-width': 2.4 }));
      }
      if (method === 'gbdt' || method === 'all') {
        svg.append(svgNode('path', { d: pathFrom(Array.from(gbGridCur)), fill: 'none', stroke: refInk, 'stroke-width': 2.2 }));
      }

      for (const tx of [-2, -1, 0, 1, 2]) {
        svg.append(svgNode('text', { x: xAt0(tx).toFixed(1), y: tY1 + 14, 'text-anchor': 'middle', class: 'tick', 'font-size': 11 }, String(tx)));
      }
      for (const ty of [-2, 0, 2]) {
        svg.append(svgNode('text', { x: tX0 - 6, y: (yAt0(ty) + 4).toFixed(1), 'text-anchor': 'end', class: 'tick', 'font-size': 11 }, String(ty)));
      }

      // Bottom panel: Test MSE vs tree count 1..50
      const bX0 = 44, bX1 = width - 16, bY0 = 204, bY1 = height - 28;
      const allMse = [singleTeMse, ...bagCurve, ...rfCurve, ...gbCurve];
      const mMax = Math.min(2.2, Math.max(...allMse) * 1.08);
      const mMin = Math.max(0, Math.min(...allMse) * 0.85);
      const xAtB = b => bX0 + ((b - 1) / (maxM - 1)) * (bX1 - bX0);
      const yAtB = v => bY1 - ((Math.max(mMin, Math.min(mMax, v)) - mMin) / Math.max(0.05, mMax - mMin)) * (bY1 - bY0);

      svg.append(svgNode('text', { x: bX0, y: bY0 - 8, class: 'axis-title', 'font-size': 13 }, '测试集 MSE 随树数量 B / M 演变'));
      if (!small.matches) {
        svg.append(svgNode('text', { x: bX1, y: bY0 - 8, 'text-anchor': 'end', class: 'tick', 'font-size': 11.5 }, '青实线：随机森林　虚线：Bagging　赭实线：GBDT'));
      }
      svg.append(svgNode('rect', { x: bX0, y: bY0, width: bX1 - bX0, height: bY1 - bY0, fill: 'none', stroke: gridInk, 'stroke-width': 1 }));
      // Single tree horizontal baseline
      svg.append(svgNode('line', { x1: bX0, y1: yAtB(singleTeMse), x2: bX1, y2: yAtB(singleTeMse), stroke: mutedInk, 'stroke-dasharray': '2 3', 'stroke-width': 1.2 }));
      // Current B/M vertical cursor
      svg.append(svgNode('line', { x1: xAtB(nEst), y1: bY0, x2: xAtB(nEst), y2: bY1, stroke: textInk, 'stroke-dasharray': '4 3', 'stroke-width': 1.2, opacity: 0.65 }));

      const curvePath = arr => arr.map((v, i) => (i === 0 ? 'M ' : 'L ') + xAtB(i + 1).toFixed(1) + ' ' + yAtB(v).toFixed(1)).join(' ');
      svg.append(svgNode('path', { d: curvePath(bagCurve), fill: 'none', stroke: '#53787a', 'stroke-width': 1.7, 'stroke-dasharray': '4 2.5' }));
      svg.append(svgNode('path', { d: curvePath(rfCurve), fill: 'none', stroke: dataInk, 'stroke-width': 2.3 }));
      svg.append(svgNode('path', { d: curvePath(gbCurve), fill: 'none', stroke: refInk, 'stroke-width': 2.2 }));

      // Markers at current nEst
      svg.append(svgNode('circle', { cx: xAtB(nEst).toFixed(1), cy: yAtB(rfTeCur).toFixed(1), r: 3.6, fill: dataInk, stroke: paperInk, 'stroke-width': 1 }));
      svg.append(svgNode('circle', { cx: xAtB(nEst).toFixed(1), cy: yAtB(gbTeCur).toFixed(1), r: 3.6, fill: refInk, stroke: paperInk, 'stroke-width': 1 }));

      for (const tb of [1, 10, 20, 30, 40, 50]) {
        svg.append(svgNode('text', { x: xAtB(tb).toFixed(1), y: bY1 + 15, 'text-anchor': 'middle', class: 'tick', 'font-size': 11 }, String(tb)));
      }
      svg.append(svgNode('text', { x: bX0 - 6, y: (bY0 + 8).toFixed(1), 'text-anchor': 'end', class: 'tick', 'font-size': 11 }, mMax.toFixed(2)));
      svg.append(svgNode('text', { x: bX0 - 6, y: (bY1 + 3).toFixed(1), 'text-anchor': 'end', class: 'tick', 'font-size': 11 }, mMin.toFixed(2)));
    }

    window.courseLabParams['lab8-ensemble'] = () => ({
      METHOD: methodEl.value,
      N_EST: Number(nEstEl.value),
      MAX_DEPTH: Number(depthEl.value),
      LR: Number(lrEl.value),
      NOISE: Number(noiseEl.value),
      SEED: seed
    });

    for (const el of [methodEl, nEstEl, depthEl, lrEl, noiseEl]) el.addEventListener('input', renderEnsLab);
    redrawBtn.addEventListener('click', () => { seed += 89; renderEnsLab(); });
    small.addEventListener('change', renderEnsLab);
    renderEnsLab();
  }

  // ==================== Lab 4: Split Conformal Prediction vs CQR ====================
  if (byId('lab8-conformal')) {
    const modeEl = byId('l8-cp-mode');
    const alphaEl = byId('l8-cp-alpha');
    const mEl = byId('l8-cp-m');
    const redrawBtn = byId('l8-cp-redraw');
    let seed = 20260804;

    function genCpData(scenario, mCal, s) {
      const rng = mulberry32(s);
      const make = n => {
        const pts = [];
        for (let i = 0; i < n; i++) {
          const x = 2 * Math.PI * rng();
          const e = randNorm(rng);
          let y, sigma;
          if (scenario === 'sine_het') {
            sigma = Math.abs(Math.sin(x));
            y = x + Math.sin(x) * e;
          } else if (scenario === 'ramp_het') {
            sigma = 0.18 + 0.28 * x;
            y = 2.0 * Math.sin(x) + sigma * e;
          } else {
            sigma = 0.75;
            y = 2.0 * Math.sin(x) + sigma * e;
          }
          pts.push({ x, y, sigma });
        }
        return pts;
      };
      return { train: make(160), cal: make(mCal), test: make(240) };
    }

    // Smooth local weighted mean and weighted conditional quantiles on D_train
    function localMeanAndQuantiles(train, x, alpha, bw) {
      const n = train.length;
      const items = new Array(n);
      let wSum = 0, wySum = 0;
      for (let i = 0; i < n; i++) {
        const u = (x - train[i].x) / bw;
        const w = Math.exp(-0.5 * u * u) + 1e-8;
        wSum += w;
        wySum += w * train[i].y;
        items[i] = { y: train[i].y, w };
      }
      const mu = wySum / wSum;
      items.sort((a, b) => a.y - b.y);
      const qAt = tau => {
        const target = tau * wSum;
        let acc = 0;
        for (let i = 0; i < n; i++) {
          acc += items[i].w;
          if (acc >= target) return items[i].y;
        }
        return items[n - 1].y;
      };
      return { mu, qLo: qAt(alpha / 2), qHi: qAt(1 - alpha / 2) };
    }

    function renderCpLab() {
      const scenario = modeEl.value;
      const alpha = Number(alphaEl.value);
      const m = Number(mEl.value);

      byId('l8-cp-alpha-val').value = alpha.toFixed(2) + '（目标覆盖 ' + Math.round((1 - alpha) * 100) + '%）';
      byId('l8-cp-m-val').value = String(m);

      const { train, cal, test } = genCpData(scenario, m, seed);
      const bw = 0.55;

      // Step 2 & 3: compute SCP scores R_i and CQR scores E_i on D_cal
      const rCal = [], eCal = [];
      for (const p of cal) {
        const est = localMeanAndQuantiles(train, p.x, alpha, bw);
        rCal.push(Math.abs(p.y - est.mu));
        eCal.push(Math.max(est.qLo - p.y, p.y - est.qHi));
      }
      rCal.sort((a, b) => a - b);
      eCal.sort((a, b) => a - b);

      const k = Math.ceil((m + 1) * (1 - alpha));
      const isInf = k > m;
      const qScp = isInf ? Infinity : rCal[k - 1];
      const qCqr = isInf ? Infinity : eCal[k - 1];

      // Evaluate on test set
      const medSigma = [...test].sort((a, b) => a.sigma - b.sigma)[Math.floor(test.length / 2)].sigma;
      let covScp = 0, covNaive = 0, covCqr = 0;
      let hiScp = 0, hiCqr = 0, hiN = 0, loScp = 0, loCqr = 0, loN = 0;
      let wNaive = 0, wCqr = 0;
      const testVis = [];

      for (const p of test) {
        const est = localMeanAndQuantiles(train, p.x, alpha, bw);
        const inScp = isInf || Math.abs(p.y - est.mu) <= qScp;
        const inNaive = p.y >= est.qLo && p.y <= est.qHi;
        const cqrLo = isInf ? -Infinity : est.qLo - qCqr;
        const cqrHi = isInf ? Infinity : est.qHi + qCqr;
        const inCqr = p.y >= cqrLo && p.y <= cqrHi;

        if (inScp) covScp++;
        if (inNaive) covNaive++;
        if (inCqr) covCqr++;
        wNaive += Math.max(0, est.qHi - est.qLo);
        if (!isInf) wCqr += Math.max(0, cqrHi - cqrLo);

        if (p.sigma > medSigma + 1e-6) {
          hiN++;
          if (inScp) hiScp++;
          if (inCqr) hiCqr++;
        } else {
          loN++;
          if (inScp) loScp++;
          if (inCqr) loCqr++;
        }
        testVis.push({ x: p.x, y: p.y, inCqr, inScp });
      }

      const nTe = test.length;
      const pct = v => (v * 100).toFixed(1) + '%';
      const tbody = byId('l8-cp-table');
      tbody.replaceChildren();
      addRow(tbody, [
        '分割共形预测 SCP（等宽）',
        isInf ? '\\(\\hat q = +\\infty\\)' : '\\(\\hat q = ' + qScp.toFixed(3) + '\\)',
        pct(covScp / nTe),
        hiN ? pct(hiScp / hiN) : '—',
        loN ? pct(loScp / loN) : '—',
        isInf ? '\\(+\\infty\\)' : (2 * qScp).toFixed(3)
      ]);
      addRow(tbody, [
        '未校准分位数回归（Naive QR）',
        '无共形校准',
        pct(covNaive / nTe),
        '—',
        '—',
        (wNaive / nTe).toFixed(3)
      ]);
      addRow(tbody, [
        '共形分位数回归 CQR（自适应）',
        isInf ? '\\(Q = +\\infty\\)' : '\\(Q = ' + (qCqr >= 0 ? '+' : '') + qCqr.toFixed(3) + '\\)',
        pct(covCqr / nTe),
        hiN ? pct(hiCqr / hiN) : '—',
        loN ? pct(loCqr / loN) : '—',
        isInf ? '\\(+\\infty\\)' : (wCqr / nTe).toFixed(3)
      ]);
      renderMathSafe(tbody);

      const thLo = (1 - alpha) * 100;
      const thHi = Math.min(100, (1 - alpha + 1 / (m + 1)) * 100);
      let msg = '校准位次 \\(k = \\lceil(' + m + '+1)\\times ' + (1 - alpha).toFixed(2) + '\\rceil = ' + k + '\\)（理论覆盖界 \\([' + thLo.toFixed(1) + '\\%,\\,' + thHi.toFixed(1) + '\\%]\\)）。';
      if (isInf) {
        msg += '因 \\(k > m\\)，有限样本下只能输出全实轴 \\((-\\infty, +\\infty)\\) 才能严格保证覆盖率！请增大校准集 \\(m\\) 或放宽 \\(\\alpha\\)。';
      } else if (scenario !== 'homo') {
        msg += '异方差情形下，SCP 在高噪声区局部覆盖率仅 ' + pct(hiScp / Math.max(1, hiN)) + '（低噪声区达 ' + pct(loScp / Math.max(1, loN)) + '）；CQR 通过修正 \\(Q = ' +
          (qCqr >= 0 ? '+' : '') + qCqr.toFixed(3) + '\\)（' + (qCqr >= 0 ? '自动扩张' : '自动收缩') + '）使高/低噪声区覆盖更均衡，平均宽度 ' + (wCqr / nTe).toFixed(3) + '。';
      } else {
        msg += '同方差情形下，SCP 与 CQR 均稳定贴近名义覆盖率 ' + thLo.toFixed(0) + '%，区间宽度接近。';
      }
      const outEl = byId('l8-cp-out');
      outEl.textContent = msg;
      renderMathSafe(outEl);

      // Render SVG band comparison
      const height = small.matches ? 250 : 276;
      const { svg, width } = board('l8-cp-plot', 'SCP 等宽预测带与 CQR 自适应共形预测带对比', height);
      const x0 = 44, x1 = width - 16, y0 = 28, y1 = height - 30;

      // Compute curves on grid
      const gridN = 80;
      const grid = [];
      let yMin = Infinity, yMax = -Infinity;
      for (let g = 0; g <= gridN; g++) {
        const x = (2 * Math.PI * g) / gridN;
        const est = localMeanAndQuantiles(train, x, alpha, bw);
        const scpLo = isInf ? est.mu - 4 : est.mu - qScp;
        const scpHi = isInf ? est.mu + 4 : est.mu + qScp;
        const cqrLo = isInf ? est.mu - 4 : est.qLo - qCqr;
        const cqrHi = isInf ? est.mu + 4 : est.qHi + qCqr;
        grid.push({ x, mu: est.mu, scpLo, scpHi, cqrLo, cqrHi });
        yMin = Math.min(yMin, scpLo, cqrLo);
        yMax = Math.max(yMax, scpHi, cqrHi);
      }
      for (const p of testVis) { yMin = Math.min(yMin, p.y); yMax = Math.max(yMax, p.y); }
      const pad = 0.08 * (yMax - yMin || 1);
      yMin -= pad; yMax += pad;

      const xAt = x => x0 + (x / (2 * Math.PI)) * (x1 - x0);
      const yAt = y => y1 - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * (y1 - y0);

      svg.append(svgNode('text', { x: x0, y: 17, class: 'axis-title', 'font-size': 13 }, '填充带：CQR 自适应区间　虚线：SCP 等宽区间'));
      if (!small.matches) {
        svg.append(svgNode('text', { x: x1, y: 17, 'text-anchor': 'end', class: 'tick', 'font-size': 11.5 }, '● 覆盖样本　○ CQR 未覆盖样本'));
      }
      svg.append(svgNode('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: gridInk, 'stroke-width': 1 }));

      // CQR shaded ribbon
      let ribbon = '';
      for (let g = 0; g <= gridN; g++) ribbon += (g === 0 ? 'M ' : 'L ') + xAt(grid[g].x).toFixed(1) + ' ' + yAt(grid[g].cqrHi).toFixed(1) + ' ';
      for (let g = gridN; g >= 0; g--) ribbon += 'L ' + xAt(grid[g].x).toFixed(1) + ' ' + yAt(grid[g].cqrLo).toFixed(1) + ' ';
      ribbon += 'Z';
      svg.append(svgNode('path', { d: ribbon, fill: tintFill, opacity: 0.65 }));

      // CQR boundaries
      const lineOf = key => grid.map((pt, g) => (g === 0 ? 'M ' : 'L ') + xAt(pt.x).toFixed(1) + ' ' + yAt(pt[key]).toFixed(1)).join(' ');
      svg.append(svgNode('path', { d: lineOf('cqrHi'), fill: 'none', stroke: dataInk, 'stroke-width': 1.8 }));
      svg.append(svgNode('path', { d: lineOf('cqrLo'), fill: 'none', stroke: dataInk, 'stroke-width': 1.8 }));

      // SCP dashed boundaries
      if (!isInf) {
        svg.append(svgNode('path', { d: lineOf('scpHi'), fill: 'none', stroke: refInk, 'stroke-width': 1.7, 'stroke-dasharray': '5 3.5' }));
        svg.append(svgNode('path', { d: lineOf('scpLo'), fill: 'none', stroke: refInk, 'stroke-width': 1.7, 'stroke-dasharray': '5 3.5' }));
      }
      // Mean curve
      svg.append(svgNode('path', { d: lineOf('mu'), fill: 'none', stroke: mutedInk, 'stroke-width': 1.2, opacity: 0.75 }));

      // Test points (draw covered first, uncovered on top)
      for (const p of testVis) {
        if (!p.inCqr) continue;
        svg.append(svgNode('circle', { cx: xAt(p.x).toFixed(1), cy: yAt(p.y).toFixed(1), r: 2.3, fill: dataInk, opacity: 0.55 }));
      }
      for (const p of testVis) {
        if (p.inCqr) continue;
        svg.append(svgNode('circle', { cx: xAt(p.x).toFixed(1), cy: yAt(p.y).toFixed(1), r: 3.4, fill: paperInk, stroke: refInk, 'stroke-width': 1.6 }));
      }

      // Axis ticks
      const xTicks = [[0, '0'], [Math.PI / 2, 'π/2'], [Math.PI, 'π'], [1.5 * Math.PI, '3π/2'], [2 * Math.PI, '2π']];
      for (const [xv, lab] of xTicks) {
        svg.append(svgNode('text', { x: xAt(xv).toFixed(1), y: y1 + 16, 'text-anchor': 'middle', class: 'tick', 'font-size': 11.5 }, lab));
      }
      const yStep = (yMax - yMin) > 8 ? 3 : 2;
      const yStart = Math.ceil(yMin / yStep) * yStep;
      for (let yv = yStart; yv <= yMax; yv += yStep) {
        svg.append(svgNode('text', { x: x0 - 6, y: (yAt(yv) + 4).toFixed(1), 'text-anchor': 'end', class: 'tick', 'font-size': 11.5 }, String(yv)));
      }
    }

    window.courseLabParams['lab8-conformal'] = () => ({
      SCENARIO: modeEl.value,
      ALPHA: Number(alphaEl.value),
      M_CAL: Number(mEl.value),
      SEED: seed
    });

    for (const el of [modeEl, alphaEl, mEl]) el.addEventListener('input', renderCpLab);
    redrawBtn.addEventListener('click', () => { seed += 137; renderCpLab(); });
    small.addEventListener('change', renderCpLab);
    renderCpLab();
  }
})();
