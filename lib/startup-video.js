// Only this trusted bundled asset can be copied to the native video URI.
const ASSET = 'assets/startup-v5.mp4';
const CACHE_NAME = 'ottovo-startup-v5.mp4';
function prepareStartupVideo(platform) {
  return new Promise((resolve, reject) => {
    try {
      const root = platform.env && platform.env.USER_DATA_PATH;
      if (
        typeof root !== 'string' ||
        !/^ttfile:\/\/user(?:\/[^?#]*)?$/.test(root)
      )
        throw new Error('Native video storage unavailable');
      const filePath = root.replace(/\/$/, '') + '/' + CACHE_NAME;
      platform
        .getFileSystemManager()
        .copyFile({
          srcPath: ASSET,
          destPath: filePath,
          success: () => resolve(filePath),
          fail: reject
        });
    } catch (error) {
      reject(error);
    }
  });
}
function mediaSize(info = {}) {
  const number = (n, fallback, min, max) =>
    typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
      ? n
      : fallback;
  const width = number(info.windowWidth, 390, 160, 2048);
  const height = number(info.windowHeight, 740, 240, 4096);
  const safeBottom = number(
    info.screenHeight - (info.safeArea && info.safeArea.bottom),
    0,
    0,
    100
  );
  const mediaWidth = Math.min(
    width,
    (Math.max(100, height - 140 - safeBottom) * 720) / 1168
  );
  return {
    mediaWidth: Math.round(mediaWidth),
    mediaHeight: Math.round((mediaWidth * 1168) / 720)
  };
}
module.exports = { prepareStartupVideo, mediaSize };
