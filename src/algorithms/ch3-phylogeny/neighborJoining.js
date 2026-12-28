import { GraphView } from '../../visualizers/GraphView.js';
import { MatrixView } from '../../visualizers/MatrixView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// ابزارهای کمکی محلی
// =============================================================================
const fmt = (val) => {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 10) / 10;
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  return Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
};

const cloneMat = (m) => m.map((r) => r.slice());
const eKey = (u, v) => (u < v ? `${u}--${v}` : `${v}--${u}`);

// =============================================================================
// مثال‌های پیش‌فرض افزایشی (Additive) و مولد درخت تصادفی
// =============================================================================
const PRESET_DATA = {
  book4: {
    id: 'book4',
    label: 'مثال کتاب (۴ برگ)',
    labels: ['i', 'j', 'k', 'l'],
    matrix: [
      [0, 13, 21, 22],
      [13, 0, 12, 13],
      [21, 12, 0, 13],
      [22, 13, 13, 0],
    ],
  },
  tree5: {
    id: 'tree5',
    label: 'درخت ۵ برگی',
    labels: ['A', 'B', 'C', 'D', 'E'],
    matrix: [
      [0, 8, 13, 12, 17],
      [8, 0, 15, 14, 19],
      [13, 15, 0, 11, 16],
      [12, 14, 11, 0, 9],
      [17, 19, 16, 9, 0],
    ],
  },
  tree6: {
    id: 'tree6',
    label: 'درخت ۶ برگی',
    labels: ['A', 'B', 'C', 'D', 'E', 'F'],
    matrix: [
      [0, 6, 10, 11, 16, 18],
      [6, 0, 12, 13, 18, 20],
      [10, 12, 0, 11, 16, 18],
      [11, 13, 11, 0, 9, 11],
      [16, 18, 16, 9, 0, 10],
      [18, 20, 18, 11, 10, 0],
    ],
  },
};

/**
 * تولید یک درخت بی‌ریشه تصادفی با وزن‌های صحیح مثبت و محاسبه ماتریس فاصله دقیق آن
 */
export function generateAdditiveMatrix(n) {
  const labels = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
  const adj = new Map();
  const addEdge = (u, v, w) => {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u).push({ to: v, w });
    adj.get(v).push({ to: u, w });
  };
  const randW = () => 2 + Math.floor(Math.random() * 11);

  const edges = [];
  const addE = (u, v, w) => edges.push({ u, v, w });
  addE(labels[0], 'x0', randW());
  addE(labels[1], 'x0', randW());
  addE(labels[2], 'x0', randW());

  let intId = 1;
  for (let i = 3; i < n; i++) {
    const pick = Math.floor(Math.random() * edges.length);
    const old = edges.splice(pick, 1)[0];
    const mid = `x${intId++}`;
    const w1 = Math.max(2, Math.floor(old.w / 2));
    const w2 = Math.max(2, old.w - w1);
    addE(old.u, mid, w1);
    addE(mid, old.v, w2);
    addE(mid, labels[i], randW());
  }

  edges.forEach((e) => addEdge(e.u, e.v, e.w));

  const matrix = Array.from({ length: n }, () => Array(n).fill(0));
  const dfs = (curr, parent, dist, startIdx) => {
    const idx = labels.indexOf(curr);
    if (idx !== -1) matrix[startIdx][idx] = dist;
    for (const e of adj.get(curr) || []) {
      if (e.to !== parent) dfs(e.to, curr, dist + e.w, startIdx);
    }
  };
  for (let i = 0; i < n; i++) dfs(labels[i], null, 0, i);
  return { labels, matrix };
}

