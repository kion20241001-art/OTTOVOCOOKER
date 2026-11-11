> 本文件保留 V0.1 需求编号映射，当前执行结果见 [TEST_MATRIX_V0.2.md](TEST_MATRIX_V0.2.md)。

# 原规格第12章测试对照

“纯逻辑通过”不等于真机、全链路或并发验收通过。PostgreSQL集成测试使用真实行锁，不用SQLite替代；当前执行环境禁止创建socket，在fixture阶段即阻断，不能宣称其业务断言已执行。

| 编号 | 原场景与必须结果 | 交付位置／验收方法 | 状态 |
|---|---|---|---|
| U01 | 游客首次打开并AR试摆，不强制登录/NFC，支持回来源 | P05/P24视觉稿、FlowArgs；旧引擎接入后真机走P24→P27并返回 | 待UI/真机 |
| U02 | 游客保存食材中断登录，恢复草稿，取消不入库 | draft_store；登录前后对比业务/账号/归属确认，取消后查账本0笔 | 待Flutter/短信 |
| U03 | 两账号并发同卡，仅一个成功，无半绑定资产 | test_business.py:test_U03_two_accounts_same_card | 代码已给；PostgreSQL未运行 |
| U04 | 同账号两卡同款，一次拥有，新卡未消耗，权益一次 | test_business.py:test_U04_same_account_two_cards_same_style | 代码已给；PostgreSQL未运行 |
| U05 | 同IP不同款，同角色，穿搭回忆关系保留 | 先写已有角色状态再激活新style；断言角色id/旧JSON/历史FK不变 | 待补自动测试；事务分支已写 |
| U06 | 其他账号已绑定，客服二维码，无解绑转赠 | 所有权优先测试；二维码正式配置及UI待接 | 部分代码；集成未运行 |
| U07 | 激活超时重进，查原结果，不重复角色奖励 | GET /operations/{id}；激活相同operation_id换幂等key仍返回原结果 | 待集成补测 |
| U08 | 同库存并发扣减，正确/非负/冲突恢复 | test_business.py:test_U08_concurrent_stock_and_recovery | 代码已给；PostgreSQL未运行 |
| U09 | 同餐重复吃完啦，结果固定，奖励不重复 | meals.finished_result行锁；重复POST /finish；奖励开关保持false | 待集成补测 |
| U10 | 先回忆后用量再修正，不扣→一次扣→差额 | test_business.py:test_U10_memory_then_usage_then_correction | 代码已给；PostgreSQL未运行 |
| U11 | 删餐食照片，库存/奖励不回滚 | U10同一测试含删回忆后库存断言；奖励尚不发放 | 库存测试已给；奖励待审核 |
| U12 | 生成退出重启/重试，同任务相册找回，结果一次 | test_media_tasks.py:test_U12_worker_replay_result_once；Celery进程终止演练另测 | 代码已给；集成/杀进程未运行 |
| U13 | 未上传完离开，只有草稿，无云端生成中 | 上传后不complete；任务保持uploading；客户端只在accepted后展示已受理 | 待UI及集成 |
| U14 | 改时间/时区/离线3天，生活正常，故事/奖励不重复 | test_U14_story_server_time_and_pending_rewards；八时段客户端与离线生活另走真机 | 服务端测试已给未运行；奖励入口关闭 |
| U15 | 夜间到点/重试，不夜推，回复一次，不可改删 | test_U15_reply_slot_avoids_quiet_hours；replies唯一、notes触发器；推送尚未接入 | 时段纯逻辑通过；回复集成待测 |
| U16 | IP自主来访/撤回授权，无开始按钮，私照不外传 | visit_matching=false；人数slot≤4；规则审定后验暂停新匹配/保留已开始快照 | 待审核，入口关闭 |
| U17 | 未激活养护，不建档，可激活或关闭 | P19修正版；pots仅激活事务创建；养护业务端点待实现 | 待UI/业务 |
| U18 | 7天草稿/换账号，不串号不删正式数据 | draft_store按账号业务AAD加密；到期删除只影响本地文件；多账号真机切换 | 代码已给，Flutter未运行 |
| U19 | 猜他人media/memory/task，读改签名均拒绝 | test_media_tasks.py:test_U19_idor_read_modify_sign_download | 代码已给；PostgreSQL未运行 |
| U20 | 无效文件/外部URI/解压炸弹，隔离拒绝 | test_policies.py:test_U20_external_uri_zip_bomb_and_traversal_rejected；API拒绝见test_media_tasks | 解析拒绝通过；API部分未运行 |
| A01 | 单商品图仅展示，不自动ar_ready | catalog保守false；发布指针/设备开关独立 | 结构已写；发布全链路待测 |
| A02 | 缺尺寸/非法scale/单位错误，阻止发布 | GLB scale/matrix校验、measurements必填、审批入口；自动解析不是几何验收 | 部分逻辑通过；完整资产待验 |
| A03 | 内径误当外径/含柄宽，人工量测拒绝 | 原字段独立保存，工厂表/模型截面/轮廓报告签认；不从内径自动推外包围盒 | 待真实资产 |
| A04 | 同型号换色，几何hash不变，材质正确 | 发布单元geometry_version/material_variant；逐色渲染hash/截图 | 待真实模型/真机 |
| A05 | 不同型号完整换几何，不能缩放冒充 | PlacementController staging/commit/restore；故意失败检查旧选择与完整资产 | Dart已给，native/真机未测 |
| A06 | AR pinch/祖先缩放，比例不变 | Python test_A06_pinch_and_ancestor_scaling + Flutter同名策略测试 | Python约束通过；Flutter/native未测 |
| A07 | 照片单轴/横竖屏保存，无拉伸 | Python test_A07_photo_uniform_scale_and_rotation_export实际导出像素检查 + Flutter策略 | Python通过；端上导出待测 |
| A08 | 黑玻璃/暗光/高差，提示或降级 | P25视觉稿、ContactSelection；不生成假平面；直尺与实际灶架真机验 | 待真机 |
| A09 | 派生USDZ/LOD，尺寸轮廓重验 | 每个派生包独立审核；当前USDZ入口未实现，不能继承母版批准 | 待验证器/资产 |
| A10 | 模型错误停试摆/原子回滚，不删私人数据 | release_publish事务切指针、manifest不可变；停用模型后查询拒绝 | 服务代码已给；集成未测 |

设备矩阵待冻结：两档iPhone、三档Android、一个不支持AR设备；每台记录型号/系统/SDK/深度能力/权限拒绝/后台/弱网/低内存。30fps、接口P95<1s、10Mbps无缓存模型10s均为拟定目标，尚未实测。
