'use strict';

/** 解析后端返回的 ISO-8601(含微秒与时区)。部分 iOS 的 Date.parse 对 6 位小数不稳定，因此手工解析。 */
function parseIso(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/.exec(String(text || ''));
  if (!m) return NaN;
  const ms = m[7] ? Number((m[7] + '00').slice(0, 3)) : 0;
  let offset = 0;
  if (m[8] !== 'Z') {
    const sign = m[8][0] === '-' ? -1 : 1;
    const digits = m[8].slice(1).replace(':', '');
    offset = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
  }
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], ms) - offset * 60000;
  return Number.isFinite(t) ? t : NaN;
}

/** 下次刷新等待毫秒数，夹在 1s..60s(与 Flutter 版一致)；任一时间无法解析时抛错由调用方回退 30s。 */
function refreshDelay(serverTime, nextRefreshAt) {
  const a = parseIso(serverTime);
  const b = parseIso(nextRefreshAt);
  if (Number.isNaN(a) || Number.isNaN(b)) throw new Error('Invalid schedule time');
  return Math.min(60000, Math.max(1000, b - a));
}

function formatMinute(minute) {
  const m = Math.floor(minute);
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** 读取设备 IANA 时区；不可用或格式异常时回退默认值(服务端会再次校验)。 */
function deviceZone(fallback = 'Asia/Shanghai') {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && tz.length <= 100 && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return tz;
  } catch (e) { /* Intl 在个别运行环境不可用 */ }
  return fallback;
}

module.exports = { parseIso, refreshDelay, formatMinute, deviceZone };
