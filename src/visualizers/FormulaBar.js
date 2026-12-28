/**
 * نوار فرمول زنده پایین پنل محاسبات
 * امکان نمایش محاسبه گام فعال یا فرمول سلول هاورشده از طریق EventBus
 */
export class FormulaBar {
  constructor({ container, eventBus = null, defaultTitle = 'محاسبه‌ی زنده:' }) {
    this.container = container;
    this.eventBus = eventBus;
    this._unsubs = [];

    this.container.innerHTML = `
      <div class="shrink-0 bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1">
        <div data-role="title" class="text-[11px] font-semibold text-slate-400">${defaultTitle}</div>
        <div data-role="content" class="ltr-mono text-xs sm:text-[12.5px] text-cyan-300 leading-relaxed break-words">—</div>
      </div>
    `;

    this.titleEl = this.container.querySelector('[data-role="title"]');
    this.contentEl = this.container.querySelector('[data-role="content"]');

    if (this.eventBus) {
      this._unsubs.push(
        this.eventBus.on('formula:update', (payload) => {
          if (!payload) return;
          this.set(payload.title, payload.html);
        })
      );
    }
  }

  set(title, htmlContent) {
    if (title !== undefined) this.titleEl.textContent = title;
    if (htmlContent !== undefined) this.contentEl.innerHTML = htmlContent;
  }

  clear() {
    this.contentEl.textContent = '—';
  }

  destroy() {
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
    this.container.innerHTML = '';
  }
}