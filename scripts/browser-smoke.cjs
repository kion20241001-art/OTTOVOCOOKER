// Optional developer check. Playwright is a test tool, never a mini-program dependency.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'),
  modules = {};
for (const dir of ['lib', 'config', 'vendor'])
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (name.endsWith('.js'))
      modules[dir + '/' + name] = fs.readFileSync(
        path.join(root, dir, name),
        'utf8'
      );
  }
const source = `const sources=${JSON.stringify(modules)};const cache={};
function load(name){if(cache[name])return cache[name].exports;const module=cache[name]={exports:{}};const req=relative=>{let parts=name.split('/');parts.pop();for(const item of relative.split('/')){if(item==='..')parts.pop();else if(item!=='.')parts.push(item);}let target=parts.join('/');if(!target.endsWith('.js'))target+='.js';return load(target);};new Function('require','module','exports',sources[name])(req,module,module.exports);return module.exports;}
window.load=load;const canvas=document.getElementById('stage');canvas.requestAnimationFrame=window.requestAnimationFrame.bind(window);canvas.cancelAnimationFrame=window.cancelAnimationFrame.bind(window);`;
const html =
  '<!doctype html><html><body><canvas id="stage" style="width:390px;height:500px"></canvas><script>' +
  source.replace(/<\/script/gi, '<\\/script') +
  '</script></body></html>';
(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ottovo-webgl-'));
  let browser;
  try {
    const entry = path.join(temp, 'scene.html');
    fs.writeFileSync(entry, html);
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
      args: [
        '--no-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader'
      ]
    });
    const page = await browser.newPage({
        viewport: { width: 390, height: 500 }
      }),
      errors = [],
      requests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url());
    });
    await page.goto('file://' + entry);
    const result = await page.evaluate(() => {
      const { Renderer } = load('lib/renderer.js'),
        p = load('config/catalog.js').products[0],
        canvas = document.getElementById('stage');
      let checks = 0;
      function check(value, message) {
        checks++;
        if (!value) throw Error(message);
      }
      let demo = new Renderer(
        canvas,
        { left: 0, top: 0, width: 390, height: 500 },
        p,
        p.colors[0],
        'demo',
        1
      );
      check(demo.place(195, 250), 'demo placement');
      demo.setColor(p.colors[1]);
      check(
        demo.pot.root.children[0].material.color.getHex() === p.colors[1].value,
        'color switch'
      );
      check(
        demo.renderer.info.render.calls > 0 &&
          demo.renderer.info.memory.geometries > 0,
        'non-empty 3D scene'
      );
      let blocked = false;
      try {
        demo.snapshot();
      } catch (error) {
        blocked = true;
      }
      check(blocked, 'demo cannot export a live photo');
      const T = demo.T,
        pose = {
          view: demo.camera.matrixWorld.clone().transpose().toArray(),
          projection: demo.camera.projectionMatrix.clone().transpose().toArray()
        };
      demo.dispose();
      const live = new Renderer(
        canvas,
        { left: 0, top: 0, width: 390, height: 500 },
        p,
        p.colors[0],
        'live',
        1
      );
      const rgba = new Uint8Array(32 * 32 * 4);
      for (let n = 0; n < rgba.length; n += 4) {
        rgba[n] = 22;
        rgba[n + 1] = 77;
        rgba[n + 2] = 133;
        rgba[n + 3] = 255;
      }
      live.frame({ width: 32, height: 32, data: rgba.buffer, timestamp: 1e9 });
      live.setPose(pose);
      const pixel = new Uint8Array(4),
        gl = live.renderer.getContext();
      gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      check(
        pixel[0] === 22 && pixel[1] === 77 && pixel[2] === 133,
        'camera RGBA texture compositing'
      );
      check(live.calibrate(57), 'height calibration');
      check(live.place(195, 250), 'live ray placement');
      const anchor = live.pot.root.position.toArray(),
        projectedBefore = live.pot.root.position.clone().project(live.camera).x;
      const moved = { ...pose, view: pose.view.slice() };
      moved.view[3] += 0.06;
      live.setPose(moved);
      check(
        JSON.stringify(anchor) ===
          JSON.stringify(live.pot.root.position.toArray()),
        'world anchor must stay fixed'
      );
      check(
        Math.abs(
          live.pot.root.position.clone().project(live.camera).x -
            projectedBefore
        ) > 0.01,
        'camera motion changes screen projection'
      );
      check(
        live.snapshot().startsWith('data:image/png;base64,'),
        'live screenshot export'
      );
      live.setTracking(false);
      check(!live.pot.root.visible, 'lost tracking hides pot');
      let hiddenBlocked = false;
      try {
        live.snapshot();
      } catch (error) {
        hiddenBlocked = true;
      }
      check(hiddenBlocked, 'lost tracking prevents screenshot');
      const resources = live.renderer;
      live.dispose();
      check(resources.info.memory.geometries === 0, 'geometry cleanup');
      for (let i = 0; i < 12; i++) {
        const e = new Renderer(
          canvas,
          { left: 0, top: 0, width: 390, height: 500 },
          p,
          p.colors[i % 2],
          'demo',
          1
        );
        check(e.place(195, 250), 'retry placement');
        e.dispose();
      }
      check(
        {}.addEventListener === undefined,
        'global prototype remains untouched'
      );
      return {
        checks,
        repeatedCanvasCycles: 14,
        rgba: Array.from(pixel),
        worldAnchor: anchor
      };
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          ...result,
          pageErrors: errors,
          outboundRequests: requests
        },
        null,
        2
      )
    );
  } finally {
    if (browser) await browser.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
