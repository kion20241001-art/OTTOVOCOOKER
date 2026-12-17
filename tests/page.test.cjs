const test = require('node:test'),
  assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path');
function setup() {
  let descriptor, queryCallback, frameCallback, algorithmOptions, runOptions;
  const timers = new Map(),
    rafs = new Map();
  let next = 0;
  const engines = [];
  const counters = {
    cameraStops: 0,
    cameraStarts: 0,
    disposals: 0,
    network: 0,
  };
  class FakeRenderer {
    constructor(canvas, rect, p, c, mode) {
      this.mode = mode;
      this.canvas = canvas;
      this.rect = rect;
      this.placed = false;
      this.calibrated = false;
      this.colors = [];
      this.frameCount = 0;
      this.tracking = mode === 'demo';
      engines.push(this);
    }
    dispose() {
      this.disposed = true;
      counters.disposals++;
    }
    frame() {
      this.frameCount++;
    }
    setPose(p) {
      this.tracking = true;
      this.pose = p;
    }
    setTracking(b) {
      this.tracking = b;
    }
    setOffset(n) {
      this.offset = n;
    }
    setYaw(n) {
      this.yaw = n;
    }
    calibrate() {
      this.calibrated = true;
      return true;
    }
    place() {
      this.placed = true;
      return true;
    }
    reset() {
      this.placed = false;
    }
    setColor(c) {
      this.colors.push(c.id);
    }
    snapshot() {
      return 'data:image/png;base64,AAAA';
    }
  }
  class FakeTracker {
    constructor(platform, notify) {
      this.notify = notify;
      this.disposed = false;
    }
    feed(frame) {
      this.frame = frame;
    }
    dispose() {
      this.disposed = true;
    }
  }
  class FakeCamera {
    constructor(platform, frame, error) {
      this.frame = frame;
      this.error = error;
      frameCallback = frame;
    }
    start() {
      counters.cameraStarts++;
    }
    dispose() {
      this.disposed = true;
      counters.cameraStops++;
    }
  }
  const canvas = {
    requestAnimationFrame(fn) {
      const id = ++next;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafs.delete(id);
    },
  };
  const platform = {
    createSelectorQuery() {
      return {
        select() {
          return this;
        },
        node() {
          return this;
        },
        boundingClientRect() {
          return this;
        },
        exec(cb) {
          queryCallback = cb;
        },
      };
    },
    getSystemInfoSync: () => ({ pixelRatio: 3 }),
    showToast() {},
    navigateTo() {},
    redirectTo() {},
    getFileSystemManager: () => ({ unlinkSync() {} }),
  };
  const imports = {
    '../../lib/renderer': { Renderer: FakeRenderer },
    '../../lib/tracking': { Tracking: FakeTracker },
    '../../lib/camera': { Camera: FakeCamera },
  };
  vm.runInNewContext(
    fs.readFileSync(path.resolve(__dirname, '../pages/try/index.js'), 'utf8'),
    {
      Page: (obj) => (descriptor = obj),
      tt: platform,
      Date,
      Math,
      Number,
      ArrayBuffer,
      require: (name) =>
        imports[name] || require(path.resolve(__dirname, '../pages/try', name)),
      setTimeout: (fn) => {
        const id = ++next;
        timers.set(id, fn);
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      setInterval: (fn) => {
        const id = ++next;
        timers.set(id, fn);
        return id;
      },
      clearInterval: (id) => timers.delete(id),
    },
  );
  const page = {
    data: JSON.parse(JSON.stringify(descriptor.data)),
    setData(values) {
      Object.assign(this.data, values);
    },
  };
  for (const [name, method] of Object.entries(descriptor))
    if (typeof method === 'function') page[name] = method.bind(page);
  function ready() {
    queryCallback([
      { node: canvas },
      { left: 0, top: 0, width: 390, height: 500 },
    ]);
  }
  page.onLoad({});
  page.onShow();
  page.onReady();
  return {
    page,
    engines,
    counters,
    timers,
    rafs,
    ready,
    canvas,
    frame: () => frameCallback,
    platform,
  };
}
const pose = {
  view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  trackStatus: 1,
};
test('Douyin page can register and create a canvas without wx APIs', () => {
  const h = setup();
  h.ready();
  assert.equal(h.page.data.cameraEnabled, true);
  assert.equal(h.engines.length, 1);
  h.page.onUnload();
});
test('late selector query cannot create a renderer after page exit', () => {
  const h = setup();
  h.page.onUnload();
  h.ready();
  assert.equal(h.engines.length, 0);
});
test('camera initialization runs once for the active page', () => {
  const h = setup();
  h.ready();
  h.page.onCameraReady();
  h.page.onCameraReady();
  assert.equal(h.counters.cameraStarts, 1);
  h.page.onUnload();
});
test('hidden page releases renderer, camera, timer and pending frame', () => {
  const h = setup();
  h.ready();
  h.page.onCameraReady();
  h.frame()({ timestamp: 1 });
  assert.equal(h.rafs.size, 1);
  h.page.onHide();
  assert.equal(h.rafs.size, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.counters.cameraStops, 1);
  assert.ok(h.engines[0].disposed);
  assert.equal(h.page._pendingFrame, null);
});
test('resume creates a fresh session and rejects old native frames', () => {
  const h = setup();
  h.ready();
  h.page.onCameraReady();
  const oldFrame = h.frame();
  h.page.onHide();
  h.page.onShow();
  h.ready();
  oldFrame({ timestamp: 1 });
  assert.equal(h.rafs.size, 0);
  assert.equal(h.engines.length, 2);
  h.page.onUnload();
});
test('camera failure cannot leave processing in the background', () => {
  const h = setup();
  h.ready();
  h.page.onCameraReady();
  h.page.onCameraError();
  assert.ok(h.page.data.error);
  assert.equal(h.page.data.cameraEnabled, false);
  assert.equal(h.timers.size, 0);
  assert.ok(h.engines[0].disposed);
  h.page.onUnload();
});
test('invalid native pose hides object rather than faking screen-locked placement', () => {
  const h = setup();
  h.ready();
  h.page.trackingResult({ state: 'lost' }, h.page._generation);
  assert.equal(h.engines[0].tracking, false);
  assert.equal(h.page.data.tracking, false);
  h.page.onUnload();
});
test('reacquiring tracking after a lost anchor requires calibration again', () => {
  const h = setup();
  h.ready();
  h.page.data.stage = 'placed';
  h.page.data.showCalibrate = false;
  h.engines[0].placed = true;
  h.page.trackingResult({ state: 'lost' }, h.page._generation);
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() },
    h.page._generation,
  );
  assert.equal(h.page.data.showCalibrate, true);
  assert.equal(h.engines[0].placed, false);
  h.page.onUnload();
});
test('color selection rejects arbitrary dataset values', () => {
  const h = setup();
  h.ready();
  h.page.chooseColor({ currentTarget: { dataset: { color: 'https://evil' } } });
  assert.equal(h.engines[0].colors.length, 0);
  h.page.chooseColor({ currentTarget: { dataset: { color: 'cream' } } });
  assert.equal(h.engines[0].colors[0], 'cream');
  h.page.onUnload();
});
test('invalid height and rotation cannot mutate render state', () => {
  const h = setup();
  h.ready();
  h.page.changeRackHeight({ detail: { value: 'Infinity' } });
  h.page.changeYaw({ detail: { value: '99999' } });
  assert.equal(h.page.data.rackHeight, 3.5);
  assert.equal(h.page.data.yaw, 0);
  h.page.onUnload();
});
test('touch coordinates outside accepted frame fields are discarded', () => {
  const h = setup();
  h.ready();
  assert.equal(
    h.page.touchPoint({ changedTouches: [{ clientX: NaN, clientY: NaN }] }),
    null,
  );
  h.page.onUnload();
});
test('repeated boot/dispose cycles retain only one active watchdog', () => {
  const h = setup();
  for (let i = 0; i < 30; i++) {
    h.ready();
    h.page.retry();
  }
  h.ready();
  assert.equal(h.timers.size, 2);
  h.page.onUnload();
  assert.equal(h.timers.size, 0);
});

