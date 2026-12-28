import { GraphView } from '../../visualizers/GraphView.js';
import { MatrixView } from '../../visualizers/MatrixView.js';
import { SequenceView } from '../../visualizers/SequenceView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// الفبا، مثال‌های پیش‌فرض و ابزارهای کمکی محلی
// =============================================================================
const ALPHABET = ['A', 'C', 'G', 'T'];

const PRESET_DATA = {
  exact4: {
    id: 'exact4',
    label: 'موتیف دقیق (ACG — ۴ توالی)',
    sequences: ['GACGTAT', 'TTACGCT', 'CCACGAG', 'ACGTTGA'],
    l: 3,
  },
  fuzzy4: {
    id: 'fuzzy4',
    label: 'با ۱ جهش (ATG — ۴ توالی)',
    sequences: ['GATGCT', 'CATCGA', 'TTATGG', 'GATGAC'],
    l: 3,
  },
  threeSeq: {
    id: 'threeSeq',
    label: '۳ توالی (TGA)',
    sequences: ['ATGCGAT', 'CTGACAA', 'GGTGATT'],
    l: 3,
  },
};

function sanitizeDna(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^ACGT]/g, '')
    .slice(0, 12);
}

function parseSequences(rawText, l) {
  const minLen = Math.max(l, 3);
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((line) => sanitizeDna(line))
    .filter((s) => s.length >= minLen)
    .slice(0, 4);

  if (lines.length >= 2) return lines;
  return PRESET_DATA.exact4.sequences.slice();
}

function generateRandomMedianInput(l = 3) {
  const randBase = () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  const n = 7;
  const t = 4;
  const motif = Array.from({ length: l }, randBase);
  const sequences = [];

  for (let i = 0; i < t; i++) {
    const seq = Array.from({ length: n }, randBase);
    const pos = Math.floor(Math.random() * (n - l + 1));
    for (let j = 0; j < l; j++) seq[pos + j] = motif[j];
    if (Math.random() < 0.35) {
      seq[pos + Math.floor(Math.random() * l)] = randBase();
    }
    sequences.push(seq.join(''));
  }

  return { sequences, l };
}

const eKey = (u, v) => (u < v ? `${u}--${v}` : `${v}--${u}`);
const fmtInt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : String(v));

// =============================================================================
// محاسبه کمترین فاصله همینگ d(prefix, S_r) و TotalDistance(prefix, DNA)
// =============================================================================
function evaluateWord(word, sequences) {
  const len = word.length;
  const perSeq = [];
  const matchMatrix = [];
  let totalDist = 0;

  for (let r = 0; r < sequences.length; r++) {
    const seq = sequences[r];
    let bestDist = Infinity;
    let bestPos = 0;

    for (let j = 0; j <= seq.length - len; j++) {
      let d = 0;
      for (let c = 0; c < len; c++) {
        if (seq[j + c] !== word[c]) d += 1;
      }
      if (d < bestDist) {
        bestDist = d;
        bestPos = j;
      }
    }

    const windowStr = len > 0 ? seq.slice(bestPos, bestPos + len) : '';
    const diffRow = [];
    for (let c = 0; c < len; c++) {
      diffRow.push(windowStr[c] === word[c] ? 0 : 1);
    }

    perSeq.push({ dist: len > 0 ? bestDist : 0, pos: bestPos, window: windowStr });
    matchMatrix.push(diffRow);
    totalDist += len > 0 ? bestDist : 0;
  }

  return {
    word,
    perSeq,
    matchMatrix,
    totalDist,
  };
}

