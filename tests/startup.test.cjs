const test = require('node:test'),
  assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path');
const { prepareStartupVideo, mediaSize } = require('../lib/startup-video');
function setup() {
  let descriptor, copy, redirect;
  const calls = { play: 0, pause: 0, redirect: 0, toast: 0, data: 0 };
  const platform = {
    env: { USER_DATA_PATH: 'ttfile://user' },
    getFileSystemManager: () => ({
      copyFile: (o) => {
        copy = o;
      }
    }),
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 740 }),
    createVideoContext: () => ({
      play() {
        calls.play++;
      },
      pause() {
        calls.pause++;
      }
    }),
    redirectTo: (o) => {
      calls.redirect++;
      redirect = o;
    },
    showToast() {
      calls.toast++;
    }
  };
  vm.runInNewContext(
    fs.readFileSync(path.resolve(__dirname, '../pages/start/index.js'), 'utf8'),
    {
      Page: (o) => (descriptor = o),
      tt: platform,
      require: (n) => require(path.resolve(__dirname, '../pages/start', n))
    }
  );
  const page = {
    data: JSON.parse(JSON.stringify(descriptor.data)),
    setData(values, cb) {
      Object.assign(this.data, values);
      calls.data++;
      if (cb) cb();
    }
  };
  for (const [k, v] of Object.entries(descriptor))
    if (typeof v === 'function') page[k] = v.bind(page);
  page.onLoad({ color: 'cream', video: 'https://evil.test' });
  page.onShow();
  page.onReady();
  return { page, platform, calls, copy: () => copy, redirect: () => redirect };
}
test('startup copies only the bundled video to a fixed native URI', async () => {
  const h = setup();
  assert.equal(h.copy().srcPath, 'assets/startup-v5.mp4');
  assert.equal(h.copy().destPath, 'ttfile://user/ottovo-startup-v5.mp4');
  h.copy().success();
  await Promise.resolve();
  assert.equal(h.page.data.videoSrc, 'ttfile://user/ottovo-startup-v5.mp4');
  assert.ok(h.calls.play > 0);
  h.page.onUnload();
});
test('startup storage failures keep the product entry usable', async () => {
  const h = setup();
  h.copy().fail(Error('disk full'));
  await Promise.resolve();
  assert.equal(h.page.data.videoFailed, true);
  h.page.enter();
  assert.equal(h.calls.redirect, 1);
  assert.match(h.redirect().url, /color=cream/);
  h.page.onUnload();
});
test('native video errors release playback and show the poster', async () => {
  const h = setup();
  h.copy().success();
  await Promise.resolve();
  h.page.onVideoError();
  assert.equal(h.page.data.videoFailed, true);
  assert.ok(h.calls.pause > 0);
  h.page.enter();
  assert.equal(h.calls.redirect, 1);
  h.page.onUnload();
});
test('hide removes the video and resume can play it again', async () => {
  const h = setup();
  h.copy().success();
  await Promise.resolve();
  h.page.onHide();
  assert.equal(h.page.data.pageVisible, false);
  const before = h.calls.play;
  h.page.onVideoReady();
  assert.equal(h.calls.play, before);
  h.page.onShow();
  assert.ok(h.calls.play > before);
  h.page.onUnload();
});
test('a video prepared while hidden does not begin playback', async () => {
  const h = setup();
  h.page.onHide();
  h.copy().success();
  await Promise.resolve();
  assert.equal(h.calls.play, 0);
  h.page.onShow();
  assert.equal(h.calls.play, 1);
  h.page.onUnload();
});
test('late preparation and play events cannot revive an exited startup page', async () => {
  const h = setup();
  h.page.onUnload();
  const writes = h.calls.data;
  h.copy().success();
  await Promise.resolve();
  h.page.onVideoPlay();
  assert.equal(h.calls.play, 0);
  assert.equal(h.calls.data, writes);
  assert.ok(h.calls.pause > 0);
});
test('the entry button works immediately and blocks repeated navigation', () => {
  const h = setup();
  h.page.enter();
  h.page.enter();
  assert.equal(h.calls.redirect, 1);
  assert.equal(h.page.data.entering, true);
  h.redirect().fail();
  assert.equal(h.page.data.entering, false);
  assert.equal(h.calls.toast, 1);
  h.page.enter();
  assert.equal(h.calls.redirect, 2);
  h.page.onUnload();
});
test('native video paths reject non-native storage roots', async () => {
  for (const root of ['https://evil.test', '/tmp/user', undefined])
    await assert.rejects(
      prepareStartupVideo({ env: { USER_DATA_PATH: root } }),
      /storage/
    );
});
test('portrait and landscape layouts preserve video aspect and reserve the footer', () => {
  for (const [w, h] of [
    [320, 568],
    [390, 740],
    [430, 820],
    [844, 390]
  ]) {
    const s = mediaSize({ windowWidth: w, windowHeight: h });
    assert.ok(s.mediaWidth <= w);
    assert.ok(s.mediaHeight <= h - 139);
    assert.ok(Math.abs(s.mediaWidth / s.mediaHeight - 720 / 1168) < 0.005);
  }
  assert.ok(
    Number.isFinite(
      mediaSize({ windowWidth: NaN, windowHeight: Infinity }).mediaWidth
    )
  );
});
