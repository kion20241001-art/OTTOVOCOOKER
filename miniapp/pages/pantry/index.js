Page({
  onShow() {
    const tab = this.getTabBar && this.getTabBar();
    if (tab) tab.setData({ selected: 'pages/pantry/index' });
  },
  login() { wx.navigateTo({ url: '/pages/login/index?r=pantry' }); },
});
