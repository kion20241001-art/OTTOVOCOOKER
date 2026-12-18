'use strict';
// 小程序运行环境没有可靠的 WHATWG URL，这里用严格正则代替。

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '10.0.2.2', 'terminal.local'];

/** 只接受 "scheme://host[:port]" 形式的纯域名；拒绝账号、路径、查询、片段。返回 origin 字符串。 */
function validateBase(url, { allowLocalHttp = false } = {}) {
  const m = /^(https?):\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?\/?$/.exec(String(url || ''));
  if (!m) throw new Error('Plain API origin required');
  const scheme = m[1];
  const host = m[2].toLowerCase();
  const port = m[3] ? Number(m[3]) : null;
  if (port !== null && (port < 1 || port > 65535)) throw new Error('Invalid port');
  if (scheme !== 'https' && !(allowLocalHttp && scheme === 'http' && LOCAL_HOSTS.includes(host))) {
    throw new Error('HTTPS API required');
  }
  return `${scheme}://${host}${port ? ':' + port : ''}`;
}

/** 内部接口路径：必须以单个 "/" 开头，不含反斜杠、控制字符、"#"。 */
function assertInternalPath(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') ||
      /[\\#\u0000-\u001f\u007f\s]/.test(path)) {
    throw new Error('Internal path required');
  }
  return path;
}

/**
 * 服务端返回的视频/封面地址白名单校验(与后端 signed_url 的格式逐字段对应)。
 * 地址必然拼在可信 base 之后，因此不可能指向外部域名。
 */
function mediaUrl(base, path) {
  if (typeof path !== 'string' ||
      !/^\/life-scenes\/[a-f0-9-]{36}\/(video|poster)\?expires=\d{1,12}&preview=0&signature=[a-f0-9]{64}$/.test(path)) {
    throw new Error('Invalid media path');
  }
  return base + path;
}

/** 从签名地址取出过期时间(秒)；解析失败返回 0。 */
function expiresOf(url) {
  const m = /[?&]expires=(\d{1,12})(?:&|$)/.exec(String(url || ''));
  return m ? Number(m[1]) : 0;
}

module.exports = { validateBase, assertInternalPath, mediaUrl, expiresOf, LOCAL_HOSTS };
