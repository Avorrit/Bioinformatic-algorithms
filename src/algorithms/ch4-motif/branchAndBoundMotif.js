import { GraphView } from '../../visualizers/GraphView.js';
import { MatrixView } from '../../visualizers/MatrixView.js';
import { SequenceView } from '../../visualizers/SequenceView.js';
import { FormulaBar } from '../../visualizers/FormulaBar.js';

// =============================================================================
// الفبا، مثال‌های پیش‌فرض و ابزارهای کمکی محلی
// =============================================================================
const ALPHABET = ['A', 'C', 'G', 'T'];

const PRESET_DATA = {
  planted3: {
    id: 'planted3',
    label: 'موتیف کاشته‌شده (ACGT — ۳ توالی)',
    sequences: ['ACGTGA', 'TACGTG', 'CGACGT'],
    l: 4,
  },
  noisy3: {
    id: 'noisy3',
    label: 'با ۱ جهش (ATG[C/G] — ۳ توالی)',
    sequences: ['GATGCT', 'TATGCT', 'GATGGT'],
    l: 4,
  },
  fourSeq: {
    id: 'fourSeq',
    label: 'مثال ۴ توالی (l=3, k=3)',
    sequences: ['ATGCA', 'CATGA', 'GTATG', 'ATGTC'],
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
  const minLen = Math.max(l + 1, 4);
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((line) => sanitizeDna(line))
    .filter((s) => s.length >= minLen)
    .slice(0, 4);

  if (lines.length >= 2) return lines;
  return PRESET_DATA.planted3.sequences.slice();
}

function generateRandomMotifInput() {
  const randBase = () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  const l = 4;
  const n = 6; // k = 3 موقعیت شروع -> درخت ۲۷ برگی، سریع و خوانا
  const t = 3;
  const motif = Array.from({ length: l }, randBase);
  const sequences = [];

  for (let i = 0; i < t; i++) {
    const seq = Array.from({ length: n }, randBase);
    const pos = Math.floor(Math.random() * (n - l + 1));
    for (let j = 0; j < l; j++) {
      seq[pos + j] = motif[j];
    }
    // احتمال کم برای ۱ جهش در آخرین توالی
    if (i === t - 1 && Math.random() < 0.45) {
      const mPos = Math.floor(Math.random() * l);
      seq[pos + mPos] = randBase();
    }
    sequences.push(seq.join(''));
  }

  return { sequences, l };
}

const eKey = (u, v) => (u < v ? `${u}--${v}` : `${v}--${u}`);
const nodeIdOf = (prefix) => (prefix.length === 0 ? 'root' : prefix.join('-'));
const fmtCount = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : String(v));

// =============================================================================
// محاسبه ماتریس Counts، Score، Consensus و TotalDistance
// =============================================================================
function evaluatePrefix(sequences, starts, depth, l) {
  const counts = ALPHABET.map(() => Array(l).fill(0));
  const motifs = [];

  for (let r = 0; r < depth; r++) {
    const m = sequences[r].slice(starts[r], starts[r] + l);
    motifs.push(m);
    for (let c = 0; c < l; c++) {
      const idx = ALPHABET.indexOf(m[c]);
      if (idx !== -1) counts[idx][c] += 1;
    }
  }

  let score = 0;
  let totalDist = 0;
  const consensus = [];
  const winCells = [];

  for (let c = 0; c < l; c++) {
    let bestCnt = 0;
    let bestIdx = 0;
    for (let r = 0; r < ALPHABET.length; r++) {
      if (counts[r][c] > bestCnt) {
        bestCnt = counts[r][c];
        bestIdx = r;
      }
    }
    score += bestCnt;
    totalDist += depth - bestCnt;
    consensus.push(ALPHABET[bestIdx]);
    if (bestCnt > 0) winCells.push([bestIdx, c]);
  }

  const t = sequences.length;
  const optimistic = score + (t - depth) * l;

  return {
    counts,
    motifs,
    score,
    totalDist,
    optimistic,
    consensus: consensus.join(''),
    winCells,
    maxScore: t * l,
  };
}

