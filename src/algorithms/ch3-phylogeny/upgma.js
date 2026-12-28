import { GraphView } from '../../visualizers/GraphView.js';
import { MatrixView } from '../../visualizers/MatrixView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// ابزارهای کمکی محلی
// =============================================================================
const fmt = (val) => {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 100) / 100;
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  return Number.isInteger(clean) ? String(clean) : String(Number(clean.toFixed(2)));
};

const cloneMat = (m) => m.map((r) => r.slice());
const eKey = (u, v) => (u < v ? `${u}--${v}` : `${v}--${u}`);

// =============================================================================
// مثال‌های پیش‌فرض و مولد ماتریس متقارن (3 تا 8 برگ)
// =============================================================================
const PRESET_DATA = {
  mammal4: {
    id: 'mammal4',
    label: 'پستانداران (۴ برگ: Ch, Hu, Se, Wh)',
    labels: ['Ch', 'Hu', 'Se', 'Wh'],
    matrix: [
      [0, 4, 12, 12],
      [4, 0, 12, 12],
      [12, 12, 0, 6],
      [12, 12, 6, 0],
    ],
  },
  book5: {
    id: 'book5',
    label: 'مثال کتاب (۵ برگ: A..E)',
    labels: ['A', 'B', 'C', 'D', 'E'],
    matrix: [
      [0, 2, 6, 10, 10],
      [2, 0, 6, 10, 10],
      [6, 6, 0, 10, 10],
      [10, 10, 10, 0, 4],
      [10, 10, 10, 4, 0],
    ],
  },
};

/**
 * تولید ماتریس فاصله متقارن تصادفی (اولترامتریک برای تضمین یال‌های مثبت و تمیز)
 */
export function generateUltrametricMatrix(n) {
  const labels = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
  let clusters = labels.map((lbl, idx) => ({ members: [idx], age: 0 }));
  const matrix = Array.from({ length: n }, () => Array(n).fill(0));
  let currentAge = 0;

  while (clusters.length > 1) {
    currentAge += 1 + Math.floor(Math.random() * 3); // افزایش صحیح سن
    const i = Math.floor(Math.random() * clusters.length);
    let j = Math.floor(Math.random() * (clusters.length - 1));
    if (j >= i) j += 1;

    const ci = clusters[i];
    const cj = clusters[j];
    const dist = 2 * currentAge;

    for (const a of ci.members) {
      for (const b of cj.members) {
        matrix[a][b] = dist;
        matrix[b][a] = dist;
      }
    }

    const merged = { members: [...ci.members, ...cj.members], age: currentAge };
    clusters = clusters.filter((_, idx) => idx !== i && idx !== j);
    clusters.push(merged);
  }

  return { labels, matrix };
}

// =============================================================================
// موتور خالص الگوریتم UPGMA
// =============================================================================
function findMinPair(mat) {
  const n = mat.length;
  let minVal = Infinity;
  let minPair = [0, 1];

  for (let r = 0; r < n; r++) {
    for (let c = r + 1; c < n; c++) {
      if (mat[r][c] < minVal - 1e-9) {
        minVal = mat[r][c];
        minPair = [r, c];
      }
    }
  }

  const ties = [];
  for (let r = 0; r < n; r++) {
    for (let c = r + 1; c < n; c++) {
      if (Math.abs(mat[r][c] - minVal) < 1e-7) ties.push([r, c]);
    }
  }

  return { minVal, minPair, ties };
}

