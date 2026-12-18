'use strict';
// 冒烟：用 Page/Component/wx 桩把每个页面与组件的生命周期真实跑一遍，捕获引用错误/拼写错误。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakeStorage, fakeRequest, scenePayload } = require('./helpers');

const root = path.join(__dirname, '..');
const calls = [];
const toasts = [];
let stack = [{}];

function makeWx(handler) {
  return {
    ...fakeStorage(),
    request: fakeRequest(handler).request,
    navigateTo: (o) => calls.push(['navigateTo', o.url]),
    switchTab: (o) => calls.push(['switchTab', o.url]),
    reLaunch: (o) => calls.push(['reLaunch', o.url]),
    navigateBack: () => calls.push(['navigateBack']),
    showModal: (o) => toasts.push(o),
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    getMenuButtonBoundingClientRect: () => ({ top: 48 }),
    createVideoContext: () => ({ play() { calls.push(['play']); }, pause() { calls.push(['pause']); } }),
    getXrFrameSystem: () => ({ Transform: 'Transform' }),
    isVKSupport: () => true,
  };
}

function instantiate(def, props = {}) {
  const inst = { ...(def.methods || {}), ...def };
  inst.data = JSON.parse(JSON.stringify(def.data || {}));
  inst.properties = {};
  for (const [k, v] of Object.entries(def.properties || {})) inst.properties[k] = k in props ? props[k] : v.value;
  inst.setData = (patch, cb) => { Object.assign(inst.data, patch); if (cb) cb(); };
  inst.triggerEvent = (n, d) => calls.push(['event', n, d]);
  inst.getTabBar = () => ({ setData: (p) => calls.push(['tabbar', p.selected]) });
  inst.selectComponent = () => inst.__child;
  return inst;
}

function loadDef(rel, kind, wxStub) {
  global.wx = wxStub;
  let def;
  global.Page = (d) => { def = d; };
  global.Component = (d) => { def = d; };
  global.App = (d) => { def = d; };
  global.getCurrentPages = () => stack;
  global.getApp = () => global.__app;
  const file = path.join(root, rel);
  delete require.cache[require.resolve(file)];
  require(file);
  assert.ok(def, rel + ' 未注册 ' + kind);
  return def;
}

async function boot() {
  const wxStub = makeWx(() => ({ statusCode: 200, data: scenePayload() }));
  const appDef = loadDef('app.js', 'App', wxStub);
  const app = { ...appDef };
  appDef.onLaunch.call(app);
  global.__app = app;
  return { wxStub, app };
}

test('App.onLaunch 创建 api(https)，配置错误时不崩溃', async () => {
  const { app } = await boot();
  assert.ok(app.api, app.apiError);
  assert.equal(app.envVersion, 'develop');
  assert.equal(app.showArSamples(), true);
});

test('kitchen 页面：onShow 拉取场景并写入 clip；onHide 停止', async () => {
  const { wxStub } = await boot();
  const page = instantiate(loadDef('pages/kitchen/index.js', 'Page', wxStub));
  page.onLoad(); page.onShow();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(page.data.active, true);
  assert.equal(page.data.clip && page.data.clip.title, '早安厨房');
  page.onHide();
  assert.equal(page.data.active, false);
  page.openScene(); page.tryOn(); page.learn(); page.shop();
  assert.deepEqual(calls.slice(-4).map((c) => c[1]), ['/pages/scene/index', '/pages/catalog/index', '/pages/guide/index', '/pages/shop/index']);
  page.onUnload();
});

test('scene 页面：时刻短句格式化', async () => {
  const { wxStub } = await boot();
  const page = instantiate(loadDef('pages/scene/index.js', 'Page', wxStub));
  page.onLoad(); page.onShow();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(page.data.title, '早安厨房');
  assert.deepEqual(page.data.moments, [{ time: '07:10', text: '开火' }]);
  assert.equal(page.data.navTop, 48);
  page.onUnload();
});

test('login 页面：只接受白名单 key，不回显任意参数', async () => {
  const { wxStub } = await boot();
  const def = loadDef('pages/login/index.js', 'Page', wxStub);
  const a = instantiate(def); a.onLoad({ r: 'nfc' });
  assert.match(a.data.reason, /NFC/);
  const b = instantiate(def); b.onLoad({ r: '<script>alert(1)</script>' });
  assert.ok(!b.data.reason.includes('script'));
  const c = instantiate(def); c.onLoad(undefined);
  assert.ok(c.data.reason);
  stack = [{}]; calls.length = 0; a.back();
  assert.deepEqual(calls[0], ['reLaunch', '/pages/kitchen/index']);
  stack = [{}, {}]; calls.length = 0; a.back();
  assert.deepEqual(calls[0], ['navigateBack']);
});

