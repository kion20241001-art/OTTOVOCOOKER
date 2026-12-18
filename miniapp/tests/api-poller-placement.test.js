'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { KitchenApi, ApiError } = require('../utils/api');
const { createSession } = require('../utils/session');
const { SchedulePoller } = require('../utils/schedule-poller');
const { isUnitScale, clampHeightMm, normalizeYaw, canPlace } = require('../utils/placement');
const { fakeStorage, fakeRequest, scenePayload, UUID } = require('./helpers');

const ok = (data) => ({ statusCode: 200, data });

test('api: GET 成功并解析场景', async () => {
  const { request, calls } = fakeRequest(() => ok(scenePayload()));
  const api = new KitchenApi('https://a.com', { request });
  const s = await api.currentSchedule('Asia/Shanghai');
  assert.equal(s.clip.title, '早安厨房');
  assert.equal(calls[0].url, 'https://a.com/life-scenes/current?tz=Asia%2FShanghai');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].header.Authorization, undefined);
});
test('api: 非 200 / 非对象 / 网络失败 → ApiError，且不泄露服务端任意长文本', async () => {
  let r;
  const { request } = fakeRequest(() => r);
  const api = new KitchenApi('https://a.com', { request });
  r = { statusCode: 404, data: { error: { code: 'FEATURE_DISABLED', title: '这项功能暂未开放' } } };
  await assert.rejects(api.catalog(), (e) => e instanceof ApiError && e.status === 404 && e.message === '这项功能暂未开放');
  r = { statusCode: 500, data: { error: { title: 'x'.repeat(500) } } };
  await assert.rejects(api.catalog(), (e) => e.message === '暂时未能加载，请稍后重试');
  r = { statusCode: 200, data: '<html>502</html>' };
  await assert.rejects(api.catalog(), ApiError);
  r = 'fail';
  await assert.rejects(api.catalog(), (e) => e.status === 0);
});
test('api: catalog 过滤畸形条目', async () => {
  const { request } = fakeRequest(() => ok({ items: [{ id: '1', name: '汤锅', color: '鼠尾草' }, { name: 5 }, null] }));
  const items = await new KitchenApi('https://a.com', { request }).catalog();
  assert.deepEqual(items, [{ id: '1', name: '汤锅', color: '鼠尾草' }]);
});
test('api: ipId 必须是 UUID 且需要登录', async () => {
  const api = new KitchenApi('https://a.com', { request: fakeRequest(() => ok({})).request, session: createSession(fakeStorage()) });
  await assert.rejects(api.currentSchedule('Asia/Shanghai', { ipId: "x' OR 1=1" }), ApiError);
  await assert.rejects(api.currentSchedule('Asia/Shanghai', { ipId: UUID }), (e) => e.status === 401);
});
test('api: 401 时并发请求只触发一次 refresh(否则后端会吊销整个会话族)', async () => {
  const session = createSession(fakeStorage());
  session.save('old-access', 'refresh-1');
  let refreshCalls = 0;
  const { request, calls } = fakeRequest((opts) => {
    if (opts.url.endsWith('/auth/refresh')) { refreshCalls++; return ok({ access_token: 'new-access', refresh_token: 'refresh-2' }); }
    return opts.header.Authorization === 'Bearer new-access' ? ok({ items: [] }) : { statusCode: 401, data: { error: { code: 'AUTH_REQUIRED' } } };
  });
  const api = new KitchenApi('https://a.com', { request, session });
  const results = await Promise.all([1, 2, 3, 4].map(() => api.get('/pantry/items', { auth: true })));
  assert.equal(results.length, 4);
  assert.equal(refreshCalls, 1);
  assert.equal(session.access(), 'new-access');
  assert.equal(session.refresh(), 'refresh-2');
  const refreshReq = calls.find((c) => c.url.endsWith('/auth/refresh'));
  assert.equal(refreshReq.method, 'POST');
  assert.ok(refreshReq.header['Idempotency-Key'].length >= 8 && refreshReq.header['Idempotency-Key'].length <= 128);
});
test('api: refresh 返回 401 时清除本地会话', async () => {
  const session = createSession(fakeStorage());
  session.save('a', 'r');
  const { request } = fakeRequest(() => ({ statusCode: 401, data: { error: { code: 'AUTH_REQUIRED' } } }));
  await assert.rejects(new KitchenApi('https://a.com', { request, session }).get('/x', { auth: true }), (e) => e.status === 401);
  assert.equal(session.read(), null);
});
test('session: 损坏数据返回 null', () => {
  const st = fakeStorage();
  st.setStorageSync('ottovo.session.v1', '{bad');
  assert.equal(createSession(st).read(), null);
  st.setStorageSync('ottovo.session.v1', JSON.stringify({ access: 1, refresh: 2 }));
  assert.equal(createSession(st).read(), null);
});

