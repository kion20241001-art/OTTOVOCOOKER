const { parseLaunch, query } = require('../../lib/params');
Page({
  data: { product: {}, color: {}, colors: [], opening: false },
  onLoad(options) {
    this._alive = true;
    const s = parseLaunch(options);
    this.selection = s;
    this.setData({
      product: s.product,
      color: s.color,
      colors: s.product.colors,
    });
  },
  chooseColor(event) {
    const c = this.selection.product.colors.find(
      (v) => v.id === event.currentTarget.dataset.color,
    );
    if (c) {
      this.selection.color = c;
      this.setData({ color: c });
    }
  },
  start() {
    this.open('live');
  },
  demo() {
    this.open('demo');
  },
  onUnload() {
    this._alive = false;
  },
  open(mode) {
    if (this.data.opening || !this.selection) return;
    this.setData({ opening: true });
    const s = this.selection;
    tt.navigateTo({
      url:
        '/pages/try/index?' +
        query(s.product, s.color) +
        '&mode=' +
        (mode === 'demo' ? 'demo' : 'live'),
      complete: () => {
        if (this._alive) this.setData({ opening: false });
      },
    });
  },
});
