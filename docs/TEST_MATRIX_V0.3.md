# V0.3 验证记录

2026-11-09。本轮为原生AR静态联调增量；不能当作32页APP、所有机型或生产上线验收。机器可读汇总见 `TEST_RESULTS.json`，V0.2历史记录单独保留。

| 检查 | 结果 | 证据 |
|---|---|---|
| 后端真实PostgreSQL集成测试 | 50通过 | backend-tests-v0.3.txt / backend-junit-v0.3.xml |
| Flutter页面、导航、播放器、AR状态测试 | 22通过 | flutter-tests-v0.3.txt |
| 管理后台测试 | 4通过 | admin-tests-v0.3.txt |
| Android刚体/输入边界单元测试 | 1通过 | android-unit-v0.3.xml |
| 合计 | **77通过，0失败** | 上述记录 |
| Flutter静态分析 | 无问题 | flutter-analyze-v0.3.txt |
| Web JavaScript release / 后台构建 | 通过 | flutter-web-build-v0.3.txt / admin-build-v0.3.txt |
| Android ARM64 debug APK | 构建及签名校验通过；未安装到实体手机 | android-build-v0.3.txt / apk-signature-v0.3.txt |
| Android Lint | 0错误、2提示 | android-lint-v0.3.txt |
| GLB/USDZ资产 | 两项通过 | ar-assets-check.txt / AR_ASSET_PROVENANCE.json |
| OpenAPI | 3.0.3有效，55条路径 | contract-check-v0.3.txt |
| iOS无签名编译 | **通过** | GitHub macOS / Xcode26.6；见 CLOUD_BUILD_V0.3.md |
| 两端真机 | **未运行** | 无实体手机，编译成功不替代AR效果验收 |
| 本轮浏览器视觉验收 | **受环境策略阻止** | 支持的预览路径被浏览器拒绝，没有绕过 |

## 页面与错误流程

本轮测试覆盖：权限拒绝留在说明页、说明页返回、等待权限时返回后不因迟到结果重开相机、真实hit到达前禁用放置、显式接触确认、跟踪丢失清空确认、换模型失败保留旧句柄、后台关闭一次、回前台等待主动重扫、旧视图通道不影响新视图、未确认的高度不会通过旋转生效。短屏844×390和2倍字号仍能滚动点击相机按钮，无布局异常。

既有测试继续覆盖：首页入口、底部导航、NFC来源返回、试摆列表返回、介绍/生活详情/小卖部关闭、离线回退、视频切换/暂停/销毁与时段刷新。这里是Widget/组件与接口证据，不是ARCore/ARKit相机硬件测试。

## 复核修正

| 界面复核项 | 最终状态 |
|---|---|
| 改高度后旋转绕过确认 | 已修复；旋转只用上次成功放置的高度；有回归断言 |
| 短屏/大字体说明区溢出 | 已修复为可滚动；有回归测试 |
| 旋转滑块无可读角度 | 已补角度标签与语义格式；屏幕阅读器实机仍待验证 |

视觉复核以代码和测试替代了无法取得的截图，已明确记录限制；不能给出渲染视觉通过结论。Android Lint剩余两项：模板drawable-v21资源限定符提示；相机触摸无障碍提示（已实现performClick/中央选点，仍需TalkBack验证，未用suppress隐藏）。

## 联调包

`OTTOVOCOOKER_AR_Review_V0.3_arm64.apk`：Android API24及以上的ARM64调试包，版本0.3.0/code2001。需要设备正常提供ARCore与相机权限；未做实体安装、商店审核或生产签名。无AR能力时提示不可用。厨房菜单的“开始试摆 → 试摆28cm联调样例”可在未登录时进入静态样例。

SHA-256与字节数见 `TEST_RESULTS.json`。相机尺寸、材质、长时间温升、权限撤销/系统中断及实际返回行为，按 `AR_NATIVE_V0.3.md` 的真机清单继续验收。CI已远程执行，补充记录见 CLOUD_BUILD_V0.3.md；两端真机仍待验收。
