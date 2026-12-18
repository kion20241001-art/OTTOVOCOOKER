// 页面参数可被任意深链接篡改，因此只接受固定 key，文案全部来自本地白名单，不回显参数内容。
const REASONS = {
  nfc: '登录后，就能用 NFC 卡片激活你的厨房搭子。',
  pantry: '登录后记录自己的食材。',
  me: '登录后查看自己的角色与记录。',
};
Page({
  data: { reason: REASONS.me },
  onLoad(query) {
    this.setData({ reason: REASONS[query && query.r] || REASONS.me });
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack(); else wx.reLaunch({ url: '/pages/kitchen/index' });
  },
});
