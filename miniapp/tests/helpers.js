'use strict';
// 最小 wx 桩：用于在 Node 中测试不依赖渲染的逻辑。
function fakeStorage() {
  const m = new Map();
  return {
    setStorageSync: (k, v) => m.set(k, v),
    getStorageSync: (k) => (m.has(k) ? m.get(k) : ''),
    removeStorageSync: (k) => m.delete(k),
  };
}
/** routes: (opts) => {statusCode, data} | 'fail' ; 返回 request 函数与调用记录 */
function fakeRequest(handler) {
  const calls = [];
  const request = (opts) => {
    calls.push(opts);
    Promise.resolve().then(() => handler(opts, calls.length)).then((r) => {
      if (r === 'fail') opts.fail({ errMsg: 'fail' }); else opts.success(r);
    });
  };
  return { request, calls };
}
const UUID = '0b8a7c10-1111-4222-8333-444455556666';
const SIG = 'a'.repeat(64);
function scenePayload(over = {}) {
  return {
    scene: {
      id: UUID, slot: 1, version: 3, title: '早安厨房', caption: '煮一碗热粥',
      moments: [{ minute: 430, text: '开火' }],
      video_url: `/life-scenes/${UUID}/video?expires=2000000000&preview=0&signature=${SIG}`,
      poster_url: `/life-scenes/${UUID}/poster?expires=2000000000&preview=0&signature=${SIG}`,
    },
    slot: 1, slot_name: '早安厨房', is_demo: true, timezone: 'Asia/Shanghai',
    server_time: '2026-11-09T07:30:00.123456+00:00', next_refresh_at: '2026-11-09T07:30:45.123456+00:00',
    ...over,
  };
}
module.exports = { fakeStorage, fakeRequest, scenePayload, UUID, SIG };
