const config = require('../../config');
const { deviceZone } = require('../../utils/time');
const { SchedulePoller } = require('../../utils/schedule-poller');

Page({
  data: { clip: null, active: false },
  onLoad() {
    const app = getApp();
    this.poller = app.api ? new SchedulePoller({
      api: app.api,
      getZone: () => deviceZone(config.DEFAULT_TIMEZONE),
      onUpdate: (schedule) => this.setData({ clip: schedule ? schedule.clip : null }),
    }) : null;
  },
  onShow() {
    const tab = this.getTabBar && this.getTabBar();
    if (tab) tab.setData({ selected: 'pages/kitchen/index' });
    this.setData({ active: true });
    if (this.poller) this.poller.start();
  },
  onHide() { this.setData({ active: false }); if (this.poller) this.poller.stop(); },
  onUnload() { if (this.poller) this.poller.stop(); },
  openScene() { wx.navigateTo({ url: '/pages/scene/index' }); },
  tryOn() { wx.navigateTo({ url: '/pages/catalog/index' }); },
  learn() { wx.navigateTo({ url: '/pages/guide/index' }); },
  shop() { wx.switchTab({ url: '/pages/shop/index' }); },
});