// =============================================================================
// موتور خالص Median String & Branch-and-Bound Median String
// =============================================================================
function computeFrames({ sequences, l, mode = 'bnb' }) {
  const totalWords = Math.pow(4, l);
  const maxFrames = 140;
  const maxTreeNodes = 95;

  const nodeState = new Map();
  const edges = new Map();

  nodeState.set('root', {
    id: 'root',
    label: '∅',
    depth: 0,
    status: 'visited',
    word: '',
    totalDist: 0,
    prunedWords: 0,
  });

  const snapshotGraph = (activeId = null, bestId = null) => {
    const nodes = [];
    for (const n of nodeState.values()) {
      nodes.push({
        id: n.id,
        kind: n.id === 'root' ? 'hub' : n.depth === l ? 'leaf' : 'internal',
        isWin: n.id === bestId,
        isNewInternal: n.id === activeId,
        metaStatus: n.status,
        displayLabel: n.label,
        word: n.word,
        depth: n.depth,
        totalDist: n.totalDist,
        prunedWords: n.prunedWords,
      });
    }

    const links = [];
    for (const e of edges.values()) {
      links.push({
        id: e.id,
        source: e.source,
        target: e.target,
        weight: null,
        dashed: e.status === 'pruned',
        isNew: e.status === 'active' || e.status === 'best',
        isWin: e.status === 'pruned',
        edgeStatus: e.status,
      });
    }
    return { nodes, links };
  };

  let bestDistance = Infinity;
  let bestWord = '';
  let bestNodeId = null;
  let visitedWords = 0;
  let prunedBranches = 0;
  let prunedWordsCount = 0;
  let truncated = false;

  const frames = [];

  // گام ۰: حالت آغازین (قابل ویرایش)
  frames.push({
    type: 'init',
    status: `گام آغازین: ${mode === 'bnb' ? 'Median B&B (ByPass)' : 'جستجوی جامع (4^l)'} | کل کلمات: ${totalWords}`,
    mode,
    sequences: sequences.slice(),
    l,
    activeWord: '',
    activeId: 'root',
    evalInfo: evaluateWord('', sequences),
    bestDistance: Infinity,
    bestWord: '',
    visitedWords: 0,
    prunedBranches: 0,
    prunedWordsCount: 0,
    totalWords,
    truncated: false,
    graph: snapshotGraph('root', null),
  });

  const dfs = (word) => {
    if (truncated) return;
    if (frames.length >= maxFrames) {
      truncated = true;
      return;
    }

    const depth = word.length;
    const parentId = depth <= 1 ? 'root' : word.slice(0, depth - 1);
    const curId = word;
    const ev = evaluateWord(word, sequences);

    const canAddToGraph = nodeState.size < maxTreeNodes;
    if (canAddToGraph) {
      nodeState.set(curId, {
        id: curId,
        label: word,
        depth,
        status: 'active',
        word,
        totalDist: ev.totalDist,
        prunedWords: 0,
      });
      edges.set(eKey(parentId, curId), {
        id: eKey(parentId, curId),
        source: parentId,
        target: curId,
        status: 'active',
      });
    }

    // هرس در Branch-and-Bound وقتی TotalDistance(prefix, DNA) > bestDistance
    if (mode === 'bnb' && depth < l && ev.totalDist > bestDistance) {
      const skipped = Math.pow(4, l - depth);
      prunedBranches += 1;
      prunedWordsCount += skipped;

      if (nodeState.has(curId)) {
        nodeState.get(curId).status = 'pruned';
        nodeState.get(curId).prunedWords = skipped;
        edges.get(eKey(parentId, curId)).status = 'pruned';
      }

      frames.push({
        type: 'prune',
        status: `هرس (ByPass) روی پیشوند "${word}" — ${ev.totalDist} > ${bestDistance}`,
        mode,
        sequences: sequences.slice(),
        l,
        activeWord: word,
        activeId: curId,
        evalInfo: ev,
        bestDistance,
        bestWord,
        visitedWords,
        prunedBranches,
        prunedWordsCount,
        totalWords,
        skippedWords: skipped,
        truncated: false,
        graph: snapshotGraph(curId, bestNodeId),
      });
      return;
    }

    // بررسی کامل l-mer (برگ)
    if (depth === l) {
      visitedWords += 1;
      const improved = ev.totalDist < bestDistance;
      if (improved) {
        if (bestNodeId && nodeState.has(bestNodeId)) {
          nodeState.get(bestNodeId).status = 'visited';
        }
        bestDistance = ev.totalDist;
        bestWord = word;
        bestNodeId = nodeState.has(curId) ? curId : null;
        if (nodeState.has(curId)) {
          nodeState.get(curId).status = 'best';
          edges.get(eKey(parentId, curId)).status = 'best';
        }
      } else if (nodeState.has(curId)) {
        nodeState.get(curId).status = 'visited';
        edges.get(eKey(parentId, curId)).status = 'visited';
      }

      frames.push({
        type: improved ? 'best' : 'leaf',
        status: improved
          ? `میانه جدید! "${word}" با TotalDistance = ${ev.totalDist}`
          : `بررسی کلمه "${word}" | TotalDistance = ${ev.totalDist}`,
        mode,
        sequences: sequences.slice(),
        l,
        activeWord: word,
        activeId: curId,
        evalInfo: ev,
        bestDistance,
        bestWord,
        visitedWords,
        prunedBranches,
        prunedWordsCount,
        totalWords,
        improved,
        truncated: false,
        graph: snapshotGraph(curId, bestNodeId),
      });
      return;
    }

    // ثبت گام گره داخلی در حالت Branch-and-Bound
    if (mode === 'bnb') {
      frames.push({
        type: 'visit',
        status: `بررسی پیشوند "${word}" | TotalDistance = ${ev.totalDist}`,
        mode,
        sequences: sequences.slice(),
        l,
        activeWord: word,
        activeId: curId,
        evalInfo: ev,
        bestDistance,
        bestWord,
        visitedWords,
        prunedBranches,
        prunedWordsCount,
        totalWords,
        truncated: false,
        graph: snapshotGraph(curId, bestNodeId),
      });
    }

    for (const ch of ALPHABET) {
      dfs(word + ch);
      if (truncated) break;
    }

    if (nodeState.get(curId)?.status === 'active') {
      nodeState.get(curId).status = 'visited';
    }
    if (edges.get(eKey(parentId, curId))?.status === 'active') {
      edges.get(eKey(parentId, curId)).status = 'visited';
    }
  };

  for (const ch of ALPHABET) {
    dfs(ch);
    if (truncated) break;
  }

  // فریم نهایی با بهترین Median String
  const finalEval = evaluateWord(bestWord, sequences);
  frames.push({
    type: 'final',
    status: `پایان — Median String: "${bestWord || '—'}" | Distance = ${Number.isFinite(bestDistance) ? bestDistance : '—'}`,
    mode,
    sequences: sequences.slice(),
    l,
    activeWord: bestWord,
    activeId: bestNodeId,
    evalInfo: finalEval,
    bestDistance,
    bestWord,
    visitedWords,
    prunedBranches,
    prunedWordsCount,
    totalWords,
    truncated,
    graph: snapshotGraph(bestNodeId, bestNodeId),
  });

  return frames;
}

