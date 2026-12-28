import { MatrixView } from '../../visualizers/MatrixView.js';
import { SequenceView } from '../../visualizers/SequenceView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// مثال‌های پیش‌فرض و ابزارهای کمکی محلی
// =============================================================================
const DIR_ARROW = {
  diag: '↖',
  up: '↑',
  left: '←',
  zero: '•',
  '': '',
};

const PRESET_DATA = {
  local_dna: {
    id: 'local_dna',
    label: 'مثال کتاب (TGTTACGG / GGTTGACTA)',
    seqA: 'TGTTACGG',
    seqB: 'GGTTGACTA',
    match: 3,
    mismatch: -3,
    gap: -2,
  },
  motif_pair: {
    id: 'motif_pair',
    label: 'زیرتوالی مشترک (ACGTTAGCT / CCGTACGTA)',
    seqA: 'ACGTTAGCT',
    seqB: 'CCGTACGTA',
    match: 2,
    mismatch: -1,
    gap: -2,
  },
  protein: {
    id: 'protein',
    label: 'پروتئین (HEAGAW / PAWHEA)',
    seqA: 'HEAGAW',
    seqB: 'PAWHEA',
    match: 2,
    mismatch: -1,
    gap: -2,
  },
};

function sanitizeSeq(raw, fallback = 'ACGT') {
  const clean = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 10);
  return clean.length >= 1 ? clean : fallback;
}

function generateRandomLocalPair() {
  const alphabet = 'ACGT';
  const randStr = (len) =>
    Array.from({ length: len }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  const motif = randStr(3 + Math.floor(Math.random() * 2));
  return {
    seqA: `${randStr(2)}${motif}${randStr(1)}`.slice(0, 8),
    seqB: `${randStr(1)}${motif}${randStr(2)}`.slice(0, 8),
    match: 2,
    mismatch: -1,
    gap: -2,
  };
}

const cloneMat = (m) => m.map((r) => r.slice());
const fmtInt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : String(v));

