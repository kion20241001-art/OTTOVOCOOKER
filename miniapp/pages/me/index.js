Page({
  onShow() {
    const tab = this.getTabBar && this.getTabBar();
    if (tab) tab.setData({ selected: 'pages/me/index' });
  },
  login() { wx.navigateTo({ url: '/pages/login/index?r=me' }); },
});
