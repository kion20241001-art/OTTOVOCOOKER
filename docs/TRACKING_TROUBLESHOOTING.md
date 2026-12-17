# 相机有画面但没有锅 · 排查说明

更新版本 0.2.1，2026-10-20。

## 从截图能确认什么

相机画面已经显示，页面仍处于等待有效空间定位的状态。按照当前渲染条件，未完成定位和手动落点时锅具保持隐藏。画面上的“局域网已连接”描述调试连接，不等于算法已经获得有效定位。

从截图不能确认原生 `trackStatus`、算法返回结构、计算时效或 AppID 权限，所以不能断言是某一个具体设备或权限问题。本次修复改善状态区分和可观测性；没有宣称已经在用户手机上修复或验证原生定位。

## 正确的验证顺序

1. 商品页 → 先看看演示 → 点演示灶眼：检查本地三维锅具是否能够显示，演示不调用相机或 SLAM。
2. 实时模式对准静止、光线充足、存在可辨纹理的台面，缓慢平移手机，等待高度卡出现。不一定要有真实灶台；当前实现没有灶眼语义识别。
3. 估计相机镜头到台面的垂直距离，确认后点击画面中的目标位置。
4. 约 8 秒仍未就绪时，可重试、进入演示，或打开“查看排查信息”。
5. 若提示算法管理器初始化被拒绝，核对自己的真实 AppID、AI 算法能力及平台使用条件；相机权限与算法能力是两个条件。

实时背景就是相机环境，商品页照片和补充设计图不是运行时的真实厨房背景。不能用屏幕中的参考图当作自动识别标记。模型已在包内按几何生成，不依赖远程模型下载。

## 排查代码

| 代码 | 含义 | 下一步 |
| --- | --- | --- |
| slam-initial | 原生状态 0，尚在初始阶段 | 缓慢平移、换静止台面后重试 |
| slam-lost | 原生状态 2，跟踪丢失 | 缓慢移动恢复定位；再确认高度 |
| slam-fault | 原生状态 -1，未知故障 | 重试，检查宿主版本和机型 |
| invalid-status / invalid-view / invalid-projection | 返回状态或矩阵格式不符合预期 | 提供排查弹窗，继续核对宿主返回格式 |
| invalid-matrix | 数值结构可解析但无法用于渲染 | 提供排查代码，核对矩阵约定 |
| stale-result / pose-timeout | 计算结果或最近位姿超过安全时效 | 重试并检查设备负载；保留时效保护 |
| execute-rejected / execute-exception / execute-timeout | 算法执行失败、异常或超时 | 重试；若持续，继续排查原生接口与能力 |
| manager-rejected / manager-invalid | 初始化被拒绝或未返回可用管理器 | 核对真实 AppID、能力申请、平台使用条件 |
| api-unsupported | 宿主未提供算法接口 | 检查抖音版本/设备，先验证演示 |
| camera-unavailable | 相机未开启或中断 | 检查相机权限后重新进入 |

`trackStatus=1` 也必须同时具备有限、正确长度的矩阵并满足时效检查，不能仅修改状态数字强行显示锅。

## 本次修复与验证

- `inspectTrackingResult` 将初始、丢失、故障、格式错误分开处理，初始状态不会被描述为“丢了上一次位置”。
- 多次相同失败结果不再重复调用 `setData`，减少相机/算法运行期间无意义的 UI 更新。
- 复用现有会话看门狗显示等待帮助，不新增持续后台定时器；离页继续停止相机与算法处理。
- 排查信息仅在用户点击时显示固定说明和标量状态；没有帧、矩阵、位置信息、原生错误全文、自动上传或日志。
- 67 项自动测试、静态检查和读取实际页面代码的浏览器适配验证通过。浏览器检查包括新增等待动作、排查弹窗调用和演示跳转；页面异常 0，320×568、375×667、390×844、430×932 的主要操作可见。
- 启动页面、视频、兜底和全局样式八项 SHA-256 与前一版一致。

这些检查不代替抖音真机 SLAM、设备坐标和正式 AppID 的验收。新包内默认仍是 `testAppId`；更新本地项目时保留自己已经配置的 AppID。

## 官方依据

- [SlamAlgorithmResult](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/api/open-interface/ai-ar/algorithm-manageralgorithm-manager/algorithm-result/slam-algorithm-result)：0 为初始、1 为跟踪、2 为丢失、-1 为未知故障；相机时间戳转秒。
- [算法管理器申请条件](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/api/open-interface/ai-ar/algorithm-manageralgorithm-manager/algorithm-managerget-algorithm-manager)：白名单及平台能力使用条件。
- [平面追踪教程](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/tutorial/open-capabilities/ai-ar-capability/ar-slam)：算法矩阵用于三维相机。