// =============================================================================
// موتور خالص الگوریتم Smith-Waterman (Local Alignment DP)
// =============================================================================
function computeFrames({ seqA, seqB, match, mismatch, gap }) {
  const a = sanitizeSeq(seqA);
  const b = sanitizeSeq(seqB);
  const m = a.length;
  const n = b.length;

  const rowLabels = ['ε', ...a.split('')];
  const colLabels = ['ε', ...b.split('')];

  const H = Array.from({ length: m + 1 }, () => Array(n + 1).fill(null));
  const dirs = Array.from({ length: m + 1 }, () => Array(n + 1).fill(''));
  const cellMeta = Array.from({ length: m + 1 }, () => Array(n + 1).fill(null));

  const frames = [];

  // مقداردهی سطر و ستون اول با صفر
  for (let i = 0; i <= m; i++) H[i][0] = 0;
  for (let j = 0; j <= n; j++) H[0][j] = 0;

  frames.push({
    type: 'init',
    status: 'گام آغازین: مقداردهی صفر در سطر و ستون اول (محدود به ۰)',
    seqA: a,
    seqB: b,
    rowLabels,
    colLabels,
    matrix: cloneMat(H),
    dirs: cloneMat(dirs),
    cellMeta: cloneMat(cellMeta),
    activeCell: null,
    maxCell: [0, 0],
    maxScore: 0,
    tracebackCells: [],
    alignedA: '',
    alignedB: '',
    origIdxA: [],
    origIdxB: [],
    finalScore: null,
    params: { match, mismatch, gap },
  });

  let maxScore = 0;
  let maxCell = [0, 0];

  // فاز پر کردن جدول (Fill) با clamp در ۰
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const chA = a[i - 1];
      const chB = b[j - 1];
      const isMatch = chA === chB;
      const subScore = isMatch ? match : mismatch;

      const diag = H[i - 1][j - 1] + subScore;
      const up = H[i - 1][j] + gap;
      const left = H[i][j - 1] + gap;

      const best = Math.max(0, diag, up, left);
      let winDir = 'zero';
      let winPred = null;

      if (best === 0) {
        winDir = 'zero';
        winPred = null;
      } else if (diag >= up && diag >= left) {
        winDir = 'diag';
        winPred = [i - 1, j - 1];
      } else if (up >= left) {
        winDir = 'up';
        winPred = [i - 1, j];
      } else {
        winDir = 'left';
        winPred = [i, j - 1];
      }

      H[i][j] = best;
      dirs[i][j] = winDir;
      cellMeta[i][j] = {
        chA,
        chB,
        isMatch,
        subScore,
        gap,
        diagBase: H[i - 1][j - 1],
        upBase: H[i - 1][j],
        leftBase: H[i][j - 1],
        diag,
        up,
        left,
        winDir,
        winPred,
        score: best,
      };

      if (best > maxScore) {
        maxScore = best;
        maxCell = [i, j];
      }

      frames.push({
        type: 'fill',
        status: `پر کردن H(${i}, ${j}) برای (${chA}, ${chB}) ← ${best}${winDir === 'zero' ? ' (صفر)' : ` ${DIR_ARROW[winDir]}`}`,
        seqA: a,
        seqB: b,
        rowLabels,
        colLabels,
        matrix: cloneMat(H),
        dirs: cloneMat(dirs),
        cellMeta: cloneMat(cellMeta),
        activeCell: [i, j],
        maxCell: maxCell.slice(),
        maxScore,
        tracebackCells: [],
        alignedA: '',
        alignedB: '',
        origIdxA: [],
        origIdxB: [],
        finalScore: null,
        params: { match, mismatch, gap },
      });
    }
  }

  // فاز ردیابی معکوس از سلول بیشینه سراسری تا رسیدن به ۰
  let [r, c] = maxCell;
  const pathCells = maxScore > 0 ? [[r, c]] : [];
  const alignedA = [];
  const alignedB = [];
  const origIdxA = [];
  const origIdxB = [];

  if (maxScore === 0) {
    frames.push({
      type: 'final',
      status: 'پایان هم‌ترازی محلی — امتیاز بیشینه ۰ (بدون ناحیه مشترک مثبت)',
      seqA: a,
      seqB: b,
      rowLabels,
      colLabels,
      matrix: cloneMat(H),
      dirs: cloneMat(dirs),
      cellMeta: cloneMat(cellMeta),
      activeCell: maxCell.slice(),
      maxCell: maxCell.slice(),
      maxScore: 0,
      tracebackCells: [],
      alignedA: '',
      alignedB: '',
      origIdxA: [],
      origIdxB: [],
      finalScore: 0,
      params: { match, mismatch, gap },
    });
  } else {
    // فریم شروع ردیابی روی ماکزیمم سراسری
    frames.push({
      type: 'traceback',
      status: `شروع ردیابی محلی از بیشینه سراسری H(${r}, ${c}) = ${maxScore}`,
      seqA: a,
      seqB: b,
      rowLabels,
      colLabels,
      matrix: cloneMat(H),
      dirs: cloneMat(dirs),
      cellMeta: cloneMat(cellMeta),
      activeCell: [r, c],
      maxCell: maxCell.slice(),
      maxScore,
      tracebackCells: pathCells.map((p) => p.slice()),
      alignedA: '',
      alignedB: '',
      origIdxA: [],
      origIdxB: [],
      finalScore: maxScore,
      params: { match, mismatch, gap },
    });

    while (r > 0 && c > 0 && H[r][c] > 0) {
      const dir = dirs[r][c];
      if (dir === 'diag') {
        alignedA.unshift(a[r - 1]);
        alignedB.unshift(b[c - 1]);
        origIdxA.unshift(r - 1);
        origIdxB.unshift(c - 1);
        r -= 1;
        c -= 1;
      } else if (dir === 'up') {
        alignedA.unshift(a[r - 1]);
        alignedB.unshift('-');
        origIdxA.unshift(r - 1);
        origIdxB.unshift(-1);
        r -= 1;
      } else if (dir === 'left') {
        alignedA.unshift('-');
        alignedB.unshift(b[c - 1]);
        origIdxA.unshift(-1);
        origIdxB.unshift(c - 1);
        c -= 1;
      } else {
        break;
      }

      const stopped = r === 0 || c === 0 || H[r][c] === 0;
      if (!stopped) pathCells.push([r, c]);

      frames.push({
        type: stopped ? 'final' : 'traceback',
        status: stopped
          ? `توقف در ۰ — پایان هم‌ترازی محلی (امتیاز: ${maxScore})`
          : `ردیابی محلی (${DIR_ARROW[dir]}) تا سلول (${r}, ${c})`,
        seqA: a,
        seqB: b,
        rowLabels,
        colLabels,
        matrix: cloneMat(H),
        dirs: cloneMat(dirs),
        cellMeta: cloneMat(cellMeta),
        activeCell: [r, c],
        maxCell: maxCell.slice(),
        maxScore,
        tracebackCells: pathCells.map((p) => p.slice()),
        alignedA: alignedA.join(''),
        alignedB: alignedB.join(''),
        origIdxA: origIdxA.slice(),
        origIdxB: origIdxB.slice(),
        finalScore: maxScore,
        params: { match, mismatch, gap },
      });
    }
  }

  return frames;
}