// =============================================================================
// حاشیه‌نویسی درخت پیشوندی پایه-۴ و پنجره‌های تطابق در SequenceView
// =============================================================================
function decoratePrefixTree(graphSlot, frame, onNodeHover) {
  const byId = new Map(frame.graph.nodes.map((n) => [n.id, n]));

  graphSlot.querySelectorAll('g.d3-node').forEach((g) => {
    const id = g.dataset.id;
    const node = byId.get(id);
    if (!node) return;
    const circle = g.querySelector('circle');
    const text = g.querySelector('text');

    if (text) {
      text.textContent = node.metaStatus === 'pruned' ? `${node.displayLabel}×` : node.displayLabel;
      text.setAttribute('font-size', node.displayLabel.length >= 3 ? '9.5' : '11');
    }

    if (circle) {
      if (node.metaStatus === 'pruned') {
        circle.setAttribute('fill', '#450a0a');
        circle.setAttribute('stroke', '#ef4444');
        circle.setAttribute('stroke-dasharray', '3,2');
        circle.setAttribute('stroke-width', '2.2');
        g.style.opacity = '0.7';
      } else if (node.metaStatus === 'best') {
        circle.setAttribute('fill', '#064e3b');
        circle.setAttribute('stroke', '#10b981');
        circle.setAttribute('stroke-width', '3.2');
        g.style.opacity = '1';
      } else if (node.id === frame.activeId) {
        circle.setAttribute('fill', '#0c4a6e');
        circle.setAttribute('stroke', '#38bdf8');
        circle.setAttribute('stroke-width', '3');
        g.style.opacity = '1';
      } else {
        g.style.opacity = '0.9';
      }
    }

    g.onmouseenter = () => onNodeHover(node);
    g.onmouseleave = () => onNodeHover(null);
  });

  graphSlot.querySelectorAll('line.d3-edge').forEach((line) => {
    const d = line.__data__;
    if (!d) return;
    if (d.edgeStatus === 'pruned') {
      line.setAttribute('stroke', '#ef4444');
      line.setAttribute('stroke-dasharray', '4,4');
      line.setAttribute('opacity', '0.6');
    } else if (d.edgeStatus === 'best') {
      line.setAttribute('stroke', '#10b981');
      line.setAttribute('stroke-width', '3');
    }
  });
}

