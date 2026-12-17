const { validateFrame } = require('./guards');
class Camera {
  constructor(platform, onFrame, onError) {
    this.platform = platform;
    this.onFrame = onFrame;
    this.onError = onError;
    this.listener = null;
    this.disposed = false;
  }
  start() {
    if (this.disposed || this.listener) return;
    try {
      const context = this.platform.createCameraContext();
      if (!context || typeof context.onCameraFrame !== 'function')
        throw new Error('Unsupported camera frames');
      this.listener = context.onCameraFrame((frame) => {
        if (!this.disposed && validateFrame(frame)) this.onFrame(frame);
      });
      this.listener.start({
        fail: () => {
          if (!this.disposed) this.onError();
        }
      });
    } catch (error) {
      if (!this.disposed) this.onError();
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const listener = this.listener;
    this.listener = null;
    if (listener) {
      try {
        listener.stop();
      } catch (error) {}
    }
    this.onFrame = () => {};
    this.onError = () => {};
  }
}
module.exports = { Camera };