test('pantry / me / shop：设置选中态并跳转登录', async () => {
  const { wxStub } = await boot();
  for (const [p, r] of [['pantry', 'pantry'], ['me', 'me']]) {
    calls.length = 0;
    const page = instantiate(loadDef(`pages/${p}/index.js`, 'Page', wxStub));
    page.onShow(); page.login();
    assert.deepEqual(calls[0], ['tabbar', `pages/${p}/index`]);
    assert.deepEqual(calls[1], ['navigateTo', `/pages/login/index?r=${r}`]);
  }
  const shop = instantiate(loadDef('pages/shop/index.js', 'Page', wxStub)); shop.onShow();
});

test('catalog 页面 + catalog-list 组件：加载、空、失败', async () => {
  const wxStub = makeWx(() => ({ statusCode: 200, data: { items: [{ id: '1', name: '汤锅', color: '鼠尾草' }] } }));
  const { app } = await boot(); // 先建 app
  const wxItems = makeWx(() => ({ statusCode: 200, data: { items: [{ id: '1', name: '汤锅', color: '鼠尾草' }] } }));
  const bootApp = loadDef('app.js', 'App', wxItems); const a = { ...bootApp }; bootApp.onLaunch.call(a); global.__app = a;
  const list = instantiate(loadDef('components/catalog-list/index.js', 'Component', wxItems));
  await list.load();
  assert.equal(list.data.state, 'list'); assert.equal(list.data.items.length, 1);
  list.onTry(); assert.match(toasts.at(-1).title, /暂不能试摆/);
  list.openAr(); assert.deepEqual(calls.at(-1), ['navigateTo', '/packageAR/pages/ar/index']);

  const wxEmpty = makeWx(() => ({ statusCode: 200, data: { items: [] } }));
  const d1 = loadDef('app.js', 'App', wxEmpty); const a2 = { ...d1 }; d1.onLaunch.call(a2); global.__app = a2;
  const l2 = instantiate(loadDef('components/catalog-list/index.js', 'Component', wxEmpty)); await l2.load();
  assert.equal(l2.data.state, 'empty');

  const wxFail = makeWx(() => 'fail');
  const d2 = loadDef('app.js', 'App', wxFail); const a3 = { ...d2 }; d2.onLaunch.call(a3); global.__app = a3;
  const l3 = instantiate(loadDef('components/catalog-list/index.js', 'Component', wxFail)); await l3.load();
  assert.equal(l3.data.state, 'error');

  const pg = instantiate(loadDef('pages/catalog/index.js', 'Page', wxStub)); global.__app = app; pg.onLoad();
  assert.equal(pg.data.showAr, true);
});

test('scene-player 组件：换源、近过期换源、失败重试、暂停', async () => {
  const { wxStub } = await boot();
  const def = loadDef('components/scene-player/index.js', 'Component', wxStub);
  const inst = instantiate(def);
  const { parseSchedule } = require('../utils/scene');
  const mk = (expires, version = 3) => {
    const p = scenePayload(); p.scene.version = version;
    p.scene.video_url = p.scene.video_url.replace('2000000000', String(expires));
    return parseSchedule(p, 'https://a.com').clip;
  };
  const clip1 = mk(1000);
  inst.properties.clip = clip1; def.observers.clip.call(inst, clip1);
  assert.equal(inst.data.videoSrc, clip1.video);
  inst.onReady(); assert.equal(inst.data.ready, true);
  assert.deepEqual(calls.at(-1), ['play']);
  // 同一片段、签名仅延后 60s：不重载(避免循环播放被打断)
  const clip2 = mk(1060); def.observers.clip.call(inst, clip2);
  assert.equal(inst.data.videoSrc, clip1.video);
  // 延后 ≥240s：换源
  const clip3 = mk(1250); def.observers.clip.call(inst, clip3);
  assert.equal(inst.data.videoSrc, clip3.video); assert.equal(inst.data.ready, false);
  // 新版本片段：换源
  const clip4 = mk(1250, 4); def.observers.clip.call(inst, clip4);
  assert.equal(inst.data.videoSrc, clip4.video);
  // 失败 → 重试
  inst.onError(); assert.equal(inst.data.failed, true);
  inst.retry(); assert.equal(inst.data.failed, false);
  // 切到后台(active=false)：暂停
  inst.onReady(); inst.properties.active = false; def.observers.active.call(inst);
  assert.deepEqual(calls.at(-1), ['pause']);
  // 无片段：回到封面
  inst.properties.clip = null; def.observers.clip.call(inst, null);
  assert.equal(inst.data.videoSrc, '');
  // 点击仅在 openable 时触发
  calls.length = 0; inst.onTap(); assert.equal(calls.length, 0);
  inst.properties.openable = true; inst.onTap(); assert.deepEqual(calls[0], ['event', 'open', undefined]);
  inst.toggleMute(); assert.equal(inst.data.muted, false);
});

