import { GraphView } from '../../visualizers/GraphView.js';
import { MatrixView } from '../../visualizers/MatrixView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// الفبا، درخت ریشه‌دار دودویی ۴برگی و ماتریس‌های هزینه پیش‌فرض
// =============================================================================
const ALPHABET = ['A', 'C', 'G', 'T'];

const HAMMING_COST = [
  [0, 1, 1, 1],
  [1, 0, 1, 1],
  [1, 1, 0, 1],
  [1, 1, 1, 0],
];

// هزینه Transition (A↔G, C↔T) = 1 و Transversion = 3
const TITV_COST = [
  [0, 3, 1, 3],
  [3, 0, 3, 1],
  [1, 3, 0, 3],
  [3, 1, 3, 0],
];

const cloneMat = (m) => m.map((r) => r.slice());
const eKey = (u, v) => (u < v ? `${u}--${v}` : `${v}--${u}`);
const fmtScore = (val) => {
  if (val === null || val === undefined) return '—';
  if (val === Infinity) return '∞';
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

const NODE_ORDER = ['L1', 'L2', 'L3', 'L4', 'v1', 'v2', 'R'];
const INTERNAL_POST_ORDER = ['v1', 'v2', 'R'];
const INTERNAL_PRE_ORDER = ['R', 'v1', 'v2'];

const TREE_EDGES = [
  ['R', 'v1'],
  ['R', 'v2'],
  ['v1', 'L1'],
  ['v1', 'L2'],
  ['v2', 'L3'],
  ['v2', 'L4'],
];

const CHILDREN = {
  v1: ['L1', 'L2'],
  v2: ['L3', 'L4'],
  R: ['v1', 'v2'],
};

const PRESET_DATA = {
  hamming4: {
    id: 'hamming4',
    label: 'همینگ ۴ برگی (A, C, A, G)',
    leaves: { L1: 'A', L2: 'C', L3: 'A', L4: 'G' },
    cost: HAMMING_COST,
  },
  titv4: {
    id: 'titv4',
    label: 'وزن‌دار Ti/Tv (A, C, A, G)',
    leaves: { L1: 'A', L2: 'C', L3: 'A', L4: 'G' },
    cost: TITV_COST,
  },
  titv4b: {
    id: 'titv4b',
    label: 'وزن‌دار Ti/Tv (T, C, A, G)',
    leaves: { L1: 'T', L2: 'C', L3: 'A', L4: 'G' },
    cost: TITV_COST,
  },
};

// =============================================================================
// موتور خالص برنامه‌نویسی پویای سنکوف (Sankoff DP)
// =============================================================================
function computeFrames({ leaves, cost }) {
  const frames = [];
  const scores = {}; // nodeId -> [sA, sC, sG, sT]
  const details = {}; // nodeId -> [{ leftIdx, leftVal, rightIdx, rightVal, total }]
  const assigned = { ...leaves }; // nodeId -> char

  // مقداردهی برگ‌ها
  for (const [leaf, ch] of Object.entries(leaves)) {
    scores[leaf] = ALPHABET.map((letter) => (letter === ch ? 0 : Infinity));
  }
  for (const v of INTERNAL_POST_ORDER) {
    scores[v] = [null, null, null, null];
  }

  const cloneScoresMatrix = () =>
    ALPHABET.map((_, k) => NODE_ORDER.map((nodeId) => scores[nodeId][k]));

  const snapshotDetails = () => {
    const out = {};
    for (const v of Object.keys(details)) {
      out[v] = details[v].map((d) => ({ ...d }));
    }
    return out;
  };

  const buildGraph = (activeNode = null, newEdgeKeys = new Set(), revealEdgeWeights = false) => {
    const nodes = NODE_ORDER.map((id) => ({
      id,
      kind: id in leaves ? 'leaf' : 'internal',
      isWin: id === activeNode,
      isNewInternal: assigned[id] && !(id in leaves) && id === activeNode,
    }));

    const links = TREE_EDGES.map(([u, v]) => {
      const k = eKey(u, v);
      const hasBoth = Boolean(assigned[u]) && Boolean(assigned[v]);
      const edgeCost =
        revealEdgeWeights && hasBoth
          ? cost[ALPHABET.indexOf(assigned[u])][ALPHABET.indexOf(assigned[v])]
          : null;
      return {
        id: k,
        source: u,
        target: v,
        weight: edgeCost,
        dashed: false,
        isNew: newEdgeKeys.has(k),
        isWin: edgeCost !== null && edgeCost > 0,
      };
    });

    return { nodes, links };
  };

  const collectWinCells = () => {
    const cells = [];
    for (let c = 0; c < NODE_ORDER.length; c++) {
      const nodeId = NODE_ORDER[c];
      const arr = scores[nodeId];
      if (arr.some((v) => v === null)) continue;
      const minVal = Math.min(...arr);
      arr.forEach((v, r) => {
        if (v === minVal) cells.push([r, c]);
      });
    }
    return cells;
  };

  // گام ۰: حالت آغازین + ماتریس هزینه قابل ویرایش
  frames.push({
    type: 'init',
    status: 'گام آغازین: مقداردهی برگ‌ها و ماتریس هزینه δ (قابل ویرایش)',
    assigned: { ...assigned },
    dpMatrix: cloneScoresMatrix(),
    cost: cloneMat(cost),
    details: snapshotDetails(),
    activeNode: null,
    winCells: collectWinCells(),
    totalScore: null,
    graph: buildGraph(null, new Set(), false),
  });

  // فاز پایین‌به‌بالا (Post-order DP)
  for (const v of INTERNAL_POST_ORDER) {
    const [leftId, rightId] = CHILDREN[v];
    const rowScores = [];
    const nodeDetails = [];

    for (let k = 0; k < ALPHABET.length; k++) {
      let bestL = Infinity;
      let bestLi = 0;
      let bestR = Infinity;
      let bestRi = 0;

      for (let i = 0; i < ALPHABET.length; i++) {
        const candL = scores[leftId][i] + cost[i][k];
        if (candL < bestL) {
          bestL = candL;
          bestLi = i;
        }
        const candR = scores[rightId][i] + cost[i][k];
        if (candR < bestR) {
          bestR = candR;
          bestRi = i;
        }
      }

      rowScores.push(bestL + bestR);
      nodeDetails.push({
        leftId,
        rightId,
        leftChar: ALPHABET[bestLi],
        leftScore: scores[leftId][bestLi],
        leftCost: cost[bestLi][k],
        leftTotal: bestL,
        rightChar: ALPHABET[bestRi],
        rightScore: scores[rightId][bestRi],
        rightCost: cost[bestRi][k],
        rightTotal: bestR,
        total: bestL + bestR,
        letter: ALPHABET[k],
      });
    }

    scores[v] = rowScores;
    details[v] = nodeDetails;
    const minVal = Math.min(...rowScores);
    const bestChar = ALPHABET[rowScores.indexOf(minVal)];

    frames.push({
      type: 'dp',
      status: `محاسبه DP در گره ${v} (کمترین هزینه: ${fmtScore(minVal)} برای ${bestChar})`,
      assigned: { ...assigned },
      dpMatrix: cloneScoresMatrix(),
      cost: cloneMat(cost),
      details: snapshotDetails(),
      activeNode: v,
      activeBestChar: bestChar,
      winCells: collectWinCells(),
      totalScore: v === 'R' ? minVal : null,
      graph: buildGraph(v, new Set(), false),
    });
  }

  // فاز بالابه‌پایین (Traceback)
  const rootMin = Math.min(...scores.R);
  const rootCharIdx = scores.R.indexOf(rootMin);

  for (const v of INTERNAL_PRE_ORDER) {
    let chosenIdx = rootCharIdx;
    const newEdges = new Set();

    if (v === 'R') {
      assigned.R = ALPHABET[rootCharIdx];
    } else {
      const parentId = 'R';
      const parentIdx = ALPHABET.indexOf(assigned[parentId]);
      const side = CHILDREN[parentId][0] === v ? 'left' : 'right';
      const pickChar =
        side === 'left'
          ? details[parentId][parentIdx].leftChar
          : details[parentId][parentIdx].rightChar;
      chosenIdx = ALPHABET.indexOf(pickChar);
      assigned[v] = pickChar;
      newEdges.add(eKey(parentId, v));
    }

    const isFinal = v === INTERNAL_PRE_ORDER[INTERNAL_PRE_ORDER.length - 1];
    const [lc, rc] = CHILDREN[v];
    if (v !== 'R') {
      newEdges.add(eKey(v, lc));
      newEdges.add(eKey(v, rc));
    }

    frames.push({
      type: isFinal ? 'final' : 'trace',
      status: isFinal
        ? `پایان ردیابی: امتیاز بهینه Parsimony = ${fmtScore(rootMin)}`
        : `ردیابی (Traceback): تخصیص حرف ${assigned[v]} به گره ${v}`,
      assigned: { ...assigned },
      dpMatrix: cloneScoresMatrix(),
      cost: cloneMat(cost),
      details: snapshotDetails(),
      activeNode: v,
      activeBestChar: ALPHABET[chosenIdx],
      winCells: collectWinCells(),
      totalScore: rootMin,
      graph: buildGraph(v, newEdges, true),
    });
  }

  return frames;
}

// =============================================================================
// حاشیه‌نویسی برچسب حرف‌ها روی گره‌های GraphView بدون تغییر GraphView.js
// =============================================================================
function annotateTreeNodes(graphContainer, assigned) {
  graphContainer.querySelectorAll('g.d3-node').forEach((g) => {
    const id = g.dataset.id;
    const textEl = g.querySelector('text');
    if (!textEl || !id) return;
    const ch = assigned?.[id];
    textEl.textContent = ch ? `${id}:${ch}` : id;
    textEl.setAttribute('font-size', ch ? '10.5' : '12');
  });
}

// =============================================================================
// متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, hoverPair = null) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  // هاور روی یکی از خانه‌های جدول DP: (a = letter, b = nodeId)
  if (hoverPair && hoverPair.sourceId === 'dp') {
    const nodeId = hoverPair.b;
    const k = ALPHABET.indexOf(hoverPair.a);
    const det = frame.details?.[nodeId]?.[k];
    if (det) {
      return {
        title: `محاسبه‌ی s_${det.letter}(${nodeId}) (هاور زنده):`,
        html: `s<sub>${det.letter}</sub>(${nodeId}) = [s<sub>${det.leftChar}</sub>(${det.leftId}):${fmtScore(det.leftScore)} + δ(${det.leftChar},${det.letter}):${fmtScore(det.leftCost)}] + [s<sub>${det.rightChar}</sub>(${det.rightId}):${fmtScore(det.rightScore)} + δ(${det.rightChar},${det.letter}):${fmtScore(det.rightCost)}] = <span class="text-emerald-400 font-bold">${fmtScore(det.total)}</span>`,
      };
    }
    if (nodeId in frame.assigned && k !== -1) {
      const obs = frame.assigned[nodeId];
      const val = obs === hoverPair.a ? 0 : '∞';
      return {
        title: `مقدار پایه برگ ${nodeId}:`,
        html: `s<sub>${hoverPair.a}</sub>(${nodeId}) = <span class="text-cyan-300 font-bold">${val}</span>  (حرف مشاهده‌شده: ${obs})`,
      };
    }
  }

  // هاور روی ماتریس هزینه δ
  if (hoverPair && hoverPair.sourceId === 'cost') {
    const r = ALPHABET.indexOf(hoverPair.a);
    const c = ALPHABET.indexOf(hoverPair.b);
    if (r !== -1 && c !== -1) {
      return {
        title: `هزینه جایگزینی δ(${hoverPair.a}, ${hoverPair.b}):`,
        html: `δ(${hoverPair.a}, ${hoverPair.b}) = <span class="text-amber-300 font-bold">${fmtScore(frame.cost[r][c])}</span>`,
      };
    }
  }

  // نمایش فرمول پیش‌فرض برای گره فعال در گام DP
  if (frame.type === 'dp' && frame.activeNode && frame.details[frame.activeNode]) {
    const k = ALPHABET.indexOf(frame.activeBestChar);
    const det = frame.details[frame.activeNode][k];
    if (det) {
      return {
        title: `کمترین امتیاز DP در گره ${frame.activeNode}:`,
        html: `s<sub>${det.letter}</sub>(${frame.activeNode}) = (${fmtScore(det.leftScore)}+${fmtScore(det.leftCost)}) + (${fmtScore(det.rightScore)}+${fmtScore(det.rightCost)}) = <span class="text-emerald-400 font-bold">${fmtScore(det.total)}</span>`,
      };
    }
  }

  if (frame.type === 'trace' || frame.type === 'final') {
    return {
      title:
        frame.type === 'final'
          ? 'امتیاز بهینه Small Parsimony:'
          : `ردیابی (Traceback) گره ${frame.activeNode}:`,
      html: `Optimal(${frame.activeNode}) = <span class="text-emerald-400 font-bold">${frame.assigned[frame.activeNode]}</span>  |  Total Root Parsimony Score = <span class="text-amber-300 font-bold">${fmtScore(frame.totalScore)}</span>`,
    };
  }

  return {
    title: 'رابطه‌ی بازگشتی سنکوف:',
    html: 's<sub>k</sub>(v) = min<sub>i</sub>[s<sub>i</sub>(left) + δ(i,k)] + min<sub>j</sub>[s<sub>j</sub>(right) + δ(j,k)]',
  };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const sankoff = {
  meta: {
    id: 'sankoff',
    name: 'آزمایشگاه Sankoff (Small Parsimony)',
    shortName: 'Sankoff DP',
    chapter: 'فصل ۳ — فیلوژنی',
    badge: 'SK',
    description: 'مسئله Small Parsimony وزن‌دار با برنامه‌نویسی پویای پایین‌به‌بالا و ردیابی بالابه‌پایین.',
  },

  presets: {
    defaultId: 'hamming4',
    list: [
      { id: 'hamming4', label: 'همینگ ۴ برگی (A,C,A,G)' },
      { id: 'titv4', label: 'وزن‌دار Ti/Tv (A,C,A,G)' },
      { id: 'titv4b', label: 'وزن‌دار Ti/Tv (T,C,A,G)' },
    ],
    // بدون leafBounds تا دکمه‌های − برگ / + برگ در نوار ابزار پنهان شوند
    getPreset(id) {
      const p = PRESET_DATA[id] ?? PRESET_DATA.hamming4;
      return { leaves: { ...p.leaves }, cost: cloneMat(p.cost) };
    },
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): بوم درخت D3.js -->
      <section
        data-slot="graph"
        class="relative w-full lg:w-[58%] h-[46vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden"
      ></section>

      <!-- ستون راست (~42%): جدول DP، ماتریس هزینه δ و نوار فرمول -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-3">
        <div class="space-y-3">
          <div data-slot="matrix-dp"></div>
          <div data-slot="matrix-cost"></div>
        </div>
        <div data-slot="formula-bar"></div>
      </section>
    `;

    const graphSlot = container.querySelector('[data-slot="graph"]');
    const graphView = new GraphView({
      container: graphSlot,
      eventBus,
      format: fmtScore,
    });

    const dpView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-dp"]'),
      id: 'dp',
      titleHtml: `جدول امتیاز <span class="ltr-mono text-emerald-400">s<sub>k</sub>(v)</span>`,
      dotColorClass: 'bg-emerald-400',
      subtitleHtml: 'روی خانه‌ها هاور کنید',
      editableHint: '',
      eventBus,
    });

    const costView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-cost"]'),
      id: 'cost',
      titleHtml: `ماتریس هزینه <span class="ltr-mono text-amber-400">δ(i, j)</span>`,
      dotColorClass: 'bg-amber-400',
      editableHint: 'قابل ویرایش مستقیم',
      actionButtonLabel: 'ویرایش ورودی',
      onActionClick: () => {
        player.pause();
        player.goTo(0);
      },
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'رابطه‌ی بازگشتی سنکوف:',
    });

    let currentPresetId = this.presets.defaultId;
    const initial = this.presets.getPreset(currentPresetId);
    let state = { leaves: initial.leaves, cost: initial.cost };

    const rebuild = ({ keepStep = false, resetPositions = false } = {}) => {
      const frames = computeFrames(state);
      player.setFrames(frames, { keepStep, meta: { resetPositions } });
      onToolbarSync?.({ presetId: currentPresetId });
    };

    const renderFrame = (frame, step, resetPositions = false) => {
      if (!frame) return;
      const isEditable = step === 0;
      eventBus.emit('highlight:pair', null);

      dpView.render({
        rowLabels: ALPHABET,
        colLabels: NODE_ORDER,
        matrix: frame.dpMatrix,
        maskDiagonal: false,
        winCells: frame.winCells ?? [],
        symmetricWin: false,
        interactiveHover: true,
        format: fmtScore,
      });

      costView.render({
        rowLabels: ALPHABET,
        colLabels: ALPHABET,
        matrix: frame.cost,
        editable: isEditable,
        showActionButton: !isEditable,
        showEditableHint: isEditable,
        diagonalText: '0',
        interactiveHover: !isEditable,
        format: fmtScore,
        onEdit: (r, c, value) => {
          state.cost[r][c] = value;
          state.cost[c][r] = value;
          rebuild({ keepStep: true, resetPositions: false });
        },
      });

      eventBus.emit('formula:update', buildFormulaPayload(frame, null));
      graphView.render(frame.graph, { status: frame.status, resetPositions });
      annotateTreeNodes(graphSlot, frame.assigned);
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
        const next = sankoff.presets.getPreset(presetId);
        state = { leaves: next.leaves, cost: next.cost };
        rebuild({ keepStep: false, resetPositions: true });
      },
      destroy() {
        for (const unsub of unsubs) unsub();
        graphView.destroy();
        dpView.destroy();
        costView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};