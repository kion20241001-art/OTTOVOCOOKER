// Verified against the SLAM-specific API reference (2026-10-18).
module.exports = Object.freeze({
  buildVersion: '0.2.1',
  minSdkVersion: '2.41.0',
  viewConvention: 'camera-world', // official tutorial decomposes view as camera pose
  matrixOrder: 'row-major',
  worldUnitsPerMeter: 1,
  maxFramePixels: 1920 * 1080,
  maxCanvasPixels: 1280 * 960,
  maxCanvasDimension: 1920,
  frameIntervalMs: 66,
  trackingFreshMs: 650,
  trackingWaitHelpMs: 8000,
  algorithmTimeoutMs: 2500,
  initializationTimeoutMs: 10000,
  snapshotMaxBytes: 8 * 1024 * 1024,
});
