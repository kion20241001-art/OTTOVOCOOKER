// 小程序版 AR：基于 xr-frame 平面识别(底层为 VisionKit：iOS=ARKit、Android=ARCore/自研 SLAM)。
// 保留原原生实现的核心约束：
//   1. 锅具真实尺寸模式 scale 恒为 1，不提供任何缩放入口，且每隔约 0.5s 校验并强制复位；
//   2. 必须在"正在跟踪"时才允许放置，高度补偿 0–200mm 仅在点击放置时生效；
//   3. 切换样例是整套资产互换(同一时刻只实例化一个模型)。
// ⚠ 本组件依赖 xr-frame，只能在微信开发者工具(2.33+ 基础库)与真机验证，见 docs/WECHAT_MINIPROGRAM.md。
const xrFrameSystem = wx.getXrFrameSystem();
const { isUnitScale, clampHeightMm, normalizeYaw } = require('../../../utils/placement');

Component({
  properties: {
    sample: { type: String, value: 'pot' },
    zhazhaSrc: { type: String, value: '' },
  },
  data: { liftM: 0, yaw: 0, placed: false },
  lifetimes: {
    detached() { this.scene = null; this.tracking = false; },
  },
  methods: {
    emit(type, extra) { this.triggerEvent('status', Object.assign({ type }, extra || {})); },
    handleReady({ detail }) { this.scene = detail.value; this.frame = 0; this.emit('scene-ready'); },
    handleAssetsLoaded() { this.assetsLoaded = true; this.emit('assets-loaded'); },
    handleAssetsError() { this.emit('assets-error'); },
    handleARReady() { this.arReady = true; this.emit('ar-ready'); },
    handleARError({ detail }) {
      // 不向用户透出底层错误对象，只上报固定类型
      this.emit('ar-error', { code: detail && detail.errCode ? String(detail.errCode) : '' });
    },
    handleTrackerSwitch({ detail }) {
      const tracking = !!(detail && (detail.value === true || detail.value === 1));
      this.tracking = tracking;
      this.emit('tracking', { tracking });
    },
    handleTick() {
      this.frame = (this.frame || 0) + 1;
      if (this.frame % 30 === 0 && this.data.placed) this._enforceUnitScale();
    },
    _enforceUnitScale() {
      if (!this.scene) return false;
      let violated = false;
      ['placed', 'lift'].forEach((id) => {
        const el = this.scene.getNodeById(id);
        if (!el) return;
        const t = el.getComponent(xrFrameSystem.Transform);
        const s = t.scale;
        if (!isUnitScale([s.x, s.y, s.z])) { s.setValue(1, 1, 1); violated = true; }
      });
      if (violated) this.emit('scale-reset');
      return violated;
    },
    /** 放置：只有在跟踪中、AR 与资产都就绪时才执行。 */
    place(heightMm) {
      if (!this.scene || !this.arReady || !this.assetsLoaded) return { ok: false, reason: 'AR 与模型尚未准备好，请稍候。' };
      if (!this.tracking) return { ok: false, reason: '跟踪已丢失，请缓慢移动手机，重新对准台面。' };
      this.scene.ar.placeHere('placed', true);
      this.setData({ placed: true, liftM: clampHeightMm(heightMm) / 1000, yaw: 0 });
      this._enforceUnitScale();
      return { ok: true };
    },
    rotate(deg) {
      if (!this.data.placed) return false;
      this.setData({ yaw: normalizeYaw(deg) });
      return true;
    },
    reset() {
      if (!this.scene) return;
      this.scene.ar.resetPlane();
      const node = this.scene.getNodeById('placed');
      if (node) node.visible = false;
      this.setData({ placed: false, yaw: 0, liftM: 0 });
    },
  },
});
