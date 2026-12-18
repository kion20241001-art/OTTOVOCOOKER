// 全局配置。上线前必须修改 API_BASE_URL，并在小程序后台「开发设置 → 服务器域名」配置同一域名。
module.exports = {
  // 仅域名(origin)：必须 https，不能带路径/查询/账号。真机与正式版强制 https + ICP 备案域名。
  API_BASE_URL: 'https://api.ottovo.example',
  // 仅在开发版/体验版且主机是 localhost/127.0.0.1 时才允许 http(开发者工具需勾选"不校验合法域名")。
  ALLOW_LOCAL_HTTP: false,
  DEFAULT_TIMEZONE: 'Asia/Shanghai',
  REQUEST_TIMEOUT_MS: 12000,
  // 喳喳 GLB 约 2.2MB，超过单包 2MB 上限，不能放进代码包：请上传到 HTTPS CDN(版本化不可变路径)，
  // 并把域名加入 downloadFile/request 合法域名后填在这里。为空时 AR 页面会禁用该样例。
  ZHAZHA_GLB_URL: '',
  // AR 联调样例入口：仅开发版/体验版显示，正式版默认隐藏(对应原 Flutter 的 kDebugMode/ENABLE_AR_SAMPLES)。
  SHOW_AR_SAMPLES_IN_RELEASE: false,
};
