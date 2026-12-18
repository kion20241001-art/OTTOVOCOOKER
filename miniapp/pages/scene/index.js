const config = require('../../config');
const { deviceZone, formatMinute } = require('../../utils/time');
const { SchedulePoller } = require('../../utils/schedule-poller');

Page({
  data: { clip: null, active: false, slotName: '厨房日常', title: '今天，也好好吃饭', caption: '', moments: [], navTop: 44 },
  onLoad() {
    let top = 44;
    try { const r = wx.getMenuButtonBoundingClientRect(); top = r.top; } catch (e) { /* 使用默认值 */ }
    this.setData({ navTop: top });
    const app = getApp();
    // 详情页打开期间持续刷新(对应原版 liveScene)
    this.poller = app.api ? new SchedulePoller({
      api: app.api,
      getZone: () => deviceZone(config.DEFAULT_TIMEZONE),
      onUpdate: (s) => this.setData({
        clip: s ? s.clip : null,
        slotName: s ? s.slotName : this.data.slotName,
        title: s && s.clip ? s.clip.title : '今天，也好好吃饭',
        caption: s && s.clip ? s.clip.caption : '',
        moments: s && s.clip ? s.clip.moments.map((m) => ({ time: formatMinute(m.minute), text: m.text })) : [],
      }),
    }) : null;
  },
  onShow() { this.setData({ active: true }); if (this.poller) this.poller.start(); },
  onHide() { this.setData({ active: false }); if (this.poller) this.poller.stop(); },
  onUnload() { if (this.poller) this.poller.stop(); },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack(); else wx.reLaunch({ url: '/pages/kitchen/index' });
  },
});
