const config = require('./config');
const { KitchenApi } = require('./utils/api');
const { createSession } = require('./utils/session');

App({
  onLaunch() {
    let env = 'release';
    try { env = wx.getAccountInfoSync().miniProgram.envVersion || 'release'; } catch (e) { /* 旧版本基础库 */ }
    this.envVersion = env;
    this.session = createSession();
    try {
      this.api = new KitchenApi(config.API_BASE_URL, {
        allowLocalHttp: config.ALLOW_LOCAL_HTTP && env === 'develop',
        session: this.session,
        timeoutMs: config.REQUEST_TIMEOUT_MS,
      });
    } catch (e) {
      this.api = null;
      this.apiError = e.message; // 配置错误时页面显示固定提示，不崩溃
    }
  },
  /** AR 联调样例入口：开发版/体验版显示；正式版需显式开启。 */
  showArSamples() {
    return this.envVersion !== 'release' || config.SHOW_AR_SAMPLES_IN_RELEASE;
  },
});