// =============================================================================
// موتور خالص الگوریتم Neighbor-Joining
// =============================================================================
function computeFrames({ labels: initLabels, matrix: initMatrix }) {
  const frames = [];
  let labels = initLabels.slice();
  let D = cloneMat(initMatrix);
  const solidEdges = new Map();
  let mergeIdx = 0;

  const buildGraph = (activeLabels, showHub, highlightPair, newEdgeKeys) => {
    const nodeSet = new Set();
    const links = [];

    for (const [k, e] of solidEdges.entries()) {
      nodeSet.add(e.source);
      nodeSet.add(e.target);
      links.push({
        id: k,
        source: e.source,
        target: e.target,
        weight: e.weight,
        dashed: false,
        isNew: newEdgeKeys.has(k),
        isWin: false,
      });
    }

    if (showHub && activeLabels.length > 2) {
      nodeSet.add('*');
      for (const lbl of activeLabels) {
        nodeSet.add(lbl);
        const isWin = highlightPair ? lbl === highlightPair[0] || lbl === highlightPair[1] : false;
        links.push({
          id: eKey(lbl, '*'),
          source: lbl,
          target: '*',
          weight: null,
          dashed: true,
          isNew: false,
          isWin,
        });
      }
    }

    const nodes = [...nodeSet].map((id) => ({
      id,
      kind: id === '*' ? 'hub' : /^m\d+$/.test(id) ? 'internal' : 'leaf',
      isWin: highlightPair ? id === highlightPair[0] || id === highlightPair[1] : false,
      isNewInternal: newEdgeKeys.size > 0 && id === `m${mergeIdx}`,
    }));

    return { nodes, links };
  };

  const calcDStar = (mat) => {
    const n = mat.length;
    const TD = mat.map((r) => r.reduce((a, b) => a + b, 0));
    const Dstar = Array.from({ length: n }, () => Array(n).fill(0));
    let minVal = Infinity;
    let minPair = [0, 1];

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (r === c) continue;
        Dstar[r][c] = (n - 2) * mat[r][c] - TD[r] - TD[c];
        if (r < c && Dstar[r][c] < minVal - 1e-9) {
          minVal = Dstar[r][c];
          minPair = [r, c];
        }
      }
    }

    const ties = [];
    for (let r = 0; r < n; r++) {
      for (let c = r + 1; c < n; c++) {
        if (Math.abs(Dstar[r][c] - minVal) < 1e-7) ties.push([r, c]);
      }
    }

    return { TD, Dstar, minVal, minPair, ties };
  };

  // گام ۰: درخت ستاره‌ای اولیه + ماتریس ورودی قابل ویرایش
  const initCalc = calcDStar(D);
  frames.push({
    type: 'init',
    status: 'گام آغازین: درخت ستاره‌ای و ماتریس ورودی',
    labels: labels.slice(),
    D: cloneMat(D),
    TD: initCalc.TD,
    Dstar: initCalc.Dstar,
    minPair: initCalc.minPair,
    ties: initCalc.ties,
    winLabels: [labels[initCalc.minPair[0]], labels[initCalc.minPair[1]]],
    graph: buildGraph(labels, true, null, new Set()),
    mergeInfo: null,
  });

  // حلقه تکرار تا باقی‌ماندن ۲ گره فعال
  while (labels.length > 2) {
    const n = labels.length;
    const { TD, Dstar, minPair, ties } = calcDStar(D);
    const [wi, wj] = minPair;
    const li = labels[wi];
    const lj = labels[wj];

    // گام انتخاب همسایه‌ها در D*
    frames.push({
      type: 'select',
      status: `انتخاب همسایه‌ها در D*: (${li}, ${lj})`,
      labels: labels.slice(),
      D: cloneMat(D),
      TD,
      Dstar,
      minPair,
      ties,
      winLabels: [li, lj],
      graph: buildGraph(labels, true, [li, lj], new Set()),
      mergeInfo: null,
    });

    const delta = (TD[wi] - TD[wj]) / (n - 2);
    const limbI = 0.5 * (D[wi][wj] + delta);
    const limbJ = 0.5 * (D[wi][wj] - delta);

    mergeIdx += 1;
    const mName = `m${mergeIdx}`;
    const k1 = eKey(li, mName);
    const k2 = eKey(lj, mName);
    solidEdges.set(k1, { source: li, target: mName, weight: limbI });
    solidEdges.set(k2, { source: lj, target: mName, weight: limbJ });
    const newKeys = new Set([k1, k2]);

    const remIdx = [];
    for (let i = 0; i < n; i++) if (i !== wi && i !== wj) remIdx.push(i);
    const newLabels = [mName, ...remIdx.map((i) => labels[i])];
    const newD = Array.from({ length: newLabels.length }, () => Array(newLabels.length).fill(0));

    for (let r = 0; r < remIdx.length; r++) {
      const k = remIdx[r];
      const dkm = 0.5 * (D[k][wi] + D[k][wj] - D[wi][wj]);
      newD[0][r + 1] = dkm;
      newD[r + 1][0] = dkm;
    }
    for (let r = 0; r < remIdx.length; r++) {
      for (let c = 0; c < remIdx.length; c++) {
        newD[r + 1][c + 1] = D[remIdx[r]][remIdx[c]];
      }
    }

    const isFinal = newLabels.length === 2;
    if (isFinal) {
      const fk = eKey(newLabels[0], newLabels[1]);
      solidEdges.set(fk, { source: newLabels[0], target: newLabels[1], weight: newD[0][1] });
      newKeys.add(fk);
    }

    const nextCalc = isFinal ? null : calcDStar(newD);

    // گام ادغام و کاهش ماتریس (یا تکمیل نهایی)
    frames.push({
      type: isFinal ? 'final' : 'merge',
      status: isFinal
        ? `ادغام ${li} و ${lj} در ${mName} و اتصال نهایی درخت`
        : `ادغام (${li}, ${lj}) ← ${mName} و کاهش ماتریس`,
      labels: newLabels.slice(),
      D: cloneMat(newD),
      TD: newD.map((r) => r.reduce((a, b) => a + b, 0)),
      Dstar: nextCalc ? nextCalc.Dstar : null,
      minPair: nextCalc ? nextCalc.minPair : null,
      ties: nextCalc ? nextCalc.ties : [],
      winLabels: nextCalc ? [newLabels[nextCalc.minPair[0]], newLabels[nextCalc.minPair[1]]] : null,
      graph: buildGraph(newLabels, !isFinal, null, newKeys),
      mergeInfo: {
        li,
        lj,
        mName,
        dij: D[wi][wj],
        delta,
        limbI,
        limbJ,
        sampleK: remIdx.length > 0 ? labels[remIdx[0]] : null,
        sampleDkm: remIdx.length > 0 ? newD[0][1] : null,
        finalPair: isFinal ? [newLabels[0], newLabels[1], newD[0][1]] : null,
      },
    });

    labels = newLabels;
    D = newD;
  }

  return frames;
}

