import './style.css';
import { EventBus } from './core/eventBus.js';
import { StepPlayer } from './core/player.js';
import { algorithms, getAlgorithmById } from './algorithms/registry.js';

const toolbarEl = document.getElementById('toolbar');
const workspaceEl = document.getElementById('workspace');

const eventBus = new EventBus();
const player = new StepPlayer({ eventBus, intervalMs: 1500, bindKeyboard: true });

let activeAlgo = null;
let activeInstance = null;

// =============================================================================
// ساخت نوار ابزار فشرده یک‌ردیفه بالا
// =============================================================================
toolbarEl.innerHTML = `
  <!-- عنوان و انتخابگر الگوریتم -->
  <div class="flex items-center gap-2.5">
    <div
      id="algoBadge"
      class="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-xs font-bold ltr-mono text-white shadow shadow-indigo-500/30"
    >
      NJ
    </div>
    <h1 id="algoTitle" class="hidden sm:block text-sm sm:text-base font-bold tracking-tight text-slate-100">
      آزمایشگاه Bio-Algo
    </h1>
    <select
      id="algoSelect"
      class="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-indigo-500 cursor-pointer"
      title="انتخاب الگوریتم"
    >
      ${algorithms
        .map(
          (a) =>
            `<option value="${a.meta.id}">${a.meta.shortName ?? a.meta.name} (${a.meta.chapter})</option>`
        )
        .join('')}
    </select>
  </div>

  <!-- انتخابگر مثال + کنترل اندازه ورودی (در صورت پشتیبانی الگوریتم) -->
  <div class="flex flex-wrap items-center gap-1.5">
    <select
      id="presetSelect"
      class="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 cursor-pointer"
    ></select>

    <div
      id="leafControls"
      class="inline-flex items-center bg-slate-800 border border-slate-700 rounded-lg p-0.5"
    >
      <button
        type="button"
        id="btnRemoveLeaf"
        class="px-2 py-1 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-700 rounded-md transition disabled:opacity-35"
        title="کاهش تعداد برگ"
      >
        − برگ
      </button>
      <span id="leafCountBadge" class="px-2 text-xs font-bold text-indigo-400 ltr-mono">n=4</span>
      <button
        type="button"
        id="btnAddLeaf"
        class="px-2 py-1 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-700 rounded-md transition disabled:opacity-35"
        title="افزایش تعداد برگ"
      >
        + برگ
      </button>
    </div>
  </div>

  <!-- کنترل‌های گام‌به‌گام -->
  <div class="flex items-center gap-1.5">
    <button
      type="button"
      id="btnPrev"
      class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium transition disabled:opacity-35"
    >
      قبلی
    </button>
    <button
      type="button"
      id="btnPlay"
      class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition min-w-[68px]"
    >
      پخش
    </button>
    <button
      type="button"
      id="btnNext"
      class="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition disabled:opacity-35"
    >
      بعدی
    </button>
    <button
      type="button"
      id="btnReset"
      class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 hover:text-rose-300 border border-slate-700 text-xs font-medium transition"
    >
      ریست
    </button>
    <span
      id="stepBadge"
      class="mr-1 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-cyan-300 whitespace-nowrap"
    >
      گام ۱ از ۱
    </span>
  </div>
`;

const els = {
  algoBadge: document.getElementById('algoBadge'),
  algoTitle: document.getElementById('algoTitle'),
  algoSelect: document.getElementById('algoSelect'),
  presetSelect: document.getElementById('presetSelect'),
  leafControls: document.getElementById('leafControls'),
  btnRemoveLeaf: document.getElementById('btnRemoveLeaf'),
  btnAddLeaf: document.getElementById('btnAddLeaf'),
  leafCountBadge: document.getElementById('leafCountBadge'),
  btnPrev: document.getElementById('btnPrev'),
  btnPlay: document.getElementById('btnPlay'),
  btnNext: document.getElementById('btnNext'),
  btnReset: document.getElementById('btnReset'),
  stepBadge: document.getElementById('stepBadge'),
};

// همگام‌سازی کنترل‌های پخش در نوار ابزار
player.onChange(({ step, total, isPlaying }) => {
  els.stepBadge.textContent = `گام ${total > 0 ? step + 1 : 0} از ${total}`;
  els.btnPrev.disabled = step <= 0;
  els.btnNext.disabled = total === 0 || step >= total - 1;
  els.btnPlay.textContent = isPlaying ? 'توقف' : 'پخش';
});

function mountAlgorithm(id) {
  player.pause();
  activeInstance?.destroy();
  eventBus.clear();

  activeAlgo = getAlgorithmById(id);
  els.algoSelect.value = activeAlgo.meta.id;
  els.algoBadge.textContent = activeAlgo.meta.badge;
  els.algoTitle.textContent = activeAlgo.meta.name;
  document.title = `${activeAlgo.meta.name} | Bio-Algo Lab`;

  // پر کردن گزینه‌های مثال پیش‌فرض
  const presets = activeAlgo.presets?.list ?? [];
  els.presetSelect.classList.toggle('hidden', presets.length === 0);
  els.presetSelect.innerHTML = presets
    .map((p) => `<option value="${p.id}">${p.label}</option>`)
    .join('');

  // نمایش کنترل − برگ / + برگ تنها در صورت تعریف leafBounds توسط الگوریتم
  const hasLeafBounds = Boolean(activeAlgo.presets?.leafBounds);
  els.leafControls.classList.toggle('hidden', !hasLeafBounds);

  activeInstance = activeAlgo.mount({
    container: workspaceEl,
    eventBus,
    player,
    onToolbarSync({ presetId, leafCount, minLeaves, maxLeaves }) {
      if (presetId && els.presetSelect.value !== presetId) {
        els.presetSelect.value = presetId;
      }
      if (hasLeafBounds && Number.isFinite(leafCount)) {
        els.leafCountBadge.textContent = `n=${leafCount}`;
        els.btnRemoveLeaf.disabled = leafCount <= minLeaves;
        els.btnAddLeaf.disabled = leafCount >= maxLeaves;
      }
    },
  });
}

// رویدادهای نوار ابزار
els.algoSelect.addEventListener('change', (e) => {
  mountAlgorithm(e.target.value);
});

els.presetSelect.addEventListener('change', (e) => {
  player.pause();
  activeInstance?.loadPreset?.(e.target.value);
});

els.btnAddLeaf.addEventListener('click', () => {
  player.pause();
  activeInstance?.changeLeafCount?.(1);
});

els.btnRemoveLeaf.addEventListener('click', () => {
  player.pause();
  activeInstance?.changeLeafCount?.(-1);
});

els.btnPrev.addEventListener('click', () => {
  player.pause();
  player.prev();
});

els.btnNext.addEventListener('click', () => {
  player.pause();
  player.next();
});

els.btnPlay.addEventListener('click', () => {
  player.togglePlay();
});

els.btnReset.addEventListener('click', () => {
  player.reset({ resetPositions: true });
});

// راه‌اندازی اولیه با اولین الگوریتم ثبت‌شده
mountAlgorithm(algorithms[0].meta.id);