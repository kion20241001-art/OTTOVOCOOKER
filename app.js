const { cleanSnapshot } = require('./lib/snapshot');
App({
  onLaunch() {
    cleanSnapshot(tt);
  }
});
