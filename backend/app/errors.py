class DomainError(Exception):
    def __init__(self, code: str, status: int = 409):
        self.code, self.status = code, status

MESSAGES = {
 'VIDEO_REJECTED': ('视频未通过校验', '请上传 10–15 秒、9:16 左右的 H.264 MP4，最大 32MB、1080×1920、30fps；音轨使用 AAC。', '重新选择'),
 'AUTH_REQUIRED': ('登录后继续', '登录成功会回到刚才的位置。', '去登录'),
 'CARD_BOUND_OTHER': ('卡片已绑定其他账号', '请通过官方客服核对卡片归属。', '联系官方客服'),
 'STYLE_ALREADY_OWNED': ('你已拥有这一款', '角色与已有记录会继续保留。', '我知道了'),
 'CARD_INVALID': ('暂时无法确认这张卡', '请重新感应或联系官方客服。', '重试'),
 'VERIFICATION_EXPIRED': ('请重新感应卡片', '确认凭据已失效，尚未完成绑定。', '重新感应'),
 'STOCK_INSUFFICIENT': ('现有库存不足', '请核对本次用量，已填写内容会保留。', '核对用量'),
 'VERSION_CONFLICT': ('记录已有更新', '刷新后再核对，草稿会保留。', '刷新'),
 'IDEMPOTENCY_CONFLICT': ('这次操作内容有变化', '请核对原操作结果后重新提交。', '查看记录'),
 'NOT_FOUND': ('暂时无法打开', '记录不存在或当前账号无权访问。', '返回'),
 'MEDIA_NOT_READY': ('图片尚未准备好', '上传与校验完成后才能继续。', '稍后重试'),
 'MEDIA_REJECTED': ('文件未通过校验', '请更换合适的原始文件。', '重新选择'),
 'FEATURE_DISABLED': ('这项功能暂未开放', '当前版本暂不可用。', '返回'),
 'PROVIDER_UNAVAILABLE': ('服务暂未就绪', '稍后重试或联系官方客服。', '返回'),
 'RATE_LIMITED': ('操作有些频繁', '请稍后重试。', '我知道了'),
 'VALIDATION_ERROR': ('请核对填写内容', '数量与单位需要完整且一致。', '继续编辑'),
 'AR_ASSET_UNAVAILABLE': ('这款暂不能AR试摆', '可以继续浏览商品或使用已支持的照片预览。', '返回'),
 'MODEL_DIMENSION_MISMATCH': ('资产尚未通过审核', '请核对尺寸、平台和审核报告。', '返回'),
 'FORBIDDEN': ('当前账号没有操作权限', '请联系负责该项工作的同事。', '返回'),
 'INTERNAL_ERROR': ('暂时未能完成', '请保留问题编号，稍后再试。', '重试'),
}

def friendly(code: str):
    title, detail, button = MESSAGES.get(code, MESSAGES['INTERNAL_ERROR'])
    return {'title': title, 'detail': detail, 'button': button}
