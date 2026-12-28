const defaultFormat = (val) => {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 10) / 10;
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  return Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
};

/**
 * نمایشگر ماتریس فشرده و قابل استفاده مجدد
 * مناسب برای ماتریس‌های فاصله (D)، همسایه‌یابی (D*) و جداول برنامه‌نویسی پویا (DP)
 */
export class MatrixView {
  constructor({
    container,
    id = '',
    titleHtml,
    dotColorClass = 'bg-sky-400',
    subtitleHtml = '',
    editableHint = 'قابل ویرایش مستقیم',
    actionButtonLabel = '',
    onActionClick = null,
    eventBus = null,
  }) {
    this.container = container;
    this.id = id;
    this.eventBus = eventBus;
    this.onActionClick = onActionClick;
    this._unsubs = [];

    this.container.innerHTML = `
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-3">
        <div class="flex items-center justify-between gap-2 mb-2">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${dotColorClass}"></span>
            <h2 class="text-xs sm:text-sm font-bold text-slate-200">${titleHtml}</h2>
          </div>
          <div class="flex items-center gap-2">
            ${
              actionButtonLabel
                ? `<button type="button" data-role="action-btn" class="hidden px-2 py-0.5 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-[11px] font-medium text-indigo-300 transition">${actionButtonLabel}</button>`
                : ''
            }
            ${
              editableHint
                ? `<span data-role="edit-hint" class="hidden text-[11px] text-slate-400">${editableHint}</span>`
                : ''
            }
            ${
              subtitleHtml
                ? `<span data-role="subtitle" class="text-[11px] text-slate-400 ltr-mono">${subtitleHtml}</span>`
                : ''
            }
          </div>
        </div>
        <div data-role="table-wrap" class="overflow-x-auto py-0.5"></div>
      </div>
    `;

    this.tableWrap = this.container.querySelector('[data-role="table-wrap"]');
    this.actionBtn = this.container.querySelector('[data-role="action-btn"]');
    this.editHintEl = this.container.querySelector('[data-role="edit-hint"]');

    if (this.actionBtn && this.onActionClick) {
      this._onAction = () => this.onActionClick();
      this.actionBtn.addEventListener('click', this._onAction);
    }

    if (this.eventBus) {
      this._unsubs.push(
        this.eventBus.on('highlight:pair', (payload) => this.applyHighlight(payload))
      );
    }
  }

  applyHighlight(payload) {
    this.container.querySelectorAll('.cross-hl').forEach((el) => el.classList.remove('cross-hl'));
    this.container
      .querySelectorAll('.cross-hl-head')
      .forEach((el) => el.classList.remove('cross-hl-head'));

    if (!payload) return;
    const { a, b, cells } = payload;

    if (a !== undefined && b !== undefined) {
      this.container
        .querySelectorAll(`[data-pair="${a}|${b}"], [data-pair="${b}|${a}"]`)
        .forEach((el) => el.classList.add('cross-hl'));

      this.container
        .querySelectorAll(`[data-summary="${a}"], [data-summary="${b}"]`)
        .forEach((el) => el.classList.add('cross-hl'));

      this.container
        .querySelectorAll(`[data-head="${a}"], [data-head="${b}"]`)
        .forEach((el) => el.classList.add('cross-hl-head'));
    }

    // پشتیبانی اختیاری برای الگوریتم‌های آینده (مثل هايلایت سلول‌های هم‌ترازی DP)
    if (Array.isArray(cells)) {
      for (const [r, c] of cells) {
        this.container
          .querySelectorAll(`[data-cell="${r},${c}"]`)
          .forEach((el) => el.classList.add('cross-hl'));
      }
    }
  }

  render({
    rowLabels,
    colLabels = rowLabels,
    matrix,
    summaryColumn = null,
    editable = false,
    onEdit = null,
    showActionButton = false,
    showEditableHint = false,
    diagonalText = '0',
    maskDiagonal = true,
    winCells = [],
    symmetricWin = true,
    interactiveHover = false,
    format = defaultFormat,
    emptyMessage = 'داده‌ای برای نمایش وجود ندارد.',
  }) {
    if (this.actionBtn) this.actionBtn.classList.toggle('hidden', !showActionButton);
    if (this.editHintEl) this.editHintEl.classList.toggle('hidden', !showEditableHint);

    if (!matrix) {
      this.tableWrap.innerHTML = `<div class="text-center py-4 text-xs text-slate-500">${emptyMessage}</div>`;
      return;
    }

    const isWinCell = (r, c) =>
      winCells.some(
        ([wr, wc]) => (wr === r && wc === c) || (symmetricWin && wr === c && wc === r)
      );

    let html = `<table class="algo-table"><thead><tr><th></th>`;
    colLabels.forEach((label) => {
      html += `<th data-head="${label}">${label}</th>`;
    });
    if (summaryColumn) {
      html += `<th class="${summaryColumn.headerClass ?? 'text-amber-400'}">${summaryColumn.label}</th>`;
    }
    html += `</tr></thead><tbody>`;

    matrix.forEach((row, r) => {
      const rl = rowLabels[r];
      html += `<tr><th data-head="${rl}">${rl}</th>`;

      row.forEach((val, c) => {
        const cl = colLabels[c];
        const cellAttr = `data-cell="${r},${c}" data-pair="${rl}|${cl}"`;

        if (maskDiagonal && r === c) {
          html += `<td class="diag" data-cell="${r},${c}">${diagonalText}</td>`;
        } else if (editable) {
          html += `<td ${cellAttr}><input type="number" step="1" min="0" class="algo-input" data-r="${r}" data-c="${c}" value="${format(val)}" /></td>`;
        } else {
          const winClass = isWinCell(r, c) ? 'win-cell' : '';
          const hoverClass = interactiveHover ? 'cursor-pointer' : '';
          const hoverAttrs = interactiveHover ? `data-hover-a="${rl}" data-hover-b="${cl}" data-r="${r}" data-c="${c}"` : '';
          html += `<td class="${hoverClass} ${winClass}" ${hoverAttrs} ${cellAttr}>${format(val)}</td>`;
        }
      });

      if (summaryColumn) {
        html += `<td class="${summaryColumn.cellClass ?? 'summary-col'}" data-summary="${rl}">${format(summaryColumn.values[r])}</td>`;
      }
      html += `</tr>`;
    });

    html += `</tbody></table>`;
    this.tableWrap.innerHTML = html;

    if (editable && onEdit) {
      this.tableWrap.querySelectorAll('input.algo-input').forEach((inp) => {
        inp.addEventListener('change', (e) => {
          const r = Number(e.target.dataset.r);
          const c = Number(e.target.dataset.c);
          const value = Math.max(0, Number(e.target.value) || 0);
          onEdit(r, c, value);
        });
      });
    }

    if (interactiveHover && this.eventBus) {
      this.tableWrap.querySelectorAll('td[data-hover-a]').forEach((td) => {
        td.addEventListener('mouseenter', () => {
          this.eventBus.emit('highlight:pair', {
            sourceId: this.id,
            a: td.dataset.hoverA,
            b: td.dataset.hoverB,
            r: Number(td.dataset.r),
            c: Number(td.dataset.c),
          });
        });
        td.addEventListener('mouseleave', () => {
          this.eventBus.emit('highlight:pair', null);
        });
      });
    }
  }

  destroy() {
    if (this.actionBtn && this._onAction) {
      this.actionBtn.removeEventListener('click', this._onAction);
    }
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
    this.container.innerHTML = '';
  }
}