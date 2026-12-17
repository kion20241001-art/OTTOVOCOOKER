const config = require('../config/runtime');
// The file path is shared by every page instance. Guard it across instances too.
let fileBusy = false;
function snapshotPath(platform) {
  if (!platform.env || typeof platform.env.USER_DATA_PATH !== 'string')
    throw new Error('Local storage unavailable');
  return platform.env.USER_DATA_PATH + '/ottovo-kitchen-snapshot.png';
}
function cleanSnapshot(platform) {
  try {
    platform.getFileSystemManager().unlinkSync(snapshotPath(platform));
  } catch (error) {}
}
function decodePNG(dataURL) {
  if (
    typeof dataURL !== 'string' ||
    dataURL.length > Math.ceil((config.snapshotMaxBytes * 4) / 3) + 64 ||
    !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(dataURL)
  )
    throw new Error('Invalid image export');
  return dataURL.slice('data:image/png;base64,'.length);
}
class SnapshotSaver {
  constructor(platform) {
    this.platform = platform;
    this.busy = false;
  }
  async save(dataURL) {
    if (this.busy || fileBusy) throw new Error('Save already in progress');
    this.busy = true;
    fileBusy = true;
    let path;
    try {
      const data = decodePNG(dataURL);
      path = snapshotPath(this.platform);
      const manager = this.platform.getFileSystemManager();
      await new Promise((resolve, reject) =>
        manager.writeFile({
          filePath: path,
          data,
          encoding: 'base64',
          success: resolve,
          fail: reject
        })
      );
      await new Promise((resolve, reject) =>
        this.platform.saveImageToPhotosAlbum({
          filePath: path,
          success: resolve,
          fail: reject
        })
      );
    } finally {
      if (path) cleanSnapshot(this.platform);
      this.busy = false;
      fileBusy = false;
    }
  }
}
module.exports = { SnapshotSaver, decodePNG, cleanSnapshot, snapshotPath };
