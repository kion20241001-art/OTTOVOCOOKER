'use strict';
// 对应 Flutter ar_contract.dart 中的放置策略(只保留小程序实际用到的部分)。
const MAX_HEIGHT_MM = 200;      // 与原版 heightOffsetMetres ≤ 0.2m 一致
const UNIT_TOLERANCE = 1e-6;

/** 锅具真实尺寸模式：scale 恒为 1，不允许捏合/拉伸。 */
function isUnitScale(s) {
  return Array.isArray(s) && s.length === 3 && s.every((v) => Number.isFinite(v) && Math.abs(v - 1) <= UNIT_TOLERANCE);
}

function clampHeightMm(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX_HEIGHT_MM, Math.max(0, Math.round(n)));
}

function normalizeYaw(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

/** 放置前置条件：正在跟踪 + 用户已确认接触位置 + 高度在范围内。返回 {ok, reason}。 */
function canPlace({ tracking, confirmed, heightMm }) {
  if (!tracking) return { ok: false, reason: '跟踪已丢失，请缓慢移动手机，重新对准台面。' };
  if (!confirmed) return { ok: false, reason: '请先核对锅底接触位置并勾选确认。' };
  if (!Number.isFinite(Number(heightMm)) || heightMm < 0 || heightMm > MAX_HEIGHT_MM) {
    return { ok: false, reason: '高度补偿需在 0–200mm 之间。' };
  }
  return { ok: true };
}

module.exports = { MAX_HEIGHT_MM, isUnitScale, clampHeightMm, normalizeYaw, canPlace };
