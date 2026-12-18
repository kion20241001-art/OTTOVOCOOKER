'use strict';
const { validateBase, assertInternalPath } = require('./url');
const { parseSchedule } = require('./scene');

class ApiError extends Error {
  constructor(message, status, code) { super(message); this.name = 'ApiError'; this.status = status; this.code = code; }
}

function randomKey() {
  // Idempotency-Key 需 8..128 字符，只要求不重复，不用于安全用途。
  let hex = '';
  for (let i = 0; i < 16; i++) {
    const b = Math.floor(Math.random() * 256);
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex + Date.now().toString(16);
}

/**
 * 与 Flutter KitchenApi 对应的接口层。
 * - 只允许 https(开发版可放行本机 http)，路径必须是内部路径。
 * - 401 时对 refresh 做 single-flight：并发请求只会刷新一次。
 *   后端会把"已使用过的 refresh token"当作被盗并吊销整个会话族，所以绝不能并发刷新。
 */
class KitchenApi {
  constructor(baseUrl, { allowLocalHttp = false, request, session = null, timeoutMs = 12000 } = {}) {
    this.base = validateBase(baseUrl, { allowLocalHttp });
    this.request = request || ((opts) => wx.request(opts));
    this.session = session;
    this.timeoutMs = timeoutMs;
    this._refreshing = null;
  }

  _send(method, path, { token, body, idempotencyKey } = {}) {
    assertInternalPath(path);
    const header = {};
    if (token) header.Authorization = `Bearer ${token}`;
    if (method === 'POST') { header['Content-Type'] = 'application/json'; header['Idempotency-Key'] = idempotencyKey || randomKey(); }
    return new Promise((resolve, reject) => {
      this.request({
        url: this.base + path, method, header, timeout: this.timeoutMs,
        data: method === 'POST' ? (body || {}) : undefined, dataType: 'json',
        success: (res) => {
          const data = res.data;
          const okShape = data && typeof data === 'object' && !Array.isArray(data);
          if (res.statusCode !== 200 || !okShape) {
            const err = okShape && data.error && typeof data.error === 'object' ? data.error : {};
            const title = typeof err.title === 'string' && err.title.length <= 60 ? err.title : '暂时未能加载，请稍后重试';
            reject(new ApiError(title, res.statusCode, typeof err.code === 'string' ? err.code : undefined));
          } else resolve(data);
        },
        fail: () => reject(new ApiError('网络异常，请检查网络后重试', 0)),
      });
    });
  }

  async _refreshTokens() {
    if (!this.session) throw new ApiError('登录后继续', 401, 'AUTH_REQUIRED');
    if (!this._refreshing) {
      this._refreshing = (async () => {
        const refresh = this.session.refresh();
        if (!refresh) throw new ApiError('登录后继续', 401, 'AUTH_REQUIRED');
        try {
          const r = await this._send('POST', '/auth/refresh', { body: { refresh_token: refresh } });
          if (typeof r.access_token !== 'string' || typeof r.refresh_token !== 'string') throw new ApiError('登录已失效', 401, 'AUTH_REQUIRED');
          this.session.save(r.access_token, r.refresh_token);
          return r.access_token;
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) this.session.clear();
          throw e;
        }
      })().finally(() => { this._refreshing = null; });
    }
    return this._refreshing;
  }

  async get(path, { auth = false } = {}) {
    if (!auth) return this._send('GET', path);
    const token = this.session && this.session.access();
    if (!token) throw new ApiError('登录后继续', 401, 'AUTH_REQUIRED');
    try {
      return await this._send('GET', path, { token });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      return this._send('GET', path, { token: await this._refreshTokens() });
    }
  }

  async currentSchedule(timezone, { ipId } = {}) {
    if (ipId && !/^[a-f0-9-]{36}$/.test(ipId)) throw new ApiError('参数无效', 0);
    const q = `tz=${encodeURIComponent(timezone)}${ipId ? `&ip_id=${ipId}` : ''}`;
    const path = ipId ? `/me/life-scenes/current?${q}` : `/life-scenes/current?${q}`;
    return parseSchedule(await this.get(path, { auth: !!ipId }), this.base);
  }

  async catalog() {
    const data = await this.get('/catalog/products');
    if (!Array.isArray(data.items)) throw new ApiError('暂时未能加载，请稍后重试', 200);
    return data.items
      .filter((i) => i && typeof i.name === 'string' && typeof i.color === 'string')
      .map((i) => ({ id: String(i.id || i.sku_code || i.name), name: i.name.slice(0, 80), color: i.color.slice(0, 40) }));
  }
}

module.exports = { KitchenApi, ApiError };