test('poller: 按服务端间隔刷新，stop 后丢弃迟到响应', async () => {
  const timers = [];
  let resolveFirst; const updates = [];
  let n = 0;
  const api = { currentSchedule: () => (++n === 1 ? new Promise((r) => { resolveFirst = r; }) : Promise.resolve({ clip: null, slotName: 'x', refreshAfterMs: 5000 })) };
  const p = new SchedulePoller({ api, getZone: () => 'Asia/Shanghai', onUpdate: (s, e) => updates.push([s, e]),
    setTimer: (fn, ms) => { timers.push(ms); return timers.length; }, clearTimer: () => {} });
  p.start();
  p.stop();                                   // 页面已离开
  resolveFirst({ clip: null, slotName: 'late', refreshAfterMs: 1000 });
  await new Promise((r) => setImmediate(r));
  assert.equal(updates.length, 0, '迟到响应不得更新页面');
  assert.equal(timers.length, 0);
  p.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(updates.length, 1);
  assert.deepEqual(timers, [5000]);
});
test('poller: 失败时回调 null 并 30s 后重试', async () => {
  const timers = []; const updates = [];
  const p = new SchedulePoller({ api: { currentSchedule: () => Promise.reject(new Error('x')) }, getZone: () => 'Asia/Shanghai',
    onUpdate: (s, e) => updates.push([s, !!e]), setTimer: (fn, ms) => { timers.push(ms); return 1; }, clearTimer: () => {} });
  p.start();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(updates, [[null, true]]);
  assert.deepEqual(timers, [30000]);
  p.stop();
});

test('placement: 比例恒为 1', () => {
  assert.ok(isUnitScale([1, 1, 1]));
  assert.ok(isUnitScale([1.0000005, 1, 1]));
  for (const s of [[1, 1, 1.01], [2, 2, 2], [NaN, 1, 1], [1, 1], null, [0, 0, 0]]) assert.ok(!isUnitScale(s), String(s));
});
test('placement: 高度与旋转归一化', () => {
  assert.equal(clampHeightMm(-5), 0);
  assert.equal(clampHeightMm(999), 200);
  assert.equal(clampHeightMm('abc'), 0);
  assert.equal(clampHeightMm(12.6), 13);
  assert.equal(normalizeYaw(-90), 270);
  assert.equal(normalizeYaw(725), 5);
  assert.equal(normalizeYaw(NaN), 0);
});
test('placement: 放置前置条件', () => {
  assert.equal(canPlace({ tracking: false, confirmed: true, heightMm: 0 }).ok, false);
  assert.equal(canPlace({ tracking: true, confirmed: false, heightMm: 0 }).ok, false);
  assert.equal(canPlace({ tracking: true, confirmed: true, heightMm: 201 }).ok, false);
  assert.equal(canPlace({ tracking: true, confirmed: true, heightMm: NaN }).ok, false);
  assert.equal(canPlace({ tracking: true, confirmed: true, heightMm: 20 }).ok, true);
});
