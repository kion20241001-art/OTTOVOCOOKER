// 五个入口：中间的「NFC激活」是操作按钮而不是页面(对应原版 NFC_ACTION)，
// 用 navigateTo 打开，返回后自然回到来源页。
Component({
  data: {
    selected: 'pages/kitchen/index',
    items: [
      { kind: 'tab', path: 'pages/kitchen/index', text: '我的厨房', icon: '/assets/icons/home.png', active: '/assets/icons/home-active.png' },
      { kind: 'tab', path: 'pages/pantry/index', text: '食材柜', icon: '/assets/icons/pantry.png', active: '/assets/icons/pantry-active.png' },
      { kind: 'action', path: 'nfc', text: 'NFC激活' },
      { kind: 'tab', path: 'pages/shop/index', text: '小卖部', icon: '/assets/icons/shop.png', active: '/assets/icons/shop-active.png' },
      { kind: 'tab', path: 'pages/me/index', text: '我的', icon: '/assets/icons/me.png', active: '/assets/icons/me-active.png' },
    ],
  },
  methods: {
    onTap(e) {
      const item = this.data.items[e.currentTarget.dataset.index];
      if (!item) return;
      if (item.kind === 'action') {
        wx.navigateTo({ url: '/pages/login/index?r=nfc' });
      } else if (item.path !== this.data.selected) {
        wx.switchTab({ url: '/' + item.path });
      }
    },
  },
});
