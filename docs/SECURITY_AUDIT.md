> 本文件为 V0.1 历史审计记录。当前审查与待发布边界以 [SECURITY_REVIEW_V0.2.md](SECURITY_REVIEW_V0.2.md) 和 TEST_RESULTS.json 为准。

# 安全审计与发布门槛

这是代码位置对照和待办记录，不是“已通过 MASVS 认证”或已完成渗透测试。方法参考 [OWASP MASVS](https://mas.owasp.org/MASVS/) 与 [MASTG](https://mas.owasp.org/MASTG/)。移动端与服务端分别验收，不能用后端检查代替移动端实测。

| 分类 | 控制与代码位置 | 当前状态／验证缺口 |
|---|---|---|
| MASVS-STORAGE | `client/lib/security/secure_session.dart`；`storage/draft_store.dart` | 令牌用安全存储、草稿 AES-GCM；Flutter 未编译、Keychain/Keystore及备份排除待真机验证 |
| MASVS-STORAGE | `backend/app/security.py`、`services.py:run_public/run` | 访问/刷新令牌只存摘要；幂等凭据结果加密，手机号字段加密；生产密钥托管/轮换演练待实现 |
| MASVS-CRYPTO | AES-GCM 随机 nonce、分用途 AAD/HMAC | 服务端可运行；移动端密钥首次创建并发、恢复与丢失场景待真机测试 |
| MASVS-AUTH | `services.py:refresh/authenticate` | 刷新轮换、消费摘要、重放撤销令牌族；集成测试存在，当前未运行 |
| MASVS-AUTH | `api.py:envelope`、`/auth/sms`、`/auth/login` | 共享数据库 IP 限流结构已写；短信供应商、按号码/日额度、防刷验证和真实登录待实现，入口返回503，不发测试验证码 |
| MASVS-AUTH | `admin_service.py:require`、`admin/src/routes.ts` | 角色路由＋API鉴权；自审被拒。生产管理端强制关闭，MFA/OIDC待接入 |
| MASVS-NETWORK | `api.py:envelope`、`client/lib/ar/model_loader.dart` | 生产拒绝HTTP，模型下载HTTPS/域名白名单/禁重定向；完整APP网络接入、证书固定与轮换策略待实现 |
| MASVS-PLATFORM | `placement_controller.dart:close`、原生适配契约 | 控制器有释放路径；相机/相册最小权限、原生相机实际释放、后台中断尚待接入与真机测试 |
| MASVS-CODE | requirements、迁移、OpenAPI、CI文件 | Python语法、DDL及部分测试已验；Docker构建、依赖漏洞扫描、SBOM、锁定镜像摘要、签名待完成 |
| MASVS-RESILIENCE | 生产构建签名、调试关闭、完整性核验 | 待实现；不把混淆当作权限控制 |
| MASVS-PRIVACY | `worker/tasks.py`、`media_validation.py:sanitize_image` | 派生图片清EXIF；上传仅处理明确选择内容，不上传持续相机流；隐私文本/保留期限/注销待评审 |
| 上传身份 | `media_service.py:create/complete`、`storage.py` | 用途绑定、90秒凭证、私有对象、实际字节/hash/magic/完整解码；S3权限策略与直传集成未测 |
| 上传隔离 | `validator_entry.py`、`sandbox.py` | 无凭据子进程、seccomp拒绝网络与新进程、CPU/内存/文件/时长限制；文件系统进一步隔离及对抗测试待完成，不声称全沙箱审计通过 |
| GLB资源 | `media_validation.py:glb_info` | 拒绝任意URI、ZIP、未知扩展、非法节点链、缩放、访问器越界；仅基础解析，完整glTF一致性/网格轮廓/CAD尺寸检查仍需官方验证器及人工报告 |
| 视频/CAD/USDZ | 模型表只预留USDZ；当前上传API仅图片，后台仅GLB | 生产入口不接受这些文件。视频时长解析、CAD/USDZ隔离校验待实现，不以文件后缀直接放行 |
| NFC | `services.py:nfc_* / activate` | 仅显式开启的开发HMAC模拟适配；生产一律503/关闭。硬件协议、计数/nonce验证、KMS key_ref生命周期待提供 |
| IDOR | `repository.py:owned`、`queries.py`、媒体/餐次/任务Service | owner来自令牌；私有读取、变更、签名下载均复核；复合外键防跨账号关联。U19测试存在但未运行 |
| 库存/激活事务 | `services.py`、迁移001/003/007 | 行锁、唯一约束、账本不可变、差额修正；不能将DDL通过写成并发测试通过 |
| 日志/错误 | `api.py`、`errors.py`、验证报告reason_code | 用户收到主标题/弱化小字/按钮；技术类型和受控原因码保留；禁止记录token、短信码、卡证明、全文纸条、私照URL |
| 异步恢复 | `worker/tasks.py`、task_events/manual_task_queue | 租约/fencing、同task_id、派生键、结果唯一、最多3次、人工队列；真实Celery/Redis杀进程和重复投递测试待运行 |
| 生产开关 | `feature_flags`表、`client/config/feature_flags.dart` | 所有审核项初始false；生产短信、NFC、管理端、视频和设备AR尚有实现/验证阻断，开数据库开关不能补齐这些能力 |

## 发布前必须关闭的缺口

取得旧AR源码与目标设备，完成原生适配、手势禁用、祖先节点每帧锁定、相机权限/生命周期及两端资产复验。确认iconfont项目授权与最终IP/真实SKU素材。接入短信、防刷、生产NFC认证与受限密钥系统，完成管理员MFA。补齐视频/CAD/USDZ所需验证器前继续拒绝其上传。完成全量PostgreSQL、Redis、S3、真机、依赖及越权测试；确认注销/手机号变更/保留规则后再开放相应入口。

数据库生产账号必须使用独立迁移角色和最小权限运行角色；本地Compose为开发配置，没有实现生产多租户RLS或生产部署。备份恢复、告警、发布签名、生产证书与域名仍需部署环境实际配置和演练。
