const test = require('node:test'),
  assert = require('node:assert/strict');
const { parseLaunch, query } = require('../lib/params');
const {
  validateFrame,
  normalizeResult,
  inspectTrackingResult,
  canvasSize,
  ndc,
} = require('../lib/guards');
const {
  setMatrix,
  cropFor,
  intersectTable,
  updateCamera,
} = require('../lib/placement');
const { Tracking } = require('../lib/tracking');
const { Camera } = require('../lib/camera');
const { decodePNG, SnapshotSaver } = require('../lib/snapshot');
const config = require('../config/runtime');
const T = require('../vendor/three').getThree({});
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const validFrame = (timestamp = 1e9) => ({
  width: 32,
  height: 32,
  data: new ArrayBuffer(32 * 32 * 4),
  timestamp,
});
const pose = () => ({
  trackStatus: 1,
  view: identity.slice(),
  projection: identity.slice(),
});
function fakeTimers() {
  let n = 0;
  const jobs = new Map();
  return {
    jobs,
    set: (fn) => {
      jobs.set(++n, fn);
      return n;
    },
    clear: (id) => jobs.delete(id),
  };
}
function timedTracking(platform, notify) {
  const timer = fakeTimers();
  const oldSet = global.setTimeout,
    oldClear = global.clearTimeout;
  global.setTimeout = timer.set;
  global.clearTimeout = timer.clear;
  const tracking = new Tracking(platform, notify, () => 1234);
  return {
    tracking,
    timer,
    restore() {
      tracking.dispose();
      global.setTimeout = oldSet;
      global.clearTimeout = oldClear;
    },
  };
}

test('unknown and injected SKU/color inputs fall back to closed catalog', () => {
  for (const sku of [
    '../x',
    'https://evil.test',
    '__proto__',
    'a'.repeat(5000),
    {
      toString() {
        throw Error('bad');
      },
    },
  ]) {
    const p = parseLaunch({ sku, color: '<script>' });
    assert.equal(p.product.id, 'ottovo-soup-28');
    assert.equal(p.color.id, 'pink');
  }
  const inherited = Object.create({ sku: 'wrong', color: 'cream' });
  assert.equal(parseLaunch(inherited).color.id, 'pink');
});
test('share/navigation query carries only catalog-controlled values', () => {
  const q = query({ id: '&next=https://evil.test' }, { id: '__proto__' });
  assert.equal(q, 'sku=ottovo-soup-28&color=pink');
});
test('valid catalog color selection is retained', () =>
  assert.equal(
    parseLaunch({ sku: 'ottovo-soup-28', color: 'cream' }).color.name,
    '奶油白',
  ));
