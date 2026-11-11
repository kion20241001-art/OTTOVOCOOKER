# OTTOVOCOOKER 开发评审工程 V0.3

2026-11-09。本次新增原生AR静态联调页与两端适配，详见 [AR原生联调说明](docs/AR_NATIVE_V0.3.md)。此前V0.2把已确认的“真实厨房场景＋立体 IP 融入”视觉落到可运行页面，并补齐 10–15 秒生活视频的上传、审核发布、按时段播放链路。V0.1 仅有领域代码和接口契约；本版已有 Flutter 页面入口与 React 视频管理后台。

这是 M0 增量评审版，尚不具备完整 32 页 APP 的生产发布条件。短信、NFC 硬件和正式管理员 MFA/OIDC 仍未接通；原生AR仅接入内置样例，iOS无签名云编译已通过，两端真机尚未验收；相关入口保持明确提示或服务端关闭。

## 开发语言

| 部分 | 语言与框架 | 入口 |
|---|---|---|
| 用户端 | Dart / Flutter | `client/lib/main.dart` |
| Android 原生AR | Kotlin / ARCore / SceneView | `client/android/app/src/main/kotlin/` |
| iOS 原生AR | Swift / ARKit / RealityKit | `client/ios/Runner/AppDelegate.swift` |
| 管理后台 | TypeScript / React / Vite | `admin/src/main.tsx` |
| 后端 | Python / FastAPI | `backend/app/api.py` |
| 数据库 | SQL / PostgreSQL 16 | `backend/migrations/` |

本次验证工具链：Flutter 3.47.9、Dart 3.13.7、Node.js 24、Python 3.12、PostgreSQL 16、FFmpeg。依赖版本见两个前端锁文件与后端 requirements/constraints。

## 本版已实现

- Flutter 厨房首页、五个底部入口、介绍页、游客登录提示、试摆锅具列表及空/失败状态、生活场景详情。NFC 是操作入口，返回后恢复来源页面；未接通的登录或 AR 不显示假成功。
- 复用的生活视频组件：静音循环、声音开关、加载失败与重试、封面回退；离开厨房、打开子页、切到后台时暂停，换片和退出时释放播放器。
- React 视频后台：上传、选择公共演示或指定 IP、配置时段与短句、预览、审核发布、下架；浏览器返回和页面返回均有实际路由。
- 服务器根据 IANA 时区与服务端时间选择 8 个日常时段。无已发布片段时返回空场景，由客户端显示已确认风格的厨房封面。
- MP4 实际解码及规范化、作者与审核人分离、版本冲突检查、发布替换、短时签名播放与审计记录。

功能、素材规格与接口见 [VIDEO_SCENES.md](docs/VIDEO_SCENES.md)。启动与复跑命令见 [OPERATIONS.md](docs/OPERATIONS.md)。当前视觉约定见 [DESIGN.md](DESIGN.md)。

## 保留的业务约定

后端采用模块化单体，PostgreSQL 保存事务与幂等结果，Celery/Redis 承载既有异步任务。激活、库存、餐次、媒体和纸条领域代码继续保留，不能据此认定它们已有完整用户页面。

AR 复用 `client/lib/ar/` 的适配契约，新增视图隔离的Kotlin/Swift实现与内置锅具/IP静态样例。锅具真实尺寸模式 scale 恒为 1；角色缩放与锅具分离；接触面必须真实命中并经用户确认；切换 SKU 完整交换已审核资产。没有 native handler 时能力检测返回不可用。详见 [AR_ALIGNMENT.md](docs/AR_ALIGNMENT.md)。

数据库共有 8 份向前迁移；`008_life_scenes.sql` 新增生活视频表与约束，并开启已实现的 `video_uploads` 开关。其他待核定玩法、NFC 与 AR 开关继续关闭。不要修改已经应用的迁移文件。

## 验证与交付边界

源码包含后端集成测试、Flutter 导航及播放器测试、后台权限与输入测试、浏览器联调脚本和 CI。V0.2历史记录为70项自动化测试通过（后端 50、Flutter 16、后台 4），Flutter 静态分析及 Web release 构建、后台构建通过。浏览器上传、预览、返回、发布、下架及播放器生命周期已有V0.2范围的实测记录。详见 [V0.2测试记录](docs/TEST_RESULTS_V0.2.json)、[测试矩阵](docs/TEST_MATRIX_V0.2.md) 和 [安全审查](docs/SECURITY_REVIEW_V0.2.md)；未运行的检查单独列出。

V0.3本次77项测试通过；Android ARM64调试包构建与签名校验通过，Lint为0错误、2项待复核提示，iOS无签名云编译已通过，两端真机尚未验收。复跑与安全范围见 [验证记录](docs/TEST_MATRIX_V0.3.md) 和 [安全审查](docs/SECURITY_REVIEW_V0.3.md)。

尚需正式短信与 NFC 协议、管理员 MFA/OIDC、真实 SKU/GLB/USDZ 及量测资产、原生AR正式资产发布链路、Android/iOS正式签名与真机验收。生产后台在 MFA/OIDC 接通前由服务端返回 503；不能把开发令牌登录用于正式运营。既有 11 张 `design/mockups/` 是历史参考稿，当前界面以本次已确认首页方向与实际代码为准。

云端补充验证与日志见 [CLOUD_BUILD_V0.3.md](docs/CLOUD_BUILD_V0.3.md)。无签名 Runner.app 构建成功不代表已签名安装、TestFlight 或真机 AR 验收。