test('custom-tab-bar：中间按钮用 navigateTo，不改变选中页', async () => {
  const { wxStub } = await boot();
  const inst = instantiate(loadDef('custom-tab-bar/index.js', 'Component', wxStub));
  calls.length = 0;
  inst.onTap({ currentTarget: { dataset: { index: 2 } } });
  assert.deepEqual(calls[0], ['navigateTo', '/pages/login/index?r=nfc']);
  inst.onTap({ currentTarget: { dataset: { index: 3 } } });
  assert.deepEqual(calls[1], ['switchTab', '/pages/shop/index']);
  inst.onTap({ currentTarget: { dataset: { index: 0 } } }); // 已选中：不重复切换
  assert.equal(calls.length, 2);
  assert.equal(inst.data.items.filter((i) => i.kind === 'action').length, 1);
});

test('AR 页面 + ar-scene 组件：流程、前置条件、比例复位', async () => {
  const { wxStub } = await boot();
  const scale = { x: 1, y: 1, z: 1, setValue(x, y, z) { Object.assign(this, { x, y, z }); } };
  const nodes = { placed: { visible: true, getComponent: () => ({ scale }) }, lift: { getComponent: () => ({ scale }) } };
  const scene = { ar: { placeHere: (id) => calls.push(['placeHere', id]), resetPlane: () => calls.push(['resetPlane']) }, getNodeById: (id) => nodes[id] };
  const cDef = loadDef('packageAR/components/ar-scene/index.js', 'Component', wxStub);
  const comp = instantiate(cDef);
  comp.triggerEvent = (n, d) => calls.push(['status', d.type]);
  assert.equal(comp.place(0).ok, false);               // 未就绪
  comp.handleReady({ detail: { value: scene } }); comp.handleAssetsLoaded(); comp.handleARReady();
  assert.equal(comp.place(0).ok, false);               // 未跟踪
  comp.handleTrackerSwitch({ detail: { value: true } });
  calls.length = 0;
  assert.equal(comp.place(35).ok, true);
  assert.deepEqual(calls[0], ['placeHere', 'placed']);
  assert.equal(comp.data.liftM, 0.035);
  assert.equal(comp.rotate(-90), true); assert.equal(comp.data.yaw, 270);
  // 模拟系统把比例改了：必须被强制复位
  scale.x = 2; scale.y = 2; scale.z = 2; comp.frame = 29; comp.handleTick();
  assert.deepEqual([scale.x, scale.y, scale.z], [1, 1, 1]);
  assert.ok(calls.some((c) => c[1] === 'scale-reset'));
  comp.reset(); assert.equal(comp.data.placed, false); assert.equal(nodes.placed.visible, false);
  assert.equal(comp.rotate(10), false);

  const pDef = loadDef('packageAR/pages/ar/index.js', 'Page', wxStub);
  const page = instantiate(pDef);
  page.__child = { place: () => ({ ok: true }), rotate: () => true, reset() {} };
  page.onStatus({ detail: { type: 'ar-ready' } }); page.onStatus({ detail: { type: 'assets-loaded' } });
  assert.equal(page.data.ready, true);
  page.onStatus({ detail: { type: 'tracking', tracking: true } });
  page.place();                                         // 未确认 → 拒绝
  assert.equal(page.data.placed, false); assert.match(page.data.message, /确认/);
  page.onConfirm({ detail: { value: ['ok'] } }); page.onHeight({ detail: { value: 999 } });
  assert.equal(page.data.heightMm, 200);
  page.onConfirm({ detail: { value: ['ok'] } });
  page.place(); assert.equal(page.data.placed, true);
  page.onSample({ currentTarget: { dataset: { sample: 'zhazha' } } });
  assert.equal(page.data.sample, 'pot', '未配置下载地址时不可切换');
  page.setData({ cameraOn: true }); page.onHide();
  assert.equal(page.data.cameraOn, false); assert.equal(page.data.placed, false);
});
