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
// مثال‌های پیش‌فرض کاملاً افزایشی (Additive) + مولد تصادفی
// =============================================================================
const PRESET_DATA = {
  book4: {
    id: 'book4',
    label: 'مثال کتاب (۴ برگ: i, j, k, l)',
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
    label: 'درخت افزایشی ۵ برگی',
    labels: ['A', 'B', 'C', 'D', 'E'],
    matrix: [
      [0, 8, 13, 12, 17],
      [8, 0, 15, 14, 19],
      [13, 15, 0, 11, 16],
      [12, 14, 11, 0, 9],
      [17, 19, 16, 9, 0],
    ],
  },
};

export function generateAdditiveMatrix(n) {
  const labels = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
  const adj = new Map();
  const addEdge = (u, v, w) => {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u).push({ to: v, w });
    adj.get(v).push({ to: u, w });
  };
  const randW = () => 2 + Math.floor(Math.random() * 10);

  const edges = [
    { u: labels[0], v: 't0', w: randW() },
    { u: labels[1], v: 't0', w: randW() },
    { u: labels[2], v: 't0', w: randW() },
  ];

  let intId = 1;
  for (let i = 3; i < n; i++) {
    const pick = Math.floor(Math.random() * edges.length);
    const old = edges.splice(pick, 1)[0];
    const mid = `t${intId++}`;
    const w1 = Math.max(2, Math.floor(old.w / 2));
    const w2 = Math.max(2, old.w - w1);
    edges.push({ u: old.u, v: mid, w: w1 });
    edges.push({ u: mid, v: old.v, w: w2 });
    edges.push({ u: mid, v: labels[i], w: randW() });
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
// ابزارهای کمکی گراف درختی برای AdditivePhylogeny
// =============================================================================
function findPath(adj, start, target) {
  const visited = new Set();
  const stack = [{ node: start, path: [{ node: start, edgeW: 0 }] }];

  while (stack.length > 0) {
    const { node, path } = stack.pop();
    if (node === target) return path;
    if (visited.has(node)) continue;
    visited.add(node);

    for (const edge of adj.get(node) || []) {
      if (!visited.has(edge.to)) {
        stack.push({ node: edge.to, path: [...path, { node: edge.to, edgeW: edge.w }] });
      }
    }
  }
  return [];
}

function buildGraphSnapshot(adj, leafSet, highlightNodes = [], newEdgeKeys = new Set(), newNodeId = null) {
  const nodes = [];
  for (const id of adj.keys()) {
    nodes.push({
      id,
      kind: leafSet.has(id) ? 'leaf' : 'internal',
      isWin: highlightNodes.includes(id),
      isNewInternal: id === newNodeId,
    });
  }

  const seen = new Set();
  const links = [];
  for (const [u, list] of adj.entries()) {
    for (const e of list) {
      const k = eKey(u, e.to);
      if (seen.has(k)) continue;
      seen.add(k);
      links.push({
        id: k,
        source: u,
        target: e.to,
        weight: e.w,
        dashed: false,
        isNew: newEdgeKeys.has(k),
        isWin: false,
      });
    }
  }

  return { nodes, links };
}

function computeLimbForLastLeaf(mat) {
  const n = mat.length;
  const last = n - 1;
  let best = Infinity;
  let bestI = 0;
  let bestK = 1;

  for (let i = 0; i < last; i++) {
    for (let k = i + 1; k < last; k++) {
      const val = (mat[i][last] + mat[k][last] - mat[i][k]) / 2;
      if (val < best - 1e-9) {
        best = val;
        bestI = i;
        bestK = k;
      }
    }
  }

  return { limb: best, i: bestI, k: bestK, last };
}

// =============================================================================
// موتور خالص بازگشتی AdditivePhylogeny
// =============================================================================
function computeFrames({ labels: initLabels, matrix: initMatrix }) {
  const frames = [];
  const leafSet = new Set(initLabels);
  let internalIdx = 0;

  // حالت اولیه (قابل ویرایش)
  const previewGraph = {
    nodes: initLabels.map((id) => ({ id, kind: 'leaf', isWin: false, isNewInternal: false })),
    links: [],
  };

  frames.push({
    type: 'init',
    status: 'گام آغازین: ماتریس فاصله افزایشی D (قابل ویرایش)',
    labels: initLabels.slice(),
    D: cloneMat(initMatrix),
    Dbald: null,
    secondaryTitle: 'ماتریس <span class="ltr-mono text-amber-400">D<sup>bald</sup></span>',
    secondarySubtitle: 'D[i,n] - LimbLength(n)',
    winCells: [],
    limbInfo: null,
    attachInfo: null,
    graph: previewGraph,
  });

  // لیست مراحل بازگشتی برای پیمایش رفت (کاهش) و برگشت (اتصال)
  const unwindStack = [];
  let curLabels = initLabels.slice();
  let curD = cloneMat(initMatrix);

  while (curLabels.length > 2) {
    const n = curLabels.length;
    const { limb, i, k, last } = computeLimbForLastLeaf(curD);
    const li = curLabels[i];
    const lk = curLabels[k];
    const ln = curLabels[last];

    const nonAdditive = limb < -1e-7;
    const safeLimb = Math.max(0, limb);

    // محاسبه D^bald با کم کردن LimbLength(n) از سطر و ستون آخر
    const Dbald = cloneMat(curD);
    for (let r = 0; r < n; r++) {
      if (r === last) continue;
      Dbald[r][last] = curD[r][last] - safeLimb;
      Dbald[last][r] = curD[last][r] - safeLimb;
    }

    const winCells = [
      [i, last],
      [k, last],
      [i, k],
    ];

    frames.push({
      type: 'limb',
      status: `یافتن LimbLength(${ln}) = ${fmt(safeLimb)} با سه‌تایی (${li}, ${lk}, ${ln})`,
      labels: curLabels.slice(),
      D: cloneMat(curD),
      Dbald: cloneMat(Dbald),
      secondaryTitle: `ماتریس <span class="ltr-mono text-amber-400">D<sup>bald</sup></span>`,
      secondarySubtitle: `−${fmt(safeLimb)} از سطر و ستون ${ln}`,
      winCells,
      limbInfo: {
        li,
        lk,
        ln,
        din: curD[i][last],
        dkn: curD[k][last],
        dik: curD[i][k],
        limb: safeLimb,
        nonAdditive,
      },
      attachInfo: null,
      graph: {
        nodes: curLabels.map((id) => ({
          id,
          kind: 'leaf',
          isWin: id === li || id === lk || id === ln,
          isNewInternal: false,
        })),
        links: [],
      },
    });

    const trimmedLabels = curLabels.slice(0, last);
    const trimmedD = curD.slice(0, last).map((row) => row.slice(0, last));

    unwindStack.push({
      li,
      lk,
      ln,
      limb: safeLimb,
      distX: Dbald[i][last],
      curLabels: curLabels.slice(),
      curD: cloneMat(curD),
      Dbald: cloneMat(Dbald),
      nonAdditive,
    });

    curLabels = trimmedLabels;
    curD = trimmedD;
  }

  // حالت پایه: n = 2
  const adj = new Map();
  const addEdge = (u, v, w) => {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u).push({ to: v, w });
    adj.get(v).push({ to: u, w });
  };
  const removeEdge = (u, v) => {
    adj.set(
      u,
      (adj.get(u) || []).filter((e) => e.to !== v)
    );
    adj.set(
      v,
      (adj.get(v) || []).filter((e) => e.to !== u)
    );
  };

  const b0 = curLabels[0];
  const b1 = curLabels[1];
  const bw = curD[0][1];
  addEdge(b0, b1, bw);

  frames.push({
    type: 'base',
    status: `حالت پایه (n=2): یال (${b0}, ${b1}) با وزن ${fmt(bw)}`,
    labels: curLabels.slice(),
    D: cloneMat(curD),
    Dbald: null,
    secondaryTitle: 'ماتریس <span class="ltr-mono text-amber-400">D<sup>trim</sup></span>',
    secondarySubtitle: 'پایه بازگشت (n=2)',
    winCells: [[0, 1]],
    limbInfo: null,
    attachInfo: { baseA: b0, baseB: b1, baseW: bw },
    graph: buildGraphSnapshot(adj, leafSet, [b0, b1], new Set([eKey(b0, b1)]), null),
  });

  // فاز بازگشت به بالا: اتصال تک‌تک برگ‌های حذف‌شده
  while (unwindStack.length > 0) {
    const rec = unwindStack.pop();
    const { li, lk, ln, limb, distX, curLabels: rLabels, curD: rD, Dbald, nonAdditive } = rec;
    const path = findPath(adj, li, lk);

    let acc = 0;
    let attachNode = li;
    let splitInfo = null;
    let newNodeId = null;
    const newEdgeKeys = new Set();

    // پیمایش مسیر i -> k برای یافتن نقطه دقیق x
    const clampedX = Math.max(0, distX);
    let found = false;

    for (let idx = 1; idx < path.length; idx++) {
      const prev = path[idx - 1].node;
      const curr = path[idx].node;
      const ew = path[idx].edgeW;

      if (Math.abs(acc + ew - clampedX) < 1e-7) {
        attachNode = curr;
        found = true;
        break;
      }

      if (acc + ew > clampedX + 1e-7) {
        // شکستن یال (prev, curr) و ایجاد گره داخلی x
        internalIdx += 1;
        attachNode = `x${internalIdx}`;
        newNodeId = attachNode;
        const w1 = clampedX - acc;
        const w2 = ew - w1;

        removeEdge(prev, curr);
        addEdge(prev, attachNode, w1);
        addEdge(attachNode, curr, w2);
        newEdgeKeys.add(eKey(prev, attachNode));
        newEdgeKeys.add(eKey(attachNode, curr));
        splitInfo = { prev, curr, w1, w2 };
        found = true;
        break;
      }

      acc += ew;
    }

    if (!found) {
      attachNode = path.length > 0 ? path[path.length - 1].node : li;
    }

    addEdge(attachNode, ln, limb);
    newEdgeKeys.add(eKey(attachNode, ln));

    const isFinal = unwindStack.length === 0;

    frames.push({
      type: isFinal ? 'final' : 'attach',
      status: isFinal
        ? `اتصال نهایی برگ ${ln} به ${attachNode} (وزن ${fmt(limb)})`
        : `اتصال ${ln} به ${attachNode} در فاصله ${fmt(distX)} از ${li}`,
      labels: rLabels,
      D: rD,
      Dbald,
      secondaryTitle: `ماتریس <span class="ltr-mono text-amber-400">D<sup>bald</sup></span>`,
      secondarySubtitle: `D_bald[${li},${ln}] = ${fmt(distX)}`,
      winCells: [
        [rLabels.indexOf(li), rLabels.indexOf(ln)],
        [rLabels.indexOf(lk), rLabels.indexOf(ln)],
      ],
      limbInfo: null,
      attachInfo: {
        li,
        lk,
        ln,
        limb,
        distX,
        attachNode,
        splitInfo,
        nonAdditive,
      },
      graph: buildGraphSnapshot(adj, leafSet, [ln], newEdgeKeys, newNodeId),
    });
  }

  return frames;
}

