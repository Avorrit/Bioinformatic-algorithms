/**
 * کنترلر پخش گام‌به‌گام مستقل از الگوریتم
 * مسئول مدیریت frames، step، تایمر پخش خودکار و ناوبری با کلیدهای جهت‌نما
 */
export class StepPlayer {
  constructor({ eventBus = null, intervalMs = 1500, bindKeyboard = true } = {}) {
    this.eventBus = eventBus;
    this.intervalMs = intervalMs;
    this.frames = [];
    this.step = 0;
    this._timer = null;
    this._onChange = new Set();

    this._handleKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // در رابط کاربری RTL: جهت چپ = گام بعدی، جهت راست = گام قبلی
      if (e.key === 'ArrowLeft' && this.step < this.frames.length - 1) {
        this.pause();
        this.next();
      } else if (e.key === 'ArrowRight' && this.step > 0) {
        this.pause();
        this.prev();
      }
    };

    if (bindKeyboard) {
      window.addEventListener('keydown', this._handleKeyDown);
    }
  }

  get isPlaying() {
    return this._timer !== null;
  }

  get total() {
    return this.frames.length;
  }

  getCurrentFrame() {
    return this.frames[this.step] ?? null;
  }

  onChange(handler) {
    this._onChange.add(handler);
    return () => this._onChange.delete(handler);
  }

  _notify(meta = {}) {
    const snapshot = {
      step: this.step,
      total: this.frames.length,
      frame: this.getCurrentFrame(),
      isPlaying: this.isPlaying,
      meta,
    };
    for (const fn of [...this._onChange]) fn(snapshot);
    this.eventBus?.emit('player:change', snapshot);
  }

  setFrames(frames, { keepStep = false, meta = {} } = {}) {
    this.pause(false);
    this.frames = Array.isArray(frames) ? frames : [];
    if (!keepStep || this.step >= this.frames.length) {
      this.step = 0;
    }
    this._notify(meta);
  }

  goTo(index, meta = {}) {
    if (this.frames.length === 0) return;
    const clamped = Math.max(0, Math.min(this.frames.length - 1, index));
    this.step = clamped;
    this._notify(meta);
  }

  next(meta = {}) {
    if (this.step < this.frames.length - 1) {
      this.step += 1;
      this._notify(meta);
    }
  }

  prev(meta = {}) {
    if (this.step > 0) {
      this.step -= 1;
      this._notify(meta);
    }
  }

  reset(meta = {}) {
    this.pause(false);
    this.step = 0;
    this._notify(meta);
  }

  play() {
    if (this._timer !== null || this.frames.length <= 1) return;
    if (this.step >= this.frames.length - 1) {
      this.step = 0;
      this._notify();
    }
    this._timer = window.setInterval(() => {
      if (this.step < this.frames.length - 1) {
        this.step += 1;
        this._notify();
      } else {
        this.pause();
      }
    }, this.intervalMs);
    this._notify({ playStateChanged: true });
  }

  pause(emit = true) {
    if (this._timer !== null) {
      window.clearInterval(this._timer);
      this._timer = null;
      if (emit) this._notify({ playStateChanged: true });
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  clearListeners() {
    this._onChange.clear();
  }

  destroy() {
    this.pause(false);
    this._onChange.clear();
    window.removeEventListener('keydown', this._handleKeyDown);
  }
}