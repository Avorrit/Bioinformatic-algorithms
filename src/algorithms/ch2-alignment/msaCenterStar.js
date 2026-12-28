import { MatrixView } from '../../visualizers/MatrixView.js';
import { SequenceView } from '../../visualizers/SequenceView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// مثال‌های پیش‌فرض و ابزارهای کمکی محلی
// =============================================================================
const PRESET_DATA = {
  classic4: {
    id: 'classic4',
    label: 'مثال کلاسیک (۴ توالی DNA)',
    sequences: ['ATTGCCATT', 'ATGGCCATT', 'ATCCAATTTT', 'ATCTTCTT'],
    match: 1,
    mismatch: -1,
    gap: -2,
  },
  simple3: {
    id: 'simple3',
    label: 'مثال ساده (۳ توالی DNA)',
    sequences: ['GATTACA', 'GACTACA', 'GATTCA'],
    match: 1,
    mismatch: -1,
    gap: -2,
  },
};

function sanitizeSeq(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 12);
}

function parseSequences(rawText) {
  const cleaned = String(rawText ?? '')
    .split(/\r?\n/)
    .map((line) => sanitizeSeq(line))
    .filter((s) => s.length > 0)
    .slice(0, 5);

  if (cleaned.length >= 3) return cleaned;
  return PRESET_DATA.classic4.sequences.slice();
}

function generateRandomSequences(count = 4) {
  const alphabet = 'ACGT';
  const randBase = () => alphabet[Math.floor(Math.random() * alphabet.length)];
  const baseLen = 7 + Math.floor(Math.random() * 2); // 7 یا 8
  const ancestor = Array.from({ length: baseLen }, randBase);

  const seqs = [ancestor.join('')];
  for (let i = 1; i < count; i++) {
    const mutated = ancestor.slice();
    // ۱ یا ۲ جهش (جایگزینی، حذف یا درج)
    const ops = 1 + Math.floor(Math.random() * 2);
    for (let op = 0; op < ops; op++) {
      const r = Math.random();
      const pos = Math.floor(Math.random() * mutated.length);
      if (r < 0.5 && mutated.length > 0) {
        mutated[pos] = randBase();
      } else if (r < 0.78 && mutated.length > 5) {
        mutated.splice(pos, 1);
      } else if (mutated.length < 10) {
        mutated.splice(pos, 0, randBase());
      }
    }
    seqs.push(mutated.join(''));
  }
  return {
    sequences: seqs,
    match: 1,
    mismatch: -1,
    gap: -2,
  };
}

const cloneMat = (m) => m.map((r) => r.slice());
const fmtInt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : String(v));

// =============================================================================
// هم‌ترازی جفتی سراسری (Needleman-Wunsch) برای محاسبه ماتریس و ادغام ستاره‌ای
// =============================================================================
function nwAlign(a, b, { match, mismatch, gap }) {
  const m = a.length;
  const n = b.length;
  const F = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  const dirs = Array.from({ length: m + 1 }, () => Array(n + 1).fill(''));

  for (let i = 1; i <= m; i++) {
    F[i][0] = i * gap;
    dirs[i][0] = 'up';
  }
  for (let j = 1; j <= n; j++) {
    F[0][j] = j * gap;
    dirs[0][j] = 'left';
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const sub = a[i - 1] === b[j - 1] ? match : mismatch;
      const diag = F[i - 1][j - 1] + sub;
      const up = F[i - 1][j] + gap;
      const left = F[i][j - 1] + gap;

      if (diag >= up && diag >= left) {
        F[i][j] = diag;
        dirs[i][j] = 'diag';
      } else if (up >= left) {
        F[i][j] = up;
        dirs[i][j] = 'up';
      } else {
        F[i][j] = left;
        dirs[i][j] = 'left';
      }
    }
  }

  let i = m;
  let j = n;
  const alignedA = [];
  const alignedB = [];

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dirs[i][j] === 'diag') {
      alignedA.unshift(a[i - 1]);
      alignedB.unshift(b[j - 1]);
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || dirs[i][j] === 'up')) {
      alignedA.unshift(a[i - 1]);
      alignedB.unshift('-');
      i -= 1;
    } else {
      alignedA.unshift('-');
      alignedB.unshift(b[j - 1]);
      j -= 1;
    }
  }

  return {
    score: F[m][n],
    alignedA: alignedA.join(''),
    alignedB: alignedB.join(''),
  };
}

