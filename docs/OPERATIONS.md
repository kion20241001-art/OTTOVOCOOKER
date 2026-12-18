# 本地运行与验证

本版可运行 Flutter 界面、React 视频后台及 Python API。以下命令在项目根目录开始；本地 HTTP 仅供开发，正式 API 必须使用 HTTPS。

## 1. 后端与开发身份

需要 Docker Compose，或 Python 3.12、PostgreSQL 16、FFmpeg/FFprobe 与 Linux libseccomp。容器镜像已安装视频校验依赖。

```bash
python scripts/init_env.py
docker compose up --build -d
docker compose run --rm api python -m app.seed
```

`init_env.py` 生成随机本地凭据，保留既有 `.env`。API 为 `http://127.0.0.1:8000`；开发文档为 `/docs`，健康接口 `/health` 的 `production_ready` 应为 false。

默认 `DEV_AUTH_ENABLED=false`，真实短信登录返回 503。仅在隔离的本机开发环境需要验证后台身份时，把 `.env` 的 `DEV_AUTH_ENABLED` 改为 `true`，再重建 API：

```bash
docker compose up -d --force-recreate api
```

seed 创建的用户均为开发记录，没有真实手机号、生产 NFC 卡或已批准 AR 模型。

| UUID 末尾 | 角色 |
|---|---|
| `...000001` | 普通用户 |
| `...000002` | `asset_maker` |
| `...000003` | `asset_reviewer` |
| `...000004` | `product_ops`、`auditor` |
| `...000005` | `content_ops`，生活视频上传者 |

完整 UUID 为 `00000000-0000-4000-8000-000000000005` 这种格式。使用 `POST /dev/auth/login`、JSON `{"user_id":"对应完整UUID"}` 和该次操作固定的随机 `Idempotency-Key` 获取访问令牌。上传者用末尾 5，审核者用末尾 3；不得使用同一个账号完成上传与审核发布。

此入口仅供开发。不要向真实用户发开发令牌，不要把开发认证开关带入生产。后台当前把 Bearer 令牌只保存在内存；刷新后需重新输入，退出会调用会话撤销。

## 2. 同源联调用户端与后台

使用 Flutter 3.47.9 / Dart 3.13.7 和 Node.js 24。先在 `client` 安装并构建开发网页：

```bash
cd client
flutter pub get
flutter build web --debug --no-pub --no-web-resources-cdn --base-href /app/ --dart-define=API_BASE_URL=http://127.0.0.1:4173 --dart-define=DEV_ALLOW_LOCAL_HTTP=true
```

回到项目根目录，把编译结果复制到后台的本地静态目录：

```bash
cd ..
python -c "import shutil; shutil.copytree('client/build/web','admin/public/app',dirs_exist_ok=True)"
cd admin
npm ci --ignore-scripts
npm run dev -- --host 127.0.0.1 --port 4173 --strictPort
```

后台为 `http://127.0.0.1:4173/content`，Flutter 预览为 `http://127.0.0.1:4173/app/index.html`。Vite 代理同源 API 到本机 8000 端口，避免开发网页跨域。`/app/index.html` 是本地联调入口，直接访问 `/app/` 在 Vite 的 SPA 回退规则下可能进入后台。

上传者登录后提交视频；退出，再以另一名审核者登录发布。需要当前首页立即看见视频时，选择用户所在时区的当前时段，并使用“公共演示”范围。指定 IP 的片段只由拥有该角色的已登录用户接口返回；本版游客首页请求公共演示接口。

`API_BASE_URL` 是构建参数，不是后台可任意修改的播放地址。release 构建拒绝 HTTP；`DEV_ALLOW_LOCAL_HTTP` 仅在 debug 模式对有限本地地址生效。正式构建示例：

```bash
flutter build web --release --no-web-resources-cdn --dart-define=API_BASE_URL=https://your-api-domain.example
```

替换为真实 HTTPS API 域名，并配置正式同源代理或受控 CORS。Android/iOS 工程入口已经生成，但签名、原生 AR、权限与硬件验收仍需对应平台完成。

## 3. 复跑检查

建立并激活 Python 虚拟环境，安装测试依赖：

```bash
python -m venv .venv
pip install -r backend/requirements-test.txt
cd backend
python -m pytest -q
```

未设置 `TEST_DATABASE_URL` 时，fixture 尝试创建临时 PostgreSQL；设置时必须指向可销毁的专用测试库，fixture 会清空业务表。禁止使用生产数据库。容器或 CI 可提供 PostgreSQL TCP 地址；受限运行环境可能不允许默认 Unix socket。

在 `client` 执行：

```bash
flutter analyze --no-pub
flutter test --no-pub
```

在 `admin` 执行：

```bash
npm test
npm run build
npm audit --audit-level=high
```

接口文档由真实应用导出，回到项目根执行：

```bash
python scripts/export_openapi.py
python scripts/validate_contract.py
```

独立浏览器联调脚本需要先完成第 2 节的 Flutter 复制与 `npm ci`，并停止占用本机 8000/4173 端口的服务。安装 Playwright Chromium 后运行：

```bash
python -m playwright install chromium
python scripts/browser_smoke.py
```

脚本启动临时数据库、API 和后台，以两个隔离测试账号走上传/预览/返回/发布/下架，退出时清理临时服务。它不连接生产数据库。系统 Chromium 存在时脚本优先使用它；环境限制导致浏览器不能启动时，不能将浏览器测试记为通过。当前检查结果查看 `docs/` 内随包报告。

## 4. 部署、恢复与数据

本地 Compose 不是生产部署模板。生产需独立迁移账号、运行账号、私有 S3/KMS、可信 HTTPS 入口、正式 MFA/OIDC 管理员会话、备份及恢复演练。`APP_ENV=production` 禁止开发认证与 local 媒体驱动；现阶段生产后台还会因未接 MFA/OIDC 返回 503。不要移除这层保护代替身份接入。

生活片段下架或发布替换通过数据库事务更新状态；同 IP、同一时段最多一条已发布内容。需要恢复画面时，由审核者把之前已校验的下架版本重新发布，不能直接覆盖已发布文件。已有 S3 短签最迟在 5 分钟内到期；API 本地媒体路径会即时复核状态。

数据库迁移记录摘要，只允许向前推进。上线前备份数据库、私有对象存储与密钥配置；回滚应用前核对迁移兼容性，不要用随意 down SQL 逆转不可逆数据。模型发布/回滚继续通过 `/admin/v1/releases/{id}/publish` 切换已审核版本指针，用户、库存和回忆归属不随模型回滚。

worker 与 beat 使用 Celery/Redis。现有 `photo_sanitize` 做已校验图片的清理及确定性派生，不代表 AI 视频或 OCR 已接通。任务最多执行 3 次，耗尽进入人工队列；真实 Redis/S3 故障恢复仍需部署环境演练。私照下载短签 60 秒，生活视频短签 300 秒。自动物理清理与账户注销尚需数据保留规则及后续实现。

后端 constraints.txt 固定了本次在 Linux/Python 3.12 验证的 40 个运行依赖版本；requirements.txt 自动引用它。系统 FFmpeg 与基础容器镜像仍由部署环境进行补丁管理。
