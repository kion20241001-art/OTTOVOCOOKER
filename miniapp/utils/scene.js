'use strict';
const { mediaUrl } = require('./url');
const { refreshDelay } = require('./time');

const isStr = (v, max) => typeof v === 'string' && v.length <= max;

function parseClip(json, base) {
  if (!json || typeof json !== 'object') throw new Error('Invalid scene');
  const { id, version, title, caption, moments } = json;
  if (!/^[a-f0-9-]{36}$/.test(id) || !Number.isInteger(version) || !isStr(title, 200) ||
      !isStr(caption, 400) || !Array.isArray(moments) || moments.length > 20) {
    throw new Error('Invalid scene');
  }
  const cleanMoments = moments.map((m) => {
    if (!m || !Number.isInteger(m.minute) || m.minute < 0 || m.minute >= 1440 || !isStr(m.text, 400)) {
      throw new Error('Invalid moment');
    }
    return { minute: m.minute, text: m.text };
  });
  return {
    id, version, title, caption, moments: cleanMoments,
    key: `${id}:${version}`,
    video: mediaUrl(base, json.video_url),
    poster: mediaUrl(base, json.poster_url),
  };
}

/** 解析 /life-scenes/current 响应；所有字段均做类型与长度校验，媒体地址走白名单。 */
function parseSchedule(json, base) {
  if (!json || typeof json !== 'object' || !isStr(json.slot_name, 40)) throw new Error('Invalid schedule');
  return {
    clip: json.scene == null ? null : parseClip(json.scene, base),
    slotName: json.slot_name,
    refreshAfterMs: refreshDelay(json.server_time, json.next_refresh_at),
  };
}

module.exports = { parseSchedule, parseClip };
