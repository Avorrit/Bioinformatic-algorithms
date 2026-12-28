/**
 * نمایشگر فشرده و قابل استفاده مجدد توالی و هم‌ترازی (مناسب برای Ch2, Ch4, Ch5)
 * پشتیبانی از نمایش ۲ یا چند توالی، ردیف نشانگر match/mismatch/gap و هایلایت متقابل از طریق EventBus
 */
export class SequenceView {
  constructor({
    container,
    eventBus = null,
    titleHtml = 'تراز توالی‌ها',
    dotColorClass = 'bg-emerald-400',
    subtitleHtml = '',
  }) {
    this.container = container;
    this.eventBus = eventBus;
    this._unsubs = [];

    this.container.innerHTML = `
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-3">
        <div class="flex items-center justify-between gap-2 mb-2.5">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${dotColorClass}"></span>
            <h2 class="text-xs sm:text-sm font-bold text-slate-200">${titleHtml}</h2>
          </div>
          <span data-role="subtitle" class="text-[11px] text-slate-400 ltr-mono">${subtitleHtml}</span>
        </div>
        <div data-role="body" class="overflow-x-auto py-0.5"></div>
      </div>
    `;

    this.bodyEl = this.container.querySelector('[data-role="body"]');
    this.subtitleEl = this.container.querySelector('[data-role="subtitle"]');

    if (this.eventBus) {
      this._unsubs.push(
        this.eventBus.on('sequence:highlight', (payload) => this.applyHighlight(payload))
      );
    }
  }

  /**
   * رنگ‌بندی ستون‌های هم‌ترازی بر اساس مقایسه جفت‌توالی
   */
  _classifyColumn(a, b, mode) {
    if (mode === 'raw') {
      return {
        cellClass: 'text-slate-200 bg-slate-950 border-slate-800',
        indChar: '',
        indClass: '',
      };
    }
    if (a === '-' || b === '-') {
      return {
        cellClass: 'text-slate-500 bg-slate-950/60 border-slate-800/70',
        indChar: ' ',
        indClass: 'text-slate-600',
      };
    }
    if (a === b) {
      return {
        cellClass: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40 font-bold',
        indChar: '|',
        indClass: 'text-emerald-400 font-bold',
      };
    }
    return {
      cellClass: 'text-rose-300 bg-rose-500/15 border-rose-500/35 font-semibold',
      indChar: '·',
      indClass: 'text-amber-400 font-bold',
    };
  }

  applyHighlight(payload) {
    this.bodyEl
      .querySelectorAll('.seq-hl')
      .forEach((el) => el.classList.remove('seq-hl', 'ring-2', 'ring-sky-400', 'bg-sky-500/25', 'text-sky-100'));

    if (!payload) return;

    // هایلایت ستون‌های مشترک (مثلاً هنگام هاور روی تراز یا موتیف)
    if (Array.isArray(payload.colIndices)) {
      for (const c of payload.colIndices) {
        this.bodyEl
          .querySelectorAll(`[data-col="${c}"]`)
          .forEach((el) => el.classList.add('seq-hl', 'ring-2', 'ring-sky-400', 'bg-sky-500/25', 'text-sky-100'));
      }
    }

    // هایلایت دقیق یک کاراکتر خاص در یک ردیف خاص (مثلاً هنگام هاور روی سلول DP)
    if (Array.isArray(payload.chars)) {
      for (const { seqIndex, index } of payload.chars) {
        if (index === null || index === undefined || index < 0) continue;
        this.bodyEl
          .querySelectorAll(`[data-seq="${seqIndex}"][data-orig-idx="${index}"]`)
          .forEach((el) => el.classList.add('seq-hl', 'ring-2', 'ring-sky-400', 'bg-sky-500/25', 'text-sky-100'));
      }
    }
  }