// =============================================================================
// ادغام پیش‌رونده با قاعده‌ی «Once a gap, always a gap»
// =============================================================================
function mergeIntoMsa(msaRows, pairCenter, pairNew, newSeqLabel) {
  const curCenter = msaRows[0].chars;
  const updatedRows = msaRows.map((row) => ({ label: row.label, origIdx: row.origIdx, chars: [] }));
  const newRowChars = [];
  const newGapCols = []; // ستون‌هایی که گپ جدید به تمام توالی‌های قبلی تعمیم داده شد
  const seqGapCols = []; // ستون‌هایی که گپ فقط در توالی جدید درج شد

  let p = 0;
  let q = 0;

  while (p < curCenter.length || q < pairCenter.length) {
    const cOld = p < curCenter.length ? curCenter[p] : null;
    const cNew = q < pairCenter.length ? pairCenter[q] : null;

    if (cOld === '-' && cNew === '-') {
      for (let r = 0; r < updatedRows.length; r++) {
        updatedRows[r].chars.push(msaRows[r].chars[p]);
      }
      newRowChars.push(pairNew[q]);
      p += 1;
      q += 1;
    } else if (cOld === '-') {
      const col = updatedRows[0].chars.length;
      for (let r = 0; r < updatedRows.length; r++) {
        updatedRows[r].chars.push(msaRows[r].chars[p]);
      }
      newRowChars.push('-');
      seqGapCols.push(col);
      p += 1;
    } else if (cNew === '-') {
      const col = updatedRows[0].chars.length;
      for (let r = 0; r < updatedRows.length; r++) {
        updatedRows[r].chars.push('-');
      }
      newRowChars.push(pairNew[q]);
      newGapCols.push(col);
      q += 1;
    } else {
      for (let r = 0; r < updatedRows.length; r++) {
        updatedRows[r].chars.push(msaRows[r].chars[p]);
      }
      newRowChars.push(pairNew[q]);
      p += 1;
      q += 1;
    }
  }

  updatedRows.push({
    label: newSeqLabel,
    origIdx: msaRows.length,
    chars: newRowChars,
  });

  return { updatedRows, newGapCols, seqGapCols };
}

// =============================================================================
// محاسبه امتیاز مجموع جفت‌ها (Sum-of-Pairs) و ستون‌های حفاظت‌شده
// =============================================================================
function computeSumOfPairs(rows, { match, mismatch, gap }) {
  const k = rows.length;
  const len = rows[0]?.chars.length ?? 0;
  let totalSP = 0;
  let totalMatches = 0;
  let totalMismatches = 0;
  let totalIndelPairs = 0;
  const colSP = [];
  const colDetails = [];
  const conservedCols = [];
  const consensus = [];

  for (let c = 0; c < len; c++) {
    let score = 0;
    let matches = 0;
    let mismatches = 0;
    let indelPairs = 0;
    const freq = new Map();
    let hasGap = false;

    for (let a = 0; a < k; a++) {
      const ch = rows[a].chars[c];
      if (ch === '-') hasGap = true;
      else freq.set(ch, (freq.get(ch) ?? 0) + 1);
    }

    for (let a = 0; a < k; a++) {
      for (let b = a + 1; b < k; b++) {
        const x = rows[a].chars[c];
        const y = rows[b].chars[c];
        if (x === '-' && y === '-') continue;
        if (x === '-' || y === '-') {
          score += gap;
          indelPairs += 1;
        } else if (x === y) {
          score += match;
          matches += 1;
        } else {
          score += mismatch;
          mismatches += 1;
        }
      }
    }

    let bestChar = '-';
    let bestCount = 0;
    for (const [ch, cnt] of freq.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestChar = ch;
      }
    }

    consensus.push(bestChar);
    if (!hasGap && freq.size === 1) conservedCols.push(c);

    totalSP += score;
    totalMatches += matches;
    totalMismatches += mismatches;
    totalIndelPairs += indelPairs;
    colSP.push(score);
    colDetails.push({ score, matches, mismatches, indelPairs, consensus: bestChar, conserved: !hasGap && freq.size === 1 });
  }

  return {
    totalSP,
    totalMatches,
    totalMismatches,
    totalIndelPairs,
    colSP,
    colDetails,
    conservedCols,
    consensus: consensus.join(''),
  };
}

