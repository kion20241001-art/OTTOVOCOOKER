const { expiresOf } = require('../../utils/url');

// 对应 Flutter ScenePlayer：静音循环、声音开关、失败重试、封面回退、
// 离开页面暂停、签名地址临近过期(≥240s 更新)时换源。
Component({
  properties: {
    clip: { type: Object, value: null },
    active: { type: Boolean, value: true },
    blendEdges: { type: Boolean, value: false },
    openable: { type: Boolean, value: false },
  },
  data: { videoSrc: '', posterUrl: '', posterFailed: false, ready: false, failed: false, muted: true },
  observers: {
    clip(clip) { this._onClip(clip); },
    active() { this._sync(); },
  },
  lifetimes: {
    detached() { this._ctx = null; this._key = null; },
  },
  methods: {
    _onClip(clip) {
      const key = clip ? clip.key : null;
      const expires = clip ? expiresOf(clip.video) : 0;
      const loaded = this._loadedExpires === undefined ? expires : this._loadedExpires;
      const changed = key !== this._key;
      const nearExpiry = expires - loaded >= 240;
      const retryable = this.data.failed && clip && clip.video !== this._loadedUrl;
      if (changed || nearExpiry || retryable) this._load(clip);
    },
    _load(clip) {
      this._key = clip ? clip.key : null;
      this._loadedExpires = clip ? expiresOf(clip.video) : undefined;
      this._loadedUrl = clip ? clip.video : '';
      this._ctx = null;
      this.setData({
        videoSrc: clip ? clip.video : '',
        posterUrl: clip ? clip.poster : '',
        posterFailed: false, ready: false, failed: false,
      });
    },
    _sync() {
      if (!this.data.videoSrc || !this.data.ready) return;
      if (!this._ctx) this._ctx = wx.createVideoContext('v', this);
      if (this.properties.active && !this.data.failed) this._ctx.play(); else this._ctx.pause();
    },
    onReady() { this.setData({ ready: true }, () => this._sync()); },
    onError() { this.setData({ failed: true, ready: false }); },
    onPosterError() { this.setData({ posterFailed: true }); },
    toggleMute() { this.setData({ muted: !this.data.muted }); },
    retry() { this._load(this.properties.clip); },
    onTap() { if (this.properties.openable) this.triggerEvent('open'); },
    noop() {},
  },
});
