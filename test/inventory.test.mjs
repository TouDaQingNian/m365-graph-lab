import test from 'node:test';
import assert from 'node:assert/strict';
import { scanDrive } from '../lib/inventory.mjs';

const next = 'https://graph.microsoft.com/v1.0/me/drive/root/children?$skiptoken=AX%2B1%2F%3D';
const file = id => ({ id, name: id + '.txt', file: {}, size: 0 });

test('扫描中文多层目录并原样传递分页链接，只输出清单字段', async () => {
  const modified = '2026-12-01T08:30:00Z';
  const responses = [
    { value: [{ name: '开发', id: 'a#b', folder: {} }], '@odata.nextLink': next },
    { value: [file('说明'), { name: '空目录', id: 'empty', folder: { childCount: 0 } }] },
    { value: [{ name: '测试数据', id: 'nested', folder: { childCount: 1 } }] },
    { value: [{
      ...file('十月'), size: 121, lastModifiedDateTime: modified,
      '@microsoft.graph.downloadUrl': 'https://example.com/private',
    }] },
  ];
  const calls = [];
  const result = await scanDrive(async url => {
    calls.push(url);
    return responses.shift();
  });
  assert.equal(calls.length, 4);
  assert.match(calls[0], /^\/me\/drive\/root\/children\?\$select=/);
  assert.equal(calls[1], next);
  assert.match(calls[2], /^\/me\/drive\/items\/a%23b\/children\?/);
  assert.match(calls[3], /^\/me\/drive\/items\/nested\/children\?/);
  assert.deepEqual(result, {
    files: [
      { path: '/说明.txt', size: 0, modified: '' },
      { path: '/开发/测试数据/十月.txt', size: 121, modified },
    ],
    folders: 3, pages: 4, skipped: 0, complete: true, reason: '',
  });
});

test('跳过共享快捷方式、包、重复项目和无效条目', async () => {
  const result = await scanDrive(async () => ({ value: [
    { id: 'remote', name: '共享', folder: {}, remoteItem: {} },
    { id: 'notebook', name: '笔记', folder: {}, package: { type: 'oneNote' } },
    file('保留'), file('保留'), file('../异常'), { ...file('错误'), size: -10 }, null,
  ] }));
  assert.equal(result.folders, 0);
  assert.equal(result.files.length, 1);
  assert.equal(result.skipped, 6);
  assert.equal(result.complete, false);
  assert.match(result.reason, /跳过/);
});

test('扫描上限只在实际截断时标记不完整，不请求超出上限的分页', async () => {
  const get = async () => ({ value: [file('甲'), file('乙')] });
  assert.equal((await scanDrive(get, { maxFiles: 2, maxPages: 1 })).complete, true);
  const cut = await scanDrive(get, { maxFiles: 1 });
  assert.equal(cut.files.length, 1);
  assert.equal(cut.complete, false);
  assert.match(cut.reason, /1 个文件/);
  let calls = 0;
  const limited = await scanDrive(async () => {
    calls++;
    return { value: [], '@odata.nextLink': next };
  }, { maxPages: 1 });
  assert.equal(calls, 1);
  assert.match(limited.reason, /1 页/);
  await assert.rejects(scanDrive(get, { maxPages: 0 }), RangeError);
  await assert.rejects(scanDrive(get, { maxFiles: Infinity }), RangeError);
});

test('拒绝非 Graph、非目录、含凭据或循环的分页链接', async () => {
  for (const url of [
    'invalid', next.replace('https:', 'http:'), next.replace('.com/', '.com.example.org/'),
    next.replace('children', 'content'), next.replace('graph.', 'user@graph.'),
  ]) {
    const result = await scanDrive(async () => ({ value: [], '@odata.nextLink': url }));
    assert.equal(result.pages, 1);
    assert.equal(result.complete, false);
    assert.match(result.reason, /无效/);
  }
  const loop = await scanDrive(async () => ({ value: [], '@odata.nextLink': next }));
  assert.equal(loop.pages, 2);
  assert.match(loop.reason, /重复/);
});

test('首个请求失败交给上层处理，中途失败保留进度且不泄露错误详情', async () => {
  const error = new Error('private URL');
  const fail = async () => { throw error; };
  await assert.rejects(scanDrive(fail), caught => caught === error);
  await assert.rejects(scanDrive(async () => ({})), /有效的文件列表/);
  const partial = await scanDrive(async url => url === next
    ? fail()
    : { value: [file('已读取')], '@odata.nextLink': next });
  assert.equal(partial.complete, false);
  assert.equal(partial.files.length, 1);
  assert.equal(partial.pages, 1);
  assert.doesNotMatch(partial.reason, /private/);
});
