/**
 * گذرگاه رویداد (Pub/Sub) مستقل از الگوریتم
 * برای هماهنگی هایلایت متقابل و به‌روزرسانی نوار فرمول بین پنل‌ها
 */
export class EventBus {
  constructor() {
    this._listeners = new Map();
  }

  /**
   * عضویت در یک رویداد؛ تابع لغو عضویت (unsubscribe) برمی‌گرداند.
   */
  on(event, handler) {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event).add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const set = this._listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) this._listeners.delete(event);
  }

  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      handler(payload);
    }
  }

  clear() {
    this._listeners.clear();
  }
}