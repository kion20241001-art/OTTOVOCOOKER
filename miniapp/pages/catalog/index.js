Page({
  data: { showAr: false },
  onLoad() { this.setData({ showAr: getApp().showArSamples() }); },
});