// =============================================================================
// موتور خالص الگوریتم Center Star MSA
// =============================================================================
function computeFrames({ sequences, match, mismatch, gap }) {
  const params = { match, mismatch, gap };
  const k = sequences.length;
  const labels = sequences.map((_, i) => `S${i + 1}`);
  const scoreMatrix = Array.from({ length: k }, () => Array(k).fill(0));
  const pairwiseAligns = Array.from({ length: k }, () => Array(k).fill(null));

  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const res = nwAlign(sequences[i], sequences[j], params);
      scoreMatrix[i][j] = res.score;
      scoreMatrix[j][i] = res.score;
      pairwiseAligns[i][j] = {
        score: res.score,
        alignedA: res.alignedA,
        alignedB: res.alignedB,
      };
      pairwiseAligns[j][i] = {
        score: res.score,
        alignedA: res.alignedB,
        alignedB: res.alignedA,
      };
    }
  }

  const rowTotals = scoreMatrix.map((row) => row.reduce((acc, v) => acc + v, 0));
  let centerIdx = 0;
  for (let i = 1; i < k; i++) {
    if (rowTotals[i] > rowTotals[centerIdx]) centerIdx = i;
  }
  const centerLabel = labels[centerIdx];

  const baseFrame = {
    sequences: sequences.slice(),
    labels,
    scoreMatrix: cloneMat(scoreMatrix),
    rowTotals: rowTotals.slice(),
    centerIdx,
    centerLabel,
    params,
  };

  const frames = [];

  // گام ۰: محاسبه ماتریس امتیاز جفتی + ورودی‌های قابل ویرایش
  frames.push({
    ...baseFrame,
    type: 'init',
    status: 'گام آغازین: محاسبه ماتریس امتیاز جفتی (Needleman-Wunsch)',
    msaRows: sequences.map((seq, i) => ({ label: labels[i], chars: seq.split('') })),
    pairwisePreview: null,
    newGapCols: [],
    seqGapCols: [],
    conservedCols: [],
    spInfo: null,
    mergedOrder: [],
    activePair: null,
    winCells: [],
  });

  // گام ۱: انتخاب توالی مرکز (بیشترین مجموع امتیاز سطری)
  const centerWinCells = [];
  for (let c = 0; c < k; c++) {
    if (c !== centerIdx) centerWinCells.push([centerIdx, c]);
  }

  frames.push({
    ...baseFrame,
    type: 'center',
    status: `انتخاب توالی مرکز: ${centerLabel} (بیشترین Total = ${rowTotals[centerIdx]})`,
    msaRows: sequences.map((seq, i) => ({ label: labels[i], chars: seq.split('') })),
    pairwisePreview: null,
    newGapCols: [],
    seqGapCols: [],
    conservedCols: [],
    spInfo: null,
    mergedOrder: [centerIdx],
    activePair: null,
    winCells: centerWinCells,
  });

  // فاز ادغام ستاره‌ای توالی‌های باقی‌مانده
  let msaRows = [{ label: centerLabel, origIdx: centerIdx, chars: sequences[centerIdx].split('') }];
  const mergedOrder = [centerIdx];

  for (let i = 0; i < k; i++) {
    if (i === centerIdx) continue;
    const pw = pairwiseAligns[centerIdx][i];
    const { updatedRows, newGapCols, seqGapCols } = mergeIntoMsa(
      msaRows,
      pw.alignedA,
      pw.alignedB,
      labels[i]
    );
    msaRows = updatedRows;
    mergedOrder.push(i);

    const gapNote =
      newGapCols.length > 0 ? ` • ${newGapCols.length} گپ جدید تعمیم یافت` : '';

    frames.push({
      ...baseFrame,
      type: 'merge',
      status: `ادغام ${labels[i]} با مرکز ${centerLabel} (امتیاز ${pw.score})${gapNote}`,
      msaRows: msaRows.map((r) => ({ label: r.label, chars: r.chars.slice() })),
      pairwisePreview: {
        labelA: centerLabel,
        labelB: labels[i],
        alignedA: pw.alignedA,
        alignedB: pw.alignedB,
        score: pw.score,
      },
      newGapCols,
      seqGapCols,
      conservedCols: [],
      spInfo: null,
      mergedOrder: mergedOrder.slice(),
      activePair: [centerIdx, i],
      winCells: [[centerIdx, i]],
    });
  }

  // گام نهایی: نمایش MSA نهایی + ستون‌های حفاظت‌شده + امتیاز SP
  const spInfo = computeSumOfPairs(msaRows, params);
  frames.push({
    ...baseFrame,
    type: 'final',
    status: `پایان هم‌ترازی چندتوالی — امتیاز SP = ${spInfo.totalSP}`,
    msaRows: msaRows.map((r) => ({ label: r.label, chars: r.chars.slice() })),
    pairwisePreview: null,
    newGapCols: [],
    seqGapCols: [],
    conservedCols: spInfo.conservedCols,
    spInfo,
    mergedOrder: mergedOrder.slice(),
    activePair: null,
    winCells: centerWinCells,
  });

  return frames;
}