// =============================================================================
// متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, hoverPair = null) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  if (hoverPair && frame.D && frame.D.length >= 3) {
    const { a, b } = hoverPair;
    const ai = frame.labels.indexOf(a);
    const bi = frame.labels.indexOf(b);
    const last = frame.labels.length - 1;
    const ln = frame.labels[last];
    if (ai !== -1 && bi !== -1 && ai !== bi) {
      if (ai !== last && bi !== last) {
        const val = (frame.D[ai][last] + frame.D[bi][last] - frame.D[ai][bi]) / 2;
        return {
          title: `محاسبه‌ی سه‌تایی (${a}, ${b}, ${ln}) (هاور زنده):`,
          html: `(D[${a},${ln}] + D[${b},${ln}] - D[${a},${b}]) / 2 = (${fmt(frame.D[ai][last])} + ${fmt(frame.D[bi][last])} - ${fmt(frame.D[ai][bi])}) / 2 = <span class="text-emerald-400 font-bold">${fmt(val)}</span>`,
        };
      }
      return {
        title: `فاصله در ماتریس (${a}, ${b}):`,
        html: `D[${a},${b}] = <span class="text-cyan-300 font-bold">${fmt(frame.D[ai][bi])}</span>`,
      };
    }
  }

  if (frame.type === 'limb' && frame.limbInfo) {
    const l = frame.limbInfo;
    const warn = l.nonAdditive
      ? `<div class="text-rose-400 text-[11px]">هشدار: ماتریس افزایشی دقیق نیست؛ LimbLength به ۰ محدود شد.</div>`
      : '';
    return {
      title: `محاسبه‌ی LimbLength(${l.ln}):`,
      html: `<div>Limb(${l.ln}) = (${fmt(l.din)} + ${fmt(l.dkn)} - ${fmt(l.dik)}) / 2 = <span class="text-emerald-400 font-bold">${fmt(l.limb)}</span>  |  D<sup>bald</sup>[${l.li},${l.ln}] = ${fmt(l.din - l.limb)}</div>${warn}`,
    };
  }

  if (frame.type === 'base' && frame.attachInfo) {
    const a = frame.attachInfo;
    return {
      title: 'حالت پایه بازگشت (n = 2):',
      html: `Edge(${a.baseA}, ${a.baseB}) = <span class="text-emerald-400 font-bold">${fmt(a.baseW)}</span>`,
    };
  }

  if ((frame.type === 'attach' || frame.type === 'final') && frame.attachInfo) {
    const a = frame.attachInfo;
    const splitText = a.splitInfo
      ? `شکستن یال (${a.splitInfo.prev},${a.splitInfo.curr}) → (${a.splitInfo.prev},${a.attachNode})=${fmt(a.splitInfo.w1)}, (${a.attachNode},${a.splitInfo.curr})=${fmt(a.splitInfo.w2)}`
      : `اتصال مستقیم به گره موجود ${a.attachNode}`;
    return {
      title: `اتصال برگ ${a.ln} روی مسیر ${a.li} → ${a.lk}:`,
      html: `<div>x = D<sup>bald</sup>[${a.li},${a.ln}] = <span class="text-amber-300 font-bold">${fmt(a.distX)}</span>  |  Limb(${a.ln}) = <span class="text-emerald-400 font-bold">${fmt(a.limb)}</span></div><div class="text-slate-400">${splitText}</div>`,
    };
  }

  return {
    title: 'راهنما:',
    html: `LimbLength(n) = min<sub>i,k≠n</sub> (D[i,n] + D[k,n] - D[i,k]) / 2`,
  };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const additivePhylogeny = {
  meta: {
    id: 'additive-phylogeny',
    name: 'آزمایشگاه AdditivePhylogeny',
    shortName: 'AdditivePhylogeny',
    chapter: 'فصل ۳ — فیلوژنی',
    badge: 'AP',
    description: 'بازسازی بازگشتی درخت افزایشی دقیق با محاسبه LimbLength و D^bald.',
  },

  presets: {
    defaultId: 'book4',
    list: [
      { id: 'book4', label: 'مثال کتاب (۴ برگ)' },
      { id: 'tree5', label: 'درخت ۵ برگی' },
      { id: 'random', label: 'تصادفی' },
    ],
    leafBounds: { min: 3, max: 8 },
    getPreset(id, currentLeafCount = 4) {
      if (id === 'random') return generateAdditiveMatrix(currentLeafCount);
      const p = PRESET_DATA[id] ?? PRESET_DATA.book4;
      return { labels: p.labels.slice(), matrix: cloneMat(p.matrix) };
    },
    generateRandom: generateAdditiveMatrix,
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): بوم درخت D3.js -->
      <section
        data-slot="graph"
        class="relative w-full lg:w-[58%] h-[46vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden"
      ></section>

      <!-- ستون راست (~42%): ماتریس D، ماتریس D^bald و نوار فرمول -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-3">
        <div class="space-y-3">
          <div data-slot="matrix-d"></div>
          <div data-slot="matrix-bald"></div>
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

    const matrixBaldView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-bald"]'),
      id: 'Dbald',
      titleHtml: `ماتریس <span class="ltr-mono text-amber-400">D<sup>bald</sup></span>`,
      dotColorClass: 'bg-amber-400',
      subtitleHtml: 'D[i,n] - LimbLength(n)',
      editableHint: '',
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'محاسبه‌ی زنده:',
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
        editable: isEditable,
        showActionButton: !isEditable,
        showEditableHint: isEditable,
        diagonalText: '0',
        winCells: frame.winCells ?? [],
        symmetricWin: true,
        interactiveHover: !isEditable,
        format: fmt,
        onEdit: (r, c, value) => {
          state.matrix[r][c] = value;
          state.matrix[c][r] = value;
          rebuild({ keepStep: true, resetPositions: false });
        },
      });

      const baldSubEl = container.querySelector('[data-slot="matrix-bald"] [data-role="subtitle"]');
      if (baldSubEl) baldSubEl.textContent = frame.secondarySubtitle ?? '';

      matrixBaldView.render({
        rowLabels: frame.labels,
        matrix: frame.Dbald,
        diagonalText: '0',
        winCells: frame.winCells ?? [],
        symmetricWin: true,
        interactiveHover: Boolean(frame.Dbald),
        format: fmt,
        emptyMessage:
          frame.type === 'init'
            ? 'برای مشاهده‌ی محاسبه‌ی LimbLength و D^bald به گام بعدی بروید.'
            : 'در حالت پایه (n=2) نیازی به D^bald نیست.',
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
        const next = additivePhylogeny.presets.getPreset(presetId, state.labels.length);
        state = { labels: next.labels, matrix: next.matrix };
        rebuild({ keepStep: false, resetPositions: true });
      },
      changeLeafCount(delta) {
        const { min, max } = additivePhylogeny.presets.leafBounds;
        const nextCount = state.labels.length + delta;
        if (nextCount < min || nextCount > max) return;
        currentPresetId = 'random';
        const rnd = additivePhylogeny.presets.generateRandom(nextCount);
        state = { labels: rnd.labels, matrix: rnd.matrix };
        rebuild({ keepStep: false, resetPositions: true });
      },
      destroy() {
        for (const unsub of unsubs) unsub();
        graphView.destroy();
        matrixDView.destroy();
        matrixBaldView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};