function computeFrames({ labels: initLabels, matrix: initMatrix }) {
  const frames = [];
  let labels = initLabels.slice();
  let D = cloneMat(initMatrix);
  let sizes = labels.map(() => 1);
  let ages = labels.map(() => 0);

  const solidEdges = new Map();
  const knownNodes = new Map(); // id -> kind ('leaf' | 'internal')
  initLabels.forEach((lbl) => knownNodes.set(lbl, 'leaf'));
  let clusterIdx = 0;

  const buildGraph = (highlightPair = null, newEdgeKeys = new Set(), newNodeId = null) => {
    const nodes = [];
    for (const [id, kind] of knownNodes.entries()) {
      nodes.push({
        id,
        kind,
        isWin: highlightPair ? id === highlightPair[0] || id === highlightPair[1] : false,
        isNewInternal: id === newNodeId,
      });
    }

    const links = [];
    for (const [k, e] of solidEdges.entries()) {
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

    return { nodes, links };
  };

  // گام ۰: حالت آغازین (قابل ویرایش)
  const initMin = findMinPair(D);
  frames.push({
    type: 'init',
    status: 'گام آغازین: خوشه‌های تک‌برگی (Age = 0) و ماتریس فاصله D',
    labels: labels.slice(),
    D: cloneMat(D),
    sizes: sizes.slice(),
    ages: ages.slice(),
    minPair: initMin.minPair,
    ties: initMin.ties,
    minVal: initMin.minVal,
    graph: buildGraph(null, new Set(), null),
    mergeInfo: null,
  });

  // حلقه ادغام تا رسیدن به یک ریشه واحد
  while (labels.length > 1) {
    const { minVal, minPair, ties } = findMinPair(D);
    const [wi, wj] = minPair;
    const li = labels[wi];
    const lj = labels[wj];
    const si = sizes[wi];
    const sj = sizes[wj];
    const ai = ages[wi];
    const aj = ages[wj];

    // گام انتخاب نزدیک‌ترین جفت خوشه
    frames.push({
      type: 'select',
      status: `انتخاب نزدیک‌ترین جفت: (${li}, ${lj}) با فاصله ${fmt(minVal)}`,
      labels: labels.slice(),
      D: cloneMat(D),
      sizes: sizes.slice(),
      ages: ages.slice(),
      minPair,
      ties,
      minVal,
      graph: buildGraph([li, lj], new Set(), null),
      mergeInfo: null,
    });

    clusterIdx += 1;
    const isFinal = labels.length === 2;
    const cName = isFinal ? 'R' : `C${clusterIdx}`;
    const newAge = minVal / 2;
    const wI = newAge - ai;
    const wJ = newAge - aj;
    const newSize = si + sj;

    knownNodes.set(cName, 'internal');
    const k1 = eKey(cName, li);
    const k2 = eKey(cName, lj);
    solidEdges.set(k1, { source: cName, target: li, weight: wI });
    solidEdges.set(k2, { source: cName, target: lj, weight: wJ });
    const newEdgeKeys = new Set([k1, k2]);

    // ساخت ماتریس کاهش‌یافته با میانگین وزن‌دار
    const remIdx = [];
    for (let idx = 0; idx < labels.length; idx++) {
      if (idx !== wi && idx !== wj) remIdx.push(idx);
    }

    const newLabels = [cName, ...remIdx.map((idx) => labels[idx])];
    const newSizes = [newSize, ...remIdx.map((idx) => sizes[idx])];
    const newAges = [newAge, ...remIdx.map((idx) => ages[idx])];
    const newD = Array.from({ length: newLabels.length }, () => Array(newLabels.length).fill(0));

    let sampleUpdate = null;
    for (let r = 0; r < remIdx.length; r++) {
      const k = remIdx[r];
      const dNewK = (D[wi][k] * si + D[wj][k] * sj) / (si + sj);
      newD[0][r + 1] = dNewK;
      newD[r + 1][0] = dNewK;
      if (r === 0) {
        sampleUpdate = {
          kLabel: labels[k],
          dik: D[wi][k],
          djk: D[wj][k],
          result: dNewK,
        };
      }
    }

    for (let r = 0; r < remIdx.length; r++) {
      for (let c = 0; c < remIdx.length; c++) {
        newD[r + 1][c + 1] = D[remIdx[r]][remIdx[c]];
      }
    }

    const nextMin = newLabels.length > 1 ? findMinPair(newD) : null;

    frames.push({
      type: isFinal ? 'final' : 'merge',
      status: isFinal
        ? `تکمیل درخت ریشه‌دار در ${cName} (Age = ${fmt(newAge)})`
        : `ادغام (${li}, ${lj}) ← ${cName} | Age = ${fmt(newAge)}`,
      labels: newLabels.slice(),
      D: cloneMat(newD),
      sizes: newSizes.slice(),
      ages: newAges.slice(),
      minPair: nextMin ? nextMin.minPair : null,
      ties: nextMin ? nextMin.ties : [],
      minVal: nextMin ? nextMin.minVal : null,
      graph: buildGraph(null, newEdgeKeys, cName),
      mergeInfo: {
        li,
        lj,
        cName,
        dij: minVal,
        si,
        sj,
        ai,
        aj,
        newAge,
        wI,
        wJ,
        newSize,
        sampleUpdate,
      },
    });

    labels = newLabels;
    sizes = newSizes;
    ages = newAges;
    D = newD;
  }

  return frames;
}

// =============================================================================
// ساخت متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, hoverPair = null) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  if (hoverPair && frame.D && frame.D.length > 1) {
    const { a, b } = hoverPair;
    const ai = frame.labels.indexOf(a);
    const bi = frame.labels.indexOf(b);
    if (ai !== -1 && bi !== -1 && ai !== bi) {
      const d = frame.D[ai][bi];
      const age = d / 2;
      const wA = age - frame.ages[ai];
      const wB = age - frame.ages[bi];
      return {
        title: `پیش‌نمایش ادغام (${a}, ${b}) (هاور زنده):`,
        html: `Age = D[${a},${b}]/2 = ${fmt(d)}/2 = <span class="text-emerald-400 font-bold">${fmt(age)}</span>  |  w(${a})=${fmt(wA)} , w(${b})=${fmt(wB)}  |  |C|=${frame.sizes[ai]}+${frame.sizes[bi]}=${frame.sizes[ai] + frame.sizes[bi]}`,
      };
    }
  }

  if ((frame.type === 'merge' || frame.type === 'final') && frame.mergeInfo) {
    const m = frame.mergeInfo;
    const line1 = `Age(${m.cName}) = ${fmt(m.dij)}/2 = <span class="text-emerald-400 font-bold">${fmt(m.newAge)}</span>  |  w(${m.cName},${m.li}) = ${fmt(m.newAge)}-${fmt(m.ai)} = <span class="text-emerald-400 font-bold">${fmt(m.wI)}</span>  |  w(${m.cName},${m.lj}) = <span class="text-emerald-400 font-bold">${fmt(m.wJ)}</span>`;
    const line2 = m.sampleUpdate
      ? `D(${m.cName},${m.sampleUpdate.kLabel}) = (${fmt(m.sampleUpdate.dik)}·${m.si} + ${fmt(m.sampleUpdate.djk)}·${m.sj}) / (${m.si}+${m.sj}) = <span class="text-amber-300 font-bold">${fmt(m.sampleUpdate.result)}</span>`
      : `درخت ریشه‌دار اولترامتریک با ریشه ${m.cName} و |${m.cName}|=${m.newSize} تکمیل شد.`;
    return {
      title: `ادغام خوشه‌ها (${m.li}, ${m.lj}) ← ${m.cName}:`,
      html: `<div>${line1}</div><div class="text-slate-400">${line2}</div>`,
    };
  }

  if (frame.minPair && frame.D.length > 1) {
    const [i, j] = frame.minPair;
    const li = frame.labels[i];
    const lj = frame.labels[j];
    return {
      title: 'کمترین فاصله در D (جفت بعدی برای ادغام):',
      html: `min D[${li},${lj}] = <span class="text-emerald-400 font-bold">${fmt(frame.minVal)}</span>  →  Age = ${fmt(frame.minVal / 2)}`,
    };
  }

  return { title: 'محاسبه‌ی زنده:', html: '—' };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const upgma = {
  meta: {
    id: 'upgma',
    name: 'آزمایشگاه UPGMA',
    shortName: 'UPGMA',
    chapter: 'فصل ۳ — فیلوژنی',
    badge: 'UP',
    description: 'خوشه‌بندی اولترامتریک سلسله‌مراتبی با میانگین وزن‌دار برای ساخت درخت ریشه‌دار.',
  },

  presets: {
    defaultId: 'mammal4',
    list: [
      { id: 'mammal4', label: 'پستانداران (۴ برگ)' },
      { id: 'book5', label: 'مثال کتاب (۵ برگ)' },
      { id: 'random', label: 'تصادفی' },
    ],
    leafBounds: { min: 3, max: 8 },
    getPreset(id, currentLeafCount = 4) {
      if (id === 'random') return generateUltrametricMatrix(currentLeafCount);
      const p = PRESET_DATA[id] ?? PRESET_DATA.mammal4;
      return { labels: p.labels.slice(), matrix: cloneMat(p.matrix) };
    },
    generateRandom: generateUltrametricMatrix,
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): بوم درخت D3.js -->
      <section
        data-slot="graph"
        class="relative w-full lg:w-[58%] h-[46vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden"
      ></section>

      <!-- ستون راست (~42%): ماتریس D، جدول Size/Age و نوار فرمول -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-3">
        <div class="space-y-3">
          <div data-slot="matrix-d"></div>
          <div data-slot="cluster-stats"></div>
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

    const clusterStatsView = new MatrixView({
      container: container.querySelector('[data-slot="cluster-stats"]'),
      id: 'stats',
      titleHtml: `ویژگی خوشه‌ها <span class="ltr-mono text-amber-400">Size / Age</span>`,
      dotColorClass: 'bg-amber-400',
      subtitleHtml: 'Age = D[i,j] / 2',
      editableHint: '',
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'محاسبه‌ی زنده (روی هر خانه از D هاور کنید):',
    });

    let currentPresetId = this.presets.defaultId;
    const initial = this.presets.getPreset(currentPresetId);
    let state = { labels: initial.labels, matrix: initial.matrix };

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
      eventBus.emit('highlight:pair', null);

      matrixDView.render({
        rowLabels: frame.labels,
        matrix: frame.D,
        summaryColumn: {
          label: '|C|',
          values: frame.sizes,
        },
        editable: isEditable,
        showActionButton: !isEditable,
        showEditableHint: isEditable,
        diagonalText: '0',
        winCells: frame.ties ?? [],
        symmetricWin: true,
        interactiveHover: !isEditable,
        format: fmt,
        emptyMessage: 'تنها یک ریشه باقی مانده است.',
        onEdit: (r, c, value) => {
          state.matrix[r][c] = value;
          state.matrix[c][r] = value;
          rebuild({ keepStep: true, resetPositions: false });
        },
      });

      clusterStatsView.render({
        rowLabels: ['|C|', 'Age'],
        colLabels: frame.labels,
        matrix: [frame.sizes, frame.ages],
        maskDiagonal: false,
        format: fmt,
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

    rebuild({ keepStep: false, resetPositions: true });

    return {
      loadPreset(presetId) {
        currentPresetId = presetId;
        const next = upgma.presets.getPreset(presetId, state.labels.length);
        state = { labels: next.labels, matrix: next.matrix };
        rebuild({ keepStep: false, resetPositions: true });
      },
      changeLeafCount(delta) {
        const { min, max } = upgma.presets.leafBounds;
        const nextCount = state.labels.length + delta;
        if (nextCount < min || nextCount > max) return;
        currentPresetId = 'random';
        const rnd = upgma.presets.generateRandom(nextCount);
        state = { labels: rnd.labels, matrix: rnd.matrix };
        rebuild({ keepStep: false, resetPositions: true });
      },
      destroy() {
        for (const unsub of unsubs) unsub();
        graphView.destroy();
        matrixDView.destroy();
        clusterStatsView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};