  /**
   * رندر ۲ یا چند توالی به‌صورت ردیف‌های هم‌راستا
   * @param {Object} opts
   * @param {Array<{label: string, chars: string|string[], startIndex?: number, origIndices?: number[]}>} opts.sequences
   * @param {'aligned'|'raw'} [opts.mode='aligned']
   * @param {string|null} [opts.indicator=null] ردیف نشانگر سفارشی (در صورت null برای ۲ توالی هم‌طول خودکار ساخته می‌شود)
   * @param {string} [opts.subtitle] متن اختیاری زیرعنوان
   * @param {string} [opts.emptyMessage]
   */
  render({
    sequences = [],
    mode = 'aligned',
    indicator = null,
    subtitle = null,
    emptyMessage = 'توالی‌ای برای نمایش وجود ندارد.',
  }) {
    if (subtitle !== null && this.subtitleEl) {
      this.subtitleEl.textContent = subtitle;
    }

    if (!sequences.length) {
      this.bodyEl.innerHTML = `<div class="text-center py-4 text-xs text-slate-500">${emptyMessage}</div>`;
      return;
    }

    const normalized = sequences.map((seq) => {
      const arr = Array.isArray(seq.chars) ? seq.chars : String(seq.chars ?? '').split('');
      const start = seq.startIndex ?? 0;
      const origIndices = seq.origIndices ?? arr.map((ch, idx) => (ch === '-' ? -1 : start + idx));
      return { label: seq.label ?? '', chars: arr, origIndices };
    });

    const isPair = normalized.length === 2;
    const maxLen = Math.max(0, ...normalized.map((s) => s.chars.length));
    const showIndicator =
      mode === 'aligned' && isPair && normalized[0].chars.length === normalized[1].chars.length && maxLen > 0;

    let html = `<div class="ltr-mono inline-flex flex-col gap-1 min-w-full items-center">`;

    normalized.forEach((seq, seqIdx) => {
      html += `<div class="flex items-center gap-1">`;
      html += `<span class="w-6 text-right text-[11px] font-bold text-slate-400 shrink-0">${seq.label}</span>`;
      html += `<div class="flex items-center gap-[3px]">`;

      for (let c = 0; c < seq.chars.length; c++) {
        const ch = seq.chars[c];
        const origIdx = seq.origIndices[c];
        let style = this._classifyColumn(ch, ch, 'raw');

        if (showIndicator) {
          style = this._classifyColumn(normalized[0].chars[c], normalized[1].chars[c], 'aligned');
        } else if (mode === 'aligned' && ch === '-') {
          style = this._classifyColumn('-', '-', 'aligned');
        }

        html += `<span
          data-seq="${seqIdx}"
          data-col="${c}"
          data-orig-idx="${origIdx}"
          class="inline-flex items-center justify-center w-7 h-7 rounded-md border text-xs transition cursor-default ${style.cellClass}"
          title="${seq.label}[${origIdx >= 0 ? origIdx + 1 : 'gap'}] = ${ch}"
        >${ch}</span>`;
      }

      if (seq.chars.length === 0) {
        html += `<span class="text-xs text-slate-600 px-2">—</span>`;
      }

      html += `</div></div>`;

      // درج ردیف نشانگر match/mismatch/gap بین ردیف اول و دوم در حالت جفت‌توالی
      if (seqIdx === 0 && showIndicator) {
        html += `<div class="flex items-center gap-1 h-4">`;
        html += `<span class="w-6 shrink-0"></span>`;
        html += `<div class="flex items-center gap-[3px]">`;
        for (let c = 0; c < maxLen; c++) {
          const ind =
            indicator !== null
              ? indicator[c] ?? ' '
              : this._classifyColumn(normalized[0].chars[c], normalized[1].chars[c], 'aligned').indChar;
          const indClass =
            ind === '|'
              ? 'text-emerald-400 font-bold'
              : ind === '·'
              ? 'text-amber-400 font-bold'
              : 'text-slate-600';
          html += `<span data-col="${c}" class="inline-flex items-center justify-center w-7 h-4 text-xs leading-none rounded ${indClass}">${ind === ' ' ? '&nbsp;' : ind}</span>`;
        }
        html += `</div></div>`;
      }
    });

    html += `</div>`;
    this.bodyEl.innerHTML = html;

    // رویداد هاور روی کاراکترهای توالی برای کاربردهای متقابل (Ch2, Ch4, Ch5)
    if (this.eventBus) {
      this.bodyEl.querySelectorAll('span[data-seq]').forEach((el) => {
        el.addEventListener('mouseenter', () => {
          const seqIndex = Number(el.dataset.seq);
          const colIndex = Number(el.dataset.col);
          const origIndex = Number(el.dataset.origIdx);
          this.eventBus.emit('sequence:hover', {
            seqIndex,
            colIndex,
            origIndex,
            char: el.textContent,
          });
        });
        el.addEventListener('mouseleave', () => {
          this.eventBus.emit('sequence:hover', null);
        });
      });
    }
  }

  destroy() {
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
    this.container.innerHTML = '';
  }
}