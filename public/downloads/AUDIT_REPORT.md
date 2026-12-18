# OTTOVOCOOKER V0.3 代码审查报告

范围：`backend/`(全读 + 实跑)、`client/lib/`(全读)、`admin/`(构建 + 令牌处理)、CI/compose/Dockerfile。
**无法证明"没有漏洞"**；下列为本次读代码和实际运行得到的结论。

## 实际运行结果

| 项目 | 结果 |
|---|---|
| 后端 pytest(真实 PostgreSQL + ffmpeg 7.0) | 原 50 项全部通过(与 README 一致)；修复后 61 项 |
| 管理后台 `vite build` | 通过。其 `npm test` 需 Node 24，本环境 Node 20，**未运行** |
| Flutter 测试/analyze/构建 | **未运行**(环境无 Flutter SDK)，沿用 README 记录，未独立验证 |
| Android/iOS 原生 AR | **未运行**，原仓库自述也未真机验收 |
| 小程序 | 31 项单元/冒烟测试 + 静态检查通过；对关键防线做了变异验证(故意改坏后测试会失败) |

## 发现

| # | 严重度 | 状态 | 问题 |
|---|---|---|---|
| 1 | 中 | **已复现·已修复** | 匿名 `GET /life-scenes/{id}/video?...&signature=é` 返回 **500** 并写错误日志。`compare_digest` 对含非 ASCII 的 `str` 抛 `TypeError`。同类位置 4 处：`scenes.py:141`、`media_service.py:47/102`、`services.py:152`。已改为 `safe_equal`，加 11 项回归测试。 |
| 2 | 高(部署相关) | 读代码+uvicorn 默认值推断，**未用真实代理复现** | 生产模式用 `req.url.scheme` 强制 HTTPS、限流用 `req.client.host`，但 Dockerfile 的 uvicorn 没有 `--forwarded-allow-ips`，默认只信任 `127.0.0.1`。TLS 终止在别的容器/SLB 时：所有请求被判为 http 而 403；若绕过，则全体用户共用一个 IP 桶(20 次/分钟)。需按代理 IP 设置 `FORWARDED_ALLOW_IPS`，端口直接暴露时**不要**用 `*`。 |
| 3 | 中 | 已确认(读代码) | `APP_ENV` 默认 `development`(失败即放行)，`scripts/init_env.py` 与 compose 都不写它。漏配时会暴露 `/docs`、`/openapi.json`，关闭 HTTPS 强制。建议默认 `production`，开发显式设置。**未改**，因为会改变本地启动流程，请你决定。 |
| 4 | 阻断上线 | 已确认 | 没有可用的生产登录：`/auth/sms`、`/auth/login` 恒 503，只有 `DEV_AUTH_ENABLED` 开发登录。小程序需新增微信登录(见 README)。**未实现**，涉及 AppSecret、迁移和账号策略。 |
| 5 | 中 | 已确认 | 刷新令牌一旦被重复使用，后端会吊销整个会话族。客户端并发 401 时各自刷新会把用户踢下线。小程序已做 single-flight 并有测试；Flutter 端根本没有刷新逻辑。 |
| 6 | 低 | 已确认 | Flutter 的 `SecureSession`、`DraftStore` 全仓库**零引用**(死代码)。README 与安全审查里描述的"加密草稿/安全存储"实际没有接入任何页面。 |
| 7 | 低 | grep 确认 | `rate_limit_buckets` 没有清理任务，每个出现过的 IP 摘要一行，长期只增不减。 |
| 8 | 低 | 已确认 | `/config` 公开全部功能开关、`/health` 暴露构建号，可被用来探测未开放功能。 |
| 9 | 低 | 读代码 | JSON POST 无整体体积上限；`MealCreate.expected_quantities: list[dict]` 内部不限大小。 |
| 10 | 信息 | 读代码 | 商品 `store_url` 无 scheme 校验且会返回给客户端。目前客户端不渲染；以后若打开链接，需校验 https + 白名单(小程序也无法直接打开外链)。 |
| 11 | 信息 | 已确认 | 目录里「试摆」按钮永远弹"暂不能试摆"(SQL 中 `ar_ready` 写死 `false`)，与文档一致，但意味着用户**无法通过正常入口**进入 AR，只有样例入口可用。 |
| 12 | 信息 | 已确认 | `/styles/{id}/ar-manifest` 只接受 `platform=android|ios`，没有给小程序的资产类型；可暂用 android(GLB)。 |

## 做得好的地方

SQL 全部参数化，表名走白名单 + `sql.Identifier`；幂等键与载荷哈希；令牌只存摘要；媒体走子进程沙箱(rlimit + seccomp)；视频真实解码重编码；作者/审核人分离；签名地址 300 秒过期；生产禁用 dev 登录与本地媒体。

## 小程序版需要在真机/开发者工具验证的清单

1. 自定义 tabBar 与页面底部留白(`custom-tab-bar` 高度 152rpx)在各机型是否遮挡内容。
2. `<video>` 在 iOS 播放 S3 预签名 307 跳转地址(iOS 播放器依赖 Range；本地模式 Starlette 已支持，S3 需确认)。
3. 签名地址 300 秒过期：循环播放中途换源是否有可接受的闪烁。
4. xr-frame：`ar-tracker-switch` 事件的 `detail.value` 语义、`placeHere` 后节点 scale、锅具玻璃材质、遮挡/光照观感。
5. 喳喳模型从 CDN 加载的域名配置与首次加载耗时。
6. 隐私指引与相机授权弹窗流程。
