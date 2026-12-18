'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateBase, assertInternalPath, mediaUrl, expiresOf } = require('../utils/url');
const { parseIso, refreshDelay, formatMinute, deviceZone } = require('../utils/time');
const { parseSchedule } = require('../utils/scene');
const { scenePayload, UUID, SIG } = require('./helpers');

test('validateBase: 仅接受 https 纯域名', () => {
  assert.equal(validateBase('https://api.example.com'), 'https://api.example.com');
  assert.equal(validateBase('https://API.example.com:8443/'), 'https://api.example.com:8443');
  for (const bad of ['http://api.example.com', 'https://u:p@api.example.com', 'https://a.com/x', 'https://a.com?x=1',
    'https://a.com#f', 'ftp://a.com', '', null, 'https://a.com:99999', 'https://-bad.com', '//a.com']) {
    assert.throws(() => validateBase(bad), undefined, String(bad));
  }
});
test('validateBase: 本机 http 仅在显式开启且主机在白名单', () => {
  assert.throws(() => validateBase('http://localhost:8000'));
  assert.equal(validateBase('http://localhost:8000', { allowLocalHttp: true }), 'http://localhost:8000');
  assert.throws(() => validateBase('http://evil.com', { allowLocalHttp: true }));
});
test('assertInternalPath', () => {
  assert.equal(assertInternalPath('/catalog/products'), '/catalog/products');
  for (const bad of ['catalog', '//evil.com/x', '/a\\b', '/a b', '/a#b', '/a\n', '', undefined]) assert.throws(() => assertInternalPath(bad), undefined, String(bad));
});
test('mediaUrl: 严格匹配后端签名地址格式', () => {
  const ok = `/life-scenes/${UUID}/video?expires=1&preview=0&signature=${SIG}`;
  assert.equal(mediaUrl('https://a.com', ok), 'https://a.com' + ok);
  for (const bad of [
    `https://evil.com/life-scenes/${UUID}/video?expires=1&preview=0&signature=${SIG}`,
    `//evil.com/life-scenes/${UUID}/video?expires=1&preview=0&signature=${SIG}`,
    `/life-scenes/${UUID}/video?expires=1&preview=1&signature=${SIG}`,   // 管理端预览签名不得出现在公共接口
    `/life-scenes/${UUID}/other?expires=1&preview=0&signature=${SIG}`,
    `/life-scenes/${UUID}/video?expires=1&preview=0&signature=${SIG}&x=1`,
    `/life-scenes/${UUID}/video?expires=1&preview=0&signature=zz`,
    `/life-scenes/../x/video?expires=1`, 5, null,
  ]) assert.throws(() => mediaUrl('https://a.com', bad), undefined, String(bad));
});
test('expiresOf', () => {
  assert.equal(expiresOf(`/x?expires=123&preview=0`), 123);
  assert.equal(expiresOf('/x'), 0);
});
test('parseIso: 微秒与时区偏移', () => {
  assert.equal(parseIso('2026-11-09T07:30:00.123456+00:00'), Date.UTC(2026, 10, 9, 7, 30, 0, 123));
  assert.equal(parseIso('2026-11-09T15:30:00+08:00'), Date.UTC(2026, 10, 9, 7, 30, 0));
  assert.equal(parseIso('2026-11-09T07:30:00Z'), Date.UTC(2026, 10, 9, 7, 30, 0));
  assert.ok(Number.isNaN(parseIso('not a date')));
  assert.ok(Number.isNaN(parseIso(undefined)));
});
test('refreshDelay: 夹在 1s..60s', () => {
  assert.equal(refreshDelay('2026-11-09T07:30:00Z', '2026-11-09T07:30:45Z'), 45000);
  assert.equal(refreshDelay('2026-11-09T07:30:00Z', '2026-11-09T09:00:00Z'), 60000);
  assert.equal(refreshDelay('2026-11-09T07:30:00Z', '2026-11-09T07:29:00Z'), 1000);
  assert.throws(() => refreshDelay('x', 'y'));
});
test('formatMinute / deviceZone', () => {
  assert.equal(formatMinute(1095), '18:15');
  assert.equal(formatMinute(5), '00:05');
  assert.match(deviceZone(), /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/);
});
test('parseSchedule: 正常与空场景', () => {
  const s = parseSchedule(scenePayload(), 'https://a.com');
  assert.equal(s.slotName, '早安厨房');
  assert.equal(s.refreshAfterMs, 45000);
  assert.equal(s.clip.key, `${UUID}:3`);
  assert.ok(s.clip.video.startsWith('https://a.com/life-scenes/'));
  assert.equal(parseSchedule(scenePayload({ scene: null }), 'https://a.com').clip, null);
});
test('parseSchedule: 畸形或恶意响应一律拒绝', () => {
  const base = scenePayload();
  const bad = [
    { ...base, scene: { ...base.scene, video_url: 'https://evil.com/a.mp4' } },
    { ...base, scene: { ...base.scene, version: '3' } },
    { ...base, scene: { ...base.scene, moments: [{ minute: 2000, text: 'x' }] } },
    { ...base, scene: { ...base.scene, moments: 'x' } },
    { ...base, slot_name: 5 },
    { ...base, next_refresh_at: 'tomorrow' },
    null,
  ];
  for (const b of bad) assert.throws(() => parseSchedule(b, 'https://a.com'));
});