test('frame guard rejects mismatched, extreme and nonfinite input', () => {
  assert.equal(validateFrame(validFrame()), true);
  for (const frame of [
    { ...validFrame(), width: 10000 },
    { ...validFrame(), height: -1 },
    { ...validFrame(), data: new ArrayBuffer(2) },
    { ...validFrame(), timestamp: NaN },
    { ...validFrame(), width: 1 },
    { ...validFrame(), timestamp: Infinity },
  ])
    assert.equal(validateFrame(frame), false);
});
test('only tracking status 1 yields a usable pose', () => {
  assert.ok(normalizeResult(pose()));
  for (const trackStatus of [-1, 0, 2, 3, '1'])
    assert.equal(normalizeResult({ ...pose(), trackStatus }), null);
});
test('tracking matrices reject malformed and oversized numeric contents', () => {
  for (const bad of [
    [1, 2],
    Array(16).fill(NaN),
    Array(16).fill(1e12),
    '<script>',
  ])
    assert.equal(normalizeResult({ ...pose(), view: bad }), null);
  assert.ok(normalizeResult({ slam: pose() }));
});
test('initial native SLAM status is distinct from lost tracking and needs no usable pose', () => {
  assert.deepEqual(inspectTrackingResult({ trackStatus: 0 }), {
    state: 'searching',
    reason: 'slam-initial',
    nativeStatus: 0,
  });
  assert.equal(normalizeResult({ trackStatus: 0 }), null);
  assert.deepEqual(inspectTrackingResult({ slam: { trackStatus: 2 } }), {
    state: 'lost',
    reason: 'slam-lost',
    nativeStatus: 2,
  });
});
test('native result diagnostics reject malformed tracking poses and do not retain raw data', () => {
  for (const [raw, reason] of [
    [null, 'missing-result'],
    [{ trackStatus: '1' }, 'invalid-status'],
    [{ trackStatus: -1 }, 'slam-fault'],
    [{ ...pose(), view: [1, 2] }, 'invalid-view'],
    [{ ...pose(), projection: Array(16).fill(Infinity) }, 'invalid-projection'],
  ]) {
    const result = inspectTrackingResult(raw);
    assert.equal(result.state, 'lost');
    assert.equal(result.reason, reason);
    assert.equal(Object.hasOwn(result, 'pose'), false);
    assert.equal(Object.hasOwn(result, 'raw'), false);
  }
});
test('the tracker reports initial, rejected, and valid native results separately', () => {
  let run;
  const out = [];
  const f = timedTracking(
    {
      getAlgorithmManager: (o) =>
        o.success({
          algorithmManager: {
            doExecute: (o) => {
              run = o;
            },
          },
        }),
    },
    (r) => out.push(r),
  );
  try {
    f.tracking.feed(validFrame());
    f.tracking.feed(validFrame(2e9));
    run.success({ trackStatus: 0 });
    assert.equal(out.at(-1).state, 'searching');
    assert.equal(out.at(-1).reason, 'slam-initial');
    f.tracking.feed(validFrame(3e9));
    run.fail({ errMsg: 'private native detail' });
    assert.equal(out.at(-1).reason, 'execute-rejected');
    assert.equal(JSON.stringify(out).includes('private native detail'), false);
    f.tracking.feed(validFrame(4e9));
    run.success(pose());
    assert.equal(out.at(-1).state, 'tracking');
  } finally {
    f.restore();
  }
});
test('matrix decoding uses documented row-major data and rejects singular matrices', () => {
  const m = identity.slice();
  m[3] = 1;
  m[7] = 2;
  m[11] = 3;
  assert.deepEqual(
    new T.Vector3().setFromMatrixPosition(setMatrix(T, m)).toArray(),
    [1, 2, 3],
  );
  assert.throws(() => setMatrix(T, Array(16).fill(0)));
});
test('canvas backing memory remains bounded on high-DPI devices', () => {
  const s = canvasSize(1024, 2000, 3);
  assert.ok(s.width * s.height <= config.maxCanvasPixels);
  assert.ok(Math.max(s.width, s.height) <= config.maxCanvasDimension);
  assert.throws(() => canvasSize(Infinity, 2, 2));
});
test('screen taps account for viewport offset and exclude controls outside canvas', () => {
  assert.deepEqual(
    ndc(150, 300, { left: 50, top: 100, width: 200, height: 400 }),
    { x: 0, y: 0 },
  );
  assert.equal(
    ndc(10, 10, { left: 50, top: 100, width: 200, height: 400 }),
    null,
  );
});
test('cover crop preserves camera image aspect', () => {
  assert.deepEqual(cropFor(640, 480, 640, 480), { x: 1, y: 1 });
  assert.equal(cropFor(640, 480, 390, 500).y, 1);
  assert.ok(cropFor(640, 480, 390, 500).x < 1);
});
test('tap ray hits a calibrated horizontal table in world space', () => {
  const camera = new T.PerspectiveCamera(45, 1, 0.02, 20);
  camera.position.set(0, 0.5, 1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const hit = intersectTable(
    T,
    camera,
    100,
    100,
    { left: 0, top: 0, width: 200, height: 200 },
    0,
  );
  assert.ok(hit);
  assert.ok(hit.length() < 1e-5);
});
test('ray rejects points behind camera and unrealistic distance', () => {
  const camera = new T.PerspectiveCamera(45, 1, 0.02, 20);
  camera.position.set(0, 0.5, 1);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld(true);
  assert.equal(
    intersectTable(
      T,
      camera,
      100,
      100,
      { left: 0, top: 0, width: 200, height: 200 },
      0,
    ),
    null,
  );
});
test('native world-unit conversion changes translation, not physical pot scale', () => {
  const v = identity.slice();
  v[7] = 50;
  const camera = new T.PerspectiveCamera();
  updateCamera(
    T,
    camera,
    { view: v, projection: identity },
    { x: 1, y: 1 },
    {
      matrixOrder: 'row-major',
      viewConvention: 'camera-world',
      worldUnitsPerMeter: 100,
    },
  );
  assert.equal(camera.matrixWorld.elements[13], 0.5);
});
test('SLAM uses verified requirement and nanosecond timestamp conversion', () => {
  let init, run;
  const out = [];
  const f = timedTracking(
    {
      getAlgorithmManager: (o) => {
        init = o;
        o.success({
          algorithmManager: {
            doExecute: (o) => {
              run = o;
            },
          },
        });
      },
    },
    (r) => out.push(r),
  );
  try {
    f.tracking.feed(validFrame());
    assert.deepEqual(init.requirements, ['slam']);
    f.tracking.feed(validFrame(2e9));
    assert.equal(run.timeStamp, 2);
    run.success(pose());
    assert.equal(out.at(-1).state, 'tracking');
    assert.equal(out.at(-1).receivedAt, 1234);
  } finally {
    f.restore();
  }
});
test('a pending SLAM operation never grows a queue', () => {
  let calls = 0;
  const f = timedTracking(
    {
      getAlgorithmManager: (o) =>
        o.success({
          algorithmManager: {
            doExecute() {
              calls++;
            },
          },
        }),
    },
    () => {},
  );
  try {
    f.tracking.feed(validFrame());
    for (let n = 2; n < 100; n++) f.tracking.feed(validFrame(n * 1e9));
    assert.equal(calls, 1);
    assert.equal(f.timer.jobs.size, 1);
  } finally {
    f.restore();
  }
});
test('SLAM failure does not repeatedly re-request permission', () => {
  let calls = 0;
  const f = timedTracking(
    {
      getAlgorithmManager: (o) => {
        calls++;
        o.fail({});
      },
    },
    () => {},
  );
  try {
    for (let i = 0; i < 100; i++) f.tracking.feed(validFrame(i + 1));
    assert.equal(calls, 1);
  } finally {
    f.restore();
  }
});
test('SLAM initialization timeout ignores late success', () => {
  let request;
  const states = [];
  const f = timedTracking({ getAlgorithmManager: (o) => (request = o) }, (r) =>
    states.push(r.state),
  );
  try {
    f.tracking.feed(validFrame());
    f.timer.jobs.values().next().value();
    request.success({ algorithmManager: { doExecute() {} } });
    assert.equal(f.tracking.manager, null);
    assert.equal(states.at(-1), 'unavailable');
  } finally {
    f.restore();
  }
});
test('dispose prevents native callbacks from reviving a previous session', () => {
  let request;
  const states = [];
  const f = timedTracking({ getAlgorithmManager: (o) => (request = o) }, (r) =>
    states.push(r.state),
  );
  try {
    f.tracking.feed(validFrame());
    f.tracking.dispose();
    request.success({ algorithmManager: { doExecute() {} } });
    assert.equal(f.tracking.manager, null);
    assert.deepEqual(states, ['initializing']);
    assert.equal(f.timer.jobs.size, 0);
  } finally {
    f.restore();
  }
});
test('non-monotonic and duplicate frame timestamps are discarded', () => {
  let calls = 0;
  const f = timedTracking(
    {
      getAlgorithmManager: (o) =>
        o.success({
          algorithmManager: {
            doExecute: (o) => {
              calls++;
              o.success(pose());
            },
          },
        }),
    },
    () => {},
  );
  try {
    f.tracking.feed(validFrame());
    f.tracking.feed(validFrame(3e9));
    f.tracking.feed(validFrame(2e9));
    f.tracking.feed(validFrame(3e9));
    assert.equal(calls, 1);
  } finally {
    f.restore();
  }
});
test('camera stops once and drops frames after dispose', () => {
  let callback,
    stop = 0,
    frames = 0;
  const c = new Camera(
    {
      createCameraContext: () => ({
        onCameraFrame: (cb) => (
          (callback = cb),
          {
            start() {},
            stop() {
              stop++;
            },
          }
        ),
      }),
    },
    () => frames++,
    () => {},
  );
  c.start();
  callback(validFrame());
  c.dispose();
  c.dispose();
  callback(validFrame());
  assert.equal(stop, 1);
  assert.equal(frames, 1);
});
test('camera drops malformed frame data without rendering', () => {
  let callback,
    frames = 0;
  const c = new Camera(
    {
      createCameraContext: () => ({
        onCameraFrame: (cb) => ((callback = cb), { start() {}, stop() {} }),
      }),
    },
    () => frames++,
    () => {},
  );
  c.start();
  callback({ ...validFrame(), data: 'evil' });
  assert.equal(frames, 0);
  c.dispose();
});
test('image export rejects non-PNG, injected paths and oversized payloads', () => {
  for (const input of [
    'https://evil',
    'data:image/jpeg;base64,AAAA',
    'data:image/png;base64,../secret',
    'data:image/png;base64,' + 'A'.repeat(12 * 1024 * 1024),
  ])
    assert.throws(() => decodePNG(input));
  assert.equal(decodePNG('data:image/png;base64,AAAA'), 'AAAA');
});
test('saving is explicit, path is fixed, and private temporary screenshot is removed', async () => {
  const paths = [],
    deleted = [];
  const saver = new SnapshotSaver({
    env: { USER_DATA_PATH: 'ttfile://user' },
    getFileSystemManager: () => ({
      writeFile: (o) => {
        paths.push(o.filePath);
        o.success();
      },
      unlinkSync: (p) => deleted.push(p),
    }),
    saveImageToPhotosAlbum: (o) => o.success(),
  });
  assert.equal(paths.length, 0);
  await saver.save('data:image/png;base64,AAAA');
  assert.deepEqual(paths, ['ttfile://user/ottovo-kitchen-snapshot.png']);
  assert.deepEqual(deleted, paths);
  assert.equal(saver.busy, false);
});
test('album rejection also deletes the temporary screenshot', async () => {
  let deleted = 0;
  const saver = new SnapshotSaver({
    env: { USER_DATA_PATH: '/user' },
    getFileSystemManager: () => ({
      writeFile: (o) => o.success(),
      unlinkSync() {
        deleted++;
      },
    }),
    saveImageToPhotosAlbum: (o) => o.fail(Error('denied')),
  });
  await assert.rejects(saver.save('data:image/png;base64,AAAA'));
  assert.equal(deleted, 1);
  assert.equal(saver.busy, false);
});
test('snapshot save rejects concurrent writes', async () => {
  let write;
  const saver = new SnapshotSaver({
    env: { USER_DATA_PATH: '/user' },
    getFileSystemManager: () => ({
      writeFile: (o) => (write = o),
      unlinkSync() {},
    }),
    saveImageToPhotosAlbum: (o) => o.success(),
  });
  const p = saver.save('data:image/png;base64,AAAA');
  await assert.rejects(saver.save('data:image/png;base64,AAAA'), /progress/);
  write.success();
  await p;
});
test('bundled pot can change color and release resources without external assets', () => {
  const p = require('../config/catalog').products[0];
  const pot = require('../lib/pot').buildPot(T, p, p.colors[0]);
  pot.setColor(p.colors[1]);
  let count = 0;
  pot.root.traverse((node) => {
    if (node.isMesh) count++;
  });
  assert.ok(count > 8);
  pot.dispose();
});
test('upstream external loader adapter is blocked', () => {
  const adapter = require('../vendor/platform');
  assert.throws(() => adapter.request({ url: 'https://evil' }), /disabled/);
  assert.throws(() => adapter.getFileSystemManager(), /disabled/);
});

test('Three adapter keeps event methods off Object.prototype', () => {
  for (const name of [
    'addEventListener',
    'removeEventListener',
    'dispatchEvent',
  ])
    assert.equal(
      Object.prototype.hasOwnProperty.call(Object.prototype, name),
      false,
    );
  const canvas = {};
  require('../vendor/three').getThree(canvas);
  assert.equal(typeof canvas.addEventListener, 'function');
  assert.equal({}.addEventListener, undefined);
});
test('the same canvas can be initialized again after a retry', () => {
  const canvas = {};
  require('../vendor/three').getThree(canvas);
  assert.doesNotThrow(() => require('../vendor/three').getThree(canvas));
});
test('delayed SLAM results cannot revive stale tracking', () => {
  let run,
    now = 1000;
  const states = [];
  const f = timedTracking(
    {
      getAlgorithmManager: (o) =>
        o.success({ algorithmManager: { doExecute: (o) => (run = o) } }),
    },
    (r) => states.push(r.state),
  );
  try {
    f.tracking.clock = () => now;
    f.tracking.feed(validFrame());
    f.tracking.feed(validFrame(2e9));
    now += config.trackingFreshMs + 1;
    run.success(pose());
    assert.equal(states.at(-1), 'lost');
    assert.equal(states.includes('tracking'), false);
  } finally {
    f.restore();
  }
});
test('a timed-out native operation stops submissions and ignores late success', () => {
  let run,
    calls = 0;
  const states = [];
  const f = timedTracking(
    {
      getAlgorithmManager: (o) =>
        o.success({
          algorithmManager: {
            doExecute: (o) => {
              calls++;
              run = o;
            },
          },
        }),
    },
    (r) => states.push(r.state),
  );
  try {
    f.tracking.feed(validFrame());
    f.tracking.feed(validFrame(2e9));
    f.timer.jobs.values().next().value();
    run.success(pose());
    f.tracking.feed(validFrame(3e9));
    assert.equal(calls, 1);
    assert.equal(f.tracking.failed, true);
    assert.equal(states.at(-1), 'unavailable');
    assert.equal(states.includes('tracking'), false);
  } finally {
    f.restore();
  }
});
test('different page saver instances cannot race on the private screenshot file', async () => {
  let write,
    calls = 0;
  const platform = {
    env: { USER_DATA_PATH: '/user' },
    getFileSystemManager: () => ({
      writeFile: (o) => {
        calls++;
        write = o;
      },
      unlinkSync() {},
    }),
    saveImageToPhotosAlbum: (o) => o.success(),
  };
  const first = new SnapshotSaver(platform),
    second = new SnapshotSaver(platform);
  const pending = first.save('data:image/png;base64,AAAA');
  await assert.rejects(second.save('data:image/png;base64,AAAA'), /progress/);
  assert.equal(calls, 1);
  write.success();
  await pending;
  assert.equal(first.busy, false);
  assert.equal(second.busy, false);
});
test('failed local image writes also release the save lock and attempt cleanup', async () => {
  let removed = 0;
  const saver = new SnapshotSaver({
    env: { USER_DATA_PATH: '/user' },
    getFileSystemManager: () => ({
      writeFile: (o) => o.fail(Error('disk full')),
      unlinkSync() {
        removed++;
      },
    }),
    saveImageToPhotosAlbum() {
      throw Error('must not reach album');
    },
  });
  await assert.rejects(saver.save('data:image/png;base64,AAAA'), /disk full/);
  assert.equal(removed, 1);
  assert.equal(saver.busy, false);
});
