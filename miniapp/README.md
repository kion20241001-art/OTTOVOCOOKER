# OTTOVO 小厨房 · 微信小程序版

由 `client/`(Flutter)转换而来，原生 JS + WXML/WXSS，**无需构建步骤**，用微信开发者工具直接打开本目录即可。
后端(`backend/`)与管理后台(`admin/`)不变，小程序调用同一套 API。

## 运行

1. 微信开发者工具 → 导入项目 → 目录选 `miniapp/`，AppID 填你自己的(默认 `touristappid` 只能看界面，不能真机、不能用 AR)。
2. 修改 `config.js` 的 `API_BASE_URL`。
3. 小程序后台 → 开发管理 → 开发设置 → 服务器域名，把同一域名加入 **request** 与 **downloadFile**(视频/封面/模型)合法域名。
   域名必须 HTTPS + ICP 备案。本机调试：开发者工具勾选「不校验合法域名」，并在 `config.js` 设 `ALLOW_LOCAL_HTTP: true`(仅开发版生效)。
4. 在 MP 后台填写《用户隐私保护指引》(相机)。`app.json` 已开启 `__usePrivacyCheck__`。
5. 喳喳模型 `zhazha.glb`(2.2MB)超出单包 2MB 上限：上传到 HTTPS CDN，把地址填进 `config.js` 的 `ZHAZHA_GLB_URL`。

## 自测(无需微信环境)

```bash
cd miniapp
node tests/static-check.js     # JSON/JS 语法、WXML 配对、引用路径、包体积
node --test tests/             # 31 项：校验/接口/轮询/放置策略 + 页面生命周期冒烟
```

## Flutter → 小程序对照

| Flutter | 小程序 | 说明 |
|---|---|---|
| `KitchenApi`(http) | `utils/api.js`(wx.request) | https 强制、内部路径校验、401 single-flight 刷新 |
| `mediaUri` | `utils/url.js: mediaUrl` | 更严格：逐字段匹配后端签名地址，拒绝 `preview=1` |
| `SceneSchedule`/`SceneClip` | `utils/scene.js` | 字段类型/长度校验；自写 ISO 解析(规避 iOS 对微秒的差异) |
| `KitchenShell._refresh` | `utils/schedule-poller.js` | 可见时轮询、请求序号丢弃过期响应、失败 30s 重试 |
| `ScenePlayer`(video_player) | `components/scene-player` | `<video>` 静音循环、声音开关、失败重试、≥240s 换源 |
| 底部五入口 + NFC 操作 | `custom-tab-bar` | 中间按钮用 `navigateTo`，返回回到来源页 |
| `CatalogPage` | `components/catalog-list` | 加载/空/失败重试；「试摆」如实提示暂不可用 |
| `LoginGate`/`GuestPage`/`KitchenGuide` | `pages/login|pantry|me|guide` | 登录文案只接受白名单 key，不回显深链参数 |
| ARCore/SceneView + ARKit/RealityKit | `packageAR`(xr-frame 平面识别) | 见下 |
| `flutter_secure_storage` | `wx.setStorageSync` | 小程序没有 Keychain/Keystore，见审查报告 |

## AR 的差异(重要)

原生 AR 代码不能搬到小程序，已用 xr-frame 重写，保留：比例恒为 1(每 30 帧校验并复位)、必须"跟踪中"才可放置、高度补偿 0–200mm、勾选确认、旋转不改比例、后台/返回即销毁场景释放相机。

**未保留/有差异：** 平面命中取"画面中央"而非点选任意点；无逐帧刚体矩阵校验(xr-frame 不暴露)；锅盖玻璃用到 `KHR_materials_transmission`，xr-frame 不支持时会按不透明渲染；USDZ 不需要；喳喳模型无 SHA-256 校验(原生版有)。

## 未实现 / 上线前必须补

- **微信登录**：后端 `/auth/sms`、`/auth/login` 恒返回 503，原版也没有可用登录。需新增 `POST /auth/wechat`(服务端用 AppSecret 调 `code2Session`，AppSecret 绝不能进小程序)+ 迁移 + 账号绑定策略。`utils/api.js` 的鉴权与刷新已就绪。
- **NFC**：小程序 NFC 能力(`wx.getHCEState` 等)仅 Android 且场景不同，本版与原版一致只给入口提示。
- **真机验证**：xr-frame/视频/自定义 tabBar 未在微信开发者工具与真机运行过(本环境无法运行)。清单见 `docs/AUDIT_REPORT.md`。
