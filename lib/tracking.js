const config = require('../config/runtime');
const { validateFrame, inspectTrackingResult } = require('./guards');
class Tracking {
  constructor(platform, notify, clock = Date.now) {
    this.platform = platform;
    this.notify = notify;
    this.clock = clock;
    this.manager = null;
    this.disposed = false;
    this.busy = false;
    this.generation = 0;
    this.lastTimestamp = 0;
    this.width = 0;
    this.height = 0;
    this.initPending = false;
    this.failed = false;
  }
  init(width, height) {
    if (this.disposed || this.failed || this.initPending || this.manager)
      return;
    if (typeof this.platform.getAlgorithmManager !== 'function') {
      this.failed = true;
      this.notify({ state: 'unsupported', reason: 'api-unsupported' });
      return;
    }
    this.initPending = true;
    this.width = width;
    this.height = height;
    const gen = ++this.generation;
    this.notify({ state: 'initializing', reason: 'manager-initializing' });
    this.initTimer = setTimeout(() => {
      if (this.disposed || gen !== this.generation) return;
      this.initPending = false;
      this.failed = true;
      this.generation++;
      this.notify({ state: 'unavailable', reason: 'manager-timeout' });
    }, config.initializationTimeoutMs);
    try {
      this.platform.getAlgorithmManager({
        width,
        height,
        useSyncMode: false,
        requirements: ['slam'],
        success: (res) => {
          if (this.disposed || gen !== this.generation) return;
          clearTimeout(this.initTimer);
          this.initPending = false;
          if (
            !res ||
            !res.algorithmManager ||
            typeof res.algorithmManager.doExecute !== 'function'
          ) {
            this.failed = true;
            this.notify({ state: 'unavailable', reason: 'manager-invalid' });
            return;
          }
          this.manager = res.algorithmManager;
          this.notify({ state: 'searching', reason: 'manager-ready' });
        },
        fail: () => {
          if (this.disposed || gen !== this.generation) return;
          clearTimeout(this.initTimer);
          this.initPending = false;
          this.failed = true;
          this.notify({ state: 'unavailable', reason: 'manager-rejected' });
        },
      });
    } catch (error) {
      clearTimeout(this.initTimer);
      this.initPending = false;
      this.failed = true;
      this.notify({ state: 'unavailable', reason: 'manager-exception' });
    }
  }
  feed(frame) {
    if (
      this.disposed ||
      this.failed ||
      !validateFrame(frame) ||
      frame.timestamp <= this.lastTimestamp
    )
      return;
    if (!this.manager) {
      this.init(frame.width, frame.height);
      return;
    }
    if (frame.width !== this.width || frame.height !== this.height) {
      this.failed = true;
      this.notify({ state: 'unavailable', reason: 'frame-size-changed' });
      return;
    }
    if (this.busy) return;
    this.lastTimestamp = frame.timestamp;
    this.busy = true;
    const gen = this.generation;
    const submittedAt = this.clock();
    this.runTimer = setTimeout(() => {
      if (this.disposed || gen !== this.generation) return;
      // Do not submit another operation to a timed-out native manager.
      this.generation++;
      this.manager = null;
      this.busy = false;
      this.failed = true;
      this.notify({ state: 'unavailable', reason: 'execute-timeout' });
    }, config.algorithmTimeoutMs);
    try {
      this.manager.doExecute({
        input: frame.data,
        width: frame.width,
        height: frame.height,
        timeStamp: frame.timestamp / 1e9,
        success: (raw) => {
          if (this.disposed || gen !== this.generation) return;
          clearTimeout(this.runTimer);
          this.busy = false;
          const result = inspectTrackingResult(raw);
          if (this.clock() - submittedAt > config.trackingFreshMs) {
            this.notify({ state: 'lost', reason: 'stale-result' });
            return;
          }
          this.notify(
            result.state === 'tracking'
              ? { ...result, receivedAt: submittedAt }
              : result,
          );
        },
        fail: () => {
          if (this.disposed || gen !== this.generation) return;
          clearTimeout(this.runTimer);
          this.busy = false;
          this.notify({ state: 'lost', reason: 'execute-rejected' });
        },
      });
    } catch (error) {
      clearTimeout(this.runTimer);
      this.busy = false;
      this.notify({ state: 'lost', reason: 'execute-exception' });
    }
  }
  dispose() {
    this.disposed = true;
    this.generation++;
    clearTimeout(this.initTimer);
    clearTimeout(this.runTimer);
    // Public AlgorithmManager documents no native destroy API. Release JS ownership;
    // never invent a platform method. Camera frames and pending callbacks are stopped by owner.
    this.manager = null;
    this.notify = () => {};
    this.busy = false;
  }
}
module.exports = { Tracking };
