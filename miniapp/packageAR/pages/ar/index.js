const config = require('../../../config');
const { canPlace, clampHeightMm, MAX_HEIGHT_MM } = require('../../../utils/placement');

const INTRO = '将用相机识别水平面。画面只在手机本地处理。';

function authorizeCamera() {
  return new Promise((resolve) => {
    wx.getSetting({
      success: (res) => {
        const granted = res.authSetting && res.authSetting['scope.camera'];
        if (granted === true) return resolve(true);
        if (granted === false) {
          wx.showModal({
            title: '需要相机权限', content: 'AR 试摆需要使用相机识别台面，请在设置中允许。', confirmText: '去设置',
            success: (m) => {
              if (!m.confirm) return resolve(false);
              wx.openSetting({ success: (s) => resolve(!!(s.authSetting && s.authSetting['scope.camera'])), fail: () => resolve(false) });
            },
            fail: () => resolve(false),
          });
          return;
        }
        wx.authorize({ scope: 'scope.camera', success: () => resolve(true), fail: () => resolve(false) });
      },
      fail: () => resolve(false),
    });
  });
}

function privacyOk() {
  // 已配置《用户隐私保护指引》时，调用敏感接口前须先让用户同意
  return new Promise((resolve) => {
    if (!wx.requirePrivacyAuthorize) return resolve(true);
    wx.requirePrivacyAuthorize({ success: () => resolve(true), fail: () => resolve(false) });
  });
}

Page({
  data: {
    cameraOn: false, busy: false, message: INTRO,
    sample: 'pot', zhazhaSrc: config.ZHAZHA_GLB_URL || '', zhazhaReady: !!config.ZHAZHA_GLB_URL,
    heightMm: 0, maxHeight: MAX_HEIGHT_MM, confirmed: false,
    tracking: false, placed: false, yaw: 0, ready: false,
  },
  onHide() { this._stop('相机已关闭，回到页面后请重新扫描。'); },
  onUnload() { this._stop(); },
  _stop(message) {
    // 销毁 xr-scene 即释放相机与 AR 会话
    this._arReady = false; this._assetsReady = false;
    if (this.data.cameraOn) {
      this.setData({ cameraOn: false, tracking: false, placed: false, ready: false, confirmed: false, busy: false, message: message || INTRO });
    }
  },
  async start() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      if (!wx.isVKSupport || !wx.isVKSupport('v2')) {
        this.setData({ message: '当前设备或微信版本不支持 AR 平面识别，请升级微信后重试，或返回浏览商品。' });
        return;
      }
      if (!(await privacyOk()) || !(await authorizeCamera())) {
        this.setData({ message: 'AR服务或相机权限不可用，请检查权限与设备支持后重试。' });
        return;
      }
      this.setData({ cameraOn: true, message: '缓慢移动手机扫描台面，把圆形标记对准锅底要接触的位置。' });
    } finally {
      this.setData({ busy: false });
    }
  },
  onStatus(e) {
    const { type, tracking } = e.detail;
    if (type === 'ar-ready') this._arReady = true;
    if (type === 'assets-loaded') this._assetsReady = true;
    if (type === 'ar-ready' || type === 'assets-loaded') {
      this.setData({ ready: !!(this._arReady && this._assetsReady) });
    }
    if (type === 'tracking') {
      this.setData({
        tracking,
        confirmed: false,
        message: tracking ? '位置已选中，请核对接触高度并确认。' : '跟踪已丢失，请缓慢移动手机，重新对准台面。',
      });
    }
    if (type === 'ar-error') {
      this._arReady = false; this._assetsReady = false;
      this.setData({ cameraOn: false, ready: false, tracking: false, message: 'AR未能启动，请确认相机权限和设备支持后重试。' });
    }
    if (type === 'assets-error') this.setData({ message: '模型加载失败，请检查网络后重试。' });
    if (type === 'scale-reset') this.setData({ message: '检测到模型比例异常，已恢复为真实尺寸(比例 1)。' });
  },
  onSample(e) {
    const sample = e.currentTarget.dataset.sample;
    if (sample === 'zhazha' && !this.data.zhazhaReady) {
      this.setData({ message: '喳喳模型尚未配置下载地址(config.js 的 ZHAZHA_GLB_URL)。' });
      return;
    }
    this.setData({ sample });
  },
  onHeight(e) { this.setData({ heightMm: clampHeightMm(e.detail.value), confirmed: false }); },
  onConfirm(e) { this.setData({ confirmed: (e.detail.value || []).length > 0 }); },
  place() {
    const { tracking, confirmed, heightMm } = this.data;
    const verdict = canPlace({ tracking, confirmed, heightMm });
    if (!verdict.ok) { this.setData({ message: verdict.reason }); return; }
    const r = this.selectComponent('#ar').place(heightMm);
    this.setData(r.ok
      ? { placed: true, yaw: 0, message: '已放置。手动高度参考，未验证贴合精度。' }
      : { message: r.reason });
  },
  onYaw(e) {
    const deg = e.detail.value;
    this.setData({ yaw: deg });
    const ar = this.selectComponent('#ar');
    if (ar) ar.rotate(deg);
  },
  rescan() {
    const ar = this.selectComponent('#ar');
    if (ar) ar.reset();
    this.setData({ placed: false, confirmed: false, message: '已清除。请重新对准台面。' });
  },
});
