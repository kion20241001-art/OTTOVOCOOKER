# 启动视频接入 · 2026-10-20

本版 0.1.1 在原抖音原生工程上接入了用户上传的 v5 刺猬抱锅奔跑视频。

- 启动页以视频作为主要画面；静音、自动循环、隐藏控件、禁止后台小窗。
- 裁去顶部仿导航区域，真实导航由小程序提供；视频按原比例显示，底部按钮保持可见。
- 底部「一起看看」始终可用，不需要等待视频播完；重复点击不会发起多次跳转，跳转失败可重试。
- 复制/播放失败显示同一视频的静态画面。隐藏或卸载页面后暂停并移除视频；迟到回调不恢复播放。
- 视频只从固定包内路径复制到固定应用私有路径，不接受 URL/文件路径参数，无新增网络访问、相机、相册或上传权限。

修改入口：`pages/start/`、`lib/startup-video.js`。素材位于 `assets/startup-v5.mp4`、`assets/startup-poster.jpg`。

验证：54 项 Node 自动测试（原 45 项 + 新增 9 项）、工程静态检查、FFmpeg 完整解码通过。浏览器实际播放和四种视口检查通过，见 `STARTUP_VIDEO_BROWSER_RESULTS.json`。没有把浏览器结果当作抖音真机测试：设备上的复制路径、自动播放和前后台行为仍需导入后预览确认。

原有 WebGL 验证记录保持为上一版记录；本次没有改动相机、SLAM 或渲染模块。原来的 AR 能力开通条件和示意模型/手动高度校准边界继续适用。

官方接口依据：

- video：https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/component/media-component/video/
- 文件复制：https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/api/file/file-system-manager/file-system-manager-copy-file
- 原生视频上下文：https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/api/media/video/video-context/overview