// =============================================================================
// ساخت متن فرمول زنده بر اساس فریم فعال و سلول هاورشده
// =============================================================================
function buildFormulaPayload(frame, hoverPair = null) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  if (hoverPair && frame.Dstar) {
    const { a, b } = hoverPair;
    const ai = frame.labels.indexOf(a);
    const bi = frame.labels.indexOf(b);
    if (ai !== -1 && bi !== -1 && ai !== bi) {
      const n = frame.labels.length;
      return {
        title: `محاسبه‌ی D*[${a}, ${b}] (هاور زنده):`,
        html: `D*[${a},${b}] = (${n}-2)·${fmt(frame.D[ai][bi])} - ${fmt(frame.TD[ai])} - ${fmt(frame.TD[bi])} = <span class="text-emerald-400 font-bold">${fmt(frame.Dstar[ai][bi])}</span>`,
      };
    }
  }

  if ((frame.type === 'merge' || frame.type === 'final') && frame.mergeInfo) {
    const m = frame.mergeInfo;
    const line1 = `Δ(${m.li},${m.lj}) = ${fmt(m.delta)}  |  Limb(${m.li}) = <span class="text-emerald-400 font-bold">${fmt(m.limbI)}</span>  |  Limb(${m.lj}) = <span class="text-emerald-400 font-bold">${fmt(m.limbJ)}</span>`;
    const line2 = m.finalPair
      ? `Final Edge(${m.finalPair[0]}, ${m.finalPair[1]}) = <span class="text-emerald-400 font-bold">${fmt(m.finalPair[2])}</span>`
      : `D'[k,${m.mName}] = (D[k,${m.li}] + D[k,${m.lj}] - ${fmt(m.dij)}) / 2` +
        (m.sampleK ? `  →  D'[${m.sampleK},${m.mName}] = ${fmt(m.sampleDkm)}` : '');
    return {
      title: `محاسبات ادغام (${m.li}, ${m.lj}) ← ${m.mName}:`,
      html: `<div>${line1}</div><div class="text-slate-400">${line2}</div>`,
    };
  }

  if (frame.Dstar && frame.minPair) {
    const [i, j] = frame.minPair;
    const li = frame.labels[i];
    const lj = frame.labels[j];
    const n = frame.labels.length;
    return {
      title: 'کمترین درایه‌ی D* (جفت برنده):',
      html: `D*[${li},${lj}] = (${n}-2)·${fmt(frame.D[i][j])} - ${fmt(frame.TD[i])} - ${fmt(frame.TD[j])} = <span class="text-emerald-400 font-bold">${fmt(frame.Dstar[i][j])}</span>`,
    };
  }

  return { title: 'محاسبه‌ی زنده:', html: '—' };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const neighborJoining = {
  meta: {
    id: 'neighbor-joining',
    name: 'آزمایشگاه Neighbor-Joining',
    shortName: 'Neighbor-Joining',
    chapter: 'فصل ۳ — فیلوژنی',
    badge: 'NJ',
    description: 'بازسازی گام‌به‌گام درخت فیلوژنتیک بی‌ریشه از روی ماتریس فاصله با الگوریتم NJ.',
  },

  presets: {
    defaultId: 'book4',
    list: [
      { id: 'book4', label: 'مثال کتاب (۴ برگ)' },
      { id: 'tree5', label: 'درخت ۵ برگی' },
      { id: 'tree6', label: 'درخت ۶ برگی' },
      { id: 'random', label: 'تصادفی' },
    ],
    leafBounds: { min: 3, max: 8 },
    getPreset(id, currentLeafCount = 4) {
      if (id === 'random') {
        return generateAdditiveMatrix(currentLeafCount);
      }
      const p = PRESET_DATA[id] ?? PRESET_DATA.book4;
      return { labels: p.labels.slice(), matrix: cloneMat(p.matrix) };
    },
    generateRandom: generateAdditiveMatrix,
  },

  computeFrames,

  /**
   * اتصال نمایشگرها (GraphView, MatrixView, FormulaBar) به یکدیگر از طریق EventBus
   */
  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): بوم تعاملی D3.js -->
      <section
        data-slot="graph"
        class="relative w-full lg:w-[58%] h-[46vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden"
      ></section>

      <!-- ستون راست (~42%): ماتریس‌ها و نوار فرمول زنده -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-3">
        <div class="space-y-3">
          <div data-slot="matrix-d"></div>
          <div data-slot="matrix-dstar"></div>
        </div>
        <div data-slot="formula-bar"></div>
      </section>
    `;

    const graphView = new GraphView({
      container: container.querySelector('[data-slot="graph"]'),
      eventBus,
      format: fmt,
    });

    const matrixDView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-d"]'),
      id: 'D',
      titleHtml: `ماتریس فاصله <span class="ltr-mono text-sky-400">D</span>`,
      dotColorClass: 'bg-sky-400',
      editableHint: 'قابل ویرایش مستقیم',
      actionButtonLabel: 'ویرایش ورودی',
      onActionClick: () => {
        player.pause();
        player.goTo(0);
      },
      eventBus,
    });

    const matrixDStarView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-dstar"]'),
      id: 'Dstar',
      titleHtml: `ماتریس همسایه‌یابی <span class="ltr-mono text-emerald-400">D*</span>`,
      dotColorClass: 'bg-emerald-400',
      subtitleHtml: '(n-2)·D[i,j] - TD(i) - TD(j)',
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'محاسبه‌ی زنده (روی هر خانه از D* هاور کنید):',
    });

    // وضعیت داخلی این نمونه الگوریتم
    let currentPresetId = this.presets.defaultId;
    const initial = this.presets.getPreset(currentPresetId);
    let state = {
      labels: initial.labels,
      matrix: initial.matrix,
    };

    const syncToolbar = () => {
      onToolbarSync?.({
        presetId: currentPresetId,
        leafCount: state.labels.length,
        minLeaves: this.presets.leafBounds.min,
        maxLeaves: this.presets.leafBounds.max,
      });
    };

    const rebuild = ({ keepStep = false, resetPositions = false } = {}) => {
      const frames = computeFrames(state);
      player.setFrames(frames, { keepStep, meta: { resetPositions } });
      syncToolbar();
    };

    const renderFrame = (frame, step, resetPositions = false) => {
      if (!frame) return;
      const isEditable = step === 0;

      // پاک‌سازی هایلایت هنگام تغییر گام
      eventBus.emit('highlight:pair', null);

      matrixDView.render({
        rowLabels: frame.labels,
        matrix: frame.D,
        summaryColumn: { label: 'TD', values: frame.TD },
        editable: isEditable,
        showActionButton: !isEditable,
        showEditableHint: isEditable,
        diagonalText: '0',
        format: fmt,
        onEdit: (r, c, value) => {
          state.matrix[r][c] = value;
          state.matrix[c][r] = value;
          rebuild({ keepStep: true, resetPositions: false });
        },
      });

      matrixDStarView.render({
        rowLabels: frame.labels,
        matrix: frame.Dstar,
        diagonalText: '—',
        winCells: frame.ties ?? [],
        symmetricWin: true,
        interactiveHover: true,
        format: fmt,
        emptyMessage: 'درخت نهایی با ۲ گره باقی‌مانده تکمیل شد.',
      });

      eventBus.emit('formula:update', buildFormulaPayload(frame, null));
      graphView.render(frame.graph, { status: frame.status, resetPositions });
    };

    const unsubs = [
      player.onChange(({ frame, step, meta }) => {
        if (meta?.playStateChanged) return;
        renderFrame(frame, step, Boolean(meta?.resetPositions));
      }),
      eventBus.on('highlight:pair', (payload) => {
        const frame = player.getCurrentFrame();
        if (!frame) return;
        eventBus.emit('formula:update', buildFormulaPayload(frame, payload));
      }),
    ];

    // راه‌اندازی اولیه
    rebuild({ keepStep: false, resetPositions: true });

    return {
      loadPreset(presetId) {
        currentPresetId = presetId;
        const next = neighborJoining.presets.getPreset(presetId, state.labels.length);
        state = { labels: next.labels, matrix: next.matrix };
        rebuild({ keepStep: false, resetPositions: true });
      },
      changeLeafCount(delta) {
        const { min, max } = neighborJoining.presets.leafBounds;
        const nextCount = state.labels.length + delta;
        if (nextCount < min || nextCount > max) return;
        currentPresetId = 'random';
        const rnd = neighborJoining.presets.generateRandom(nextCount);
        state = { labels: rnd.labels, matrix: rnd.matrix };
        rebuild({ keepStep: false, resetPositions: true });
      },
      destroy() {
        for (const unsub of unsubs) unsub();
        graphView.destroy();
        matrixDView.destroy();
        matrixDStarView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};