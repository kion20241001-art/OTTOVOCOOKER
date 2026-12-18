// 对应 Flutter CatalogPage：加载中 / 失败重试 / 空状态 / 列表。
Component({
  properties: { showAr: { type: Boolean, value: false } },
  data: { state: 'loading', items: [], message: '' },
  lifetimes: { attached() { this.load(); } },
  methods: {
    async load() {
      const app = getApp();
      if (!app.api) { this.setData({ state: 'error', message: '应用配置有误，请联系客服' }); return; }
      this.setData({ state: 'loading' });
      try {
        const items = await app.api.catalog();
        this.setData({ items, state: items.length ? 'list' : 'empty' });
      } catch (e) {
        this.setData({ state: 'error', message: '暂时未能加载，点此重试' });
      }
    },
    onTry() {
      // 与原版一致：模型与设备能力未通过验证前，如实提示而不是假装成功。
      wx.showModal({ title: '这款暂不能试摆', content: '模型与设备能力通过验证后，会开放试摆。', showCancel: false, confirmText: '我知道了' });
    },
    openAr() { wx.navigateTo({ url: '/packageAR/pages/ar/index' }); },
  },
});
