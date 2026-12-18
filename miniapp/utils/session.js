'use strict';
// 令牌存放于小程序私有 Storage(按用户+AppID 隔离，但并非硬件加密)。
// 一个键保存 access+refresh，避免新 access 配旧 refresh。不要记录日志。
const KEY = 'ottovo.session.v1';

function createSession(storage = wx) {
  return {
    save(access, refresh) { storage.setStorageSync(KEY, JSON.stringify({ access, refresh })); },
    read() {
      try {
        const raw = storage.getStorageSync(KEY);
        const v = raw ? JSON.parse(raw) : null;
        return v && typeof v.access === 'string' && typeof v.refresh === 'string' ? v : null;
      } catch (e) { return null; }
    },
    access() { const v = this.read(); return v ? v.access : null; },
    refresh() { const v = this.read(); return v ? v.refresh : null; },
    clear() { storage.removeStorageSync(KEY); },
  };
}

module.exports = { createSession, KEY };