test('height confirmation rejects stale poses before the watchdog fires', () => {
  const h = setup();
  h.ready();
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() - 5000 },
    h.page._generation,
  );
  h.page.confirmHeight();
  assert.equal(h.page.data.showCalibrate, true);
  assert.equal(h.engines[0].calibrated, false);
  h.page.onUnload();
});

test('losing tracking before the first placement invalidates the calibrated table', () => {
  const h = setup();
  h.ready();
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() },
    h.page._generation,
  );
  h.page.confirmHeight();
  assert.equal(h.page.data.stage, 'choose');
  h.page.trackingResult({ state: 'lost' }, h.page._generation);
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() },
    h.page._generation,
  );
  assert.equal(h.page.data.stage, 'calibrate');
  assert.equal(h.page.data.showCalibrate, true);
  h.page.onUnload();
});

test('adjustment sheet opens only for a placement and closes on reset', () => {
  const h = setup();
  h.ready();
  h.page.openAdjust();
  assert.equal(h.page.data.showAdjust, false);
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() },
    h.page._generation,
  );
  h.page.confirmHeight();
  h.page.touchEnd({ changedTouches: [{ clientX: 150, clientY: 240 }] });
  h.page.openAdjust();
  assert.equal(h.page.data.showAdjust, true);
  h.page.changeRackHeight({ detail: { value: 5 } });
  h.page.changeYaw({ detail: { value: 45 } });
  assert.equal(h.engines[0].offset, 5);
  assert.equal(h.engines[0].yaw, 45);
  h.page.reset();
  assert.equal(h.page.data.showAdjust, false);
  assert.equal(h.page.data.stage, 'choose');
  assert.equal(h.engines[0].placed, false);
  h.page.onUnload();
});

