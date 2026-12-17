const { parseLaunch, query } = require('../../lib/params');
const { prepareStartupVideo, mediaSize } = require('../../lib/startup-video');
Page({
  data: {
    videoSrc: '',
    videoFailed: false,
    pageVisible: true,
    entering: false,
    mediaWidth: 360,
    mediaHeight: 584
  },
  onLoad(options) {
    this._alive = true;
    this._visible = true;
    this.selection = parseLaunch(options);
    this.resizeMedia();
    prepareStartupVideo(tt).then(
      (src) => {
        if (!this._alive || this._entering) return;
        this.setData({ videoSrc: src }, () => this.playVideo());
      },
      () => this.onVideoError()
    );
  },
  onReady() {
    this._ready = true;
    this.playVideo();
  },
  onShow() {
    this._visible = true;
    this.setData({ pageVisible: true }, () => this.playVideo());
  },
  onHide() {
    this._visible = false;
    this.pauseVideo();
    this.setData({ pageVisible: false });
  },
  onUnload() {
    this._alive = false;
    this._visible = false;
    this.pauseVideo();
    this._video = null;
  },
  onResize() {
    this.resizeMedia();
  },
  resizeMedia() {
    let info = {};
    try {
      info = tt.getSystemInfoSync();
    } catch (error) {}
    this.setData(mediaSize(info));
  },
  playVideo() {
    if (
      !this._alive ||
      !this._visible ||
      !this._ready ||
      this._entering ||
      this.data.videoFailed ||
      !this.data.videoSrc
    )
      return;
    try {
      this._video = tt.createVideoContext('startup-video');
      this._video.play();
    } catch (error) {
      this.onVideoError();
    }
  },
  pauseVideo(force = false) {
    try {
      const video =
        this._video || (force && tt.createVideoContext('startup-video'));
      if (video) video.pause();
    } catch (error) {}
    this._video = null;
  },
  onVideoReady() {
    this.playVideo();
  },
  onVideoPlay() {
    if (!this._visible || !this._alive || this._entering) this.pauseVideo(true);
  },
  onVideoError() {
    if (!this._alive || this._entering) return;
    this.pauseVideo();
    this.setData({ videoFailed: true });
  },
  enter() {
    if (this._entering || !this._alive) return;
    this._entering = true;
    this.pauseVideo();
    this.setData({ entering: true, pageVisible: false });
    const s = this.selection || parseLaunch();
    tt.redirectTo({
      url: '/pages/product/index?' + query(s.product, s.color),
      fail: () => {
        if (!this._alive) return;
        this._entering = false;
        this.setData({ entering: false, pageVisible: this._visible }, () =>
          this.playVideo()
        );
        tt.showToast({ title: '还没能打开，轻点再试一次', icon: 'none' });
      }
    });
  }
});