function highlightBestWindows(seqSlot, frame) {
  if (!frame || !frame.activeWord) return;
  const word = frame.activeWord;
  frame.evalInfo.perSeq.forEach((info, seqIdx) => {
    for (let c = 0; c < word.length; c++) {
      const col = info.pos + c;
      const el = seqSlot.querySelector(`span[data-seq="${seqIdx}"][data-col="${col}"]`);
      if (!el) continue;
      const isMatch = el.textContent === word[c];
      el.classList.remove('text-slate-200', 'bg-slate-950', 'border-slate-800');
      el.classList.add(
        isMatch ? 'bg-emerald-500/20' : 'bg-rose-500/20',
        isMatch ? 'border-emerald-500/50' : 'border-rose-500/50',
        isMatch ? 'text-emerald-200' : 'text-rose-200',
        'font-bold'
      );
    }
  });
}

// =============================================================================
// ساخت متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, { hoverNode = null, hoverCell = null } = {}) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  if (hoverNode) {
    const label = hoverNode.word || '∅';
    const extra =
      hoverNode.metaStatus === 'pruned'
        ? ` | <span class="text-rose-400 font-bold">Pruned (-${hoverNode.prunedWords} words)</span>`
        : '';
    return {
      title: `هاور روی گره "${label}":`,
      html: `TotalDistance("${label}") = <span class="text-cyan-300 font-bold">${hoverNode.totalDist}</span> | Best = ${Number.isFinite(frame.bestDistance) ? frame.bestDistance : '∞'}${extra}`,
    };
  }

  if (hoverCell && hoverCell.sourceId === 'ms-dist' && Number.isFinite(hoverCell.r)) {
    const r = hoverCell.r;
    const info = frame.evalInfo.perSeq[r];
    if (info && frame.activeWord) {
      return {
        title: `فاصله همینگ برای S${r + 1} (هاور زنده):`,
        html: `d("${frame.activeWord}", S${r + 1}) = d<sub>H</sub>("${frame.activeWord}", "${info.window}" @ pos ${info.pos + 1}) = <span class="text-emerald-400 font-bold">${info.dist}</span>`,
      };
    }
  }

  const bestText = Number.isFinite(frame.bestDistance) ? frame.bestDistance : '∞';
  const sumParts = frame.evalInfo.perSeq.map((p) => p.dist).join(' + ');

  if (frame.type === 'prune') {
    return {
      title: 'تصمیم هرس (Branch-and-Bound ByPass):',
      html: `TotalDistance("${frame.activeWord}") = ${sumParts} = <span class="text-rose-400 font-bold">${frame.evalInfo.totalDist}</span> &gt; best(${bestText}) → <span class="text-rose-400 font-bold">ByPass() [-${frame.skippedWords} کلمه]</span>`,
    };
  }

  if (frame.type === 'best' || frame.type === 'final') {
    const truncWarn = frame.truncated
      ? `<div class="text-amber-400 text-[11px]">برای جلوگیری از شلوغی، نمایش به ۱۴۰ گام محدود شد.</div>`
      : '';
    return {
      title: frame.type === 'final' ? 'بهترین Median String نهایی:' : 'کشف Median String بهتر!',
      html: `<div>bestWord = <span class="text-emerald-400 font-bold">"${frame.bestWord || '—'}"</span> | TotalDistance = ${sumParts} = <span class="text-emerald-400 font-bold">${bestText}</span></div>${truncWarn}`,
    };
  }

  if (frame.activeWord) {
    return {
      title: `فاصله کل برای پیشوند "${frame.activeWord}":`,
      html: `TotalDistance("${frame.activeWord}", DNA) = ${sumParts} = <span class="text-cyan-300 font-bold">${frame.evalInfo.totalDist}</span>  |  best(${bestText})`,
    };
  }

  return {
    title: 'فرمول Median String:',
    html: 'TotalDistance(v, DNA) = Σ<sub>i=1..t</sub> min d<sub>H</sub>(v, l-mer ∈ DNA<sub>i</sub>)',
  };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const medianString = {
  meta: {
    id: 'median-string',
    name: 'آزمایشگاه Median String',
    shortName: 'Median String',
    chapter: 'فصل ۴ — یافتن موتیف',
    badge: 'MS',
    description: 'یافتن کلمه میانه روی درخت پیشوندی پایه-۴ با مقایسه Brute Force و Branch-and-Bound.',
  },

  presets: {
    defaultId: 'exact4',
    list: [
      { id: 'exact4', label: 'موتیف دقیق (ACG — ۴ توالی)' },
      { id: 'fuzzy4', label: 'با ۱ جهش (ATG — ۴ توالی)' },
      { id: 'threeSeq', label: '۳ توالی (TGA)' },
      { id: 'random', label: 'تصادفی' },
    ],
    getPreset(id) {
      if (id === 'random') return generateRandomMedianInput(3);
      const p = PRESET_DATA[id] ?? PRESET_DATA.exact4;
      return { sequences: p.sequences.slice(), l: p.l };
    },
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): درخت پیشوندی پایه-۴ -->
      <section class="relative w-full lg:w-[58%] h-[46vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden">
        <div data-slot="graph" class="w-full h-full"></div>
        <div class="absolute bottom-2.5 left-3 flex items-center gap-1.5 pointer-events-none">
          <span data-role="visited-badge" class="px-2 py-0.5 rounded-md bg-slate-900/90 border border-slate-700 text-[11px] font-semibold text-sky-300 ltr-mono">Checked: 0</span>
          <span data-role="pruned-badge" class="px-2 py-0.5 rounded-md bg-rose-950/80 border border-rose-500/40 text-[11px] font-semibold text-rose-300 ltr-mono">Pruned: 0</span>
        </div>
      </section>

      <!-- ستون راست (~42%): ورودی + تاگل حالت + SequenceView + MatrixView + FormulaBar -->
      <section class="w-full lg:w-[42%] flex-1 lg:h-full flex flex-col justify-between bg-slate-900/50 overflow-y-auto p-3 sm:p-4 gap-2.5">
        <div class="space-y-2.5">
          <!-- کارت ورودی فشرده و سوییچ Brute Force / B&B -->
          <div class="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                <button type="button" data-mode="bnb" class="px-2 py-1 rounded-md text-[11px] font-semibold transition">B&amp;B (ByPass)</button>
                <button type="button" data-mode="bruteforce" class="px-2 py-1 rounded-md text-[11px] font-semibold transition">Brute Force</button>
              </div>
              <div class="flex items-center gap-1.5">
                <label class="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-0.5">
                  <span class="text-[11px] text-amber-400 ltr-mono">l</span>
                  <input data-input="l" type="number" min="2" max="4" step="1" class="w-9 bg-transparent text-xs font-bold text-center ltr-mono text-amber-300 outline-none" />
                </label>
                <button type="button" data-role="btn-edit" class="hidden px-2 py-0.5 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-[11px] font-medium text-indigo-300 transition">ویرایش</button>
              </div>
            </div>
            <textarea
              data-input="sequences"
              rows="3"
              spellcheck="false"
              class="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-bold ltr-mono text-slate-100 outline-none focus:border-indigo-500 leading-relaxed resize-none uppercase"
            ></textarea>
          </div>

          <div data-slot="sequence-view"></div>
          <div data-slot="matrix-dist"></div>
        </div>

        <div data-slot="formula-bar"></div>
      </section>
    `;

    const graphSlot = container.querySelector('[data-slot="graph"]');
    const seqSlot = container.querySelector('[data-slot="sequence-view"]');
    const visitedBadge = container.querySelector('[data-role="visited-badge"]');
    const prunedBadge = container.querySelector('[data-role="pruned-badge"]');
    const btnEdit = container.querySelector('[data-role="btn-edit"]');
    const modeBtns = [...container.querySelectorAll('button[data-mode]')];

    const inputs = {
      sequences: container.querySelector('[data-input="sequences"]'),
      l: container.querySelector('[data-input="l"]'),
    };

    const graphView = new GraphView({
      container: graphSlot,
      eventBus,
      format: fmtInt,
      hintText: 'درخت پایه-۴ (A,C,G,T) • گره‌های قرمز = هرس‌شده',
    });

    const seqView = new SequenceView({
      container: seqSlot,
      eventBus,
      titleHtml: 'بهترین تطابق همینگ برای <span class="ltr-mono text-emerald-400">v</span>',
      dotColorClass: 'bg-emerald-400',
      subtitleHtml: 'Min Hamming Match',
    });

    const distView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-dist"]'),
      id: 'ms-dist',
      titleHtml: `فاصله هر توالی <span class="ltr-mono text-amber-400">d(v, DNA<sub>i</sub>)</span>`,
      dotColorClass: 'bg-amber-400',
      subtitleHtml: '0=match  1=mismatch',
      editableHint: '',
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'فرمول Median String:',
    });

    let currentPresetId = this.presets.defaultId;
    const initData = this.presets.getPreset(currentPresetId);
    let state = {
      sequences: initData.sequences,
      l: initData.l,
      mode: 'bnb',
    };

    const syncControls = (editable) => {
      inputs.sequences.value = state.sequences.join('\n');
      inputs.l.value = state.l;
      inputs.sequences.disabled = !editable;
      inputs.l.disabled = !editable;
      inputs.sequences.classList.toggle('opacity-70', !editable);
      inputs.l.classList.toggle('opacity-70', !editable);
      btnEdit.classList.toggle('hidden', editable);

      modeBtns.forEach((btn) => {
        const active = btn.dataset.mode === state.mode;
        btn.classList.toggle('bg-indigo-600', active);
        btn.classList.toggle('text-white', active);
        btn.classList.toggle('text-slate-400', !active);
      });
    };

    const rebuild = ({ keepStep = false, resetPositions = false } = {}) => {
      const frames = computeFrames(state);
      player.setFrames(frames, { keepStep, meta: { resetPositions } });
      onToolbarSync?.({ presetId: currentPresetId });
    };

    const renderFrame = (frame, step, resetPositions = false) => {
      if (!frame) return;
      const isEditable = step === 0;
      syncControls(isEditable);

      visitedBadge.textContent = `Checked: ${frame.visitedWords}/${frame.totalWords}`;
      prunedBadge.textContent = `Pruned: ${frame.prunedWordsCount}`;

      eventBus.emit('highlight:pair', null);
      eventBus.emit('sequence:highlight', null);

      seqView.render({
        mode: 'raw',
        subtitle: frame.bestWord
          ? `Best: "${frame.bestWord}" (d=${frame.bestDistance})`
          : 'در حال جستجو...',
        sequences: frame.sequences.map((seq, i) => ({
          label: `S${i + 1}`,
          chars: seq,
        })),
      });
      highlightBestWindows(seqSlot, frame);

      if (frame.activeWord.length > 0) {
        distView.render({
          rowLabels: frame.sequences.map((_, i) => `S${i + 1}`),
          colLabels: frame.activeWord.split(''),
          matrix: frame.evalInfo.matchMatrix,
          summaryColumn: {
            label: 'd',
            values: frame.evalInfo.perSeq.map((p) => p.dist),
          },
          maskDiagonal: false,
          interactiveHover: true,
          format: fmtInt,
        });
      } else {
        distView.render({
          rowLabels: [],
          colLabels: [],
          matrix: null,
          emptyMessage: 'برای مشاهده‌ی ماتریس فاصله همینگ پیشوندها به گام بعدی بروید.',
        });
      }

      eventBus.emit('formula:update', buildFormulaPayload(frame));
      graphView.render(frame.graph, { status: frame.status, resetPositions });
      decoratePrefixTree(graphSlot, frame, (hoverNode) => {
        eventBus.emit('formula:update', buildFormulaPayload(frame, { hoverNode }));
      });
    };

    const onInputChange = () => {
      const nextL = Math.max(2, Math.min(4, Number(inputs.l.value) || 3));
      state.l = nextL;
      state.sequences = parseSequences(inputs.sequences.value, nextL);
      rebuild({ keepStep: false, resetPositions: true });
    };
    inputs.sequences.addEventListener('change', onInputChange);
    inputs.l.addEventListener('change', onInputChange);

    const onModeClick = (e) => {
      const nextMode = e.currentTarget.dataset.mode;
      if (nextMode === state.mode) return;
      state.mode = nextMode;
      rebuild({ keepStep: false, resetPositions: true });
    };
    modeBtns.forEach((btn) => btn.addEventListener('click', onModeClick));

    const onEditClick = () => {
      player.pause();
      player.goTo(0);
    };
    btnEdit.addEventListener('click', onEditClick);

    const unsubs = [
      player.onChange(({ frame, step, meta }) => {
        if (meta?.playStateChanged) return;
        renderFrame(frame, step, Boolean(meta?.resetPositions));
      }),
      eventBus.on('highlight:pair', (payload) => {
        const frame = player.getCurrentFrame();
        if (!frame) return;
        eventBus.emit('formula:update', buildFormulaPayload(frame, { hoverCell: payload }));
        if (payload && payload.sourceId === 'ms-dist' && Number.isFinite(payload.r) && frame.activeWord) {
          const info = frame.evalInfo.perSeq[payload.r];
          if (info) {
            const chars = frame.activeWord.split('').map((_, idx) => ({
              seqIndex: payload.r,
              index: info.pos + idx,
            }));
            eventBus.emit('sequence:highlight', { chars });
          }
        } else {
          eventBus.emit('sequence:highlight', null);
        }
      }),
    ];

    rebuild({ keepStep: false, resetPositions: true });

    return {
      loadPreset(presetId) {
        currentPresetId = presetId;
        const next = medianString.presets.getPreset(presetId);
        state = { sequences: next.sequences, l: next.l, mode: state.mode };
        rebuild({ keepStep: false, resetPositions: true });
      },
      destroy() {
        inputs.sequences.removeEventListener('change', onInputChange);
        inputs.l.removeEventListener('change', onInputChange);
        modeBtns.forEach((btn) => btn.removeEventListener('click', onModeClick));
        btnEdit.removeEventListener('click', onEditClick);
        for (const unsub of unsubs) unsub();
        graphView.destroy();
        seqView.destroy();
        distView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};