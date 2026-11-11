# 文件索引

| 路径 | 内容 |
|---|---|
| `README.md` | 本版范围、开发语言、已实现能力与剩余边界 |
| `PRODUCT.md`、`DESIGN.md` | 产品入口与当前视觉约定 |
| `client/lib/main.dart`、`theme.dart` | Flutter 页面、导航、主题 |
| `client/lib/life/scene_api.dart` | 时段响应、同源媒体地址、目录 API |
| `client/lib/life/scene_player.dart` | 视频播放、声音、暂停与资源释放 |
| `client/lib/ar/` | AR操作页、视图隔离适配、尺度、接触面与模型交换 |
| `client/assets/ar/` | 两份静态GLB/USDZ样例、hash与原始候选手机CSV |
| `client/android/.../MainActivity.kt`、`client/ios/Runner/AppDelegate.swift` | 原生相机、平面、锚点与静态模型加载 |
| `docs/AR_NATIVE_V0.3.md` | 尺寸口径、联调、扩展与真机验收边界 |
| `scripts/convert_ar_samples.py`、`check_ar_assets.py` | 离线USDZ转换与资产检查 |
| `client/lib/routing/`、`storage/`、`security/` | 来源参数、草稿、会话安全基础 |
| `client/assets/images/kitchen-poster.png` | 当前厨房演示底图 |
| `client/test/` | 导航、播放器与 AR 策略测试 |
| `client/android/`、`ios/`、`web/` | 平台工程入口；不等于已完成真机验收 |
| `client/pubspec.yaml`、`pubspec.lock` | Dart 依赖与锁定版本 |
| `admin/src/main.tsx`、`VideoUpload.tsx` | 后台会话、列表、预览、上传与发布操作 |
| `admin/src/api.ts`、`video.ts`、`routes.ts` | 内存令牌请求、输入与路径校验、角色契约 |
| `admin/src/style.css` | 后台桌面/手机布局 |
| `admin/test/`、`package-lock.json` | 后台测试与依赖锁 |
| `backend/app/scenes.py` | 生活视频时段、权限、上传、发布及短签媒体 |
| `backend/app/video_validation.py`、`video_tool.py` | 实际视频解码、规范化与受限工具入口 |
| `backend/app/api.py`、`services.py`、`repository.py` | API 组织、事务业务与数据库访问 |
| `backend/app/media_service.py`、`media_validation.py`、`storage.py` | 既有媒体校验和本地/S3 存储 |
| `backend/app/validator_entry.py`、`sandbox.py` | 子进程资源与系统调用限制 |
| `backend/worker/` | Celery 任务、租约、重试和人工队列 |
| `backend/migrations/001_initial.sql` 至 `008_life_scenes.sql` | 8 份向前数据库迁移 |
| `backend/tests/` | 业务、媒体、视频、并发与权限测试 |
| `contracts/openapi.yaml` | 由真实应用导出的接口规格 |
| `docs/VIDEO_SCENES.md` | 视频素材规格、八时段、接口与运营流程 |
| `docs/OPERATIONS.md` | 启动、联调、复跑检查、部署与恢复 |
| `docs/AR_ALIGNMENT.md`、`MILESTONES.yaml` | 原生 AR 对齐与后续里程碑 |
| `docs/SECURITY_REVIEW_V0.2.md`、测试及扫描报告 | 安全审查与实际验证证据 |
| `design/` | 当前视觉配置与保留的历史参考稿 |
| `scripts/review_server.py`、`browser_smoke.py` | 临时本地服务与浏览器联调检查 |
| `scripts/init_env.py`、`export_openapi.py`、`validate_contract.py` | 本地凭据生成与契约检查 |
| `infra/Dockerfile`、`compose.yaml` | 本地 API、数据库与任务运行环境 |
| `.github/workflows/ci.yml` | 后端、后台、Flutter 检查与构建流程 |
| `templates/` | 商品和量测导入模板 |

编译结果、依赖目录、真实凭据与临时测试数据不应作为源码交付内容。历史视觉稿保留不表示对应页面已实现；完整验收状态以本次报告为准。

本次最终证据：SECURITY_REVIEW_V0.2.md、TEST_MATRIX_V0.2.md、TEST_RESULTS.json、browser-tests.json、flutter-*.txt、backend-junit.xml 与各依赖扫描 JSON。旧审计/编号表仅作为历史映射保留。