// =============================================================================
// حاشیه‌نویسی فلش‌ها و هایلایت دقیق همسایه‌ها در جدول DP
// =============================================================================
function decorateDpMatrix(container, frame, hoverCell = null) {
  container.querySelectorAll('.cross-hl').forEach((el) => el.classList.remove('cross-hl'));
  container.querySelectorAll('.cross-hl-head').forEach((el) => el.classList.remove('cross-hl-head'));
  container.querySelectorAll('.dp-dec').forEach((el) => {
    el.classList.remove(
      'dp-dec',
      'ring-2',
      'ring-sky-400',
      'ring-amber-400',
      'ring-indigo-400',
      'bg-sky-500/25',
      'bg-amber-500/20',
      'bg-indigo-500/20',
      'text-sky-100',
      'text-amber-200'
    );
  });

  container.querySelectorAll('td[data-cell]').forEach((td) => {
    const [r, c] = td.dataset.cell.split(',').map(Number);
    const val = frame.matrix[r]?.[c];
    const dir = frame.dirs[r]?.[c] ?? '';
    const arrow = DIR_ARROW[dir];
    if (val !== null && val !== undefined && arrow && dir !== 'zero') {
      td.innerHTML = `<span class="inline-flex items-center justify-center gap-0.5"><span class="text-[9.5px] opacity-65 leading-none">${arrow}</span><span>${val}</span></span>`;
    }
  });

  const target = hoverCell ?? frame.activeCell;
  if (!target) return;
  const [tr, tc] = target;
  const meta = frame.cellMeta[tr]?.[tc];

  const rowTh = container.querySelectorAll('tbody tr')[tr]?.querySelector('th');
  const colTh = container.querySelectorAll('thead th')[tc + 1];
  if (rowTh) rowTh.classList.add('cross-hl-head');
  if (colTh) colTh.classList.add('cross-hl-head');

  if (tr >= 1 && tc >= 1 && meta) {
    const preds = [
      [tr - 1, tc - 1],
      [tr - 1, tc],
      [tr, tc - 1],
    ];
    for (const [pr, pc] of preds) {
      const pTd = container.querySelector(`td[data-cell="${pr},${pc}"]`);
      if (!pTd) continue;
      const isWin = meta.winPred && meta.winPred[0] === pr && meta.winPred[1] === pc;
      pTd.classList.add(
        'dp-dec',
        'ring-2',
        isWin ? 'ring-amber-400' : 'ring-indigo-400',
        isWin ? 'bg-amber-500/20' : 'bg-indigo-500/20',
        isWin ? 'text-amber-200' : 'text-sky-100'
      );
    }
  }

  const activeTd = container.querySelector(`td[data-cell="${tr},${tc}"]`);
  if (activeTd) {
    activeTd.classList.add('dp-dec', 'ring-2', 'ring-sky-400', 'bg-sky-500/25', 'text-sky-100');
  }
}

