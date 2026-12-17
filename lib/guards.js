const config = require('../config/runtime');
function finite(value, min, max) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}
function clamp(value, min, max, fallback) {
  return finite(value, min, max) ? value : fallback;
}
function validateFrame(frame) {
  if (
    !frame ||
    !Number.isSafeInteger(frame.width) ||
    !Number.isSafeInteger(frame.height) ||
    frame.width < 16 ||
    frame.height < 16 ||
    frame.width > 4096 ||
    frame.height > 4096 ||
    frame.width * frame.height > config.maxFramePixels ||
    !(frame.data instanceof ArrayBuffer) ||
    frame.data.byteLength !== frame.width * frame.height * 4 ||
    !finite(frame.timestamp, 1, Number.MAX_SAFE_INTEGER * 1000)
  )
    return false;
  return true;
}
function matrix(value) {
  return (
    (Array.isArray(value) ||
      value instanceof Float32Array ||
      value instanceof Float64Array) &&
    value.length === 16 &&
    Array.from(value).every((x) => finite(x, -1e7, 1e7))
  );
}
function normalizeResult(raw) {
  // Some host versions wrap the named algorithm result; both explicit forms are accepted.
  const result =
    raw && Object.prototype.hasOwnProperty.call(raw, 'slam') ? raw.slam : raw;
  if (
    !result ||
    result.trackStatus !== 1 ||
    !matrix(result.view) ||
    !matrix(result.projection)
  )
    return null;
  return {
    view: Array.from(result.view),
    projection: Array.from(result.projection),
    trackStatus: 1,
  };
}
function inspectTrackingResult(raw) {
  const result =
    raw && Object.prototype.hasOwnProperty.call(raw, 'slam') ? raw.slam : raw;
  if (!result || typeof result !== 'object')
    return { state: 'lost', reason: 'missing-result' };
  const nativeStatus = result.trackStatus;
  // INITIAL is normal while the native SLAM map is being built. No usable pose is required yet.
  if (nativeStatus === 0)
    return { state: 'searching', reason: 'slam-initial', nativeStatus };
  if (nativeStatus === 2)
    return { state: 'lost', reason: 'slam-lost', nativeStatus };
  if (nativeStatus === -1)
    return { state: 'lost', reason: 'slam-fault', nativeStatus };
  if (nativeStatus !== 1) return { state: 'lost', reason: 'invalid-status' };
  if (!matrix(result.view))
    return { state: 'lost', reason: 'invalid-view', nativeStatus };
  if (!matrix(result.projection))
    return { state: 'lost', reason: 'invalid-projection', nativeStatus };
  return {
    state: 'tracking',
    reason: 'ready',
    nativeStatus,
    pose: normalizeResult(raw),
  };
}
function canvasSize(width, height, dpi) {
  if (!finite(width, 1, 4096) || !finite(height, 1, 4096))
    throw new Error('Invalid canvas dimensions');
  const factor = Math.min(
    clamp(dpi, 1, 3, 1),
    Math.sqrt(config.maxCanvasPixels / (width * height)),
    config.maxCanvasDimension / Math.max(width, height),
  );
  return {
    width: Math.max(1, Math.floor(width * factor)),
    height: Math.max(1, Math.floor(height * factor)),
  };
}
function ndc(x, y, rect) {
  if (
    !rect ||
    !finite(rect.width, 1, 4096) ||
    !finite(rect.height, 1, 4096) ||
    !finite(rect.left, -4096, 4096) ||
    !finite(rect.top, -4096, 4096) ||
    !finite(x, rect.left, rect.left + rect.width) ||
    !finite(y, rect.top, rect.top + rect.height)
  )
    return null;
  return {
    x: ((x - rect.left) / rect.width) * 2 - 1,
    y: 1 - ((y - rect.top) / rect.height) * 2,
  };
}
module.exports = {
  finite,
  clamp,
  validateFrame,
  normalizeResult,
  inspectTrackingResult,
  matrix,
  canvasSize,
  ndc,
};
