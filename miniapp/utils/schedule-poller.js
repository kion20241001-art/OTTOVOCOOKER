'use strict';
// 对应 Flutter KitchenShell._refresh：仅在页面可见时轮询；用请求序号丢弃过期响应；失败后 30s 重试。
class SchedulePoller {
  constructor({ api, getZone, onUpdate, setTimer = setTimeout, clearTimer = clearTimeout }) {
    Object.assign(this, { api, getZone, onUpdate, setTimer, clearTimer });
    this.running = false; this.seq = 0; this.timer = null;
  }
  start() { if (this.running) return; this.running = true; this._tick(); }
  stop() { this.running = false; this.seq++; if (this.timer) { this.clearTimer(this.timer); this.timer = null; } }
  async _tick() {
    if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
    if (!this.running) return;
    const id = ++this.seq;
    let next = 30000;
    try {
      const schedule = await this.api.currentSchedule(this.getZone());
      if (!this.running || id !== this.seq) return;
      this.onUpdate(schedule, null);
      next = schedule.refreshAfterMs;
    } catch (e) {
      if (!this.running || id !== this.seq) return;
      this.onUpdate(null, e);
    }
    if (this.running && id === this.seq) this.timer = this.setTimer(() => this._tick(), next);
  }
}
module.exports = { SchedulePoller };