// =============================================================================
// حاشیه‌نویسی ستون‌های گپ تعمیم‌یافته، حفاظت‌شده و سطر مرکز بدون تغییر نمایشگرها
// =============================================================================
function decorateMsaSequenceView(container, frame) {
  if (!frame) return;

  // رنگ‌بندی ستون‌های گپ جدید (amber) در گام ادغام
  if (frame.type === 'merge' && frame.newGapCols.length > 0) {
    for (const c of frame.newGapCols) {
      container.querySelectorAll(`span[data-col="${c}"]`).forEach((el) => {
        el.classList.add('ring-2', 'ring-amber-400', 'bg-amber-500/20', 'text-amber-200');
      });
    }
  }

  // رنگ‌بندی ستون‌های کاملاً حفاظت‌شده (emerald) در گام نهایی
  if (frame.type === 'final' && frame.conservedCols.length > 0) {
    for (const c of frame.conservedCols) {
      container.querySelectorAll(`span[data-col="${c}"]`).forEach((el) => {
        el.classList.remove('text-slate-200', 'bg-slate-950', 'border-slate-800');
        el.classList.add('text-emerald-300', 'bg-emerald-500/15', 'border-emerald-500/45', 'font-bold');
      });
    }
  }

  // برجسته‌سازی برچسب توالی مرکز S_c
  container.querySelectorAll('span.w-6').forEach((lblEl) => {
    const txt = lblEl.textContent.trim();
    if (txt === frame.centerLabel && frame.type !== 'init') {
      lblEl.classList.remove('text-slate-400');
      lblEl.classList.add('text-emerald-400');
    }
  });
}

function decoratePairwiseMatrix(container, frame) {
  if (!frame || frame.type === 'init') return;
  const rows = container.querySelectorAll('tbody tr');
  const centerRow = rows[frame.centerIdx];
  if (!centerRow) return;
  const head = centerRow.querySelector('th');
  const totalCell = centerRow.querySelector('td.summary-col');
  if (head) head.classList.add('text-emerald-400', 'bg-emerald-500/10');
  if (totalCell) {
    totalCell.classList.add('ring-2', 'ring-emerald-400', 'text-emerald-300');
  }
}

function highlightMsaRows(container, frame, pairLabels = []) {
  container.querySelectorAll('.msa-row-hl').forEach((el) => {
    el.classList.remove('msa-row-hl', 'ring-1', 'ring-sky-400', 'bg-sky-500/10', 'rounded-md');
  });
  if (!pairLabels.length || !frame) return;

  frame.msaRows.forEach((row, seqIdx) => {
    if (!pairLabels.includes(row.label)) return;
    const firstChar = container.querySelector(`span[data-seq="${seqIdx}"]`);
    const rowEl = firstChar?.closest('.flex.items-center.gap-1');
    if (rowEl) {
      rowEl.classList.add('msa-row-hl', 'ring-1', 'ring-sky-400', 'bg-sky-500/10', 'rounded-md');
    }
  });
}

