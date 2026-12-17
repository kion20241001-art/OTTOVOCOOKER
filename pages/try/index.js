const { parseLaunch, query } = require('../../lib/params');
const { Renderer } = require('../../lib/renderer');
const { Tracking } = require('../../lib/tracking');
const { Camera } = require('../../lib/camera');
const { SnapshotSaver } = require('../../lib/snapshot');
const { finite } = require('../../lib/guards');
const runtime = require('../../config/runtime');
const COPY = {
  initializing: '稍等一下，让厨房进入画面…',
  searching: '对准灶台，缓慢移动手机',
  tracking: '画面已就绪',
  lost: '慢慢移动手机，我们一起找回位置',
  unavailable: '当前暂时无法开启空间试摆，请检查能力开通情况',
  unsupported: '当前设备暂不支持空间试摆',
};
const DIAGNOSTICS = {
  ready: '空间定位已就绪，请确认高度后点选位置',
  'waiting-for-frames': '等待相机画面',
  'manager-initializing': '算法管理器正在初始化',
  'manager-ready': '算法已启动，等待稳定定位',
  'slam-initial': '空间定位尚在初始阶段',
  'slam-lost': '空间跟踪暂时丢失',
  'slam-fault': '原生算法报告未知错误',
  'missing-result': '算法没有返回定位数据',
  'invalid-status': '算法返回的状态格式不符合预期',
  'invalid-view': '相机位置数据不完整或无效',
  'invalid-projection': '相机投影数据不完整或无效',
  'invalid-matrix': '定位矩阵无法用于渲染',
  'stale-result': '定位计算结果超过安全时效',
  'pose-timeout': '近期没有收到有效定位结果',
  'execute-rejected': '定位计算接口返回失败',
  'execute-exception': '定位计算接口执行异常',
  'execute-timeout': '定位计算接口超时',
  'api-unsupported': '当前宿主没有算法接口',
  'manager-timeout': '算法初始化超时',
  'manager-invalid': '宿主没有返回有效算法管理器',
  'manager-rejected': '算法初始化被拒绝，请核查能力与设备',
  'manager-exception': '算法初始化发生异常',
  'frame-size-changed': '相机画面尺寸发生变化，需要重试',
  'camera-unavailable': '相机未开启或已中断',
  'render-unavailable': '当前设备无法建立或处理渲染画面',
};
Page({
  data: {
    product: {},
    colors: [],
    color: {},
    mode: 'live',
    cameraEnabled: false,
    tracking: false,
    stage: 'calibrate',
    status: '对准灶台，缓慢移动手机',
    error: '',
    errorKind: '',
    showCalibrate: true,
    showAdjust: false,
    toast: '',
    cameraHeight: 45,
    rackHeight: 3.5,
    yaw: 0,
    saving: false,
    showWaitingHelp: false,
  },
  onLoad(options) {
    const selection = parseLaunch(options);
    this.selection = selection;
    this._alive = true;
    this._visible = true;
    this._generation = 0;
    const mode = options && options.mode === 'demo' ? 'demo' : 'live';
    this.setData({
      product: selection.product,
      colors: selection.product.colors,
      color: selection.color,
      mode,
    });
    this._saver = new SnapshotSaver(tt);
  },
  onReady() {
    this._ready = true;
    this.boot();
  },
  onShow() {
    this._visible = true;
    if (this._ready) this.boot();
  },
  onHide() {
    this._visible = false;
    this.disposeSession();
    this.setData({
      cameraEnabled: false,
      tracking: false,
      showAdjust: false,
      toast: '',
      showWaitingHelp: false,
    });
  },
  onUnload() {
    this._alive = false;
    this._visible = false;
    this.disposeSession();
  },
  onResize() {
    if (this._ready && this._visible) this.boot();
  },
  boot() {
    if (!this._alive || !this._visible) return;
    this.disposeSession();
    const gen = this._generation;
    const demo = this.data.mode === 'demo';
    this._tracking = false;
    this._needsRecalibration = false;
    this._poseTime = 0;
    this._lastRenderTime = -Infinity;
    this._everTracked = false;
    this._waitingSince = Date.now();
    this._cameraFrameSeen = false;
    this._trackingDiagnostic = {
      state: 'initializing',
      reason: 'waiting-for-frames',
    };
    this.setData({
      error: '',
      errorKind: '',
      stage: demo ? 'choose' : 'calibrate',
      showCalibrate: !demo,
      tracking: demo,
      cameraEnabled: false,
      showAdjust: false,
      toast: '',
      showWaitingHelp: false,
      status: demo ? '演示场景 · 点选灶眼体验摆放' : '对准灶台，缓慢移动手机',
      yaw: 0,
    });
    const q = tt.createSelectorQuery();
    q.select('#ar-canvas').node();
    q.select('#viewport').boundingClientRect();
    q.exec((result) => {
      if (!this.current(gen)) return;
      try {
        if (!result || !result[0] || !result[0].node || !result[1])
          throw new Error('Canvas unavailable');
        this._canvas = result[0].node;
        this._rect = result[1];
        let dpi = 1;
        try {
          dpi = tt.getSystemInfoSync().pixelRatio || 1;
        } catch (error) {}
        this._renderer = new Renderer(
          this._canvas,
          this._rect,
          this.selection.product,
          this.selection.color,
          this.data.mode,
          dpi,
        );
        this._renderer.setOffset(this.data.rackHeight);
        if (demo) {
          this._tracking = true;
          return;
        }
        this._tracker = new Tracking(tt, (result) =>
          this.trackingResult(result, gen),
        );
        this._frameWatchdog = setInterval(() => {
          if (!this.current(gen)) return;
          if (
            this._tracking &&
            Date.now() - this._poseTime > runtime.trackingFreshMs
          ) {
            this.trackingResult({ state: 'lost', reason: 'pose-timeout' }, gen);
          }
          if (
            !this._tracking &&
            this._waitingSince !== null &&
            Date.now() - this._waitingSince >= runtime.trackingWaitHelpMs &&
            !this.data.showWaitingHelp
          )
            this.setData({ showWaitingHelp: true });
        }, 200);
        this._cameraTimer = setTimeout(() => {
          if (this.current(gen) && !this._receivedFrame)
            this.fail('未收到相机画面，请检查相机权限或换手机重试', 'camera');
        }, 12000);
        this.setData({ cameraEnabled: true });
      } catch (error) {
        this.fail('当前设备暂时无法显示试摆画面，请换手机重试');
      }
    });
  },
  current(gen) {
    return this._alive && this._visible && gen === this._generation;
  },
  onCameraReady() {
    if (!this._visible || !this._renderer || this._camera) return;
    const gen = this._generation;
    this._camera = new Camera(
      tt,
      (frame) => this.frame(frame, gen),
      () => {
        if (this.current(gen))
          this.fail('相机画面暂不可用，请检查权限后重试', 'camera');
      },
    );
    this._camera.start();
  },
  frame(frame, gen) {
    if (!this.current(gen)) return;
    this._receivedFrame = true;
    this._cameraFrameSeen = true;
    clearTimeout(this._cameraTimer);
    const now = Date.now();
    if (now - this._lastRenderTime < runtime.frameIntervalMs) return;
    this._lastRenderTime = now;
    // A single pending frame bounds camera memory and native algorithm work.
    this._pendingFrame = frame;
    if (this._raf !== null && this._raf !== undefined) return;
    const draw = () => {
      this._raf = null;
      if (!this.current(gen)) return;
      const latest = this._pendingFrame;
      this._pendingFrame = null;
      if (!latest) return;
      try {
        this._renderer.frame(latest);
        this._tracker.feed(latest);
      } catch (error) {
        this.fail('画面暂时无法处理，请重新进入试摆');
      }
    };
    if (typeof this._canvas.requestAnimationFrame === 'function')
      this._raf = this._canvas.requestAnimationFrame(draw);
    else draw();
  },
  trackingResult(result, gen) {
    if (!this.current(gen) || !this._renderer) return;
    const reason = Object.prototype.hasOwnProperty.call(
      DIAGNOSTICS,
      result.reason,
    )
      ? result.reason
      : '';
    this._trackingDiagnostic = {
      state: result.state,
      reason,
      nativeStatus: [-1, 0, 1, 2].includes(result.nativeStatus)
        ? result.nativeStatus
        : null,
    };
    if (result.state === 'tracking') {
      try {
        if (this._needsRecalibration) {
          this._renderer.reset();
          this._needsRecalibration = false;
          this.setData({
            showCalibrate: true,
            showAdjust: false,
            stage: 'calibrate',
          });
        }
        this._renderer.setPose(result.pose);
        this._poseTime = result.receivedAt;
        this._tracking = true;
        this._everTracked = true;
        this._waitingSince = null;
        if (!this.data.tracking || this.data.showWaitingHelp)
          this.setData({
            tracking: true,
            showWaitingHelp: false,
            status: this.data.showCalibrate
              ? '告诉我手机离台面多高，就能开始啦'
              : this.data.showAdjust
                ? '轻点灶眼，换个位置试试'
                : this.data.stage === 'placed'
                  ? '移动手机，从不同角度看看'
                  : '点一下你想放锅的位置',
          });
      } catch (error) {
        this._needsRecalibration = true;
        this.trackingResult(
          { state: 'lost', reason: 'invalid-matrix', nativeStatus: 1 },
          gen,
        );
      }
    } else {
      this._tracking = false;
      if (this._waitingSince === null) this._waitingSince = Date.now();
      if (!this.data.showCalibrate) this._needsRecalibration = true;
      this._renderer.setTracking(false);
      const status =
        reason === 'slam-initial'
          ? '让镜头朝向台面，缓慢平移手机'
          : result.state === 'lost' && !this._everTracked
            ? '对准台面，慢慢移动手机试试'
            : COPY[result.state] || COPY.lost;
      // Native results arrive many times per second. Update the UI only on a state change.
      if (this.data.tracking || this.data.status !== status)
        this.setData({ tracking: false, status });
      if (['unsupported', 'unavailable'].includes(result.state))
        this.fail(COPY[result.state], 'ar');
    }
  },
  onCameraError() {
    if (this._visible && this.data.cameraEnabled)
      this.fail('相机未能开启，请检查相机权限后重试', 'camera');
  },
  onCameraStop() {
    if (this._visible && this.data.cameraEnabled)
      this.fail('相机已中断，准备好后可以重新开启', 'camera');
  },
  fail(message, kind = 'render') {
    if (!this._alive || !this._visible) return;
    if (kind !== 'ar')
      this._trackingDiagnostic = {
        state: 'unavailable',
        reason: kind === 'camera' ? 'camera-unavailable' : 'render-unavailable',
      };
    this.disposeSession();
    this.setData({
      error: message,
      errorKind: kind,
      cameraEnabled: false,
      tracking: false,
      showAdjust: false,
      toast: '',
      showWaitingHelp: false,
      status: message,
    });
  },
  retry() {
    this.boot();
  },
  showDiagnostics() {
    const d = this._trackingDiagnostic || {};
    const reason = Object.prototype.hasOwnProperty.call(DIAGNOSTICS, d.reason)
      ? d.reason
      : '';
    const status = [-1, 0, 1, 2].includes(d.nativeStatus)
      ? '\n原生状态：' + d.nativeStatus
      : '';
    const content =
      '版本：' +
      runtime.buildVersion +
      '\n相机画面：' +
      (this._cameraFrameSeen ? '已收到' : '尚未收到') +
      '\n定位情况：' +
      (DIAGNOSTICS[reason] || '等待有效空间定位') +
      status +
      '\n排查代码：' +
      (reason || 'waiting') +
      '\n\n对准有纹理的静止台面，缓慢平移手机。若持续不就绪，可重试或先查看演示。';
    if (typeof tt.showModal === 'function')
      tt.showModal({ title: '试摆排查信息', content, showCancel: false });
  },
  openSettings() {
    if (typeof tt.openSetting !== 'function') {
      tt.showToast({ title: '请在抖音设置中开启相机权限', icon: 'none' });
      return;
    }
    tt.openSetting({
      success: () => {
        if (this._alive && this._visible) this.boot();
      },
    });
  },
  demo() {
    tt.redirectTo({
      url:
        '/pages/try/index?' +
        query(this.selection.product, this.selection.color) +
        '&mode=demo',
    });
  },
  backToProduct() {
    tt.redirectTo({
      url:
        '/pages/product/index?' +
        query(this.selection.product, this.selection.color),
    });
  },
  changeCameraHeight(event) {
    const n = Number(event.detail.value);
    if (finite(n, 15, 120)) this.setData({ cameraHeight: n });
  },
  confirmHeight() {
    if (
      !this._renderer ||
      !this._tracking ||
      (this.data.mode === 'live' &&
        Date.now() - this._poseTime > runtime.trackingFreshMs)
    )
      return;
    if (this._renderer.calibrate(this.data.cameraHeight))
      this.setData({
        showCalibrate: false,
        stage: 'choose',
        status: '点一下你想放锅的位置',
      });
  },
  recalibrate() {
    if (this._renderer) this._renderer.reset();
    this.setData({
      showCalibrate: true,
      showAdjust: false,
      toast: '',
      stage: 'calibrate',
      status: '告诉我手机离台面多高，就能开始啦',
    });
  },
  touchStart(event) {
    this._touchStart = this.touchPoint(event);
  },
  touchEnd(event) {
    const point = this.touchPoint(event);
    if (!point || !this._renderer || this.data.showCalibrate || this.data.error)
      return;
    const start = this._touchStart;
    this._touchStart = null;
    if (start && Math.hypot(start.x - point.x, start.y - point.y) > 18) return;
    if (
      this.data.mode === 'live' &&
      (!this._tracking || Date.now() - this._poseTime > runtime.trackingFreshMs)
    ) {
      tt.showToast({ title: '先缓慢移动手机，找回位置', icon: 'none' });
      return;
    }
    if (this._renderer.place(point.x, point.y))
      this.setData({
        stage: 'placed',
        status:
          this.data.mode === 'demo'
            ? '演示摆放完成 · 不代表真实厨房定位'
            : this.data.showAdjust
              ? '轻点灶眼，换个位置试试'
              : '移动手机，从不同角度看看',
      });
    else tt.showToast({ title: '请对准台面，适当调整拍摄角度', icon: 'none' });
  },
  touchPoint(event) {
    const t =
      event &&
      ((event.changedTouches && event.changedTouches[0]) ||
        (event.touches && event.touches[0]));
    if (!t || !this._rect) return null;
    if (finite(t.clientX, -4096, 8192) && finite(t.clientY, -4096, 8192))
      return { x: t.clientX, y: t.clientY };
    if (finite(t.x, 0, this._rect.width) && finite(t.y, 0, this._rect.height))
      return { x: this._rect.left + t.x, y: this._rect.top + t.y };
    return null;
  },
  chooseColor(event) {
    const color = this.selection.product.colors.find(
      (c) => c.id === event.currentTarget.dataset.color,
    );
    if (!color) return;
    const changed = this.selection.color.id !== color.id;
    this.selection.color = color;
    if (this._renderer) this._renderer.setColor(color);
    this.setData({ color });
    if (changed) this.showToast('已切换为' + color.name);
  },
  showToast(message) {
    if (!this._alive || !this._visible) return;
    clearTimeout(this._toastTimer);
    this.setData({ toast: message });
    const gen = this._generation;
    this._toastTimer = setTimeout(() => {
      if (this.current(gen)) this.setData({ toast: '' });
    }, 1800);
  },
  openAdjust() {
    if (this.data.stage !== 'placed' || !this.data.tracking || this.data.error)
      return;
    this.setData({ showAdjust: true, status: '轻点灶眼，换个位置试试' });
  },
  closeAdjust() {
    this.setData({
      showAdjust: false,
      status:
        this.data.mode === 'demo'
          ? '演示摆放完成 · 不代表真实厨房定位'
          : '移动手机，从不同角度看看',
    });
  },
  changeRackHeight(event) {
    const n = Number(event.detail.value);
    if (!finite(n, 0, 10)) return;
    this.setData({ rackHeight: n });
    if (this._renderer) this._renderer.setOffset(n);
  },
  changeYaw(event) {
    const n = Number(event.detail.value);
    if (!finite(n, -180, 180)) return;
    this.setData({ yaw: n });
    if (this._renderer) this._renderer.setYaw(n);
  },
  reset() {
    if (this._renderer) this._renderer.reset();
    this.setData({
      stage: this.data.showCalibrate ? 'calibrate' : 'choose',
      showAdjust: false,
      toast: '',
      status: '点一下你想放锅的位置',
    });
  },
  save() {
    if (
      this.data.saving ||
      !this._renderer ||
      !this._tracking ||
      this.data.stage !== 'placed' ||
      Date.now() - this._poseTime > runtime.trackingFreshMs ||
      this.data.mode !== 'live'
    )
      return;
    let data;
    try {
      data = this._renderer.snapshot();
    } catch (error) {
      tt.showToast({ title: '当前画面暂时无法保存', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const gen = this._generation;
    this._saver
      .save(data)
      .then(
        () => {
          if (this.current(gen)) this.showToast('已保存到相册');
        },
        () => {
          if (this.current(gen))
            tt.showToast({
              title: '保存未完成，请检查相册权限后重试',
              icon: 'none',
            });
        },
      )
      .finally(() => {
        if (this._alive) this.setData({ saving: false });
      });
  },
  disposeSession() {
    this._generation++;
    this._receivedFrame = false;
    clearInterval(this._frameWatchdog);
    clearTimeout(this._cameraTimer);
    clearTimeout(this._toastTimer);
    if (this._camera) this._camera.dispose();
    if (this._tracker) this._tracker.dispose();
    if (
      this._canvas &&
      this._raf !== null &&
      this._raf !== undefined &&
      this._canvas.cancelAnimationFrame
    )
      this._canvas.cancelAnimationFrame(this._raf);
    this._raf = null;
    this._pendingFrame = null;
    this._touchStart = null;
    if (this._renderer) this._renderer.dispose();
    this._camera = null;
    this._tracker = null;
    this._renderer = null;
    this._canvas = null;
  },
});