test('color toast timer is released when the page hides', () => {
  const h = setup();
  h.ready();
  h.page.chooseColor({ currentTarget: { dataset: { color: 'cream' } } });
  assert.equal(h.page.data.toast, '已切换为奶油白');
  assert.equal(h.timers.size, 3);
  h.page.onHide();
  assert.equal(h.page.data.toast, '');
  assert.equal(h.timers.size, 0);
});

test('saving requires a current live placement even when invoked outside the button', () => {
  const h = setup();
  h.ready();
  let saves = 0;
  h.page._saver = {
    save: () => {
      saves++;
      return Promise.resolve();
    },
  };
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() },
    h.page._generation,
  );
  h.page.save();
  assert.equal(saves, 0);
  h.page.data.stage = 'placed';
  h.page.data.mode = 'demo';
  h.page.save();
  assert.equal(saves, 0);
  h.page.onUnload();
});

test('camera errors and algorithm capability errors expose distinct recovery states', () => {
  const h = setup();
  h.ready();
  h.page.onCameraError();
  assert.equal(h.page.data.errorKind, 'camera');
  h.page.retry();
  h.ready();
  h.page.trackingResult({ state: 'unsupported' }, h.page._generation);
  assert.equal(h.page.data.errorKind, 'ar');
  assert.equal(h.timers.size, 0);
  h.page.onUnload();
});

test('waiting for tracking eventually shows recovery actions without placing a fake pot', () => {
  const h = setup();
  h.ready();
  h.page._waitingSince = Date.now() - 9000;
  h.timers.get(h.page._frameWatchdog)();
  assert.equal(h.page.data.showWaitingHelp, true);
  assert.equal(h.engines[0].placed, false);
  assert.equal(h.page.data.tracking, false);
  h.page.trackingResult(
    { state: 'tracking', pose, receivedAt: Date.now() },
    h.page._generation,
  );
  assert.equal(h.page.data.showWaitingHelp, false);
  assert.equal(h.page.data.showCalibrate, true);
  h.page.onUnload();
  assert.equal(h.timers.size, 0);
});

test('initial tracking results are not described as losing a previous location', () => {
  const h = setup();
  h.ready();
  h.page.trackingResult(
    { state: 'searching', reason: 'slam-initial', nativeStatus: 0 },
    h.page._generation,
  );
  assert.equal(h.page.data.status, '让镜头朝向台面，缓慢平移手机');
  assert.equal(h.page.data.tracking, false);
  assert.equal(h.page._trackingDiagnostic.nativeStatus, 0);
  h.page.onUnload();
});

test('unchanged failed native results do not repeatedly update the UI bridge', () => {
  const h = setup();
  h.ready();
  let updates = 0;
  const setData = h.page.setData.bind(h.page);
  h.page.setData = (values) => {
    updates++;
    setData(values);
  };
  for (let i = 0; i < 50; i++)
    h.page.trackingResult(
      { state: 'searching', reason: 'slam-initial', nativeStatus: 0 },
      h.page._generation,
    );
  assert.equal(updates, 1);
  h.page.onUnload();
});

test('on-demand diagnostics use fixed labels and never include camera bytes or native messages', () => {
  const h = setup();
  h.ready();
  let modal;
  h.platform.showModal = (options) => {
    modal = options;
  };
  h.page.trackingResult(
    {
      state: 'searching',
      reason: 'slam-initial',
      nativeStatus: 0,
      raw: 'private bytes',
    },
    h.page._generation,
  );
  h.page.showDiagnostics();
  assert.match(modal.content, /slam-initial/);
  assert.match(modal.content, /原生状态：0/);
  assert.equal(modal.content.includes('private bytes'), false);
  assert.equal(modal.showCancel, false);
  h.page.onUnload();
});