// =============================================================================
// ساخت متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, hoverCell = null) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  const target = hoverCell ?? frame.activeCell;
  if (target) {
    const [r, c] = target;
    const meta = frame.cellMeta[r]?.[c];
    if (meta) {
      const zMark = meta.winDir === 'zero' ? 'text-emerald-400 font-bold' : 'text-slate-400';
      const dMark = meta.winDir === 'diag' ? 'text-emerald-400 font-bold' : 'text-slate-300';
      const uMark = meta.winDir === 'up' ? 'text-emerald-400 font-bold' : 'text-slate-300';
      const lMark = meta.winDir === 'left' ? 'text-emerald-400 font-bold' : 'text-slate-300';
      const sLabel = meta.isMatch ? 'match' : 'mismatch';
      return {
        title: `${hoverCell ? 'هاور زنده' : 'محاسبه‌ی'} H(${r}, ${c}) برای (${meta.chA}, ${meta.chB}):`,
        html: `H(${r},${c}) = max{ <span class="${zMark}">0</span> , <span class="${dMark}">↖ ${meta.diagBase}+(${meta.subScore})=${meta.diag}</span> , <span class="${uMark}">↑ ${meta.upBase}+(${meta.gap})=${meta.up}</span> , <span class="${lMark}">← ${meta.leftBase}+(${meta.gap})=${meta.left}</span> } = <span class="text-emerald-400 font-bold">${meta.score}</span> <span class="text-slate-500">[${sLabel}]</span>`,
      };
    }
    if (r === 0 || c === 0) {
      return {
        title: `مقدار پایه مرزی H(${r}, ${c}):`,
        html: `H(${r},${c}) = <span class="text-amber-300 font-bold">0</span>`,
      };
    }
  }

  return {
    title: 'رابطه‌ی بازگشتی Smith-Waterman:',
    html: 'H(i,j) = max{ 0, H(i-1,j-1)+s(aᵢ,bⱼ), H(i-1,j)+g, H(i,j-1)+g }',
  };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const smithWaterman = {
  meta: {
    id: 'smith-waterman',
    name: 'آزمایشگاه Smith-Waterman',
    shortName: 'Smith-Waterman',
    chapter: 'فصل ۲ — هم‌ترازی',
    badge: 'SW',
    description: 'هم‌ترازی محلی جفت‌توالی با محدودسازی به صفر و ردیابی از بیشینه سراسری.',
  },

  presets: {
    defaultId: 'local_dna',
    list: [
      { id: 'local_dna', label: 'مثال کتاب (TGTTACGG / GGTTGACTA)' },
      { id: 'motif_pair', label: 'زیرتوالی مشترک (ACGTTAGCT / CCGTACGTA)' },
      { id: 'protein', label: 'پروتئین (HEAGAW / PAWHEA)' },
      { id: 'random', label: 'تصادفی' },
    ],
    getPreset(id) {
      if (id === 'random') return generateRandomLocalPair();
      const p = PRESET_DATA[id] ?? PRESET_DATA.local_dna;
      return {
        seqA: p.seqA,
        seqB: p.seqB,
        match: p.match,
        mismatch: p.mismatch,
        gap: p.gap,
      };
    },
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): جدول DP اصلی -->
      <section class="relative w-full lg:w-[58%] h-[48vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-auto p-3 sm:p-4 flex flex-col">
        <div class="shrink-0 mb-2 flex items-center justify-between gap-2">
          <span
            data-role="status-badge"
            class="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/80 text-xs font-medium text-slate-200"
          ></span>
          <span data-role="score-badge" class="px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-xs font-bold text-emerald-300 ltr-mono">Max = 0</span>
        </div>
        <div class="flex-1 flex items-center justify-center overflow-auto">
          <div data-slot="matrix-dp" class="w-full max-w-3xl"></div>
        </div>
      </section>

      <!-- ستون راست (~42%): ورودی‌های قابل ویرایش + SequenceView + FormulaBar -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-3">
        <div class="space-y-3">
          <!-- کارت ورودی‌های فشرده (در گام ۰ قابل ویرایش) -->
          <div data-slot="inputs" class="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-indigo-400"></span>
                <h2 class="text-xs sm:text-sm font-bold text-slate-200">توالی‌ها و پارامتر امتیاز</h2>
              </div>
              <button
                type="button"
                data-role="btn-edit"
                class="hidden px-2 py-0.5 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-[11px] font-medium text-indigo-300 transition"
              >
                ویرایش ورودی
              </button>
              <span data-role="edit-hint" class="text-[11px] text-slate-400">قابل ویرایش در گام ۱</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <label class="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                <span class="text-[11px] text-slate-400 ltr-mono">A</span>
                <input data-input="seqA" type="text" maxlength="10" class="w-full bg-transparent text-xs font-bold ltr-mono text-slate-100 outline-none uppercase" />
              </label>
              <label class="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                <span class="text-[11px] text-slate-400 ltr-mono">B</span>
                <input data-input="seqB" type="text" maxlength="10" class="w-full bg-transparent text-xs font-bold ltr-mono text-slate-100 outline-none uppercase" />
              </label>
            </div>
            <div class="grid grid-cols-3 gap-2">
              <label class="flex items-center justify-between gap-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                <span class="text-[10.5px] text-emerald-400 ltr-mono">M</span>
                <input data-input="match" type="number" step="1" class="w-12 bg-transparent text-xs font-bold text-center ltr-mono text-emerald-300 outline-none" />
              </label>
              <label class="flex items-center justify-between gap-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                <span class="text-[10.5px] text-rose-400 ltr-mono">X</span>
                <input data-input="mismatch" type="number" step="1" class="w-12 bg-transparent text-xs font-bold text-center ltr-mono text-rose-300 outline-none" />
              </label>
              <label class="flex items-center justify-between gap-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                <span class="text-[10.5px] text-slate-400 ltr-mono">G</span>
                <input data-input="gap" type="number" step="1" class="w-12 bg-transparent text-xs font-bold text-center ltr-mono text-slate-200 outline-none" />
              </label>
            </div>
          </div>

          <div data-slot="sequence-view"></div>
        </div>

        <div data-slot="formula-bar"></div>
      </section>
    `;

    const statusBadge = container.querySelector('[data-role="status-badge"]');
    const scoreBadge = container.querySelector('[data-role="score-badge"]');
    const btnEdit = container.querySelector('[data-role="btn-edit"]');
    const editHint = container.querySelector('[data-role="edit-hint"]');
    const dpSlot = container.querySelector('[data-slot="matrix-dp"]');

    const inputs = {
      seqA: container.querySelector('[data-input="seqA"]'),
      seqB: container.querySelector('[data-input="seqB"]'),
      match: container.querySelector('[data-input="match"]'),
      mismatch: container.querySelector('[data-input="mismatch"]'),
      gap: container.querySelector('[data-input="gap"]'),
    };

    const dpView = new MatrixView({
      container: dpSlot,
      id: 'sw-dp',
      titleHtml: `ماتریس برنامه‌نویسی پویا <span class="ltr-mono text-sky-400">H(i, j)</span>`,
      dotColorClass: 'bg-sky-400',
      subtitleHtml: 'max(0, ↖, ↑, ←)',
      editableHint: '',
      eventBus,
    });

    const seqView = new SequenceView({
      container: container.querySelector('[data-slot="sequence-view"]'),
      eventBus,
      titleHtml: 'تراز محلی زنده',
      dotColorClass: 'bg-emerald-400',
      subtitleHtml: 'Local Alignment',
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'محاسبه‌ی زنده:',
    });

    let currentPresetId = this.presets.defaultId;
    let state = { ...this.presets.getPreset(currentPresetId) };

    const syncInputs = (editable) => {
      inputs.seqA.value = state.seqA;
      inputs.seqB.value = state.seqB;
      inputs.match.value = state.match;
      inputs.mismatch.value = state.mismatch;
      inputs.gap.value = state.gap;
      Object.values(inputs).forEach((el) => {
        el.disabled = !editable;
        el.classList.toggle('opacity-70', !editable);
      });
      btnEdit.classList.toggle('hidden', editable);
      editHint.classList.toggle('hidden', !editable);
    };

    const rebuild = ({ keepStep = false } = {}) => {
      const frames = computeFrames(state);
      player.setFrames(frames, { keepStep });
      onToolbarSync?.({ presetId: currentPresetId });
    };

    const renderFrame = (frame, step) => {
      if (!frame) return;
      const isEditable = step === 0;
      statusBadge.textContent = frame.status;
      scoreBadge.textContent = `Max = ${frame.maxScore}`;

      syncInputs(isEditable);

      dpView.render({
        rowLabels: frame.rowLabels,
        colLabels: frame.colLabels,
        matrix: frame.matrix,
        maskDiagonal: false,
        winCells: frame.tracebackCells ?? [],
        symmetricWin: false,
        interactiveHover: true,
        format: fmtInt,
      });

      decorateDpMatrix(dpSlot, frame, null);

      if ((frame.type === 'traceback' || frame.type === 'final') && frame.alignedA.length > 0) {
        seqView.render({
          mode: 'aligned',
          subtitle: frame.type === 'final' ? `Best Score = ${frame.finalScore}` : 'در حال ردیابی تا ۰...',
          sequences: [
            { label: 'A', chars: frame.alignedA, origIndices: frame.origIdxA },
            { label: 'B', chars: frame.alignedB, origIndices: frame.origIdxB },
          ],
        });
      } else {
        seqView.render({
          mode: 'raw',
          subtitle:
            frame.type === 'final' && frame.maxScore === 0
              ? 'بدون تراز محلی مثبت'
              : 'توالی‌های ورودی',
          sequences: [
            { label: 'A', chars: frame.seqA },
            { label: 'B', chars: frame.seqB },
          ],
        });
      }

      const ac = frame.activeCell;
      if (ac && (ac[0] > 0 || ac[1] > 0)) {
        eventBus.emit('sequence:highlight', {
          chars: [
            { seqIndex: 0, index: ac[0] - 1 },
            { seqIndex: 1, index: ac[1] - 1 },
          ],
        });
      } else {
        eventBus.emit('sequence:highlight', null);
      }

      eventBus.emit('formula:update', buildFormulaPayload(frame, null));
    };

    const onInputChange = () => {
      state.seqA = sanitizeSeq(inputs.seqA.value, 'A');
      state.seqB = sanitizeSeq(inputs.seqB.value, 'A');
      state.match = Number(inputs.match.value) || 0;
      state.mismatch = Number(inputs.mismatch.value) || 0;
      state.gap = Number(inputs.gap.value) || 0;
      rebuild({ keepStep: true });
    };
    Object.values(inputs).forEach((el) => el.addEventListener('change', onInputChange));

    const onEditClick = () => {
      player.pause();
      player.goTo(0);
    };
    btnEdit.addEventListener('click', onEditClick);

    const unsubs = [
      player.onChange(({ frame, step, meta }) => {
        if (meta?.playStateChanged) return;
        renderFrame(frame, step);
      }),
      eventBus.on('highlight:pair', (payload) => {
        const frame = player.getCurrentFrame();
        if (!frame) return;
        const hoverCell =
          payload && payload.sourceId === 'sw-dp' && Number.isFinite(payload.r)
            ? [payload.r, payload.c]
            : null;
        decorateDpMatrix(dpSlot, frame, hoverCell);
        eventBus.emit('formula:update', buildFormulaPayload(frame, hoverCell));

        const target = hoverCell ?? frame.activeCell;
        if (target && (target[0] > 0 || target[1] > 0)) {
          eventBus.emit('sequence:highlight', {
            chars: [
              { seqIndex: 0, index: target[0] - 1 },
              { seqIndex: 1, index: target[1] - 1 },
            ],
          });
        } else {
          eventBus.emit('sequence:highlight', null);
        }
      }),
    ];

    rebuild({ keepStep: false });

    return {
      loadPreset(presetId) {
        currentPresetId = presetId;
        state = { ...smithWaterman.presets.getPreset(presetId) };
        rebuild({ keepStep: false });
      },
      destroy() {
        Object.values(inputs).forEach((el) => el.removeEventListener('change', onInputChange));
        btnEdit.removeEventListener('click', onEditClick);
        for (const unsub of unsubs) unsub();
        dpView.destroy();
        seqView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};