function countSubtreeLeaves(startsPerSeq, depth) {
  let prod = 1;
  for (let i = depth; i < startsPerSeq.length; i++) {
    prod *= startsPerSeq[i];
  }
  return prod;
}

// =============================================================================
// موتور خالص الگوریتم Branch-and-Bound vs Brute Force Motif Search
// =============================================================================
function computeFrames({ sequences, l, mode = 'bnb' }) {
  const t = sequences.length;
  const startsPerSeq = sequences.map((seq) => Math.max(1, seq.length - l + 1));
  const totalPossibleLeaves = startsPerSeq.reduce((acc, k) => acc * k, 1);
  const maxFrames = 140;

  const nodeState = new Map(); // id -> { id, label, depth, status, starts, score, optimistic, prunedLeaves }
  const edges = new Map(); // key -> { id, source, target, status }

  nodeState.set('root', {
    id: 'root',
    label: '∅',
    depth: 0,
    status: 'visited',
    starts: [],
    score: 0,
    optimistic: t * l,
    prunedLeaves: 0,
  });

  const snapshotGraph = (activeId = null, bestId = null) => {
    const nodes = [];
    for (const n of nodeState.values()) {
      nodes.push({
        id: n.id,
        kind: n.id === 'root' ? 'hub' : n.depth === t ? 'leaf' : 'internal',
        isWin: n.id === bestId,
        isNewInternal: n.id === activeId,
        metaStatus: n.status, // custom: 'visited' | 'active' | 'pruned' | 'best'
        displayLabel: n.label,
        prefixStarts: n.starts,
        depth: n.depth,
        score: n.score,
        optimistic: n.optimistic,
        prunedLeaves: n.prunedLeaves,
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

  let bestScore = -1;
  let bestStarts = null;
  let bestConsensus = '';
  let bestNodeId = null;
  let visitedLeaves = 0;
  let visitedNodes = 0;
  let prunedBranches = 0;
  let prunedLeavesCount = 0;
  let truncated = false;

  const frames = [];

  // گام ۰: حالت آغازین (قابل ویرایش)
  const zeroEval = evaluatePrefix(sequences, [], 0, l);
  frames.push({
    type: 'init',
    status: `گام آغازین: ${mode === 'bnb' ? 'Branch-and-Bound (ByPass)' : 'جستجوی جامع (NextLeaf)'} | کل برگ‌ها: ${totalPossibleLeaves}`,
    mode,
    sequences: sequences.slice(),
    l,
    depth: 0,
    starts: [],
    activeId: 'root',
    evalInfo: zeroEval,
    bestScore: 0,
    bestStarts: null,
    bestConsensus: '',
    visitedNodes: 0,
    visitedLeaves: 0,
    prunedBranches: 0,
    prunedLeavesCount: 0,
    totalPossibleLeaves,
    truncated: false,
    graph: snapshotGraph('root', null),
  });

  // پیمایش DFS روی درخت پیشوندی (معادل NextLeaf و ByPass در اسلاید)
  const dfs = (prefix) => {
    if (frames.length >= maxFrames) {
      truncated = true;
      return;
    }

    const depth = prefix.length;
    const parentId = nodeIdOf(prefix.slice(0, depth - 1));
    const curId = nodeIdOf(prefix);
    const ev = evaluatePrefix(sequences, prefix, depth, l);
    visitedNodes += 1;

    nodeState.set(curId, {
      id: curId,
      label: prefix.map((x) => x + 1).join(','),
      depth,
      status: 'active',
      starts: prefix.slice(),
      score: ev.score,
      optimistic: ev.optimistic,
      prunedLeaves: 0,
    });

    edges.set(eKey(parentId, curId), {
      id: eKey(parentId, curId),
      source: parentId,
      target: curId,
      status: 'active',
    });

    // حالت هرس در Branch-and-Bound
    if (mode === 'bnb' && depth < t && ev.optimistic < bestScore) {
      const skipped = countSubtreeLeaves(startsPerSeq, depth);
      prunedBranches += 1;
      prunedLeavesCount += skipped;

      nodeState.get(curId).status = 'pruned';
      nodeState.get(curId).prunedLeaves = skipped;
      edges.get(eKey(parentId, curId)).status = 'pruned';

      frames.push({
        type: 'prune',
        status: `هرس (ByPass) در (${prefix.map((x) => x + 1).join(',')}) — حد بالا ${ev.optimistic} < ${bestScore}`,
        mode,
        sequences: sequences.slice(),
        l,
        depth,
        starts: prefix.slice(),
        activeId: curId,
        evalInfo: ev,
        bestScore: Math.max(0, bestScore),
        bestStarts: bestStarts ? bestStarts.slice() : null,
        bestConsensus,
        visitedNodes,
        visitedLeaves,
        prunedBranches,
        prunedLeavesCount,
        totalPossibleLeaves,
        skippedLeaves: skipped,
        truncated: false,
        graph: snapshotGraph(curId, bestNodeId),
      });
      return;
    }

    // حالت برگ کامل (depth === t)
    if (depth === t) {
      visitedLeaves += 1;
      const improved = ev.score > bestScore;
      if (improved) {
        if (bestNodeId && nodeState.has(bestNodeId)) {
          nodeState.get(bestNodeId).status = 'visited';
        }
        bestScore = ev.score;
        bestStarts = prefix.slice();
        bestConsensus = ev.consensus;
        bestNodeId = curId;
        nodeState.get(curId).status = 'best';
        edges.get(eKey(parentId, curId)).status = 'best';
      } else {
        nodeState.get(curId).status = 'visited';
        edges.get(eKey(parentId, curId)).status = 'visited';
      }

      frames.push({
        type: improved ? 'best' : 'leaf',
        status: improved
          ? `برگ جدید بهینه! s=(${prefix.map((x) => x + 1).join(',')}) | Score=${ev.score}`
          : `بررسی برگ s=(${prefix.map((x) => x + 1).join(',')}) | Score=${ev.score}`,
        mode,
        sequences: sequences.slice(),
        l,
        depth,
        starts: prefix.slice(),
        activeId: curId,
        evalInfo: ev,
        bestScore,
        bestStarts: bestStarts.slice(),
        bestConsensus,
        visitedNodes,
        visitedLeaves,
        prunedBranches,
        prunedLeavesCount,
        totalPossibleLeaves,
        improved,
        truncated: false,
        graph: snapshotGraph(curId, bestNodeId),
      });
      return;
    }

    // گره داخلی در حال گسترش
    if (mode === 'bnb' || depth < t) {
      frames.push({
        type: 'visit',
        status: `گره پیشوند s=(${prefix.map((x) => x + 1).join(',')}) | Score=${ev.score} | Opt=${ev.optimistic}`,
        mode,
        sequences: sequences.slice(),
        l,
        depth,
        starts: prefix.slice(),
        activeId: curId,
        evalInfo: ev,
        bestScore: Math.max(0, bestScore),
        bestStarts: bestStarts ? bestStarts.slice() : null,
        bestConsensus,
        visitedNodes,
        visitedLeaves,
        prunedBranches,
        prunedLeavesCount,
        totalPossibleLeaves,
        truncated: false,
        graph: snapshotGraph(curId, bestNodeId),
      });
    }

    const kMax = startsPerSeq[depth];
    for (let pos = 0; pos < kMax; pos++) {
      dfs([...prefix, pos]);
      if (truncated) break;
    }

    if (nodeState.get(curId)?.status === 'active') {
      nodeState.get(curId).status = 'visited';
    }
    if (edges.get(eKey(parentId, curId))?.status === 'active') {
      edges.get(eKey(parentId, curId)).status = 'visited';
    }
  };

  const k0 = startsPerSeq[0];
  for (let pos = 0; pos < k0; pos++) {
    dfs([pos]);
    if (truncated) break;
  }

  // فریم نهایی
  const finalEval = bestStarts ? evaluatePrefix(sequences, bestStarts, t, l) : zeroEval;
  frames.push({
    type: 'final',
    status: `پایان جستجو — Best=${bestConsensus || '—'} | Score=${Math.max(0, bestScore)} | هرس: ${prunedLeavesCount} برگ`,
    mode,
    sequences: sequences.slice(),
    l,
    depth: t,
    starts: bestStarts ? bestStarts.slice() : [],
    activeId: bestNodeId,
    evalInfo: finalEval,
    bestScore: Math.max(0, bestScore),
    bestStarts: bestStarts ? bestStarts.slice() : null,
    bestConsensus,
    visitedNodes,
    visitedLeaves,
    prunedBranches,
    prunedLeavesCount,
    totalPossibleLeaves,
    truncated,
    graph: snapshotGraph(bestNodeId, bestNodeId),
  });

  return frames;
}

// =============================================================================
// حاشیه‌نویسی درخت پیشوندی در GraphView بدون تغییر GraphView.js
// =============================================================================
function decorateMotifTree(graphSlot, frame, onNodeHover) {
  const byId = new Map(frame.graph.nodes.map((n) => [n.id, n]));

  graphSlot.querySelectorAll('g.d3-node').forEach((g) => {
    const id = g.dataset.id;
    const node = byId.get(id);
    if (!node) return;

    const circle = g.querySelector('circle');
    const text = g.querySelector('text');
    if (text) {
      text.textContent = node.metaStatus === 'pruned' ? `${node.displayLabel}×` : node.displayLabel;
      text.setAttribute('font-size', node.displayLabel.length > 3 ? '9.5' : '11');
    }

    if (circle) {
      if (node.metaStatus === 'pruned') {
        circle.setAttribute('fill', '#450a0a');
        circle.setAttribute('stroke', '#ef4444');
        circle.setAttribute('stroke-dasharray', '3,2');
        circle.setAttribute('stroke-width', '2.2');
        g.style.opacity = '0.72';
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

function highlightMotifWindows(seqSlot, frame) {
  if (!frame || !frame.starts.length) return;
  for (let r = 0; r < frame.starts.length; r++) {
    const start = frame.starts[r];
    for (let c = start; c < start + frame.l; c++) {
      const el = seqSlot.querySelector(`span[data-seq="${r}"][data-col="${c}"]`);
      if (!el) continue;
      el.classList.remove('text-slate-200', 'bg-slate-950', 'border-slate-800');
      el.classList.add(
        frame.type === 'prune' ? 'bg-rose-500/20' : frame.type === 'best' || frame.type === 'final' ? 'bg-emerald-500/20' : 'bg-amber-500/20',
        frame.type === 'prune' ? 'border-rose-500/50' : frame.type === 'best' || frame.type === 'final' ? 'border-emerald-500/50' : 'border-amber-500/50',
        frame.type === 'prune' ? 'text-rose-200' : frame.type === 'best' || frame.type === 'final' ? 'text-emerald-200' : 'text-amber-200',
        'font-bold'
      );
    }
  }
}

// =============================================================================
// ساخت متن فرمول زنده
// =============================================================================
function buildFormulaPayload(frame, { hoverNode = null, hoverCell = null } = {}) {
  if (!frame) return { title: 'محاسبه‌ی زنده:', html: '—' };

  if (hoverNode) {
    const sLabel = hoverNode.prefixStarts?.length
      ? `(${hoverNode.prefixStarts.map((x) => x + 1).join(',')})`
      : '∅';
    const extra =
      hoverNode.metaStatus === 'pruned'
        ? ` | <span class="text-rose-400 font-bold">Pruned (${hoverNode.prunedLeaves} leaves)</span>`
        : '';
    return {
      title: `هاور روی گره پیشوند ${sLabel}:`,
      html: `depth=${hoverNode.depth}/${frame.sequences.length} | Score=${hoverNode.score} | Opt=${hoverNode.optimistic} vs Best=${frame.bestScore}${extra}`,
    };
  }

  if (hoverCell && hoverCell.sourceId === 'bb-counts') {
    const col = Number(hoverCell.c);
    if (Number.isFinite(col) && col >= 0 && col < frame.l) {
      const colCounts = ALPHABET.map((b, r) => `${b}:${frame.evalInfo.counts[r][col]}`).join(' ');
      const maxVal = Math.max(...ALPHABET.map((_, r) => frame.evalInfo.counts[r][col]));
      const freq = frame.depth > 0 ? (maxVal / frame.depth).toFixed(2) : '0';
      return {
        title: `ستون ${col + 1} از ماتریس Counts/Profile (هاور زنده):`,
        html: `[ ${colCounts} ]  |  max=${maxVal} (freq=${freq})`,
      };
    }
  }

  const ev = frame.evalInfo;
  const t = frame.sequences.length;
  const check =
    frame.depth === t && frame.starts.length === t
      ? `  |  Score(${ev.score}) + Dist(${ev.totalDist}) = ${ev.score + ev.totalDist} = l·t (${frame.l * t})`
      : '';

  if (frame.type === 'prune') {
    return {
      title: 'تصمیم هرس (Branch-and-Bound ByPass):',
      html: `<div>Opt = Score(${ev.score}) + (${t}-${frame.depth})·${frame.l} = <span class="text-rose-400 font-bold">${ev.optimistic}</span> &lt; BestScore(${frame.bestScore}) → <span class="text-rose-400 font-bold">ByPass() [-${frame.skippedLeaves} برگ]</span></div>`,
    };
  }

  if (frame.type === 'best' || frame.type === 'final') {
    const truncWarn = frame.truncated
      ? `<div class="text-amber-400 text-[11px]">نمایش درخت به ۱۴۰ گام محدود شد تا رابط کاربری روان بماند.</div>`
      : '';
    return {
      title: frame.type === 'final' ? 'بهترین موتیف پیداشده:' : 'بهبود BestScore!',
      html: `<div>Consensus = <span class="text-emerald-400 font-bold">${frame.bestConsensus || '—'}</span> | BestScore = <span class="text-emerald-400 font-bold">${frame.bestScore}</span>${check}</div>${truncWarn}`,
    };
  }

  return {
    title: 'حد بالای خوش‌بینانه (OptimisticScore):',
    html: `Opt = Score(${ev.score}) + (${t}-${frame.depth})·${frame.l} = <span class="text-cyan-300 font-bold">${ev.optimistic}</span>  |  BestScore = <span class="text-amber-300 font-bold">${frame.bestScore}</span>${check}`,
  };
}

// =============================================================================
// رابط استاندارد پلاگین الگوریتم
// =============================================================================
export const branchAndBoundMotif = {
  meta: {
    id: 'branch-and-bound-motif',
    name: 'آزمایشگاه Branch-and-Bound Motif',
    shortName: 'B&B Motif Search',
    chapter: 'فصل ۴ — یافتن موتیف',
    badge: 'BB',
    description: 'مقایسه جستجوی جامع (NextLeaf) و هرس شاخه‌وحد (ByPass) روی درخت پیشوندی موتیف‌ها.',
  },

  presets: {
    defaultId: 'planted3',
    list: [
      { id: 'planted3', label: 'موتیف کاشته‌شده (ACGT)' },
      { id: 'noisy3', label: 'موتیف با ۱ جهش (ATG[C/G])' },
      { id: 'fourSeq', label: '۴ توالی (l=3, k=3)' },
      { id: 'random', label: 'تصادفی' },
    ],
    getPreset(id) {
      if (id === 'random') return generateRandomMotifInput();
      const p = PRESET_DATA[id] ?? PRESET_DATA.planted3;
      return { sequences: p.sequences.slice(), l: p.l };
    },
  },

  computeFrames,

  mount({ container, eventBus, player, onToolbarSync }) {
    container.innerHTML = `
      <!-- ستون چپ (~58%): درخت پیشوندی D3.js -->
      <section class="relative w-full lg:w-[58%] h-[46vh] lg:h-full bg-[#070b14] border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden">
        <div data-slot="graph" class="w-full h-full"></div>
        <!-- شمارنده فشرده گره‌های بررسی‌شده و هرس‌شده -->
        <div class="absolute bottom-2.5 left-3 flex items-center gap-1.5 pointer-events-none">
          <span data-role="visited-badge" class="px-2 py-0.5 rounded-md bg-slate-900/90 border border-slate-700 text-[11px] font-semibold text-sky-300 ltr-mono">Leaves: 0</span>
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
                  <input data-input="l" type="number" min="2" max="5" step="1" class="w-9 bg-transparent text-xs font-bold text-center ltr-mono text-amber-300 outline-none" />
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
          <div data-slot="matrix-counts"></div>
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
      format: fmtCount,
      hintText: 'درخت پیشوندی s=(s₁..sₜ) • گره‌های قرمز = هرس‌شده',
    });

    const seqView = new SequenceView({
      container: seqSlot,
      eventBus,
      titleHtml: 'توالی‌های DNA و پنجره‌های <span class="ltr-mono text-amber-400">l-mer</span>',
      dotColorClass: 'bg-amber-400',
      subtitleHtml: 'Active Motif',
    });

    const countsView = new MatrixView({
      container: container.querySelector('[data-slot="matrix-counts"]'),
      id: 'bb-counts',
      titleHtml: `ماتریس <span class="ltr-mono text-emerald-400">Counts / Profile</span>`,
      dotColorClass: 'bg-emerald-400',
      subtitleHtml: 'Consensus',
      editableHint: '',
      eventBus,
    });

    const formulaBar = new FormulaBar({
      container: container.querySelector('[data-slot="formula-bar"]'),
      eventBus,
      defaultTitle: 'حد بالای خوش‌بینانه:',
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

      visitedBadge.textContent = `Leaves: ${frame.visitedLeaves}/${frame.totalPossibleLeaves}`;
      prunedBadge.textContent = `Pruned: ${frame.prunedLeavesCount}`;

      eventBus.emit('highlight:pair', null);
      eventBus.emit('sequence:highlight', null);

      seqView.render({
        mode: 'raw',
        subtitle: frame.bestConsensus ? `Best: ${frame.bestConsensus} (${frame.bestScore})` : 'در حال جستجو...',
        sequences: frame.sequences.map((seq, i) => ({
          label: `S${i + 1}`,
          chars: seq,
        })),
      });
      highlightMotifWindows(seqSlot, frame);

      const colLabels = Array.from({ length: frame.l }, (_, i) => String(i + 1));
      const rowSums = frame.evalInfo.counts.map((r) => r.reduce((a, b) => a + b, 0));
      countsView.render({
        rowLabels: ALPHABET,
        colLabels,
        matrix: frame.evalInfo.counts,
        summaryColumn: { label: 'Σ', values: rowSums },
        maskDiagonal: false,
        winCells: frame.evalInfo.winCells,
        symmetricWin: false,
        interactiveHover: true,
        format: fmtCount,
      });

      eventBus.emit('formula:update', buildFormulaPayload(frame));
      graphView.render(frame.graph, { status: frame.status, resetPositions });
      decorateMotifTree(graphSlot, frame, (hoverNode) => {
        eventBus.emit('formula:update', buildFormulaPayload(frame, { hoverNode }));
      });
    };

    const onInputChange = () => {
      const nextL = Math.max(2, Math.min(5, Number(inputs.l.value) || 4));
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
        if (payload && payload.sourceId === 'bb-counts' && Number.isFinite(payload.c) && frame.starts.length) {
          const chars = frame.starts.map((start, seqIndex) => ({
            seqIndex,
            index: start + payload.c,
          }));
          eventBus.emit('sequence:highlight', { chars });
        } else {
          eventBus.emit('sequence:highlight', null);
        }
      }),
    ];

    rebuild({ keepStep: false, resetPositions: true });

    return {
      loadPreset(presetId) {
        currentPresetId = presetId;
        const next = branchAndBoundMotif.presets.getPreset(presetId);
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
        countsView.destroy();
        formulaBar.destroy();
        container.innerHTML = '';
      },
    };
  },
};