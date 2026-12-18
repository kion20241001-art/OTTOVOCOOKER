import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseMoments,safeMediaPath} from '../src/video.ts';
test('timeline rejects off-slot, repeated, unordered and invalid times',()=>{
  assert.deepEqual(parseMoments('18:00 咕嘟\n18:15 开饭',5),[{minute:1080,text:'咕嘟'},{minute:1095,text:'开饭'}]);
  for(const s of ['20:00 错时段','18:15 第二条\n18:00 第一条','18:00 一\n18:00 二','99:00 错误'])assert.throws(()=>parseMoments(s,5));
  assert.equal(parseMoments('18:00 <img src=x onerror=alert(1)>',5)[0].text,'<img src=x onerror=alert(1)>');
});
test('preview rejects external and protocol-relative sources',()=>{
  const path='/life-scenes/00000000-0000-4000-8000-000000000001/video?signature=test';
  assert.equal(safeMediaPath(path),path);
  for(const p of ['https://evil.test/a','//evil.test/a','javascript:alert(1)','/admin/v1/assets'])assert.throws(()=>safeMediaPath(p));
});
