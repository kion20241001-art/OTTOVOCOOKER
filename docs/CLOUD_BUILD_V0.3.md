# 云端编译补充验证 V0.3

仓库： https://github.com/kion20241001-art/OTTOVOCOOKER （私有）。源码269个文件完整导入，逐文件Git blob哈希与本地核对一致；构建配置另有已说明的增量修改。

## 已执行

| 项目 | 结果 |
|---|---|
| iOS原生AR编译 | 两轮通过：Xcode26.6 / Flutter3.47.9 / Dart3.13.7，debug、无签名、启用AR样例 |
| Flutter页面测试 | 22项通过，覆盖返回、来源页恢复、权限拒绝、后台关闭等 |
| Flutter静态分析 / Web release | 通过 |
| Python后端测试 | 实际PostgreSQL，50项通过 |
| 管理后台测试 / 构建 | 4项通过，生产构建通过 |
| Android APK / 原生姿态单元测试 | 修复后通过 |
| npm audit | 0已知漏洞 |
| 锅具/IP资产检查 | 两项通过：哈希、米制、接触原点、USDZ包内依赖和尺寸 |

首次运行：https://github.com/kion20241001-art/OTTOVOCOOKER/actions/runs/42985273944

修复后运行：https://github.com/kion20241001-art/OTTOVOCOOKER/actions/runs/42985567549

首轮Android初始化因setup-android默认安装已下架的SDK tools包失败，已改为只请求platform-tools。第二轮Android APK构建及 :app:testDebugUnitTest 均通过，整轮6个任务全部成功。

日志见 evidence/cloud/；iOS构建日志同时作为Actions附件保留7天。无签名Runner.app只证明完成编译，没有产出可直接安装的签名IPA，也没有完成TestFlight分发。

## 本次安全复核

仓库保持私有，连接器仅安装到OTTOVOCOOKER；工作流运行令牌仅contents: read，未配置生产密钥或新增部署。导入后逐文件核对完整性；拟提交日志检查未发现未遮罩凭据模式。后台依赖在云端重新执行npm audit。本轮未重跑历史全部安全扫描；既有发现和限制保留于SECURITY_REVIEW_V0.3.md，不声称绝对无漏洞。

## 尚未验证

没有实体Android/iPhone，未完成两段真实AR效果录像。相机权限撤销、后台/来电中断、实物尺寸对照、漂移、遮挡、材质和温升仍须按AR_NATIVE_V0.3.md逐台验收。模拟器/云编译不能替代这些结果。MFA/OIDC、短信、NFC硬件、正式远程AR资产及后续骨骼动画仍不在已验收范围，保持原有发布限制。