// =============================================================================
// ساخت متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, { hoverPair = null, hoverCol = null } = {}) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  // هاور روی ماتریس امتیاز جفتی
  if (hoverPair && hoverPair.sourceId === 'cs-pw') {
    const ai = frame.labels.indexOf(hoverPair.a);
    const bi = frame.labels.indexOf(hoverPair.b);
    if (ai !== -1 && bi !== -1 && ai !== bi) {
      const sc = frame.scoreMatrix[ai][bi];
      return {
        title: `امتیاز هم‌ترازی جفتی (${hoverPair.a}, ${hoverPair.b}) (هاور زنده):`,
        html: `NW(${hoverPair.a}, ${hoverPair.b}) = <span class="text-emerald-400 font-bold">${sc}</span>  |  Total(${hoverPair.a}) = <span class="text-amber-300 font-bold">${frame.rowTotals[ai]}</span>  |  Total(${hoverPair.b}) = <span class="text-amber-300 font-bold">${frame.rowTotals[bi]}</span>`,
      };
    }
  }

  // هاور روی یک ستون از تراز در گام نهایی یا ادغام
  if (hoverCol !== null && frame.type === 'final' && frame.spInfo) {
    const det = frame.spInfo.colDetails[hoverCol];
    if (det) {
      return {
        title: `جزئیات امتیاز SP در ستون ${hoverCol + 1} (هاور زنده):`,
        html: `Col[${hoverCol + 1}] = ${det.matches}·(${frame.params.match}) + ${det.mismatches}·(${frame.params.mismatch}) + ${det.indelPairs}·(${frame.params.gap}) = <span class="text-emerald-400 font-bold">${det.score}</span>  |  Consensus: <span class="text-cyan-300 font-bold">${det.consensus}</span>`,
      };
    }
  }

  if (frame.type === 'center') {
    const sums = frame.labels.map((l, i) =>
      i === frame.centerIdx
        ? `<span class="text-emerald-400 font-bold">${l}:${frame.rowTotals[i]}★</span>`
        : `${l}:${frame.rowTotals[i]}`
    );
    return {
      title: 'انتخاب توالی مرکز (بیشترین مجموع سطری):',
      html: `S<sub>c</sub> = argmax Σ NW(S<sub>i</sub>,S<sub>j</sub>)  →  [ ${sums.join(' , ')} ]`,
    };
  }

  if (frame.type === 'merge' && frame.pairwisePreview) {
    const pw = frame.pairwisePreview;
    const gapText =
      frame.newGapCols.length > 0
        ? `<span class="text-amber-300 font-bold">${frame.newGapCols.length} ستون گپ جدید به توالی‌های قبلی تعمیم یافت</span> (ستون ${frame.newGapCols.map((c) => c + 1).join(', ')})`
        : 'بدون نیاز به درج گپ جدید در توالی‌های قبلی';
    return {
      title: `ادغام (${pw.labelA}, ${pw.labelB}) با قاعده‌ی «Once a gap, always a gap»:`,
      html: `<div>NW(${pw.labelA}, ${pw.labelB}) = <span class="text-emerald-400 font-bold">${pw.score}</span>  |  طول فعلی تراز: ${frame.msaRows[0].chars.length}</div><div class="text-slate-400">${gapText}</div>`,
    };
  }

  if (frame.type === 'final' && frame.spInfo) {
    const sp = frame.spInfo;
    return {
      title: 'امتیاز نهایی مجموع جفت‌ها (Sum-of-Pairs):',
      html: `<div>SP = ${sp.totalMatches}·(${frame.params.match}) + ${sp.totalMismatches}·(${frame.params.mismatch}) + ${sp.totalIndelPairs}·(${frame.params.gap}) = <span class="text-emerald-400 font-bold">${sp.totalSP}</span></div><div class="text-slate-400">Consensus: <span class="text-cyan-300 font-bold">${sp.consensus}</span>  |  ستون‌های حفاظت‌شده: ${sp.conservedCols.length}</div>`,
    };
  }

  return {
    title: 'فرمول Center Star:',
    html: 'Total(S<sub>i</sub>) = Σ<sub>j≠i</sub> NW(S<sub>i</sub>, S<sub>j</sub>)  →  S<sub>c</sub> = argmax<sub>i</sub> Total(S<sub>i</sub>)',
  };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const msaCenterStar = {
  meta: {
    id: 'msa-center-star',
    name: 'آزمایشگاه Center Star MSA',
    shortName: 'Center Star MSA',
    chapter: 'فصل ۲ — هم‌ترازی',
    badge: 'CS',
    description: 'هم‌ترازی چندتوالی ابتکاری با انتخاب توالی مرکز و تعمیم گپ‌ها (Once a gap, always a gap).',
  },

  presets: {
    defaultId: 'classic4',
    list: [
      { id: 'classic4', label: 'مثال کلاسیک (۴ توالی)' },
      { id: 'simple3', label: 'مثال ساده (۳ توالی)' },
      { id: 'random', label: 'تصادفی (۴ توالی)' },
    ],
    getPreset(id) {
      if (id === 'random') return generateRandomSequences(4);
      const p = PRESET_DATA[id] ?? PRESET_DATA.classic4;
      return {
        sequences: p.sequences.slice(),
        match: p.match,
        mismatch: p.mismatch,
        gap: p.gap,
      };
    },
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): تراز چندتوالی پیش‌رونده + پیش‌نمایش جفتی ادغام -->
      <section class="relative w-full lg:w-[58%] h-[48vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-auto p-3 sm:p-4 flex flex-col">
        <div class="shrink-0 mb-3 flex items-center justify-between gap-2">
          <span
            data-role="status-badge"
            class="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/80 text-xs font-medium text-slate-200"
          ></span>
          <span
            data-role="summary-badge"
            class="hidden px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-xs font-bold text-emerald-300 ltr-mono"
          ></span>
        </div>

        <div class="flex-1 flex flex-col justify-center gap-3 overflow-auto">
          <div data-slot="msa-view" class="w-full max-w-3xl mx-auto"></div>
          <div data-slot="pairwise-view" class="hidden w-full max-w-3xl mx-auto"></div>
        </div>
      </section>

      <!-- ستون راست (~42%): ورودی‌های قابل ویرایش + ماتریس جفتی + FormulaBar -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-3">
        <div class="space-y-3">
          <!-- کارت ورودی‌های فشرده (در گام ۰ قابل ویرایش) -->
          <div class="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-indigo-400"></span>
                <h2 class="text-xs sm:text-sm font-bold text-slate-200">توالی‌ها (۳ تا ۵ خط) و امتیاز</h2>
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

            <textarea
              data-input="sequences"
              rows="4"
              spellcheck="false"
              class="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-bold ltr-mono text-slate-100 outline-none focus:border-indigo-500 leading-relaxed resize-none uppercase"
            ></textarea>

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

          <div data-slot="matrix-pw"></div>
        </div>

        <div data-slot="formula-bar"></div>
      </section>
    `;

    const statusBadge = container.querySelector('[data-role="status-badge"]');
    const summaryBadge = container.querySelector('[data-role="summary-badge"]');
    const btnEdit = container.querySelector('[data-role="btn-edit"]');
    const editHint = container.querySelector('[data-role="edit-hint"]');
    const msaSlot = container.querySelector('[data-slot="msa-view"]');
    const pwSlot = container.querySelector('[data-slot="pairwise-view"]');
    const matrixSlot = container.querySelector('[data-slot="matrix-pw"]');

    const inputs = {
      sequences: container.querySelector('[data-input="sequences"]'),
      match: container.querySelector('[data-input="match"]'),
      mismatch: container.querySelector('[data-input="mismatch"]'),
      gap: container.querySelector('[data-input="gap"]'),
    };

    const msaView = new SequenceView({
      container: msaSlot,
      eventBus,
      titleHtml: 'هم‌ترازی چندتوالی پیش‌رونده <span class="ltr-mono text-emerald-400">MSA</span>',
      dotColorClass: 'bg-emerald-400',
      subtitleHtml: 'Center Star',
    });

    const pairPreviewView = new SequenceView({
      container: pwSlot,
      eventBus: null,
      titleHtml: 'تراز جفتی گام جاری',
      dotColorClass: 'bg-amber-400',
      subtitleHtml: 'Pairwise NW',
    });

    const matrixView = new MatrixView({
      container: matrixSlot,
      id: 'cs-pw',
      titleHtml: `ماتریس امتیاز جفتی <span class="ltr-mono text-sky-400">NW(S<sub>i</sub>, S<sub>j</sub>)</span>`,
      dotColorClass: 'bg-sky-400',
      subtitleHtml: 'Total = Σ row',
      editableHint: '',
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'فرمول Center Star:',
    });

    let currentPresetId = this.presets.defaultId;
    let state = { ...this.presets.getPreset(currentPresetId) };

    const syncInputs = (editable) => {
      inputs.sequences.value = state.sequences.join('\n');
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
      syncInputs(isEditable);

      if (frame.type === 'final' && frame.spInfo) {
        summaryBadge.classList.remove('hidden');
        summaryBadge.textContent = `SP = ${frame.spInfo.totalSP}`;
      } else if (frame.type !== 'init') {
        summaryBadge.classList.remove('hidden');
        summaryBadge.textContent = `Center = ${frame.centerLabel}`;
      } else {
        summaryBadge.classList.add('hidden');
      }

      eventBus.emit('highlight:pair', null);
      eventBus.emit('sequence:highlight', null);

      matrixView.render({
        rowLabels: frame.labels,
        colLabels: frame.labels,
        matrix: frame.scoreMatrix,
        summaryColumn: { label: 'Total', values: frame.rowTotals },
        diagonalText: '0',
        winCells: frame.winCells ?? [],
        symmetricWin: frame.type === 'merge',
        interactiveHover: true,
        format: fmtInt,
      });
      decoratePairwiseMatrix(matrixSlot, frame);

      const isAligned = frame.type === 'merge' || frame.type === 'final';
      const subtitle =
        frame.type === 'final'
          ? `Consensus: ${frame.spInfo.consensus}`
          : frame.type === 'merge'
          ? `${frame.msaRows.length} / ${frame.sequences.length} توالی ادغام شد`
          : `Center: ${frame.type === 'init' ? '—' : frame.centerLabel}`;

      msaView.render({
        mode: isAligned ? 'aligned' : 'raw',
        subtitle,
        sequences: frame.msaRows.map((row) => ({ label: row.label, chars: row.chars })),
      });
      decorateMsaSequenceView(msaSlot, frame);

      // پیش‌نمایش جفتی در گام ادغام
      if (frame.type === 'merge' && frame.pairwisePreview) {
        const pw = frame.pairwisePreview;
        pwSlot.classList.remove('hidden');
        pairPreviewView.render({
          mode: 'aligned',
          subtitle: `Score = ${pw.score}`,
          sequences: [
            { label: pw.labelA, chars: pw.alignedA },
            { label: pw.labelB, chars: pw.alignedB },
          ],
        });
      } else {
        pwSlot.classList.add('hidden');
      }

      eventBus.emit('formula:update', buildFormulaPayload(frame));
    };

    const onInputChange = () => {
      state.sequences = parseSequences(inputs.sequences.value);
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
        const pairLabels =
          payload && payload.sourceId === 'cs-pw' && payload.a && payload.b
            ? [payload.a, payload.b]
            : [];
        highlightMsaRows(msaSlot, frame, pairLabels);
        eventBus.emit('formula:update', buildFormulaPayload(frame, { hoverPair: payload }));
      }),
      eventBus.on('sequence:hover', (payload) => {
        const frame = player.getCurrentFrame();
        if (!frame) return;
        if (payload && Number.isFinite(payload.colIndex)) {
          eventBus.emit('sequence:highlight', { colIndices: [payload.colIndex] });
          eventBus.emit('formula:update', buildFormulaPayload(frame, { hoverCol: payload.colIndex }));
        } else {
          eventBus.emit('sequence:highlight', null);
          eventBus.emit('formula:update', buildFormulaPayload(frame));
        }
      }),
    ];

    rebuild({ keepStep: false });

    return {
      loadPreset(presetId) {
        currentPresetId = presetId;
        state = { ...msaCenterStar.presets.getPreset(presetId) };
        rebuild({ keepStep: false });
      },
      destroy() {
        Object.values(inputs).forEach((el) => el.removeEventListener('change', onInputChange));
        btnEdit.removeEventListener('click', onEditClick);
        for (const unsub of unsubs) unsub();
        msaView.destroy();
        pairPreviewView.destroy();
        matrixView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};